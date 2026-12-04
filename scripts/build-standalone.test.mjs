// node --test scripts/build-standalone.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FONT_LICENSE_FILES, inlineChunks, missingFontLicenses, moduleSyntaxProblems, rewriteIndexHtml, wrapAsClassicScript } from './build-standalone.mjs';

test('a classic bundle passes', () => {
  assert.deepEqual(moduleSyntaxProblems('var a=1;(()=>{const importer=2;console.log("import x")})();'), []);
});

test('module syntax is reported', () => {
  assert.deepEqual(moduleSyntaxProblems('import{a}from"./x.js";a();'), ['top-level import statement']);
  assert.deepEqual(moduleSyntaxProblems('var a=1;export{a};'), ['top-level export statement']);
  assert.deepEqual(moduleSyntaxProblems('console.log(import.meta.url)'), ['import.meta']);
  assert.deepEqual(moduleSyntaxProblems('x.then(()=>import("./chunk-1.js"))'), ['dynamic import()']);
});

test('index.html tags become classic deferred scripts under player/', () => {
  const html =
    '<head><link rel="stylesheet" href="styles.css"></head><body><script src="panelwave.js"></script>' +
    '<script src="polyfills.js" type="module"></script><script src="main.js" type="module"></script></body>';
  const out = rewriteIndexHtml(html);
  assert.match(out, /<link rel="stylesheet" href="player\/styles\.css">/);
  assert.match(out, /<script src="player\/polyfills\.js" defer><\/script><script src="player\/main\.js" defer><\/script>/);
  assert.doesNotMatch(out, /type="module"/);
});

test('index.html does not preload chunk files: they are part of main.js', () => {
  const html =
    '<head><link rel="stylesheet" href="styles.css"></head><body><script src="panelwave.js"></script>' +
    '<link rel="modulepreload" href="chunk-H5DL3CFN.js"><script src="polyfills.js" type="module"></script><script src="main.js" type="module"></script></body>';
  const out = rewriteIndexHtml(html);
  assert.doesNotMatch(out, /chunk-/);
  assert.doesNotMatch(out, /modulepreload/);
});

test('chunk files are bundled into main.js: one classic script, the dynamic import still resolves', async () => {
  // What the Angular build makes of the player's lazy sound-effect chunk: main.js,
  // a shared chunk it imports, and a chunk behind import() that imports the shared one too.
  const dir = mkdtempSync(join(tmpdir(), 'pw-standalone-chunks-'));
  try {
    writeFileSync(join(dir, 'chunk-SHARED.js'), 'var n=0;function count(){return++n}function load(){return import("./chunk-LAZY.js")}export{count as a,load as b};');
    writeFileSync(join(dir, 'chunk-LAZY.js'), 'import{a as count}from"./chunk-SHARED.js";globalThis.lazyRan=(globalThis.lazyRan||0)+1;var word="BOOM";function letters(){return word+count()}export{letters};');
    writeFileSync(join(dir, 'main.js'), 'import{a as count,b as load}from"./chunk-SHARED.js";count();globalThis.ready=load().then(m=>m.letters());globalThis.again=load().then(m=>m.letters());');
    const source = await inlineChunks(dir);
    assert.deepEqual(moduleSyntaxProblems(source), []);

    const context = vm.createContext({});
    vm.runInContext(wrapAsClassicScript(source), context);
    // The lazy code is in the file but has not run before it was asked for; it runs once.
    assert.equal(await context.ready, 'BOOM2');
    assert.equal(await context.again, 'BOOM3');
    assert.equal(context.lazyRan, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fonts in the package come with their licence files: the table and the Apache License text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pw-standalone-media-'));
  try {
    assert.deepEqual(FONT_LICENSE_FILES, ['LICENSES.md', 'LICENSE-Apache-2.0.txt']);
    // no folder, or one without fonts: nothing to license
    assert.deepEqual(missingFontLicenses(join(dir, 'none')), []);
    writeFileSync(join(dir, 'poster.jpg'), '');
    assert.deepEqual(missingFontLicenses(dir), []);
    // fonts without their licence files
    writeFileSync(join(dir, 'RockSalt-Regular.woff2'), '');
    writeFileSync(join(dir, 'RockSalt-Regular.woff'), '');
    assert.deepEqual(missingFontLicenses(dir), ['LICENSES.md', 'LICENSE-Apache-2.0.txt']);
    writeFileSync(join(dir, 'LICENSES.md'), '');
    assert.deepEqual(missingFontLicenses(dir), ['LICENSE-Apache-2.0.txt']);
    writeFileSync(join(dir, 'LICENSE-Apache-2.0.txt'), '');
    assert.deepEqual(missingFontLicenses(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a wrapped bundle keeps its top-level vars out of the global scope', () => {
  const context = vm.createContext({ name: '' });
  vm.runInContext(wrapAsClassicScript('var name = {proto: 1}; globalThis.seen = typeof name;\n//# trailing comment'), context);
  assert.equal(context.seen, 'object');
  assert.equal(context.name, '');
});

test('a wrapped bundle runs in strict mode', () => {
  const context = vm.createContext({});
  vm.runInContext(wrapAsClassicScript('globalThis.strict = (function () { return this; })() === undefined;'), context);
  assert.equal(context.strict, true);
});
