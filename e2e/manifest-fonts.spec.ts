import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { openPlayer, expectPanel, stubManifest } from './helpers/player';

/**
 * Manifest web fonts (format 1.17 `font` catalog items, FontLoaderService):
 * a declared font letters a balloon and a text layer, an unused declared font
 * is never downloaded, and a font that cannot be downloaded falls back while
 * the balloon is still laid out.
 *
 * The font files are served from a same-origin path by the test (Barlow,
 * SIL OFL 1.1, from the demo app's assets) — the E2E stubs answer every
 * cross-origin request themselves.
 */
const FONT = readFileSync(resolve(__dirname, '../projects/demo/src/assets/fonts/barlow/barlow-latin-400-normal.woff2'));

const manifest = {
  panelwave: { version: '1.17.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json', generator: 'panelwave-e2e/1.0' },
  meta: { id: 'work-e2e-fonts', title: { 'en-US': 'Manifest fonts E2E' }, locales: ['en-US'], default_locale: 'en-US' },
  assets: {
    base: { fontsBase: '/e2e-fonts/' },
    catalog: [
      { id: 'img-bg', category: 'image', alt: { 'en-US': 'bg' }, variants: [{ src: 'https://picsum.photos/id/1060/1280/720', w: 1280, h: 720, mime: 'image/jpeg' }] },
      { id: 'font-hand', category: 'font', family: 'E2E Hand', variants: [{ src: 'hand.woff2', format: 'woff2' }] },
      { id: 'font-text', category: 'font', family: 'E2E Text', variants: [{ src: 'text.woff2' }] },
      { id: 'font-unused', category: 'font', family: 'E2E Unused', variants: [{ src: 'unused.woff2' }] },
      { id: 'font-missing', category: 'font', family: 'E2E Missing', variants: [{ src: 'missing.woff2' }] },
    ],
  },
  chapters: [
    {
      id: 'ch-e2e-fonts',
      title: { 'en-US': 'Chapter' },
      panels: {
        pFonts: {
          title: { 'en-US': 'Fonts' },
          layers: [
            { kind: 'image', id: 'ly-pFonts-bg', assetId: 'img-bg', z: 0 },
            { kind: 'text', id: 'ly-pFonts-caption', z: 1, x: 0.05, y: 0.75, width: 0.6, height: 0.12,
              fontFamily: "'E2E Text', sans-serif", text: { 'en-US': 'A caption in a work font' } },
          ],
          speechBubbles: [
            { id: 'b-hand', text: { 'en-US': 'Lettered in a work font.' }, shape: { x: 0.55, y: 0.08, w: 0.35, h: 0.2 },
              balloonConfig: { fontFamily: "'E2E Hand', 'Comic Neue', sans-serif" } },
            { id: 'b-missing', text: { 'en-US': 'This font is gone.' }, shape: { x: 0.08, y: 0.08, w: 0.35, h: 0.2 },
              balloonConfig: { fontFamily: "'E2E Missing', 'Comic Neue', sans-serif" } },
          ],
        },
      },
      graph: { entry: 'pFonts', edges: [] },
    },
  ],
};

/** Serve the font files; returns the names requested so far. */
async function serveFonts(page: Page): Promise<string[]> {
  const requested: string[] = [];
  await page.route('**/e2e-fonts/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    requested.push(name);
    if (name === 'missing.woff2') return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'font/woff2', body: FONT });
  });
  return requested;
}

const faceStatus = (page: Page, family: string) =>
  page.evaluate((fam) => {
    let status = 'none';
    document.fonts.forEach((face) => {
      if (face.family.replace(/^["']|["']$/g, '') === fam) status = face.status;
    });
    return status;
  }, family);

test.describe('manifest web fonts (format 1.17)', () => {
  test('a declared font letters a balloon and a text layer; an unused one is never downloaded', async ({ page }) => {
    const requested = await serveFonts(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pFonts');

    await expect(page.locator('.t-frame .speech-bubble-wrapper[data-bubble-id="b-hand"]')).toBeVisible();
    await expect.poll(() => faceStatus(page, 'E2E Hand')).toBe('loaded');
    await expect.poll(() => faceStatus(page, 'E2E Text')).toBe('loaded');
    expect(requested).toContain('hand.woff2');
    expect(requested).toContain('text.woff2');

    // The caption asks for the work font first.
    const caption = page.locator('.t-frame [data-layer-id="ly-pFonts-caption"]');
    await expect(caption).toBeVisible();
    expect(await caption.evaluate((el) => getComputedStyle(el.querySelector('*') ?? el).fontFamily)).toContain('E2E Text');

    // Declared but used nowhere: registered, never fetched.
    await page.waitForTimeout(500);
    expect(await faceStatus(page, 'E2E Unused')).toBe('unloaded');
    expect(requested).not.toContain('unused.woff2');
  });

  test('a font that cannot be downloaded falls back and the balloon is still laid out', async ({ page }) => {
    const requested = await serveFonts(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pFonts');

    const missing = page.locator('.t-frame .speech-bubble-wrapper[data-bubble-id="b-missing"]');
    await expect(missing).toBeVisible();
    await expect.poll(() => faceStatus(page, 'E2E Missing')).toBe('error');
    expect(requested).toContain('missing.woff2');
    const box = await missing.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(20);
    await expect(missing).toContainText('This font is gone.');
  });
});
