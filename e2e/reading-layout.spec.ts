import { test, expect, type Page } from '@playwright/test';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { expectTwoColumns } from './helpers/reading';

/**
 * Scroll text reading layout (schema 1.16) — see helpers/reading.ts. On a
 * desktop screen the text page shows two columns; in a print render (the CMS
 * PDF export, standalone player with `print: true`) the A4 pages print the
 * whole text: one centred column on A4 portrait, two on A4 landscape, no
 * "continued in the digital edition". Print cases need `npm run
 * build:standalone` and are skipped without it.
 */

test.describe('scroll text reading layout (schema 1.16)', () => {
  test('a desktop page sets the text in two columns; --- starts the second', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectTwoColumns(page);
  });
});

const root = resolve(__dirname, '..');
const skeleton = join(root, 'dist', 'standalone-package');
const SHOTS = process.env['PRINT_SHOTS'];
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

/** The demo's reading-layout work, its image strip an inline SVG (no network). */
function manifest(): Record<string, unknown> {
  const m = JSON.parse(readFileSync(join(root, 'projects', 'demo', 'src', 'assets', 'reading-layout-manifest.json'), 'utf8'));
  m.assets.catalog[0].variants = [{
    src: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="450"><rect width="1800" height="450" fill="#c9b48f"/></svg>'),
    w: 1800, h: 450,
  }];
  return m;
}

async function openPrinted(page: Page, pageId: string, format: string, size: { width: number; height: number }) {
  const dir = mkdtempSync(join(tmpdir(), 'pw-print-reading-'));
  cpSync(skeleton, dir, { recursive: true });
  const config = { print: true, pageFormat: format, showCover: false, showToolbar: false };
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
  await page.setViewportSize(size);
  await page.goto(`${origin}/index.html?page=${pageId}`);
  const card = page.locator('.page-canvas [data-pw-widget="scrollText"] .pw-scroll');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  return { card, close: () => { server.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test.describe('scroll text reading layout in print renders (schema 1.16)', () => {
  test.skip(!existsSync(join(skeleton, 'index.html')), 'run npm run build:standalone first');

  test('A4 portrait prints the whole text in one column narrower than the page', async ({ page }) => {
    const p = await openPrinted(page, 'pg-a4p', 'a4-portrait', { width: 794, height: 1123 });
    try {
      const content = p.card.locator('.content');
      await expect(content).not.toHaveClass(/two-columns/);
      await expect(p.card.locator('.continued')).toHaveCount(0);
      await expect(content.locator('p', { hasText: 'Why two columns?' })).toBeVisible();
      const c = (await content.boundingBox())!;
      const s = (await p.card.locator('.scroller').boundingBox())!;
      expect(c.width).toBeLessThan(s.width * 0.85);
      // Book size on the A4 page: 14 px for 10.5 pt, the style's 11 pt → ~14.7 px
      const font = await content.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(font).toBeGreaterThan(13);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'reading-a4-portrait.png') });
    } finally {
      p.close();
    }
  });

  test('A4 landscape prints the whole text in two columns', async ({ page }) => {
    const p = await openPrinted(page, 'pg-a4l', 'a4-landscape', { width: 1123, height: 794 });
    try {
      await expect(p.card.locator('.content')).toHaveClass(/two-columns/);
      await expect(p.card.locator('.continued')).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, 'reading-a4-landscape.png') });
    } finally {
      p.close();
    }
  });
});
