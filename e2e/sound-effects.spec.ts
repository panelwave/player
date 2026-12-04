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
 * And what they cost: the code that letters them is asked for only by a work
 * that has sound effects; a timed sound is fetched when its panel is entered
 * and started at its moment; the face and the sound of the next panel's
 * sound effect are fetched while the reader is on the panel before.
 *
 * The sound and the font are served from same-origin paths by the test (a
 * synthesised demo sound; Barlow, SIL OFL 1.1, from the demo app's assets) —
 * the E2E stubs answer every cross-origin request themselves.
 */
const SOUND = readFileSync(resolve(__dirname, '../projects/demo/src/assets/sfx/door-slam.wav'));
const FONT = readFileSync(resolve(__dirname, '../projects/demo/src/assets/fonts/barlow/barlow-latin-400-normal.woff2'));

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

/** Serve the sound and the font; returns the file names requested so far. */
async function serveSounds(page: Page): Promise<string[]> {
  const requested: string[] = [];
  await page.route('**/e2e-sfx/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    requested.push(name);
    return name.endsWith('.woff2')
      ? route.fulfill({ status: 200, contentType: 'font/woff2', body: FONT })
      : route.fulfill({ status: 200, contentType: 'audio/wav', body: SOUND });
  });
  return requested;
}

interface Playback {
  /** File names of the sounds started so far. */
  plays: string[];
  /** Entrances played by sound effects: the layer and the length of the animation. */
  entrances: { layer: string | null; duration: unknown }[];
}

/** Note what the page starts playing: sounds, and the entrance animations of sound effects. Call before the page opens. */
async function recordPlayback(page: Page): Promise<() => Promise<Playback>> {
  await page.addInitScript(() => {
    const record: Playback = { plays: [], entrances: [] };
    (window as unknown as { __pwPlayback: Playback }).__pwPlayback = record;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      record.plays.push((this.currentSrc || this.src).split('/').pop() ?? '');
      return play.call(this);
    };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, keyframes, options) {
      if (this.localName === 'pw-sfx-layer') {
        const duration = typeof options === 'object' && options ? options.duration : options;
        record.entrances.push({ layer: this.parentElement?.getAttribute('data-layer-id') ?? null, duration });
      }
      return animate.call(this, keyframes, options);
    };
  });
  return () => page.evaluate(() => (window as unknown as { __pwPlayback: Playback }).__pwPlayback);
}

/** A string only the lettering engine of sound effects has (the class of its SVG groups). */
const SFX_ENGINE_MARKER = 'class="pw-sfx-';

/** The scripts the page loads that hold the sound-effect lettering engine. Call before the page opens. */
function watchSfxCode(page: Page): { files: string[]; settled: () => Promise<void> } {
  const files: string[] = [];
  const reads: Promise<void>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    reads.push(
      response.text().then(
        (body) => {
          if (body.includes(SFX_ENGINE_MARKER)) files.push(new URL(response.url()).pathname);
        },
        () => undefined
      )
    );
  });
  return { files, settled: async () => void (await Promise.all(reads)) };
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
    const playback = await recordPlayback(page);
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
    // its sound is fetched already, so it can start on time — and has not started
    await expect.poll(() => requested).toContain('door-slam.wav');
    expect((await playback()).plays).not.toContain('door-slam.wav');

    await expect(lettering).not.toHaveClass(/pw-sfx-hidden/, { timeout: 8000 });
    await expect(lettering).not.toHaveAttribute('aria-hidden', 'true');
    await expect(lettering.locator('svg')).toHaveAttribute('aria-label', 'SLAM!');
    expect(degrees(await transformOf(page, 'sfx-door'))).toBe(-12);

    // the lettering is drawn inside the panel, as wide as its box allows
    const frame = (await page.locator('.t-frame').boundingBox())!;
    const ink = (await lettering.locator('svg .pw-sfx-lettering').boundingBox())!;
    expect(ink.width).toBeGreaterThan(frame.width * 0.2);
    expect(ink.x).toBeGreaterThan(frame.x);
    expect(ink.x + ink.width).toBeLessThanOrEqual(frame.x + frame.width + 1);

    // it came in with the entrance of its style (the untimed one has none), and its sound started: once, from the one download
    await expect.poll(async () => (await playback()).plays).toEqual(['door-slam.wav']);
    expect((await playback()).entrances).toEqual([{ layer: 'sfx-door', duration: 300 }]);
    expect(requested.filter((name) => name === 'door-slam.wav').length).toBe(1);
    // the entrance leaves nothing on the element once it has played
    await expect(lettering).not.toHaveClass(/pw-sfx-enter-/);
    expect(await lettering.evaluate((el) => `${getComputedStyle(el).transform}|${el.getAnimations().length}`)).toBe('none|0');
  });

  test('the code that letters sound effects is loaded only for a work that has them', async ({ page }) => {
    const plain = watchSfxCode(page);
    await openPlayer(page);
    await expect(page.locator('.t-frame .panel-container').first()).toBeVisible();
    await page.waitForTimeout(500);
    await plain.settled();
    expect(plain.files).toEqual([]);

    await serveSounds(page);
    await stubManifest(page, manifest);
    await openPlayer(page);
    await expectPanel(page, 'pSfx');
    await expect(layer(page, 'sfx-tap').locator('pw-sfx-layer svg')).toBeVisible();
    await plain.settled();
    expect(plain.files.length).toBe(1);
  });

  test('the face and the sound of the next panel\'s sound effect are fetched ahead', async ({ page }) => {
    const requested = await serveSounds(page);
    const playback = await recordPlayback(page);
    const ahead = JSON.parse(JSON.stringify(manifest)) as typeof manifest;
    ahead.assets.catalog.push({ id: 'font-sfx', category: 'font', family: 'E2E Sfx Face', variants: [{ src: '/e2e-sfx/face.woff2', format: 'woff2' }] } as never);
    const chapter = ahead.chapters[0] as unknown as { panels: Record<string, unknown>; graph: { entry: string; edges: unknown[] } };
    chapter.panels = {
      pQuiet: { title: { 'en-US': 'Quiet' }, layers: [{ kind: 'image', id: 'ly-pQuiet-bg', assetId: 'img-bg', z: 0 }] },
      pLoud: {
        title: { 'en-US': 'Loud' },
        layers: [
          { kind: 'image', id: 'ly-pLoud-bg', assetId: 'img-bg', z: 0 },
          { kind: 'sfx', id: 'sfx-bang', z: 2, text: { 'en-US': 'Bang' }, style: { fontFamily: "'E2E Sfx Face', sans-serif" }, x: 300, y: 200, width: 700, height: 300, assetId: 'aud-door' },
        ],
      },
    };
    chapter.graph = { entry: 'pQuiet', edges: [{ from: 'pQuiet', to: 'pLoud' }] };
    await stubManifest(page, ahead);
    await openPlayer(page);
    await expectPanel(page, 'pQuiet');

    // on the panel before: both files are asked for, nothing sounds, nothing is lettered
    await expect.poll(() => requested).toEqual(expect.arrayContaining(['face.woff2', 'door-slam.wav']));
    expect((await playback()).plays).toEqual([]);
    await expect(page.locator('pw-sfx-layer')).toHaveCount(0);

    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pLoud');
    const bang = layer(page, 'sfx-bang').locator('pw-sfx-layer');
    await expect(bang).not.toHaveClass(/pw-sfx-hidden/);
    await expect(bang.locator('svg > g')).toHaveAttribute('font-family', "'E2E Sfx Face', sans-serif");
    await expect.poll(async () => (await playback()).plays).toEqual(['door-slam.wav']);
    // neither file was downloaded a second time
    expect(requested.filter((name) => name === 'face.woff2').length).toBe(1);
    expect(requested.filter((name) => name === 'door-slam.wav').length).toBe(1);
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
