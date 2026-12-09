import { readFileSync } from 'fs';
import { resolve } from 'path';
import { test, expect, Page } from '@playwright/test';
import { stubExternalImages, stubManifest } from './helpers/player';
import { expectStagePage, expectStagePanel, openStage, settled, stageKey, startStage } from './helpers/stage';
import { stageManifest } from './fixtures/stage-manifest';

/** A short synthesised sound from the demo app's assets, served as the music of `stageManifest({ sound: true })`. */
const SOUND = readFileSync(resolve(__dirname, '../projects/demo/src/assets/sfx/door-slam.wav'));

interface Played {
  name: string;
  playing: boolean;
  loop: boolean;
  /** Played from the copy the stage preloaded (a `blob:` URL), not from the network. */
  held: boolean;
}

/**
 * Serve the sounds and note every audio element the page starts (the engine
 * clears an element's source when it stops it, so the name is kept from the
 * start). A sound the stage preloaded plays from a `blob:` URL: its name is
 * the file it was fetched from. Call before the page opens; returns a reader
 * of the elements' state.
 */
async function watchSound(page: Page): Promise<() => Promise<Played[]>> {
  await page.route('**/e2e-sfx/**', (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: SOUND }));
  await page.addInitScript(() => {
    const started: { name: string; held: boolean; el: HTMLMediaElement }[] = [];
    (window as unknown as { __pwStarted: typeof started }).__pwStarted = started;
    // Which file each blob came from (the stage preloader fetches, then holds the blob).
    const fetchedFrom = new WeakMap<Blob, string>();
    const blobFrom = new Map<string, string>();
    const fetchPage = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await fetchPage(...args);
      const blob = response.blob.bind(response);
      response.blob = async () => {
        const body = await blob();
        fetchedFrom.set(body, response.url);
        return body;
      };
      return response;
    };
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (object: Blob | MediaSource) => {
      const url = createObjectURL(object);
      const from = object instanceof Blob ? fetchedFrom.get(object) : undefined;
      if (from) blobFrom.set(url, from);
      return url;
    };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!started.some((s) => s.el === this)) {
        const src = this.currentSrc || this.src;
        started.push({ name: (blobFrom.get(src) ?? src).split('/').pop() ?? '', held: src.startsWith('blob:'), el: this });
      }
      return play.call(this);
    };
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __pwStarted: { name: string; held: boolean; el: HTMLMediaElement }[] }).__pwStarted.map((s) => ({
        name: s.name,
        playing: !s.el.paused,
        loop: s.el.loop,
        held: s.held,
      }))
    );
}

/**
 * Stage mode (live readings, docs/STAGE_MODE.md): the demo app shows the
 * work with `pw-stage` for `?stage=1`, which opens on the start screen;
 * `openStage` presses Start unless told not to.
 */
test.describe('stage mode', () => {
  test('the start screen holds the story: ready, a choice remembered for the work, then Start', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page, '', { start: false });
    const screen = page.getByRole('dialog', { name: 'Night Shift' });
    await expect(screen).toBeVisible();
    await expect(page.locator('pw-stage .viewport-container')).toHaveCount(0); // nothing drawn under it
    await expect(screen.locator('.pw-stage-start-ready')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    await expect(screen).toContainText('From here on the reading does not need the network.');
    await expect(screen.locator('[data-stage-start]')).toBeFocused();

    await screen.locator('select[data-choice="steps"]').selectOption('pages');
    await page.reload();
    await expect(page.locator('pw-stage-start select[data-choice="steps"]')).toHaveValue('pages', { timeout: 30_000 });

    await startStage(page);
    await expectStagePage(page, 's1');
  });

  test('C shows the cover while the room fills; the clicker starts the reading', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page, '', { start: false });
    await page.keyboard.press('c');
    await expect(page.locator('pw-stage .pw-stage-cover')).toBeVisible();
    await expect(page.locator('pw-stage-start')).toHaveCount(0);
    await page.keyboard.press('PageDown');
    await expect(page.locator('pw-stage .pw-stage-cover')).toHaveCount(0);
    await settled(page);
    await expectStagePanel(page, 's1');
  });

  test('a reading: no reader chrome, a click and the clicker step on, the end card closes it', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await expect(page.locator('pw-toolbar')).toHaveCount(0);
    await expect(page.locator('pw-stage .nav-arrow')).toHaveCount(0);
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(0);
    await settled(page);

    await page.locator('pw-stage .pw-stage').click();
    await settled(page);
    await expectStagePanel(page, 's2');
    for (const id of ['s3', 's4', 's5']) {
      await stageKey(page, 'PageDown');
      await expectStagePanel(page, id);
    }

    await stageKey(page, 'PageDown');
    const card = page.locator('pw-stage .pw-stage-end');
    await expect(card).toContainText('The end');
    await expect(card).toContainText('Night Shift');
    await expect(card).toContainText('Made with PanelWave');

    // Previous goes back into the story.
    await stageKey(page, 'PageUp');
    await expect(card).toHaveCount(0);
    await expectStagePanel(page, 's5');
  });

  test('L shows the balloons for this reading only; a reload starts without them', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);

    await stageKey(page, 'l');
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(1);

    // Mid-reading the browser asks before the page goes.
    const asked: string[] = [];
    page.once('dialog', (dialog) => {
      asked.push(dialog.type());
      void dialog.accept();
    });
    await page.reload();
    expect(asked).toEqual(['beforeunload']);
    await expect(page.locator('pw-stage .player-shell.pw-on-stage')).toBeVisible({ timeout: 30_000 });
    await startStage(page);
    await expectStagePanel(page, 's1');
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(0);
  });

  test('a cross-fade to a panel of another shape: the outgoing panel keeps its size and place', async ({ page }) => {
    // s1 is wide (16:9), s2 tall (9:16): a box that took the next panel's size would shrink mid-fade.
    const manifest = stageManifest() as { assets: { catalog: { id: string; variants?: { w: number; h: number }[] }[] } };
    const tall = manifest.assets.catalog.find((asset) => asset.id === 'img-s2')!;
    tall.variants = tall.variants!.map((variant) => ({ ...variant, w: 720, h: 1280 }));
    await stubManifest(page, manifest);
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);
    const shown = (await page.locator('pw-stage .t-frame .panel-container').boundingBox())!;

    // Every frame of the fade: the outgoing panel's box on screen.
    const watching = page.evaluate(
      () =>
        new Promise<{ x: number; y: number; width: number; height: number }[]>((done) => {
          const frames: { x: number; y: number; width: number; height: number }[] = [];
          const since = performance.now();
          const look = () => {
            const leaving = document.querySelector('pw-stage .t-frame-leave .panel-container');
            if (leaving) {
              const r = leaving.getBoundingClientRect();
              frames.push({ x: r.x, y: r.y, width: r.width, height: r.height });
            }
            if ((frames.length > 0 && !leaving) || performance.now() - since > 5000) done(frames);
            else requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        })
    );
    await page.keyboard.press('ArrowRight');
    const frames = await watching;
    await expectStagePanel(page, 's2');

    expect(frames.length).toBeGreaterThan(5);
    for (const frame of frames) {
      expect(Math.abs(frame.width - shown.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(frame.height - shown.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(frame.x - shown.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(frame.y - shown.y)).toBeLessThanOrEqual(1);
    }
    const next = (await page.locator('pw-stage .t-frame .panel-container').boundingBox())!;
    expect(next.width).toBeLessThan(shown.width / 2);
  });

  test('page then panels: each page whole, then its panels', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page, 'steps=page-then-panels');
    await expectStagePage(page, 's1');
    await settled(page);

    const order: [kind: 'page' | 'panel', panelId: string][] = [
      ['panel', 's1'],
      ['panel', 's2'],
      ['page', 's3'],
      ['panel', 's3'],
      ['panel', 's4'],
      ['page', 's5'],
      ['panel', 's5'],
    ];
    for (const [kind, id] of order) {
      await stageKey(page, 'ArrowRight');
      if (kind === 'page') await expectStagePage(page, id);
      else await expectStagePanel(page, id);
    }
    await stageKey(page, 'ArrowRight');
    await expect(page.locator('pw-stage .pw-stage-end')).toBeVisible();
  });

  test('a decision: the stage chooser waits for the presenter, a digit chooses', async ({ page }) => {
    await stubManifest(page, stageManifest({ choice: true }));
    await openStage(page);
    await settled(page);
    await stageKey(page, 'ArrowRight');
    await stageKey(page, 'ArrowRight');
    await expectStagePanel(page, 's3');

    await stageKey(page, 'ArrowRight');
    const chooser = page.getByRole('dialog', { name: 'Choose your path' });
    await expect(chooser).toBeVisible();
    await expect(chooser.locator('.branch-chooser-option')).toHaveCount(2);
    await expect(page.locator('pw-stage .pw-stage-live')).toContainText('Choose: 1 '); // for a presenter who listens

    // Next does not pick an option for the audience.
    await stageKey(page, 'ArrowRight');
    await expect(chooser).toBeVisible();
    await expectStagePanel(page, 's3');

    await stageKey(page, '2');
    await expect(chooser).toHaveCount(0);
    await expectStagePanel(page, 's5');
  });

  test('digits and Enter jump to a page; Escape asks once, then leaves the stage for the reader', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);

    await page.keyboard.press('2');
    await expect(page.locator('pw-stage .pw-stage-digits')).toContainText('2');
    await stageKey(page, 'Enter');
    await expectStagePanel(page, 's3');

    await page.keyboard.press('Escape');
    await expect(page.locator('pw-stage .pw-stage-hint')).toContainText('Press Esc again');
    await expect(page.locator('pw-stage')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('pw-stage')).toHaveCount(0);
    await expect(page.locator('pw-player-shell .player-content')).toBeVisible();
    // The reader opens where the reading was; the address keeps the position, not the stage.
    await expect(page.locator('pw-player-shell .t-frame [data-layer-id="ly-s3-bg"]')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('stage')).toBeNull();
    expect(new URL(page.url()).searchParams.get('panel')).toBe('s3');
  });

  test('music keeps looping past its authored length while the reading is in its range, then fades out', async ({ page }) => {
    const sound = await watchSound(page);
    await stubManifest(page, stageManifest({ sound: true }));
    await openStage(page);
    await expectStagePanel(page, 's1');
    const theme = async () => (await sound()).filter((s) => s.name === 'theme.wav').map(({ playing, loop }) => ({ playing, loop }));
    await expect.poll(theme).toEqual([{ playing: true, loop: true }]);
    // Preloaded on the start screen: the reading plays the held copy, the network is not asked again.
    expect((await sound()).find((s) => s.name === 'theme.wav')?.held).toBe(true);

    // The reader stops the track 1.5 s into s1 (and the file itself is shorter); the artist may read s1 for minutes.
    await page.waitForTimeout(3500);
    expect(await theme()).toEqual([{ playing: true, loop: true }]);

    // s2 lies outside the track's range: it fades out over the live leave fade (1.2 s) and is not started again.
    await settled(page);
    await stageKey(page, 'ArrowRight');
    await expectStagePanel(page, 's2');
    await expect.poll(theme, { timeout: 5000 }).toEqual([{ playing: false, loop: true }]);
  });
});

/**
 * The CMS rehearsal window: the CMS opens its player page (the demo app,
 * `?embed=1`) as a top-level window and puts the draft on stage over the
 * embed bridge; the page answers its opener.
 */
test('a host opens the player in its own window and puts the work on stage over the bridge', async ({ page }) => {
  await stubExternalImages(page);
  await page.goto('/assets/sample-manifest.json');
  const opened = page.waitForEvent('popup');
  await page.evaluate(() => {
    const host = window as unknown as { rehearsal: Window | null; heard: { type: string; name?: string; capabilities?: string[] }[] };
    host.heard = [];
    window.addEventListener('message', (event) => {
      if (event.source === host.rehearsal && event.origin === window.location.origin) host.heard.push(event.data);
    });
    host.rehearsal = window.open('/?embed=1', 'pw-rehearsal', 'popup');
  });
  const stage = await opened;
  await stubExternalImages(stage);
  type Heard = { type: string; name?: string; capabilities?: string[] }[];
  const heard = (): Promise<Heard> => page.evaluate(() => (window as unknown as { heard: Heard }).heard);
  await expect.poll(async () => (await heard()).find((m) => m.type === 'pw:hello')?.capabilities).toContain('stage');

  await page.evaluate((manifest) => {
    const host = window as unknown as { rehearsal: Window };
    host.rehearsal.postMessage({ type: 'config', data: { manifest, locale: 'en-US', stage: true } }, window.location.origin);
  }, stageManifest());
  await expect(stage.locator('pw-stage .player-shell.pw-on-stage')).toBeVisible({ timeout: 30_000 });
  await startStage(stage);
  await expectStagePanel(stage, 's1');
  await settled(stage);
  await stageKey(stage, 'PageDown');
  await expectStagePanel(stage, 's2');
  const events = async (): Promise<(string | undefined)[]> => (await heard()).filter((m) => m.type === 'pw:event').map((m) => m.name);
  await expect.poll(events).toEqual(expect.arrayContaining(['stageStart', 'stageStep', 'locationChange']));

  // Escape twice: back to the reader where the stage stood, and the host hears it.
  await stage.keyboard.press('Escape');
  await stage.keyboard.press('Escape');
  await expect(stage.locator('pw-stage')).toHaveCount(0);
  await expect(stage.locator('pw-player-shell .t-frame [data-layer-id="ly-s2-bg"]')).toBeVisible();
  await expect.poll(events).toContain('stageExit');

  // And on stage again from the host, where the reader is.
  await page.evaluate(() => {
    const host = window as unknown as { rehearsal: Window };
    host.rehearsal.postMessage({ type: 'setOptions', data: { stage: { startScreen: false } } }, window.location.origin);
  });
  await expectStagePanel(stage, 's2');
});
