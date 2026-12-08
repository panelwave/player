import { test, expect, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The standalone player package (docs/STANDALONE.md): index.html + player/
 * from `npm run build:standalone`, plus a work with RELATIVE asset paths.
 * It must open from disk (file://) and from a static web server, in any
 * sub-directory. Run `npm run build:standalone` first; the suite is skipped
 * when the build is missing.
 */

const root = resolve(__dirname, '..');
const skeleton = join(root, 'dist', 'standalone-package');
const posterA = join(root, 'projects', 'demo', 'src', 'assets', 'video', 'video-demo-a-poster.jpg');
const posterB = join(root, 'projects', 'demo', 'src', 'assets', 'video', 'video-demo-b-poster.jpg');

const manifest = {
  panelwave: { version: '1.6.0', generator: 'panelwave-e2e/standalone' },
  meta: {
    id: 'work-e2e-standalone',
    title: { 'en-US': 'Standalone E2E', 'de-DE': 'Eigenständig E2E' },
    locales: ['en-US', 'de-DE'],
    default_locale: 'en-US',
  },
  assets: {
    catalog: [
      { id: 'img-a', category: 'image', variants: [{ src: 'assets/img-a/w1280.jpg', w: 1280, h: 720, mime: 'image/jpeg' }] },
      { id: 'img-b', category: 'image', variants: [{ src: 'assets/img-b/w1280.jpg', w: 1280, h: 720, mime: 'image/jpeg' }] },
    ],
  },
  chapters: [
    {
      id: 'ch-1',
      title: { 'en-US': 'Chapter' },
      panels: {
        pA: { title: { 'en-US': 'First' }, layers: [{ kind: 'image', id: 'ly-pA-bg', assetId: 'img-a', z: 0 }] },
        pB: { title: { 'en-US': 'Second' }, layers: [{ kind: 'image', id: 'ly-pB-bg', assetId: 'img-b', z: 0 }] },
      },
      graph: { entry: 'pA', edges: [{ from: 'pA', to: 'pB' }] },
    },
  ],
};

interface PackageOptions {
  inlineScript?: boolean;
  jsonFiles?: boolean;
  config?: Record<string, unknown>;
  title?: string;
  /** The work of the package (default: `manifest`). */
  work?: unknown;
}

/**
 * The same work with a sound effect (format 1.18) that appears a minute in.
 * The library loads the lettering of sound effects with a dynamic import();
 * in the package that code is part of main.js (no chunk file opens from disk).
 */
const sfxManifest = {
  ...manifest,
  panelwave: { version: '1.18.0', generator: 'panelwave-e2e/standalone' },
  settings: { typography: { sfx_style: { fontFamily: 'sans-serif', enter: 'slam' } } },
  chapters: [
    {
      ...manifest.chapters[0],
      panels: {
        ...manifest.chapters[0].panels,
        pA: {
          title: { 'en-US': 'First' },
          layers: [
            { kind: 'image', id: 'ly-pA-bg', assetId: 'img-a', z: 0 },
            { kind: 'sfx', id: 'sfx-late', z: 2, text: { 'en-US': 'Krak' }, x: 200, y: 150, width: 700, height: 300, showAtMs: 60000 },
          ],
        },
      },
    },
  ],
};

/**
 * The same work with a sound that names its origin (format 1.18
 * `attribution`). The "Sound credits" sheet is loaded with a dynamic import()
 * as well, and is part of main.js in the package for the same reason.
 */
const creditsManifest = {
  ...manifest,
  panelwave: { version: '1.18.0', generator: 'panelwave-e2e/standalone' },
  assets: {
    catalog: [
      ...manifest.assets.catalog,
      {
        id: 'aud-zap',
        category: 'audio',
        role: 'sfx',
        attribution: { title: 'Zap', author: 'Jane Doe', source: 'https://sounds.example.org/zap', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', required: true },
        variants: [{ src: 'assets/zap.mp3', mime: 'audio/mpeg' }],
      },
    ],
  },
};

/** Build one package into a fresh temp dir (inside a sub-directory, like a web space folder). */
function buildPackage(opts: PackageOptions = {}): { dir: string; base: string } {
  const base = mkdtempSync(join(tmpdir(), 'pw-standalone-'));
  const dir = join(base, 'my-comic');
  cpSync(skeleton, dir, { recursive: true });
  mkdirSync(join(dir, 'assets', 'img-a'), { recursive: true });
  mkdirSync(join(dir, 'assets', 'img-b'), { recursive: true });
  cpSync(posterA, join(dir, 'assets', 'img-a', 'w1280.jpg'));
  cpSync(posterB, join(dir, 'assets', 'img-b', 'w1280.jpg'));
  const config = opts.config ?? { showCover: false };
  if (opts.inlineScript ?? true) {
    writeFileSync(
      join(dir, 'panelwave.js'),
      `window.PANELWAVE_CONFIG = ${JSON.stringify(config)};\nwindow.PANELWAVE_MANIFEST = ${JSON.stringify(opts.work ?? manifest)};\n`
    );
  }
  if (opts.jsonFiles) {
    writeFileSync(join(dir, 'panelwave.json'), JSON.stringify(opts.work ?? manifest));
    writeFileSync(join(dir, 'panelwave.config.json'), JSON.stringify(config));
  }
  if (opts.title) {
    const indexPath = join(dir, 'index.html');
    writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace('<title>PanelWave</title>', `<title>${opts.title}</title>`));
  }
  return { dir, base };
}

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

/** Minimal static server rooted at `base` (stands in for any web space). */
function serve(base: string): Promise<{ server: Server; origin: string }> {
  const server = createServer((req, res) => {
    const path = normalize(join(base, decodeURIComponent((req.url ?? '/').split('?')[0])));
    const file = path.endsWith('\\') || path.endsWith('/') ? join(path, 'index.html') : path;
    if (!file.startsWith(base) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      ok({ server, origin: `http://127.0.0.1:${port}` });
    })
  );
}

async function expectPanelImageLoaded(page: Page, layerId: string): Promise<void> {
  const img = page.locator(`[data-layer-id="${layerId}"] img`).first();
  await expect(img).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0);
  expect(await img.getAttribute('src')).toContain('assets/img-a/w1280.jpg');
}

test.describe('standalone player package', () => {
  test.skip(!existsSync(join(skeleton, 'player', 'main.js')), 'run `npm run build:standalone` first');

  const cleanup: string[] = [];
  test.afterAll(() => cleanup.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  test('opens from disk (file://) with relative asset paths', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const { dir, base } = buildPackage();
    cleanup.push(base);

    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    // Placeholder title replaced by the work's title.
    await expect(page).toHaveTitle('Standalone E2E');
    expect(errors).toEqual([]);
  });

  test('a title written into index.html is kept', async ({ page }) => {
    const { dir, base } = buildPackage({ title: 'My Own Site' });
    cleanup.push(base);
    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    await expect(page).toHaveTitle('My Own Site');
  });

  test('explains what is missing when panelwave.js is absent on file://', async ({ page }) => {
    const { dir, base } = buildPackage({ inlineScript: false, jsonFiles: true });
    cleanup.push(base);
    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expect(page.getByRole('alert')).toContainText('panelwave.js');
  });

  test('opens from a web server sub-directory (inline script)', async ({ page }) => {
    const { base } = buildPackage();
    cleanup.push(base);
    const { server, origin } = await serve(base);
    try {
      await page.goto(`${origin}/my-comic/`);
      await expectPanelImageLoaded(page, 'ly-pA-bg');
    } finally {
      server.close();
    }
  });

  test('falls back to panelwave.json on a web server', async ({ page }) => {
    const { base } = buildPackage({ inlineScript: false, jsonFiles: true });
    cleanup.push(base);
    const { server, origin } = await serve(base);
    try {
      await page.goto(`${origin}/my-comic/index.html`);
      await expectPanelImageLoaded(page, 'ly-pA-bg');
    } finally {
      server.close();
    }
  });

  test('sound effects are lettered from disk: their code is in main.js, no chunk file is asked for', async ({ page }) => {
    const errors: string[] = [];
    const scripts: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname.split('/').pop() ?? '');
    });
    const { dir, base } = buildPackage({ work: sfxManifest });
    cleanup.push(base);

    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    // not due for a minute: the lettering code is there and holds it back
    const lettering = page.locator('[data-layer-id="sfx-late"] pw-sfx-layer');
    await expect(lettering).toHaveClass(/pw-sfx-hidden/);
    expect([...scripts].sort()).toEqual(['main.js', 'panelwave.js', 'polyfills.js']);
    expect(errors).toEqual([]);
  });

  test('the sound credits open from disk: the sheet is in main.js, no chunk file is asked for', async ({ page }) => {
    const errors: string[] = [];
    const scripts: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname.split('/').pop() ?? '');
    });
    const { dir, base } = buildPackage({ work: creditsManifest });
    cleanup.push(base);

    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    await page.getByRole('button', { name: /^open table of contents$/i }).click();
    await page.locator('pw-toc-overlay').getByRole('button', { name: 'Sound credits' }).click();

    const sheet = page.locator('pw-sound-credits [role="dialog"]');
    await expect(sheet.getByRole('heading', { name: 'Sound credits' })).toBeVisible();
    await expect(sheet.locator('li')).toContainText(['Zap']);
    await expect(sheet.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
    expect([...scripts].sort()).toEqual(['main.js', 'panelwave.js', 'polyfills.js']);
    expect(errors).toEqual([]);
  });

  test('a print render letters every sound effect at once, whatever its time', async ({ page }) => {
    const { dir, base } = buildPackage({ work: sfxManifest, config: { print: true } });
    cleanup.push(base);

    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    const lettering = page.locator('[data-layer-id="sfx-late"] pw-sfx-layer');
    await expect(lettering.locator('svg .pw-sfx-lettering')).toBeVisible();
    await expect(lettering.locator('svg')).toHaveAttribute('aria-label', 'KRAK');
    await expect(lettering).not.toHaveClass(/pw-sfx-hidden/);
    // print is static: no entrance
    expect(await lettering.evaluate((el) => el.getAnimations().length)).toBe(0);
  });

  test('a live reading runs from disk: start screen, steps, then the reader where it ended; no chunk file is asked for', async ({ page }) => {
    const errors: string[] = [];
    const scripts: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname.split('/').pop() ?? '');
    });
    page.on('dialog', (dialog) => void dialog.accept());
    const { dir, base } = buildPackage({ config: { showCover: false, stage: { endCard: { url: 'https://read.panelwave.org/acme/e2e' } } } });
    cleanup.push(base);

    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    const start = page.locator('pw-stage pw-stage-start [data-stage-start]');
    await expect(start).toBeEnabled({ timeout: 30_000 });
    await start.click();
    await expect(page.locator('pw-stage-start')).toHaveCount(0);
    await expect(page.locator('pw-stage .t-frame [data-layer-id="ly-pA-bg"]')).toBeVisible();
    await page.waitForTimeout(300); // the clicker bounce guard
    await page.keyboard.press('PageDown');
    await expect(page.locator('pw-stage .t-frame [data-layer-id="ly-pB-bg"]')).toBeVisible();
    await expect(page.locator('pw-stage .t-frame-leave')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.keyboard.press('PageDown'); // past the last panel: the end card, with the work's link
    await expect(page.locator('pw-stage .pw-stage-end')).toContainText('read.panelwave.org/acme/e2e');

    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('pw-stage')).toHaveCount(0);
    await expect(page.locator('pw-player-shell .t-frame [data-layer-id="ly-pB-bg"]')).toBeVisible();
    expect([...scripts].sort()).toEqual(['main.js', 'panelwave.js', 'polyfills.js']);
    expect(errors).toEqual([]);
  });

  test('?locale= picks a work locale', async ({ page }) => {
    const { dir, base } = buildPackage();
    cleanup.push(base);
    await page.goto(pathToFileURL(join(dir, 'index.html')).href + '?locale=de-DE');
    await expectPanelImageLoaded(page, 'ly-pA-bg');
    await expect(page).toHaveTitle('Eigenständig E2E');
  });
});
