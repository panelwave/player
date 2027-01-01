import { expect, test, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { stubExternalImages, stubManifest, toolbarContainer } from './helpers/player';
import { panelId, panelNumber, scrollManifest } from './fixtures/scroll-manifest';
import { scrollStoryManifest, unlinkedManifest } from './fixtures/scroll-story-manifest';

/**
 * Vertical scroll view on a phone (panelwave-cms/docs/improvements/scroll-view.md,
 * Block F). The demo opens it with `?view=scroll&scrollView=on` on a 200-panel
 * work: the strip mounts a bounded window of panels, loads pictures only a
 * few screens ahead, follows the reader with its current panel, and keeps
 * the place when the reader switches to page view and back.
 */

const scroller = (page: Page) => page.locator('pw-scroll-view .pw-scroll-scroller');
const items = (page: Page) => page.locator('pw-scroll-view .pw-scroll-item');
const current = (page: Page) => page.locator('pw-scroll-view .pw-scroll-item.pw-scroll-current');

/** Panel numbers whose picture the page has requested so far. */
function trackPictures(page: Page): Set<number> {
  const seen = new Set<number>();
  page.on('request', (request) => {
    const match = /picsum\.photos\/seed\/(p\d{3})\//.exec(request.url());
    if (match) seen.add(panelNumber(match[1]));
  });
  return seen;
}

async function openScroll(page: Page): Promise<Set<number>> {
  await stubExternalImages(page);
  await stubManifest(page, scrollManifest());
  const pictures = trackPictures(page);
  await page.goto('/?view=scroll&scrollView=on');
  await expect(items(page).first()).toBeVisible({ timeout: 30_000 });
  await expect(current(page)).toHaveAttribute('data-key', 'p001#1');
  return pictures;
}

/** Scroll the strip by `dy` px in steps, letting it extend, mount and settle in between. */
async function scrollBy(page: Page, dy: number, step = 600): Promise<void> {
  const steps = Math.max(1, Math.ceil(Math.abs(dy) / step));
  for (let i = 0; i < steps; i++) {
    await scroller(page).evaluate((el, by) => el.scrollBy(0, by), dy / steps);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(500);
}

/** The panel number of the current strip item. */
async function currentPanel(page: Page): Promise<number> {
  const key = await current(page).getAttribute('data-key');
  expect(key).toMatch(/^p\d{3}#1$/);
  return panelNumber(key!);
}

/** Show the toolbar (it hides while the reader scrolls down) and choose `view` from the view menu. */
async function chooseView(page: Page, view: 'page' | 'scroll'): Promise<void> {
  const toolbar = toolbarContainer(page);
  if (!/\bvisible\b/.test((await toolbar.getAttribute('class')) ?? '')) {
    const target = page.locator(view === 'page' ? 'pw-scroll-view' : '.viewport-container').first();
    await target.tap({ position: { x: 200, y: 300 } });
  }
  await expect(toolbar).toHaveClass(/visible/);
  await page.getByRole('button', { name: 'Choose a view' }).click();
  await page.locator(`.view-menu-item[data-view="${view}"]`).click();
}

test.describe('vertical scroll view on a phone', () => {
  test('mounts a bounded window and loads pictures only a few screens ahead', async ({ page }) => {
    const pictures = await openScroll(page);
    await page.waitForTimeout(1000);

    // 200 panels, but only a window of them is in the DOM (cap: 14 panels plus cards).
    expect(await items(page).count()).toBeLessThanOrEqual(20);
    // Pictures load ahead of the reader, not for the whole work.
    expect(pictures.has(1)).toBe(true);
    expect(pictures.size).toBeGreaterThan(5);
    expect(pictures.size).toBeLessThan(80);
    expect(pictures.has(200)).toBe(false);
    const ahead = Math.max(...pictures);

    // Reading on: the window moves along, still bounded, and later pictures follow.
    await scrollBy(page, 12_000);
    expect(await items(page).count()).toBeLessThanOrEqual(20);
    await expect(page.locator('pw-scroll-view [data-key="p001#1"]')).toHaveCount(0);
    expect(Math.max(...pictures)).toBeGreaterThan(ahead);
    expect(pictures.has(200)).toBe(false);
  });

  test('the current panel and the progress line follow the reader', async ({ page }) => {
    await openScroll(page);
    const fill = page.locator('.pw-scroll-progress-fill');
    const progress = async () => fill.evaluate((el) => (el as HTMLElement).style.transform);
    const before = await progress();

    await scrollBy(page, 3000);
    const here = await currentPanel(page);
    expect(here).toBeGreaterThan(5);
    expect(await progress()).not.toBe(before);

    await scrollBy(page, -1500);
    const back = await currentPanel(page);
    expect(back).toBeLessThan(here);
    expect(back).toBeGreaterThan(1);
  });

  test('switching to page view and back keeps the place', async ({ page }) => {
    await openScroll(page);
    await scrollBy(page, 4000);
    // A small step up shows the toolbar again (it hides while reading down).
    await scrollBy(page, -120);
    const here = await currentPanel(page);
    const id = `p${String(here).padStart(3, '0')}`;

    await chooseView(page, 'page');
    await expect(page.locator('pw-scroll-view')).toHaveCount(0);
    await expect(page.locator(`.pt-frame .panel-container[data-panel-id="${id}"]`)).toBeVisible();

    // Back in scroll view the strip starts at the page's first panel in reading order.
    await chooseView(page, 'scroll');
    const first = Math.floor((here - 1) / 4) * 4 + 1;
    await expect(current(page)).toHaveAttribute('data-key', `p${String(first).padStart(3, '0')}#1`);
  });
});

test.describe("a creator's first work: pages, but no paths", () => {
  test('the strip follows the pages and lies on their colour', async ({ page }) => {
    await stubExternalImages(page);
    await stubManifest(page, unlinkedManifest());
    await page.goto('/?view=scroll&scrollView=on');
    await expect(current(page)).toHaveAttribute('data-key', 's1#1', { timeout: 30_000 });
    await expect(page.locator('.player-shell')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('.pw-scroll-chapter-title')).toHaveCSS('color', 'rgb(17, 24, 39)');

    const order = ['chapter:c1#1', ...['s1', 's2', 's3', 'L1', 'L2', 'R1', 'R2', 'x1'].map((id) => `${id}#1`), 'end'];
    await expect.poll(() => items(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-key')))).toEqual(order);
  });
});

test.describe('scroll view cards (Block G)', () => {
  const card = (page: Page, kind: string) => page.locator(`pw-scroll-view .pw-scroll-item[data-kind="${kind}"]`);
  const keys = (page: Page) =>
    page.locator('pw-scroll-view .pw-scroll-item').evaluateAll((els) => els.map((el) => el.getAttribute('data-key')));

  async function openStory(page: Page): Promise<void> {
    await stubExternalImages(page);
    await stubManifest(page, scrollStoryManifest());
    await page.goto('/?view=scroll&scrollView=on');
    await expect(items(page).first()).toBeVisible({ timeout: 30_000 });
  }

  test('a choice card branches the strip, and Change choice takes the branch back', async ({ page }) => {
    await openStory(page);
    const choice = card(page, 'decision');
    await choice.scrollIntoViewIfNeeded();
    await expect(choice.getByRole('heading', { name: 'Choose your path' })).toBeVisible();
    const left = choice.getByRole('button', { name: /Go left/ });
    const right = choice.getByRole('button', { name: /Go right/ });
    await expect(left).toHaveAttribute('aria-pressed', 'false');
    // Nothing below the card until the reader decides.
    expect((await keys(page)).filter((key) => /^[LRx]/.test(key ?? ''))).toEqual([]);

    await left.click();
    await expect(left).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('pw-scroll-view .pw-scroll-item[data-key="L1#1"]')).toHaveCount(1);
    expect(await keys(page)).not.toContain('R1#1');

    await choice.getByRole('button', { name: 'Change choice' }).click();
    await expect(page.locator('pw-scroll-view .pw-scroll-item[data-key="L1#1"]')).toHaveCount(0);
    await expect(left).toHaveAttribute('aria-pressed', 'false');

    await right.click();
    await expect(page.locator('pw-scroll-view .pw-scroll-item[data-key="R1#1"]')).toHaveCount(1);
    expect(await keys(page)).not.toContain('L1#1');
  });

  test('a sold panel ends the strip in an inline paywall card', async ({ page }) => {
    await openStory(page);
    await card(page, 'decision').getByRole('button', { name: /Go left/ }).click();
    const lock = card(page, 'lock');
    await expect(lock).toHaveCount(1);
    await lock.scrollIntoViewIfNeeded();
    const paywall = lock.locator('pw-paywall-overlay .paywall-modal');
    await expect(paywall).toBeVisible();
    await expect(paywall).toHaveAttribute('role', 'region');
    await expect(paywall.locator('.close-btn')).toHaveCount(0);
    await expect(paywall.locator('.purchase-option .option-name')).toHaveText('Full book');
    // Nothing is planned past the lock.
    const all = await keys(page);
    expect(all[all.length - 1]).toBe('lock:x1#1');
    // Escape does not take the card away.
    await page.keyboard.press('Escape');
    await expect(paywall).toBeVisible();
  });
});

test.describe('scroll view sound (Block H)', () => {
  const SOUND = readFileSync(resolve(__dirname, '../projects/demo/src/assets/sfx/door-slam.wav'));

  /** 40 panels, each with a one-shot sound `<panel>.wav`; timeline music `theme.wav` covers p001 for 1.5 s. */
  function soundManifest() {
    const manifest = scrollManifest(40) as ReturnType<typeof scrollManifest> & Record<string, unknown>;
    const chapter = manifest.chapters[0] as Record<string, unknown> & { panels: Record<string, Record<string, unknown>> };
    const catalog = manifest.assets.catalog as unknown[];
    for (const id of Object.keys(chapter.panels)) {
      catalog.push({ id: `aud-${id}`, category: 'audio', role: 'sfx', variants: [{ src: `/e2e-sfx/${id}.wav`, mime: 'audio/wav' }] });
      chapter.panels[id].audio = [{ assetId: `aud-${id}`, role: 'sfx' }];
    }
    catalog.push({ id: 'aud-theme', category: 'audio', role: 'music', variants: [{ src: '/e2e-sfx/theme.wav', mime: 'audio/wav' }] });
    chapter.sequenceAudioTracks = [{ id: 'theme', friendlyId: 'theme', assetId: 'aud-theme', role: 'music', startTime: 0, duration: 1500 }];
    return manifest;
  }

  /** Serve the sounds and note every audio element the page starts (name kept from the start: the engine clears a stopped element's source). */
  async function watchSound(page: Page): Promise<() => Promise<{ name: string; playing: boolean; loop: boolean }[]>> {
    await page.route('**/e2e-sfx/**', (route) => route.fulfill({ status: 200, contentType: 'audio/wav', body: SOUND }));
    await page.addInitScript(() => {
      const started: { name: string; el: HTMLMediaElement }[] = [];
      (window as unknown as { __pwStarted: typeof started }).__pwStarted = started;
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (!started.some((s) => s.el === this)) started.push({ name: (this.currentSrc || this.src).split('/').pop() ?? '', el: this });
        return play.call(this);
      };
    });
    return () =>
      page.evaluate(() =>
        (window as unknown as { __pwStarted: { name: string; el: HTMLMediaElement }[] }).__pwStarted.map((s) => ({
          name: s.name,
          playing: !s.el.paused,
          loop: s.el.loop,
        }))
      );
  }

  async function openWithSound(page: Page) {
    await stubExternalImages(page);
    const sound = await watchSound(page);
    await stubManifest(page, soundManifest());
    await page.goto('/?view=scroll&scrollView=on');
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1', { timeout: 30_000 });
    // The reader's first touch lets the page play sound (autoplay policy).
    await page.locator('pw-scroll-view').tap({ position: { x: 200, y: 300 } });
    return sound;
  }

  const panelSounds = async (sound: () => Promise<{ name: string }[]>) =>
    (await sound()).map((s) => s.name).filter((name) => /^p\d{3}\.wav$/.test(name));

  test('a fling past ten panels plays no sound; the panel it settles on does', async ({ page }) => {
    const sound = await openWithSound(page);
    await expect.poll(() => panelSounds(sound)).toEqual(['p001.wav']);

    // A fling: big steps one frame apart.
    for (let i = 0; i < 6; i++) {
      await scroller(page).evaluate((el) => el.scrollBy(0, 500));
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(1200);
    const landed = await currentPanel(page);
    expect(landed).toBeGreaterThan(11);
    // Only the panel the reader settled on spoke up; none of the ten and more on the way.
    await expect.poll(() => panelSounds(sound)).toEqual(['p001.wav', `${panelId(landed)}.wav`]);
  });

  test('timeline music keeps looping through a long stay on one panel', async ({ page }) => {
    const sound = await openWithSound(page);
    const theme = async () => (await sound()).filter((s) => s.name === 'theme.wav').map(({ playing, loop }) => ({ playing, loop }));
    await expect.poll(theme).toEqual([{ playing: true, loop: true }]);
    // The track is authored 1.5 s long and the file is shorter still; the reader stays on p001.
    await page.waitForTimeout(4000);
    expect(await theme()).toEqual([{ playing: true, loop: true }]);
  });
});

test.describe('first-visit sheet (Block I)', () => {
  type StartView = 'ask' | 'page' | 'scroll';
  /** 24 panels; the phone preset offers scroll view (no `scrollView=on` needed) with this start view. */
  const askManifest = (startView: StartView = 'ask') => ({
    ...scrollManifest(24),
    settings: { outputPresets: { 'mobile-portrait': { scrollView: true, startView } } },
  });
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'How do you want to read?' });
  const pageView = (page: Page) => page.locator('pw-viewport');

  async function open(page: Page, url = '/', startView: StartView = 'ask'): Promise<void> {
    await stubExternalImages(page);
    await stubManifest(page, askManifest(startView));
    await page.goto(url);
    await expect(page.locator('.player-content')).toBeVisible({ timeout: 30_000 });
  }

  /** Nothing asks: wait a moment for a late sheet, then check. */
  async function expectNoSheet(page: Page): Promise<void> {
    await page.waitForTimeout(500);
    await expect(page.locator('pw-view-prompt')).toHaveCount(0);
  }

  test('asks on the first visit; Vertical scroll opens the strip and is remembered', async ({ page }) => {
    await open(page);
    await expect(sheet(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Page by page' })).toBeFocused();
    await expect(sheet(page)).toContainText('You can switch any time in the menu.');
    await page.getByRole('button', { name: 'Vertical scroll' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pw-preferences') ?? '{}').readingView)).toBe('scroll');

    // The next visit opens the strip without asking.
    await page.goto('/');
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1', { timeout: 30_000 });
    await expectNoSheet(page);
  });

  test('Page by page keeps page view and is remembered', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Page by page' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(items(page)).toHaveCount(0);
    await expect(pageView(page)).toBeVisible();
    await page.goto('/');
    await expect(page.locator('.player-content')).toBeVisible({ timeout: 30_000 });
    await expectNoSheet(page);
    await expect(items(page)).toHaveCount(0);
  });

  test('dismissed sheets ask again on the next visit, at most twice', async ({ page }) => {
    await open(page);
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(items(page)).toHaveCount(0);

    // Second visit: a tap outside the sheet dismisses it.
    await page.goto('/');
    await expect(sheet(page)).toBeVisible({ timeout: 30_000 });
    await page.locator('.pw-vp-backdrop').click({ position: { x: 200, y: 80 } });
    await expect(sheet(page)).toHaveCount(0);

    // Third visit: no more asking.
    await page.goto('/');
    await expect(page.locator('.player-content')).toBeVisible({ timeout: 30_000 });
    await expectNoSheet(page);
  });

  test('a swipe down dismisses the sheet', async ({ page }) => {
    await open(page);
    // The sheet slides in (0.25 s); measure it once it has settled, or the swipe starts below it.
    await expect(sheet(page)).toBeVisible();
    await page.locator('.pw-vp-sheet').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const box = (await page.locator('.pw-vp-sheet').boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + 20;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let dy = 20; dy <= 160; dy += 20) await page.mouse.move(x, y + dy);
    await page.mouse.up();
    await expect(sheet(page)).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('pw-view-prompt'))).toBe('{"dismissals":1}');
  });

  test('a ?view= link wins over the sheet', async ({ page }) => {
    await open(page, '/?view=page');
    await expectNoSheet(page);
    await page.goto('/?view=scroll');
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1', { timeout: 30_000 });
    await expectNoSheet(page);
  });

  test("the creator's start view opens without asking", async ({ page }) => {
    await open(page, '/', 'scroll');
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1');
    await expectNoSheet(page);
  });

  test('an embed never shows the sheet', async ({ page }) => {
    await stubExternalImages(page);
    await page.goto('/assets/sample-manifest.json');
    await page.evaluate(() => {
      document.body.innerHTML = '';
      const frame = document.createElement('iframe');
      frame.src = '/';
      frame.style.cssText = 'width:400px;height:800px;border:0';
      document.body.appendChild(frame);
    });
    const embedded = page.frameLocator('iframe');
    // The framed demo waits for the host's config.
    await expect.poll(() => page.frames().length).toBe(2);
    await page.frames()[1].waitForLoadState();
    await page.waitForTimeout(1000);
    await page.evaluate((manifest) => {
      const frame = document.querySelector('iframe') as HTMLIFrameElement;
      frame.contentWindow!.postMessage({ type: 'config', data: { manifest, locale: 'en-US' } }, window.location.origin);
    }, askManifest());
    await expect(embedded.locator('.player-content')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500);
    await expect(embedded.locator('pw-view-prompt')).toHaveCount(0);
  });
});

test.describe('scroll view accessibility (Block J)', () => {
  /** Serious and critical axe violations inside `scope` fail; the full list is attached. */
  async function scan(page: Page, testInfo: TestInfo, name: string, scope: string): Promise<void> {
    const results = await new AxeBuilder({ page }).include(scope).analyze();
    await testInfo.attach(`axe-${name}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
    const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(blocking, blocking.map((v) => `${v.id} (${v.impact}): ${v.help}`).join('\n')).toEqual([]);
  }

  for (const pageColor of [undefined, '#ffffff']) {
    test(`the strip with a chapter divider, panels and a choice card has no serious violations (page colour ${pageColor ?? 'not set'})`, async ({ page }, testInfo) => {
      await stubExternalImages(page);
      await stubManifest(page, scrollStoryManifest(pageColor));
      await page.goto('/?view=scroll&scrollView=on');
      await expect(items(page).first()).toBeVisible({ timeout: 30_000 });
      const feed = scroller(page);
      await expect(feed).toHaveAttribute('role', 'feed');
      await expect(feed).toHaveAttribute('aria-busy', 'false');
      await page.locator('pw-scroll-view .pw-scroll-item[data-kind="decision"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await scan(page, testInfo, 'scroll-strip', 'pw-scroll-view');
    });
  }

  test('the first-visit sheet has no serious violations', async ({ page }, testInfo) => {
    await stubExternalImages(page);
    await stubManifest(page, { ...scrollManifest(12), settings: { outputPresets: { 'mobile-portrait': { scrollView: true } } } });
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'How do you want to read?' })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(400);
    await scan(page, testInfo, 'view-prompt', 'pw-view-prompt');
  });

  test('J and K move the focus from panel to panel', async ({ page }) => {
    await openScroll(page);
    // Let the strip finish opening (start position, first fill) before the first key.
    await page.waitForTimeout(800);
    await page.keyboard.press('j');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['key'])).toBe('p002#1');
    await expect(page.locator('pw-scroll-view .pw-scroll-item[data-key="p002#1"]')).toHaveAttribute('role', 'article');
    await page.keyboard.press('j');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['key'])).toBe('p003#1');
    await page.keyboard.press('k');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['key'])).toBe('p002#1');
  });
});

test.describe('lazy chunk (Block J, T7)', () => {
  test('a phone fetches the strip once scroll view is offered, before the reader picks it', async ({ page }) => {
    const found: string[] = [];
    page.on('response', async (response) => {
      if (!/\.js(\?|$)/.test(response.url())) return;
      const body = await response.text().catch(() => '');
      if (body.includes('pw-scroll-scroller')) found.push('strip');
      if (body.includes('pw-vp-backdrop')) found.push('sheet');
    });
    await stubExternalImages(page);
    await stubManifest(page, { ...scrollManifest(12), settings: { outputPresets: { 'mobile-portrait': { scrollView: true } } } });
    await page.goto('/');
    await expect(page.getByRole('dialog', { name: 'How do you want to read?' })).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => found).toContain('sheet');
    // Prefetched while the sheet asks: Vertical scroll opens without a further download.
    await expect.poll(() => found).toContain('strip');
    await page.getByRole('button', { name: 'Vertical scroll' }).click();
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1');
  });
});
