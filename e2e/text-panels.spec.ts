import { test, expect, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import {
  copyOf,
  expectEntrance,
  expectLaidOutFor,
  expectOnArtwork,
  expectPageView,
  expectPanelView,
  expectScrollView,
  headingOf,
  pageBlock,
  pageFrame,
} from './helpers/text-panels';

/**
 * Text panels (format 1.22) on a desktop screen — see helpers/text-panels.ts —
 * and in a print render (the CMS PDF export, standalone player with
 * `print: true`): every block drawn before the page counts as ready, the end
 * state without entrance. The print case needs `npm run build:standalone`
 * and is skipped without it. The phone sizes are in mobile.text-panels.spec.ts.
 */

test.describe('text panels on a desktop screen (format 1.22)', () => {
  test('panel view: the screen is the box; placeholders and a language switch', async ({ page }) => {
    // Not 16:9, so the box the block is set for cannot match the default by chance.
    await page.setViewportSize({ width: 1200, height: 1000 });
    await expectPanelView(page);
  });

  test('panel view: the intertitle comes in quietly and stays', async ({ page }) => {
    await expectEntrance(page);
  });

  test('page view: each text panel is set for its frame', async ({ page }) => {
    await expectPageView(page, 'pg1-desktop', ['p1-head', 'p1-quote', 'p1-meanwhile']);
  });

  test('scroll view: strip height and no divider before a chapter heading', async ({ page }) => {
    await expectScrollView(page);
  });

  test('a title over a picture keeps its place on it', async ({ page }) => {
    await expectOnArtwork(page, false);
  });
});

const root = resolve(__dirname, '..');
const skeleton = join(root, 'dist', 'standalone-package');
const demoAssets = join(root, 'projects', 'demo', 'src', 'assets');
const SHOTS = process.env['PRINT_SHOTS'];
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

/** The demo's text panel work, its pictures inline SVGs (no network). */
function manifest(): Record<string, unknown> {
  const m = JSON.parse(readFileSync(join(demoAssets, 'text-panels-manifest.json'), 'utf8'));
  for (const asset of m.assets.catalog as { category: string; variants: unknown[] }[]) {
    if (asset.category !== 'image') continue;
    asset.variants = [{
      src: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#56657a"/></svg>'),
      w: 1200, h: 800,
    }];
  }
  return m;
}

async function openPrinted(page: Page, pageId: string, pictureLayer = 'ly-p1-platform-bg') {
  const dir = mkdtempSync(join(tmpdir(), 'pw-print-text-panels-'));
  cpSync(skeleton, dir, { recursive: true });
  cpSync(join(demoAssets, 'fonts'), join(dir, 'fonts'), { recursive: true });
  const config = { print: true, pageFormat: 'a4-portrait', showCover: false, showToolbar: false };
  writeFileSync(join(dir, 'panelwave.js'), `window.PANELWAVE_CONFIG = ${JSON.stringify(config)};\nwindow.PANELWAVE_MANIFEST = ${JSON.stringify(manifest())};\n`);
  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = normalize(join(dir, path === '/' ? 'index.html' : path));
    if (!file.startsWith(dir) || !existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.goto(`${origin}/index.html?page=${pageId}`);
  await expect(page.locator(`.page-canvas [data-layer-id="${pictureLayer}"]`)).toBeVisible({ timeout: 30_000 });
  return { close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test.describe('text panels in print renders (format 1.22)', () => {
  test.skip(!existsSync(join(skeleton, 'index.html')), 'run npm run build:standalone first');

  test('A4: every text block is drawn for its frame, in its end state', async ({ page }) => {
    const p = await openPrinted(page, 'pg1-a4');
    try {
      for (const panelId of ['p1-head', 'p1-quote', 'p1-meanwhile']) {
        const block = pageBlock(page, panelId);
        await expectLaidOutFor(block, pageFrame(page, panelId), `${panelId} in print`);
        // Paper shows the end state: nothing waits for an entrance, nothing moves.
        await expect(block).not.toHaveClass(/pw-display-text-waiting/);
        const moving = await block.locator('svg .pw-display-line').evaluateAll((lines) =>
          lines.reduce((n, line) => n + (line as SVGGElement).getAnimations().length, 0));
        expect(moving).toBe(0);
      }
      await expect(headingOf(pageBlock(page, 'p1-head'))).toHaveText('Chapter 1: Departure');
      await expect(copyOf(pageBlock(page, 'p1-quote')).locator('blockquote footer')).toHaveText('Heraclitus');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'print-text-panels.png') });
    } finally {
      p.close();
    }
  });

  test('A4: a title on artwork keeps its place and its proportions in a frame of another shape', async ({ page }) => {
    const p = await openPrinted(page, 'pg2-a4', 'ly-p2-snow-bg');
    try {
      // The 3:2 picture stands whole in the middle of an almost square frame.
      const frame = (await pageFrame(page, 'p2-snow').boundingBox())!;
      const art = { width: frame.width, height: frame.width / 1.5 };
      const top = frame.y + (frame.height - art.height) / 2;
      expect(top - frame.y).toBeGreaterThan(50);
      const block = page.locator('.page-canvas [data-layer-id="ly-p2-snow-end"]');
      const box = (await block.boundingBox())!;
      const unit = art.height / 1024;
      expect(Math.abs(box.x - (frame.x + 500 * unit))).toBeLessThan(2);
      expect(Math.abs(box.y - (top + 680 * unit))).toBeLessThan(2);
      expect(Math.abs(box.width - 520 * unit)).toBeLessThan(2);
      expect(Math.abs(box.height - 230 * unit)).toBeLessThan(2);
      expect(await block.locator('svg.pw-display').getAttribute('viewBox')).toBe('0 0 520 230');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'print-text-on-artwork.png') });
    } finally {
      p.close();
    }
  });
});
