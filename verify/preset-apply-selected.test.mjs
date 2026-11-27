// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 the Immage authors
// Run: node --test verify/preset-apply-selected.test.mjs
//
// a preset applied to selected photos is pasted as a clip of its values
// (App.tsx, pasteSettings). each photo keeps one conversion at a time, and
// a conversion turned off puts its tools back on the photo's own modules
// (batchPaste.ts, conversionValues). needs no engine
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(new URL('../app/package.json', import.meta.url));
const { transformSync } = await import(require.resolve('rolldown/experimental'));
const data = (source) => 'data:text/javascript,' + encodeURIComponent(source);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === '@tauri-apps/api/core') return { url: data('export const invoke=async()=>null;'), shortCircuit: true };
    if (spec.startsWith('@tauri-apps/')) return { url: data('export const listen=async()=>()=>{};'), shortCircuit: true };
    if (ctx.parentURL?.endsWith('/batchPaste.ts') && spec === './session')
      return { url: data('export class Session {}; export const instanceKey=()=>{}, mapOpOf=()=>{};'), shortCircuit: true };
    if (ctx.parentURL?.endsWith('/batchPaste.ts') && spec === './pasteDefaults')
      return { url: data('export const filterValuesForPhoto=v=>v;'), shortCircuit: true };
    if (spec.startsWith('./') || spec.startsWith('../')) for (const ext of ['.ts', '.tsx']) {
      const url = new URL(spec + ext, ctx.parentURL);
      if (existsSync(url)) return next(url.href, ctx);
    }
    if (!spec.startsWith('.') && !spec.startsWith('node:') && !spec.startsWith('data:') && !spec.startsWith('file:') && ctx.parentURL?.includes('/app/src/'))
      return next(pathToFileURL(require.resolve(spec)).href, ctx);
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith('file:') || !/\.tsx?$/.test(url)) return next(url, ctx);
    const path = fileURLToPath(url);
    return { format: 'module', source: transformSync(path, readFileSync(path, 'utf8'), { jsx: { runtime: 'automatic' } }).code,
             shortCircuit: true };
  },
});
const { conversionValues } = await import('../app/src/batchPaste.ts');
const { NEG_CHOICES, SF_CHOICES } = await import('../app/src/manifest.ts');

// the modules Preferences picks for the tools a conversion moves
const neutral = Object.fromEntries([...Object.keys(NEG_CHOICES), ...Object.keys(SF_CHOICES)].map((id) => [id, 0]));

test('values without a conversion are pasted as they are', () => {
  const v = { exposure: 0.5, contrast: 10 };
  assert.deepEqual(conversionValues(v, { neg_on: 1, contrast: 0 }, neutral), v);
  assert.deepEqual(conversionValues(v, { sf_on: 1 }, neutral), v);
});

test('a film simulation turned on turns off a converted negative and moves its tools back', () => {
  const v = { sf_on: 1, ...SF_CHOICES };
  const out = conversionValues(v, { neg_on: 1, ...NEG_CHOICES }, neutral);
  assert.equal(out.neg_on, 0);
  assert.equal(out.sf_on, 1);
  // the film's own choices win over the negative's way back
  for (const [id, choice] of Object.entries(SF_CHOICES)) assert.equal(out[id], choice, id);
  for (const id of Object.keys(NEG_CHOICES).filter((id) => !(id in SF_CHOICES))) assert.equal(out[id], neutral[id], id);
});

test('a conversion turned off puts its tools back on the modules Preferences picks', () => {
  const out = conversionValues({ sf_on: 0 }, { sf_on: 1, ...SF_CHOICES }, neutral);
  for (const id of Object.keys(SF_CHOICES)) assert.equal(out[id], neutral[id], id);
  // on a photo without it nothing moves
  assert.deepEqual(conversionValues({ sf_on: 0 }, { sf_on: 0 }, neutral), { sf_on: 0 });
});

test('a clip that carries the module choices keeps them, as Copy Settings makes it', () => {
  const v = { sf_on: 0, ...Object.fromEntries(Object.keys(SF_CHOICES).map((id) => [id, 2])) };
  assert.deepEqual(conversionValues(v, { sf_on: 1 }, neutral), v);
  assert.equal(conversionValues({ sf_on: 1, neg_on: 1 }, { neg_on: 1 }, neutral).neg_on, 1);
});
