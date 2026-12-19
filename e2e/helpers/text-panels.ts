import { expect, type Locator, type Page } from '@playwright/test';
import { openPlayer, stubExternalImages } from './player';

/**
 * Text panels (format 1.22) on the demo's "Text Panels" work
 * (projects/demo/src/assets/text-panels-manifest.json): a dedication in a
 * chapter that is not numbered (ch-before), chapter 1 "Departure" with a
 * heading, a picture, a quote and an intertitle (fade entrance, strip height
 * 0.6), chapter 2 "Snow" with a heading whose number sits behind the title
 * and "The End" over its last picture (a text block with a box, P3).
 *
 * A text panel has no aspect of its own: each view gives it a box (panel
 * view the screen, page view the frame, the scroll view the strip width ×
 * stripHeight) and the text block is laid out for exactly that box, so its
 * SVG viewBox has the box's aspect.
 */
export const TEXT_PANELS = '?manifest=assets/text-panels-manifest.json';

export const panelViewBlock = (page: Page): Locator => page.locator('.t-frame pw-display-text-layer');
export const pageFrame = (page: Page, panelId: string): Locator =>
  page.locator(`.pt-frame .panel-container[data-panel-id="${panelId}"]`);
export const pageBlock = (page: Page, panelId: string): Locator => pageFrame(page, panelId).locator('pw-display-text-layer');
export const scrollItem = (page: Page, key: string): Locator => page.locator(`pw-scroll-view .pw-scroll-item[data-key="${key}"]`);
export const copyOf = (block: Locator): Locator => block.locator('.pw-display-copy');
export const headingOf = (block: Locator): Locator => copyOf(block).locator('[role="heading"]');

/** The words the block drew (its SVG text), joined. */
export async function drawnWords(block: Locator): Promise<string> {
  return (await block.locator('svg text').allTextContents()).join(' ');
}

/** The aspect (width / height) the engine laid the block out for, once it has drawn it. */
export async function layoutAspect(block: Locator): Promise<number> {
  await expect(block.locator('svg .pw-display-paint')).toBeAttached({ timeout: 15_000 });
  const [, , w, h] = ((await block.locator('svg').getAttribute('viewBox')) ?? '').split(' ').map(Number);
  expect(w).toBeGreaterThan(0);
  expect(h).toBeGreaterThan(0);
  return w / h;
}

/** The on-screen aspect of an element. */
export async function screenAspect(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!.width / box!.height;
}

/**
 * The block is laid out for the aspect of `box` (an element, or a number).
 * Polled: a panel-view box is measured one frame after the panel renders,
 * and the block follows its host through a ResizeObserver.
 */
export async function expectLaidOutFor(block: Locator, box: Locator | number, what: string): Promise<void> {
  await layoutAspect(block);
  const target = async () => (typeof box === 'number' ? box : screenAspect(box));
  await expect
    .poll(async () => Math.abs((await layoutAspect(block)) / (await target()) - 1), { message: `${what}: laid out for its box` })
    .toBeLessThan(0.03);
}

/**
 * Panel view: the dedication fills the screen and leaves the kicker
 * "Chapter {chapter.number}" out (its chapter is not numbered); chapter 1's
 * heading takes its number and title from the placeholders, and a language
 * switch sets it again.
 */
export async function expectPanelView(page: Page): Promise<void> {
  await openPlayer(page, TEXT_PANELS);
  const dedication = panelViewBlock(page);
  await expectLaidOutFor(dedication, dedication, 'dedication host');
  await expectLaidOutFor(dedication, page.locator('.t-frame').first(), 'dedication in the panel view frame');
  await expect(copyOf(dedication)).toHaveText('For everyone who ever missed the last train.');

  await openPlayer(page, `${TEXT_PANELS}&panel=p1-head`);
  const heading = panelViewBlock(page);
  await layoutAspect(heading);
  await expect(headingOf(heading)).toHaveText('Chapter 1: Departure');
  expect(await drawnWords(heading)).toContain('Departure');

  // The toolbar hides itself after a while: bring it back (T) before choosing the language.
  if (!(await page.locator('.toolbar-container.visible').count())) await page.keyboard.press('t');
  await expect(page.locator('.toolbar-container')).toHaveClass(/visible/);
  await page.getByRole('button', { name: 'Select language', exact: true }).click();
  await page.locator('.language-item', { hasText: 'de-DE' }).click();
  await expect(headingOf(panelViewBlock(page))).toHaveText('Kapitel 1: Abfahrt');
  await expect.poll(() => drawnWords(panelViewBlock(page))).toContain('Abfahrt');
  expect(await drawnWords(panelViewBlock(page))).not.toContain('Departure');
}

/** Panel view: the intertitle's quiet entrance ends with its words shown. */
export async function expectEntrance(page: Page): Promise<void> {
  await openPlayer(page, `${TEXT_PANELS}&panel=p1-meanwhile`);
  const block = panelViewBlock(page);
  await layoutAspect(block);
  await expect(block).not.toHaveClass(/pw-display-text-waiting/);
  await expect(copyOf(block)).toHaveText('Meanwhile, three stops later …');
  await expect(block.locator('svg .pw-display-line').first()).toBeVisible();
}

/** Page view: every text panel on the page is laid out for its own frame. */
export async function expectPageView(page: Page, pageId: string, panelIds: string[]): Promise<void> {
  await openPlayer(page, `${TEXT_PANELS}&page=${pageId}`, { view: 'default' });
  for (const panelId of panelIds) {
    await expectLaidOutFor(pageBlock(page, panelId), pageFrame(page, panelId), `${panelId} in its frame`);
  }
  await expect(headingOf(pageBlock(page, 'p1-head'))).toHaveText('Chapter 1: Departure');
}

/**
 * Vertical scroll view: a text panel is as tall as the strip width ×
 * stripHeight (1 by default, 0.6 for the intertitle), and a chapter that
 * opens with its heading gets no divider of the scroll view's own.
 */
export async function expectScrollView(page: Page): Promise<void> {
  await stubExternalImages(page);
  await page.goto(`/${TEXT_PANELS}&view=scroll&scrollView=on`);
  const heading = scrollItem(page, 'p1-head#1').locator('pw-display-text-layer');
  await expect(heading).toBeVisible({ timeout: 30_000 });
  await expectLaidOutFor(heading, 1, 'heading strip');
  await expect(headingOf(heading)).toHaveText('Chapter 1: Departure');

  const scroller = page.locator('pw-scroll-view .pw-scroll-scroller');
  for (let i = 0; i < 12 && !(await scrollItem(page, 'p2-head#1').count()); i++) {
    await scroller.evaluate((el) => el.scrollBy(0, el.clientHeight * 0.8));
    await page.waitForTimeout(250);
  }
  const intertitle = scrollItem(page, 'p1-meanwhile#1').locator('pw-display-text-layer');
  await intertitle.scrollIntoViewIfNeeded();
  await expectLaidOutFor(intertitle, 1 / 0.6, 'intertitle strip');
  await expect(scrollItem(page, 'p2-head#1')).toHaveCount(1);
  await expect(scrollItem(page, 'chapter:ch-departure#1')).toHaveCount(0);
  await expect(scrollItem(page, 'chapter:ch-snow#1')).toHaveCount(0);
}

/** "The End" over the last picture: its box in the reference space of the 3:2 picture (1536 × 1024). */
const THE_END = { x: 500, y: 680, width: 520, height: 230 };
const PICTURE = { width: 1536, height: 1024 };

/** The box the block was drawn in and the picture under it, both on screen: the box keeps its place on the picture. */
async function expectPlacedOn(block: Locator, picture: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  await layoutAspect(block);
  expect(await block.locator('svg').getAttribute('viewBox')).toBe(`0 0 ${THE_END.width} ${THE_END.height}`);
  const misplaced = async () => {
    const [box, art] = [(await block.boundingBox())!, (await picture.boundingBox())!];
    const scale = art.height / PICTURE.height;
    return Math.max(
      Math.abs(box.x - art.x - THE_END.x * (art.width / PICTURE.width)), Math.abs(box.y - art.y - THE_END.y * scale),
      Math.abs(box.width - THE_END.width * (art.width / PICTURE.width)), Math.abs(box.height - THE_END.height * scale),
    );
  };
  await expect.poll(misplaced, { message: 'the block keeps its place on the picture' }).toBeLessThan(2);
  return (await block.boundingBox())!;
}

/**
 * A text block with a box on artwork (P3): set once for its box in the
 * reference space, without a ground, scaling with the picture. `crop`: on a
 * phone the panel is enlarged to its focus rect (minimalFocusRect) — the
 * picture is wider than the screen and the words inside the crop stay whole.
 */
export async function expectOnArtwork(page: Page, crop: boolean): Promise<void> {
  await openPlayer(page, `${TEXT_PANELS}&panel=p2-snow`);
  const block = panelViewBlock(page);
  const picture = page.locator('.t-frame [data-layer-id="ly-p2-snow-bg"]');
  const box = await expectPlacedOn(block, picture);
  await expect(headingOf(block)).toHaveText('The End');
  await expect(block.locator('svg .pw-display-ground')).toHaveCount(0);

  const screen = page.viewportSize()!;
  const art = (await picture.boundingBox())!;
  if (crop) expect(art.width).toBeGreaterThan(screen.width * 1.5);
  else expect(art.width).toBeLessThanOrEqual(screen.width + 1);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(screen.height);
}
