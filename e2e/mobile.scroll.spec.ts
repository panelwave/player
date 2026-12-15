import { expect, test, type Page } from '@playwright/test';
import { stubExternalImages, stubManifest, toolbarContainer } from './helpers/player';
import { panelNumber, scrollManifest } from './fixtures/scroll-manifest';
import { scrollStoryManifest } from './fixtures/scroll-story-manifest';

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
