// node --test scripts/i18n.test.mjs
// The player's UI translations (projects/player/src/assets/i18n/<lang>.json):
// every file has exactly the keys of en.json, a non-empty text for each, the same
// {{placeholders}} as English, and is bundled into the standalone package.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'projects/player/src/assets/i18n');
const STANDALONE_CONFIG = join(ROOT, 'projects/standalone/src/app/app.config.ts');

/** { 'toolbar.view': 'View', … } */
function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, `${prefix}${key}.`, out);
    else out[`${prefix}${key}`] = value;
  }
  return out;
}
const placeholders = (text) =>
  [...String(text).matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)].map((m) => m[1]).sort().join(',');

const langs = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
const read = (lang) => flatten(JSON.parse(readFileSync(join(DIR, `${lang}.json`), 'utf8')));
const en = read('en');

test('the UI ships in more languages than English', () => {
  assert.ok(langs.includes('en') && langs.includes('de'));
  assert.ok(langs.length > 2, `only ${langs.join(', ')}`);
});

for (const lang of langs.filter((l) => l !== 'en')) {
  test(`${lang}.json has every key of en.json and no other`, () => {
    const keys = Object.keys(read(lang));
    assert.deepEqual(Object.keys(en).filter((k) => !keys.includes(k)), [], 'missing keys');
    assert.deepEqual(keys.filter((k) => !(k in en)), [], 'extra keys');
  });

  test(`${lang}.json: every text is a non-empty string with the English placeholders`, () => {
    const t = read(lang);
    const problems = [];
    for (const [key, source] of Object.entries(en)) {
      const text = t[key];
      if (text === undefined) continue; // reported by the key test
      if (typeof text !== 'string' || !text.trim()) problems.push(`${key}: empty or not a string`);
      else if (placeholders(text) !== placeholders(source))
        problems.push(`${key}: {${placeholders(text)}} instead of {${placeholders(source)}}`);
    }
    assert.deepEqual(problems, []);
  });
}

test('the standalone package bundles every UI language', () => {
  const config = readFileSync(STANDALONE_CONFIG, 'utf8');
  const imported = [...config.matchAll(/import (\w+) from '\.\.\/\.\.\/\.\.\/player\/src\/assets\/i18n\/(\w+)\.json';/g)];
  assert.deepEqual(imported.map(([, name, file]) => [name, file]).filter(([n, f]) => n !== f), [], 'import name ≠ file name');
  assert.deepEqual(imported.map(([, , file]) => file).sort(), langs, 'imports ≠ files in assets/i18n');
  const listed = /BUNDLED_TRANSLATIONS[^=]*=\s*\{([^}]*)\}/.exec(config)?.[1].split(',').map((s) => s.trim()).filter(Boolean).sort();
  assert.deepEqual(listed, langs, 'BUNDLED_TRANSLATIONS ≠ files in assets/i18n');
});
