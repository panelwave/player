import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { openPlayer, expectPanel, stubManifest } from './helpers/player';

/**
 * Sound effects (format 1.18 `kind: "sfx"` layers): lettering fitted to its
 * layer box, turned by the layer's rotation, appearing on the panel clock
 * with its entrance, with its sound; a layer hidden by `visibleIf` is not
 * drawn. Also the static rotation every layer kind honours since 1.18.
 *
 * System fonts only, and the sound is served from a same-origin path by the
 * test (a synthesised demo sound) — the E2E stubs answer every cross-origin
 * request themselves.
 */
const SOUND = readFileSync(resolve(__dirname, '../projects/demo/src/assets/sfx/door-slam.wav'));

const manifest = {
  panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json', generator: 'panelwave-e2e/1.0' },
  meta: { id: 'work-e2e-sfx', title: { 'en-US': 'Sound effects E2E' }, locales: ['en-US'], default_locale: 'en-US' },
  assets: {
    catalog: [
      { id: 'img-bg', category: 'image', alt: { 'en-US': 'bg' }, variants: [{ src: 'https://picsum.photos/id/1060/1280/720', w: 1280, h: 720, mime: 'image/jpeg' }] },
      { id: 'aud-door', category: 'audio', role: 'sfx', variants: [{ src: '/e2e-sfx/door-slam.wav', mime: 'audio/wav' }] },
    ],
  },
  settings: {
    typography: {
      sfx_style: { fontFamily: 'sans-serif', strokeColor: '#111111', strokeWidth: 0.07 },
      sfxStyles: {
        impact: { fill: '#FFD400', fill2: '#FF7A00', shadowStyle: 'block', shadowColor: '#111111', enter: 'slam', enterMs: 300 },
        soft: { uppercase: false, fill: '#111111', strokeWidth: 0 },
      },
    },
  },
  variables: { defs: { heard: { type: 'boolean', scope: 'global', default: false } } },
  chapters: [
    {
      id: 'ch-e2e-sfx',
      title: { 'en-US': 'Chapter' },
      panels: {
        pSfx: {
          title: { 'en-US': 'Sound effects' },
          layers: [
            { kind: 'image', id: 'ly-pSfx-bg', assetId: 'img-bg', z: 0, rotation: 30 },
            { kind: 'sfx', id: 'sfx-door', z: 2, text: { 'en-US': 'Slam!' }, styleRef: 'impact', x: 930, y: 80, width: 760, height: 290, rotation: -12, showAtMs: 3000, assetId: 'aud-door' },
            { kind: 'sfx', id: 'sfx-tap', z: 3, text: { 'en-US': 'tap tap' }, styleRef: 'soft', x: 140, y: 600, width: 420, height: 160 },
            { kind: 'sfx', id: 'sfx-unheard', z: 4, text: { 'en-US': 'psst' }, x: 700, y: 700, width: 300, height: 120, visibleIf: { '==': [1, 2] } },
            { kind: 'text', id: 'ly-note', z: 5, x: 140, y: 120, width: 600, height: 90, rotation: 8, text: { 'en-US': 'A turned text layer' } },
          ],
        },
      },
      graph: { entry: 'pSfx', edges: [] },
    },
  ],
};

/** Serve the sound; returns the file names requested so far. */
async function serveSounds(page: Page): Promise<string[]> {
  const requested: string[] = [];
  await page.route('**/e2e-sfx/**', (route) => {
    requested.push(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    return route.fulfill({ status: 200, contentType: 'audio/wav', body: SOUND });
  });
  return requested;
}

const layer = (page: Page, id: string) => page.locator(`.t-frame [data-layer-id="${id}"]`);
const transformOf = (page: Page, id: string) => layer(page, id).evaluate((el) => getComputedStyle(el).transform);
/** Rotation in degrees of a computed `matrix(a, b, c, d, e, f)`. */
const degrees = (matrix: string): number => {
  const m = /matrix\(([^)]+)\)/.exec(matrix);
  if (!m) return 0;
  const [a, b] = m[1].split(',').map(Number);
  return Math.round((Math.atan2(b, a) * 180) / Math.PI);
};

test.describe('sound effects (format 1.18)', () => {
  test('a timed sound effect waits hidden, then appears turned, in its box, with its entrance and its sound', async ({ page }) => {
    const requested = await serveSounds(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pSfx');

    const door = layer(page, 'sfx-door');
    const lettering = door.locator('pw-sfx-layer');
    await expect(door).toHaveAttribute('data-layer-kind', 'sfx');
    // not yet due: there, but hidden from sight and from screen readers (one read — it appears three seconds in)
    await expect
      .poll(() => lettering.evaluate((el) => `${el.classList.contains('pw-sfx-hidden')}|${el.getAttribute('aria-hidden')}|${getComputedStyle(el).visibility}`))
      .toBe('true|true|hidden');
    expect(requested).not.toContain('door-slam.wav');

    await expect(lettering).not.toHaveClass(/pw-sfx-hidden/, { timeout: 8000 });
    await expect(lettering).not.toHaveAttribute('aria-hidden', 'true');
    await expect(lettering).toHaveClass(/pw-sfx-enter-slam/);
    await expect(lettering.locator('svg')).toHaveAttribute('aria-label', 'SLAM!');
    expect(degrees(await transformOf(page, 'sfx-door'))).toBe(-12);

    // the lettering is drawn inside the panel, as wide as its box allows
    const frame = (await page.locator('.t-frame').boundingBox())!;
    const ink = (await lettering.locator('svg .pw-sfx-lettering').boundingBox())!;
    expect(ink.width).toBeGreaterThan(frame.width * 0.2);
    expect(ink.x).toBeGreaterThan(frame.x);
    expect(ink.x + ink.width).toBeLessThanOrEqual(frame.x + frame.width + 1);

    // its sound was asked for
    await expect.poll(() => requested).toContain('door-slam.wav');
  });

  test('an untimed sound effect is there with the panel, in lower case when its style says so', async ({ page }) => {
    await serveSounds(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pSfx');

    const tap = layer(page, 'sfx-tap').locator('pw-sfx-layer');
    await expect(tap).not.toHaveClass(/pw-sfx-hidden/);
    await expect(tap.locator('svg')).toHaveAttribute('aria-label', 'tap tap');
    // clicks pass through the lettering
    expect(await layer(page, 'sfx-tap').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  });

  test('a sound effect hidden by its condition is not drawn', async ({ page }) => {
    await serveSounds(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pSfx');
    await expect(layer(page, 'sfx-tap')).toHaveCount(1);
    await expect(layer(page, 'sfx-unheard')).toHaveCount(0);
  });

  test('every layer is turned by its static rotation, the background is not', async ({ page }) => {
    await serveSounds(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pSfx');

    expect(degrees(await transformOf(page, 'ly-note'))).toBe(8);
    expect(await transformOf(page, 'ly-pSfx-bg')).toBe('none');
  });
});
