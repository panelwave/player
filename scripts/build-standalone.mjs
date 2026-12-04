#!/usr/bin/env node
/**
 * Builds the standalone player package skeleton (docs/STANDALONE.md):
 *
 *   dist/standalone-package/
 *   ├── index.html            loads panelwave.js, then player/polyfills.js + player/main.js
 *   └── player/
 *       ├── main.js, polyfills.js, styles.css, media/   (Angular build of projects/standalone; media/ holds the
 *       │                                               fonts and, next to them, their licence files)
 *       ├── LICENSE                                     (MIT, from the repo root)
 *       ├── panelwave-embed.js                          (embed loader: one chapter per iframe on a course page)
 *       └── VERSION.json                                { playerVersion, loaderVersion, commit, builtAt }
 *
 * A host (e.g. the PanelWave CMS "Package with player" export) adds the work
 * next to index.html: panelwave.js, panelwave.json, assets/, fonts/.
 *
 * The page must work from disk (file://), where browsers refuse module
 * scripts — and with them every chunk file. The player library loads its
 * sound-effect lettering with a dynamic import(), so the Angular build splits
 * main.js into chunk files; they are bundled back into ONE main.js here
 * (`inlineChunks`), where the sound effects are simply part of the page. The
 * Angular build emits `type="module"` tags, which are rewritten to classic
 * `defer` scripts. Each bundle is wrapped in a strict-mode IIFE: as a classic
 * script its top-level `var`s would otherwise become window properties and
 * collide with built-ins (`name`, `top`, `status`… — `window.name` coerces to
 * a string), which a module never does. The build FAILS if a bundle still
 * needs real module semantics afterwards (top-level import/export,
 * import.meta, dynamic import).
 *
 *   node scripts/build-standalone.mjs              # builds the library first
 *   node scripts/build-standalone.mjs --skip-lib   # reuse dist/player
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = join(root, 'dist', 'standalone', 'browser');
const outDir = join(root, 'dist', 'standalone-package');
const skipLib = process.argv.includes('--skip-lib');

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: root, stdio: 'inherit' });
}

function fail(message) {
  console.error(`\nbuild-standalone: ${message}`);
  process.exit(1);
}

/**
 * Reasons a bundle cannot run as a classic script (empty = fine). Exported
 * logic is mirrored by the unit test of this script's rules in
 * scripts/build-standalone.test.mjs.
 */
export function moduleSyntaxProblems(source) {
  const problems = [];
  if (/(^|[;\n}])\s*import\s*(?:[\w*{]|["'])/.test(source)) problems.push('top-level import statement');
  if (/(^|[;\n}])\s*export\s*(?:[\w*{]|default\b)/.test(source)) problems.push('top-level export statement');
  if (/\bimport\.meta\b/.test(source)) problems.push('import.meta');
  if (/\bimport\s*\(/.test(source)) problems.push('dynamic import()');
  return problems;
}

/**
 * main.js with every chunk file it reaches — imported statically or with
 * import() — bundled into one script without module syntax. A dynamic
 * import() of a chunk becomes a promise that is resolved already: the code
 * is in the file, it only runs when it is first asked for.
 * @returns the source of the one bundle
 */
export async function inlineChunks(dir, entry = 'main.js') {
  const result = await build({
    entryPoints: [join(dir, entry)],
    bundle: true,
    splitting: false,
    format: 'esm',
    minify: true,
    legalComments: 'none',
    write: false,
    logLevel: 'error',
  });
  return result.outputFiles[0].text;
}

/** The licence files that travel with the balloon fonts (projects/player/src/assets/fonts/balloon). */
export const FONT_LICENSE_FILES = ['LICENSES.md', 'LICENSE-Apache-2.0.txt'];

/**
 * The licence files a folder of fonts lacks (empty = fine, also for a folder
 * without fonts). Four of the balloon fonts are under the Apache License 2.0,
 * which asks that a copy of its text goes with every copy of the fonts; the
 * standalone build copies the files into media/ (angular.json, its assets).
 */
export function missingFontLicenses(mediaDir) {
  if (!existsSync(mediaDir)) return [];
  const names = readdirSync(mediaDir);
  if (!names.some((name) => /\.woff2?$/.test(name))) return [];
  return FONT_LICENSE_FILES.filter((name) => !names.includes(name));
}

/**
 * A module bundle as a classic script with module-like scoping: its own
 * function scope (no globals leak) and strict mode (modules are strict).
 * The newline before the closer keeps a trailing `//` comment from eating it.
 */
export function wrapAsClassicScript(source) {
  return `(function () {\n"use strict";\n${source}\n})();\n`;
}

/** index.html with the CLI's module tags turned into classic deferred scripts under player/. */
export function rewriteIndexHtml(html) {
  let out = html.replace(/<link rel="stylesheet" href="styles\.css">/, '<link rel="stylesheet" href="player/styles.css">');
  // The chunk files are part of main.js (inlineChunks): nothing to preload.
  out = out.replace(/<link rel="modulepreload" href="chunk-[^"]+">/g, '');
  out = out.replace(/<script src="(polyfills|main)\.js" type="module"><\/script>/g, '<script src="player/$1.js" defer></script>');
  if (/type="module"/.test(out)) fail('index.html still contains a module script tag');
  for (const needed of ['player/styles.css', 'player/polyfills.js', 'player/main.js', 'panelwave.js']) {
    if (!out.includes(needed)) fail(`index.html does not reference ${needed}`);
  }
  // Load order: panelwave.js (sets the globals) must come before the player.
  if (out.indexOf('panelwave.js') > out.indexOf('player/main.js')) fail('panelwave.js must load before player/main.js');
  return out;
}

async function main() {
  run('node scripts/build-embed-loader.mjs');
  if (!skipLib) run('npx ng build player');
  run('npx ng build standalone --configuration production');

  if (!existsSync(join(buildDir, 'main.js'))) fail(`missing ${buildDir}/main.js`);
  const files = readdirSync(buildDir);
  const chunks = files.filter((f) => /^chunk-.*\.js$/.test(f));
  const bundles = {
    'main.js': chunks.length ? await inlineChunks(buildDir) : readFileSync(join(buildDir, 'main.js'), 'utf8'),
    'polyfills.js': readFileSync(join(buildDir, 'polyfills.js'), 'utf8'),
  };
  if (chunks.length) console.log(`main.js: ${chunks.length} chunk file(s) bundled in (${chunks.join(', ')})`);
  for (const [bundle, source] of Object.entries(bundles)) {
    const problems = moduleSyntaxProblems(source);
    if (problems.length) fail(`${bundle} needs module semantics: ${problems.join(', ')}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  const playerDir = join(outDir, 'player');
  mkdirSync(playerDir, { recursive: true });
  for (const f of files) {
    if (f === 'index.html' || chunks.includes(f)) continue;
    if (f in bundles) {
      writeFileSync(join(playerDir, f), wrapAsClassicScript(bundles[f]));
    } else {
      cpSync(join(buildDir, f), join(playerDir, f), { recursive: true });
    }
  }
  writeFileSync(join(outDir, 'index.html'), rewriteIndexHtml(readFileSync(join(buildDir, 'index.html'), 'utf8')));
  const missingLicenses = missingFontLicenses(join(playerDir, 'media'));
  if (missingLicenses.length) fail(`player/media has the fonts but not their licence files: ${missingLicenses.join(', ')}`);
  cpSync(join(root, 'LICENSE'), join(playerDir, 'LICENSE'));
  const loaderDir = join(root, 'dist', 'embed-loader');
  cpSync(join(loaderDir, 'panelwave-embed.js'), join(playerDir, 'panelwave-embed.js'));
  const loaderVersion = JSON.parse(readFileSync(join(loaderDir, 'VERSION.json'), 'utf8')).loaderVersion;

  const playerVersion = JSON.parse(readFileSync(join(root, 'projects', 'player', 'package.json'), 'utf8')).version;
  let commit = '';
  try {
    commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
  } catch {
    // not a git checkout — leave empty
  }
  writeFileSync(
    join(playerDir, 'VERSION.json'),
    JSON.stringify({ playerVersion, loaderVersion, commit, builtAt: new Date().toISOString() }, null, 2) + '\n'
  );

  console.log(`\nStandalone package skeleton: ${outDir} (player ${playerVersion}${commit ? ', ' + commit : ''})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
