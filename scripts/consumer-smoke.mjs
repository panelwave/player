#!/usr/bin/env node
/**
 * Consumer smoke test: proves the packed @panelwave/player installs, builds
 * and renders in a freshly generated Angular app of a given major version.
 *
 * What it checks:
 *   1. `npm install <tarball>` into a new `ng new` app succeeds WITHOUT
 *      --legacy-peer-deps (i.e. the peer ranges accept that Angular major),
 *      and `npm ls` reports no invalid / missing peers.
 *   2. `ng build` (production) passes without a single warning: the
 *      partial-compiled library links with that major's linker and its .d.ts
 *      files type-check under the CLI's strict template defaults.
 *   3. The built app renders the demo's sample manifest in headless
 *      Chromium, `(ready)` fires, arrow-key navigation reaches the second
 *      panel, and the console stays free of errors. A screenshot is saved.
 *   4. The sound-effect lettering stays a chunk of its own in the host's
 *      build: it is in none of the files the page starts with, a work
 *      without sound effects never requests it, and a work with one loads it
 *      and draws the lettering.
 *   5. The "Sound credits" sheet stays a chunk of its own as well: a work
 *      whose sounds carry no attribution never requests it, and a work with
 *      one requests it when the reader opens the sheet — a component the
 *      host's build links, created at run time.
 *   6. So does stage mode (live readings): the host renders `pw-stage` for
 *      `?stage=1`; reading never requests the stage chunk, the stage loads
 *      it once and opens on its start screen.
 *   7. And the text block engine (format 1.22): a work without text blocks
 *      never requests it, a work with one loads it once and sets the type,
 *      with the words for screen readers next to it.
 *
 * The app is set up exactly as the package README describes (providers via
 * provideTranslateService, which ngx-translate 17 and 18 both have, i18n
 * assets, balloon fonts with their licence files, allowedCommonJsDependencies), opens in panel view
 * (like the E2E suite; the default start is cover, then page view), with zoneless
 * change detection (the default for new Angular 21+ apps) unless --zone is
 * passed.
 *
 * Usage (from the repo root, after `ng build player --configuration production`):
 *   node scripts/consumer-smoke.mjs --angular 22
 *   node scripts/consumer-smoke.mjs --angular 21 --ngx-translate 17
 *   node scripts/consumer-smoke.mjs --angular 21 --tarball ../panelwave-player-x.y.z.tgz --keep
 *
 * Options:
 *   --angular <major>   Angular major for the consumer app (required)
 *   --ngx-translate <major>  @ngx-translate/core major to install (default 18)
 *   --tarball <path>    Use this package tarball instead of packing dist/player (the app
 *                       reads panelId from (panelChange) and needs ngx-translate 18
 *                       support: a release after 1.1.0)
 *   --workdir <dir>     Scratch directory (default: <os tmp>/pw-consumer-ng<major>-t<ngx-translate>)
 *   --screenshot <path> Screenshot file (default: test-results/consumer-smoke-ng<major>-t<ngx-translate>.png)
 *   --manifest <path>   Also render this manifest and require speech balloons within
 *                       its first 6 panels; screenshot saved as *-extra.png
 *   --zone              Generate a zone.js app instead of the CLI default
 *   --keep              Keep the scratch directory afterwards
 *
 * Needs a Node version the chosen Angular CLI supports (Angular 22: >= 22.22.3)
 * and the Playwright Chromium the repo's E2E suite uses.
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(repoRoot, 'package.json'));

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const major = option('angular');
if (!major || !/^\d+$/.test(major)) {
  console.error('usage: node scripts/consumer-smoke.mjs --angular <major> [--ngx-translate <major>] [--tarball <path>] [--workdir <dir>] [--screenshot <path>] [--manifest <path>] [--zone] [--keep]');
  process.exit(2);
}
const ngxMajor = option('ngx-translate') ?? '18';
if (!/^\d+$/.test(ngxMajor)) {
  console.error('--ngx-translate takes a major version, e.g. 17 or 18');
  process.exit(2);
}
const useZone = flag('zone');
const extraManifest = option('manifest') && resolve(option('manifest'));
const variant = `ng${major}-t${ngxMajor}${useZone ? '-zone' : ''}`;
const workdir = resolve(option('workdir') ?? join(tmpdir(), `pw-consumer-${variant}`));
const screenshot = resolve(option('screenshot') ?? join(repoRoot, 'test-results', `consumer-smoke-${variant}.png`));
const appName = 'consumer';
const appDir = join(workdir, appName);

// ---------------------------------------------------------------- helpers
const step = (msg) => console.log(`\n[consumer-smoke ${variant}] ${msg}`);
const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

/** Run a command, stream its output, and fail the smoke test on a non-zero exit. */
function run(cmd, args, cwd, { capture = false } = {}) {
  const res = spawnSync([cmd, ...args].map(quote).join(' '), {
    cwd,
    shell: true,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, NG_CLI_ANALYTICS: 'false', NG_FORCE_TTY: 'false', CI: process.env.CI ?? 'true' },
  });
  const out = capture ? `${res.stdout ?? ''}${res.stderr ?? ''}` : '';
  if (capture) process.stdout.write(out);
  if (res.status !== 0) {
    throw new Error(`\`${cmd} ${args.join(' ')}\` failed with exit code ${res.status}`);
  }
  return out;
}
const node = (script, args, cwd, opts) => run(process.execPath, [script, ...args], cwd, opts);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

// ---------------------------------------------------------------- steps
async function main() {
  step(`node ${process.version}, workdir ${workdir}`);
  rmSync(workdir, { recursive: true, force: true });
  mkdirSync(workdir, { recursive: true });

  // 1. The package under test.
  let tarball = option('tarball') && resolve(option('tarball'));
  if (!tarball) {
    const dist = join(repoRoot, 'dist', 'player');
    if (!existsSync(join(dist, 'package.json'))) {
      throw new Error('dist/player not found: run `ng build player --configuration production` first');
    }
    step('packing dist/player');
    run('npm', ['pack', dist, '--pack-destination', workdir], repoRoot);
    const { name, version } = readJson(join(dist, 'package.json'));
    tarball = join(workdir, `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`);
  }
  if (!existsSync(tarball)) throw new Error(`tarball not found: ${tarball}`);

  // 2. A fresh app from that major's CLI (installed locally: npx caches are flaky).
  step(`installing @angular/cli@${major}`);
  const cliDir = join(workdir, 'cli');
  mkdirSync(cliDir);
  writeJson(join(cliDir, 'package.json'), { private: true });
  run('npm', ['install', '--no-audit', '--no-fund', `@angular/cli@${major}`], cliDir);

  step('ng new');
  const newArgs = [
    'new', appName, '--defaults', '--skip-git', '--skip-tests', '--style=css',
    '--ssr=false', '--routing=false', '--package-manager=npm',
  ];
  if (Number(major) >= 20) newArgs.push('--ai-config=none');
  if (useZone) newArgs.push('--zoneless=false');
  node(join(cliDir, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), newArgs, workdir);

  // 3. Install the player the way a host does. No --legacy-peer-deps: a peer
  //    range that excludes this Angular major must fail here.
  step(`npm install @panelwave/player + @ngx-translate/core@^${ngxMajor} (strict peer resolution)`);
  run('npm', ['install', '--no-audit', '--no-fund', tarball, `@ngx-translate/core@^${ngxMajor}`], appDir);
  run('npm', ['ls', '@panelwave/player', '@angular/core', '@angular/common', 'rxjs', 'json-logic-js', '@ngx-translate/core', 'tslib'], appDir);
  const versionOf = (pkg) => readJson(join(appDir, 'node_modules', pkg, 'package.json')).version;

  // 4. Wire the player in as the README describes.
  step('wiring the player into the app');
  const mainTs = readFileSync(join(appDir, 'src', 'main.ts'), 'utf8');
  if (!/import \{ App \} from '\.\/app\/app'/.test(mainTs) || !/appConfig/.test(mainTs)) {
    throw new Error(`unexpected src/main.ts layout from ng new ${major}:\n${mainTs}`);
  }
  writeFileSync(
    join(appDir, 'src', 'app', 'app.config.ts'),
    `import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners, ${useZone ? 'provideZoneChangeDetection' : 'provideZonelessChangeDetection'} } from '@angular/core';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { TranslateLoader, TranslationObject, provideTranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';

class PlayerTranslateLoader implements TranslateLoader {
  private readonly http = inject(HttpClient);
  getTranslation(lang: string): Observable<TranslationObject> {
    return this.http.get<TranslationObject>(\`./assets/i18n/\${lang}.json\`);
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    ${useZone ? 'provideZoneChangeDetection({ eventCoalescing: true })' : 'provideZonelessChangeDetection()'},
    provideHttpClient(),
    provideTranslateService({ loader: { provide: TranslateLoader, useClass: PlayerTranslateLoader } }),
  ],
};
`,
  );
  writeFileSync(
    join(appDir, 'src', 'app', 'app.ts'),
    `import { Component } from '@angular/core';
import { PlayerShellComponent, StageComponent, type PlayerPanelChangeEvent } from '@panelwave/player';

@Component({
  selector: 'app-root',
  imports: [PlayerShellComponent, StageComponent],
  template: \`
    @if (stage) {
      <pw-stage
        [manifestUrl]="manifestUrl"
        locale="en-US"
        (ready)="flag('pwStageReady', 'true')"
        (error)="flag('pwError', $event.message)" />
    } @else {
      <pw-player-shell
        [manifestUrl]="manifestUrl"
        locale="en-US"
        initialViewMode="panel"
        [showToolbar]="true"
        (ready)="flag('pwReady', 'true')"
        (panelChange)="onPanel($event)"
        (error)="flag('pwError', $event.message)" />
    }
  \`,
  styles: \`:host { display: block; height: 100dvh; }\`,
})
export class App {
  readonly manifestUrl = new URLSearchParams(location.search).get('manifest') ?? 'sample-manifest.json';
  readonly stage = new URLSearchParams(location.search).get('stage') === '1';
  private panelChanges = 0;
  onPanel(e: PlayerPanelChangeEvent) {
    this.flag('pwChapter', e.chapter.id);
    this.flag('pwPanel', e.panelId);
    this.flag('pwPreviousPanel', e.previousPanelId ?? '');
    this.flag('pwPanelChanges', String(++this.panelChanges));
  }
  flag(key: string, value: string) {
    document.documentElement.dataset[key] = value;
  }
}
`,
  );
  const sampleManifest = join(repoRoot, 'projects', 'demo', 'src', 'assets', 'sample-manifest.json');
  copyFileSync(sampleManifest, join(appDir, 'public', 'sample-manifest.json'));
  // The same work with one sound effect (format 1.18) on its first panel.
  const withSfx = readJson(sampleManifest);
  withSfx.settings = { ...withSfx.settings, typography: { ...withSfx.settings?.typography, sfx_style: { fontFamily: 'sans-serif' } } };
  const entry = withSfx.chapters[0].panels[withSfx.chapters[0].graph.entry];
  entry.layers.push({ kind: 'sfx', id: 'sfx-smoke', z: 9, text: { 'en-US': 'Boom' }, x: 120, y: 120, width: 640, height: 260 });
  writeJson(join(appDir, 'public', 'sfx-manifest.json'), withSfx);
  // The same work with a text block (format 1.22) on its first panel.
  const withText = readJson(sampleManifest);
  withText.settings = { ...withText.settings, typography: { ...withText.settings?.typography, display_style: { headingFont: 'sans-serif', textFont: 'serif' } } };
  const textEntry = withText.chapters[0].panels[withText.chapters[0].graph.entry];
  textEntry.layers.push({
    kind: 'displayText', id: 'text-smoke', z: 9, purpose: 'chapter',
    texts: { kicker: { 'en-US': 'Chapter {chapter.number}' }, title: { 'en-US': 'Smoke' } },
    x: 120, y: 120, width: 900, height: 360,
  });
  writeJson(join(appDir, 'public', 'text-manifest.json'), withText);
  // The same work with a sound that names its origin (format 1.18 `attribution`).
  const withCredits = readJson(sampleManifest);
  withCredits.assets = { ...withCredits.assets, catalog: [...(withCredits.assets?.catalog ?? [])] };
  withCredits.assets.catalog.push({
    id: 'aud-smoke',
    category: 'audio',
    role: 'sfx',
    attribution: { title: 'Smoke test', author: 'Jane Doe', source: 'https://sounds.example.org/smoke', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', required: true },
    variants: [{ src: 'smoke.wav', mime: 'audio/wav' }],
  });
  writeJson(join(appDir, 'public', 'credits-manifest.json'), withCredits);
  if (extraManifest) copyFileSync(extraManifest, join(appDir, 'public', 'extra-manifest.json'));

  const angularJsonPath = join(appDir, 'angular.json');
  const angularJson = readJson(angularJsonPath);
  const build = angularJson.projects[appName].architect.build;
  build.options.assets = [
    ...(build.options.assets ?? []),
    { glob: '*.json', input: 'node_modules/@panelwave/player/src/assets/i18n', output: 'assets/i18n' },
    // The licence files of the balloon fonts, next to the font files the build puts into media/.
    { glob: 'LICENSE*', input: 'node_modules/@panelwave/player/src/assets/fonts/balloon', output: 'media' },
  ];
  build.options.styles = ['node_modules/@panelwave/player/src/assets/fonts/balloon/balloon-fonts.css', ...(build.options.styles ?? [])];
  build.options.allowedCommonJsDependencies = [...(build.options.allowedCommonJsDependencies ?? []), 'json-logic-js'];
  // Bundle budgets are the host's business, not a compatibility signal.
  delete build.configurations?.production?.budgets;
  writeJson(angularJsonPath, angularJson);

  // 5. Production build: runs the Angular linker over the partial declarations.
  step('ng build (production)');
  const buildLog = node(join(appDir, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), ['build'], appDir, { capture: true });
  // With the README setup the build must be clean: any warning (linker, CommonJS, ...) fails.
  if (/WARNING|linker|ɵɵngDeclare/i.test(buildLog)) throw new Error('the build log has warnings; inspect the output above');
  const browserDir = join(appDir, 'dist', appName, 'browser');
  // Four of the balloon fonts are under the Apache License: its text and the table of licences came along.
  for (const licenceFile of ['LICENSES.md', 'LICENSE-Apache-2.0.txt']) {
    if (!existsSync(join(browserDir, 'media', licenceFile))) throw new Error(`media/${licenceFile} is missing: the package does not ship it, or the README's assets entry no longer copies it`);
  }
  const jsBytes = readdirSync(browserDir).filter((f) => f.endsWith('.js')).reduce((n, f) => n + statSync(join(browserDir, f)).size, 0);

  // 5b. The sound-effect lettering must be a lazy chunk of the host's build.
  step('looking for the sound-effect chunk');
  const sfxChunk = findLazyChunk(browserDir, SFX_ENGINE_MARKER, 'the sound-effect engine');
  // 5c. So must the "Sound credits" sheet.
  step('looking for the sound-credits chunk');
  const creditsChunk = findLazyChunk(browserDir, SOUND_CREDITS_MARKER, 'the "Sound credits" sheet');
  // 5d. And stage mode.
  step('looking for the stage chunk');
  const stageChunk = findLazyChunk(browserDir, STAGE_MARKER, 'stage mode (pw-stage-show)');
  // 5e. And the text block engine.
  step('looking for the text block chunk');
  const displayTextChunk = findLazyChunk(browserDir, DISPLAY_TEXT_ENGINE_MARKER, 'the text block engine');

  // 6. Render it.
  step('rendering in headless Chromium');
  const rendered = await renderCheck(browserDir, sfxChunk.file, creditsChunk.file, stageChunk.file, displayTextChunk.file);

  const summary = {
    angular: versionOf('@angular/core'),
    player: versionOf('@panelwave/player'),
    ngxTranslate: versionOf('@ngx-translate/core'),
    rxjs: versionOf('rxjs'),
    jsonLogic: versionOf('json-logic-js'),
    changeDetection: useZone ? 'zone.js' : 'zoneless',
    node: process.version,
    browserJsKB: Math.round(jsBytes / 1024),
    sfxChunk: `${sfxChunk.file} (${sfxChunk.bytes} B, lazy)`,
    soundCreditsChunk: `${creditsChunk.file} (${creditsChunk.bytes} B, lazy)`,
    stageChunk: `${stageChunk.file} (${stageChunk.bytes} B, lazy)`,
    displayTextChunk: `${displayTextChunk.file} (${displayTextChunk.bytes} B, lazy)`,
    ...rendered,
    screenshot,
  };
  step(`PASS ${JSON.stringify(summary, null, 2)}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### Consumer smoke: Angular ${summary.angular}, ngx-translate ${summary.ngxTranslate}\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`, { flag: 'a' });
  }
}

/** A string only the sound-effect lettering engine (utils/comic-sfx.ts) has: the class of its SVG groups. */
const SFX_ENGINE_MARKER = 'class="pw-sfx-';

/** A string only the text block engine (utils/display-text.ts) has: the class of its SVG paint group. */
const DISPLAY_TEXT_ENGINE_MARKER = 'class="pw-display-paint"';

/** A string only the "Sound credits" sheet has: the id of its heading. */
const SOUND_CREDITS_MARKER = 'pw-sound-credits-title';

/** A string only the stage chunk has: the selector of its start screen. */
const STAGE_MARKER = 'pw-stage-start';

/**
 * The file of the host's build that holds a part of the library that is
 * loaded on demand (`what`, found by `marker`). It must be exactly one, and
 * none of the files the page starts with: the scripts and preloads of
 * index.html and everything they import statically.
 */
function findLazyChunk(browserDir, marker, what) {
  const read = (file) => readFileSync(join(browserDir, file), 'utf8');
  const scripts = readdirSync(browserDir).filter((f) => f.endsWith('.js'));
  const initial = new Set();
  const visit = (file) => {
    if (initial.has(file) || !scripts.includes(file)) return;
    initial.add(file);
    // Static imports only: `from"./x.js"` and `import"./x.js"`, not `import("./x.js")`.
    for (const match of read(file).matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) visit(match[1]);
  };
  for (const match of read('index.html').matchAll(/(?:src|href)="([^"]+\.js)"/g)) visit(match[1]);
  if (!initial.size) throw new Error('index.html references no script');

  const holders = scripts.filter((file) => read(file).includes(marker));
  if (holders.length !== 1) {
    throw new Error(`${what} should be in exactly one file of the build, found it in: ${holders.join(', ') || 'none'}`);
  }
  const [file] = holders;
  if (initial.has(file)) {
    throw new Error(`${what} is in ${file}, which the page loads at start: the chunk is not lazy in this build`);
  }
  return { file, bytes: statSync(join(browserDir, file)).size };
}

/** 1x1 dark-blue PNG: stands in for every manifest image. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQkbP5DwACJgFuhbKafgAAAABJRU5ErkJggg==', 'base64');

/**
 * Serve the built app, drive it with Playwright, and screenshot it.
 * `sfxChunkFile`, `creditsChunkFile`, `stageChunkFile`, `displayTextChunkFile`:
 * the lazy chunks of the build that hold the sound-effect lettering, the
 * "Sound credits" sheet, stage mode and the text block engine.
 */
async function renderCheck(root, sfxChunkFile, creditsChunkFile, stageChunkFile, displayTextChunkFile) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(root, path);
    const missing = !file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory();
    if (missing && /\.(png|jpe?g|webp|gif|avif)$/i.test(path)) {
      // Manifest art referenced by relative path: stand in the placeholder.
      res.writeHead(200, { 'content-type': 'image/png' });
      return res.end(PNG);
    }
    if (missing && /.(mp3|m4a|ogg|oga|wav|mp4|webm|vtt)$/i.test(path)) {
      res.writeHead(404);
      return res.end();
    }
    if (missing) file = join(root, 'index.html');
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;

  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const problems = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    let sfxChunkRequests = 0;
    let creditsChunkRequests = 0;
    let stageChunkRequests = 0;
    let displayTextChunkRequests = 0;
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith(`/${displayTextChunkFile}`)) displayTextChunkRequests++;
      if (path.endsWith(`/${sfxChunkFile}`)) sfxChunkRequests++;
      if (path.endsWith(`/${creditsChunkFile}`)) creditsChunkRequests++;
      if (path.endsWith(`/${stageChunkFile}`)) stageChunkRequests++;
    });
    // The sample manifest's art lives on picsum.photos; keep the test hermetic.
    await page.route((u) => u.hostname !== '127.0.0.1', (route) =>
      route.request().resourceType() === 'image' || /picsum\.photos|pravatar\.cc/.test(route.request().url())
        ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG })
        : route.fulfill({ status: 204, body: '' }),
    );

    const ready = async () => {
      await page.locator('pw-player-shell .player-content').waitFor({ state: 'visible', timeout: 30_000 });
      await page.waitForFunction(() => document.documentElement.dataset['pwReady'] === 'true', null, { timeout: 15_000 });
      // Reading from the beginning opens on the work's cover; leave it for the entry panel.
      const cover = page.locator('pw-player-shell .pw-cover');
      if (await cover.isVisible()) {
        await cover.click();
        await cover.waitFor({ state: 'detached', timeout: 5_000 });
      }
    };
    const settle = () => page.waitForTimeout(1_000); // let transitions finish before a screenshot
    const failIfProblems = async () => {
      const error = await page.evaluate(() => document.documentElement.dataset['pwError']);
      if (error) problems.push(`player (error) output: ${error}`);
      if (problems.length) throw new Error(`render check found problems:\n  ${problems.join('\n  ')}`);
    };
    mkdirSync(dirname(screenshot), { recursive: true });

    await page.goto(url);
    await ready();
    await page.locator('.t-frame [data-layer-id="ly-p1-1-bg"]').waitFor({ state: 'visible', timeout: 15_000 });
    // UI strings come from the i18n assets the host copies: a raw key here means that wiring broke.
    const languageLabel = await page.locator('pw-player-shell [aria-label="Select language"]').count();
    if (!languageLabel) problems.push('toolbar has no translated "Select language" button (i18n assets not loaded?)');
    // Input -> state -> render round trip (exercises change detection).
    await page.keyboard.press('ArrowRight');
    await page.locator('.t-frame [data-layer-id="ly-p1-2-bg"]').waitFor({ state: 'visible', timeout: 15_000 });
    // (panelChange) fired for the entry panel and again for p1-2, with both ids.
    await page.waitForFunction(() => Number(document.documentElement.dataset['pwPanelChanges']) >= 2, null, { timeout: 5_000 });
    const ids = await page.evaluate(() => [document.documentElement.dataset['pwPanel'], document.documentElement.dataset['pwPreviousPanel']]);
    if (ids[0] !== 'p1-2' || ids[1] !== 'p1-1') problems.push(`(panelChange) ids: expected p1-2 from p1-1, got ${ids[0]} from ${ids[1]}`);
    const toolbarButtons = await page.locator('pw-player-shell button').count();
    await settle();
    await page.screenshot({ path: screenshot });
    await failIfProblems();
    const result = { rendered: true, navigatedTo: 'p1-2', translatedToolbar: true, buttonCount: toolbarButtons };

    // A work without sound effects never asked for their chunk; one with a sound effect loads it and letters.
    if (sfxChunkRequests) problems.push(`a work without sound effects requested the sound-effect chunk ${sfxChunkFile}`);
    await page.goto(`${url}?manifest=sfx-manifest.json`);
    await ready();
    await page.locator('.t-frame [data-layer-id="sfx-smoke"] pw-sfx-layer svg .pw-sfx-lettering').waitFor({ state: 'visible', timeout: 15_000 });
    if (sfxChunkRequests !== 1) problems.push(`a work with a sound effect requested the sound-effect chunk ${sfxChunkRequests} times, expected once`);
    result.sfxLettering = await page.locator('.t-frame pw-sfx-layer svg').getAttribute('aria-label');
    await settle();
    await page.screenshot({ path: screenshot.replace(/\.png$/, '-sfx.png') });
    await failIfProblems();

    // Neither work has a text block: nobody asked for their chunk. A work with one loads it once and sets the type.
    if (displayTextChunkRequests) problems.push(`a work without text blocks requested the text block chunk ${displayTextChunkFile}`);
    await page.goto(`${url}?manifest=text-manifest.json`);
    await ready();
    const textBlock = page.locator('.t-frame [data-layer-id="text-smoke"] pw-display-text-layer');
    await textBlock.locator('svg .pw-display-paint').waitFor({ state: 'attached', timeout: 15_000 });
    if (displayTextChunkRequests !== 1) problems.push(`a work with a text block requested the text block chunk ${displayTextChunkRequests} times, expected once`);
    result.textBlock = (await textBlock.locator('.pw-display-copy [role="heading"]').textContent())?.trim();
    if (result.textBlock !== 'Chapter 1: Smoke') problems.push(`the text block's words for screen readers: "${result.textBlock}"`);
    await settle();
    await page.screenshot({ path: screenshot.replace(/\.png$/, '-text.png') });
    await failIfProblems();

    // Neither work names the origin of a sound: nobody asked for the "Sound credits" sheet. A work that
    // does offers it in Contents; the reader opening it there is what loads the chunk, once.
    if (creditsChunkRequests) problems.push(`a work without attributions requested the sound-credits chunk ${creditsChunkFile}`);
    await page.goto(`${url}?manifest=credits-manifest.json`);
    await ready();
    await page.locator('pw-player-shell [aria-label="Open table of contents"]').click();
    const creditsEntry = page.locator('pw-toc-overlay .toc-footer .credits-btn');
    await creditsEntry.waitFor({ state: 'visible', timeout: 15_000 });
    if (creditsChunkRequests) problems.push('the sound-credits chunk was requested before the reader opened the sheet');
    await creditsEntry.click();
    const creditsSheet = page.locator('pw-sound-credits [role="dialog"]');
    await creditsSheet.waitFor({ state: 'visible', timeout: 15_000 });
    if (creditsChunkRequests !== 1) problems.push(`opening the sheet requested the sound-credits chunk ${creditsChunkRequests} times, expected once`);
    result.soundCredits = (await creditsSheet.locator('li').first().innerText()).replace(/\s+/g, ' ').trim();
    if (!/^Smoke test by Jane Doe .*CC BY 4\.0/.test(result.soundCredits)) problems.push(`the sheet does not show the credit: "${result.soundCredits}"`);
    if ((await creditsEntry.innerText()).trim() !== 'Sound credits') problems.push('the "Sound credits" entry is not translated (i18n assets out of date?)');
    await settle();
    await page.screenshot({ path: screenshot.replace(/\.png$/, '-credits.png') });
    await page.keyboard.press('Escape');
    await creditsSheet.waitFor({ state: 'detached', timeout: 5_000 });
    await failIfProblems();

    // Reading never asked for the stage chunk; the stage loads it once and opens on its start screen.
    if (stageChunkRequests) problems.push(`reading requested the stage chunk ${stageChunkFile}`);
    await page.goto(`${url}?stage=1`);
    const startButton = page.locator('pw-stage pw-stage-start [data-stage-start]');
    await startButton.waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForFunction(() => document.documentElement.dataset['pwStageReady'] === 'true', null, { timeout: 15_000 });
    if (stageChunkRequests !== 1) problems.push(`the stage requested its chunk ${stageChunkRequests} times, expected once`);
    result.stage = (await page.locator('pw-stage-start #pw-stage-start-title').innerText()).trim();
    if (!result.stage) problems.push('the stage start screen names no work');
    if ((await startButton.innerText()).trim() !== 'Start') problems.push('the stage start screen is not translated (i18n assets out of date?)');
    await settle();
    await page.screenshot({ path: screenshot.replace(/\.png$/, '-stage.png') });
    await failIfProblems();

    // Optional second manifest (e.g. one with speech bubbles): loads, renders balloons, no errors.
    if (extraManifest) {
      // Sample manifests ship without their audio/video files; those load errors are expected.
      const mediaNoise = /Failed to play audio|Failed to load resource: the server responded with a status of 404/;
      page.removeAllListeners('console');
      page.on('console', (m) => m.type() === 'error' && !mediaNoise.test(m.text()) && problems.push(`console: ${m.text()}`));
      await page.goto(`${url}?manifest=extra-manifest.json`);
      await ready();
      // Step forward until a panel with balloons is on screen (entry panels are often covers).
      const bubble = page.locator('.speech-bubble-wrapper svg').first();
      for (let i = 0; i < 5 && !(await bubble.isVisible()); i++) {
        await page.keyboard.press('ArrowRight');
        await bubble.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => undefined);
      }
      await bubble.waitFor({ state: 'visible', timeout: 5_000 });
      result.extraManifestBubbles = await page.locator('.speech-bubble-wrapper').count();
      await settle();
      await page.screenshot({ path: screenshot.replace(/\.png$/, '-extra.png') });
      await failIfProblems();
    }
    return result;
  } finally {
    await browser.close();
    server.close();
  }
}

main()
  .then(() => {
    if (!flag('keep')) rmSync(workdir, { recursive: true, force: true });
  })
  .catch((err) => {
    console.error(`\n[consumer-smoke ${variant}] FAIL: ${err.message}\n(scratch kept at ${workdir})`);
    process.exit(1);
  });
