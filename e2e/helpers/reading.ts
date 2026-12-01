import { expect, type Locator, type Page } from '@playwright/test';
import { openPlayer } from './player';

/**
 * Scroll text reading layout (schema 1.16) on the demo's "Reading Layout"
 * work (projects/demo/src/assets/reading-layout-manifest.json, the format
 * sample 20): a chapter-opening text page with an image strip and a
 * reading-layout text in five formats; the player picks the format that
 * fits the screen. The text has one `---` between its second and third
 * paragraph.
 */
export const READING_MANIFEST = '?manifest=assets/reading-layout-manifest.json';

const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};

/** Open the work in page view and return the text widget's card and content. */
export async function openReadingPage(page: Page): Promise<{ card: Locator; content: Locator }> {
  await openPlayer(page, READING_MANIFEST, { view: 'default' });
  const widget = page.locator('.pt-frame .page-canvas [data-pw-widget="scrollText"]');
  await expect(widget).toBeVisible();
  const card = widget.locator('.pw-scroll');
  await expect(card).toHaveClass(/reading/);
  return { card, content: card.locator('.content') };
}

/** Wide screens: two columns, the paragraph after `---` starts the right one. */
export async function expectTwoColumns(page: Page): Promise<void> {
  const { card, content } = await openReadingPage(page);
  await expect(content).toHaveClass(/two-columns/);
  const c = await box(content);
  const after = await box(content.locator('p', { hasText: 'In the morning' }));
  const before = await box(content.locator('p', { hasText: 'Then a carpenter' }));
  expect(after.x).toBeGreaterThan(c.x + c.width / 2 - 2);
  expect(before.x).toBeLessThan(c.x + c.width / 2);
  // ~70 characters per line at most: a column is at most 33 em wide
  const font = await content.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(after.width).toBeLessThanOrEqual(33 * font + 1);
  // The text fits: nothing scrolls
  const scroller = card.locator('.scroller');
  expect(await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
}

/** Phones: one column over the full width of the card. */
export async function expectOneFullColumn(page: Page): Promise<void> {
  const { card, content } = await openReadingPage(page);
  await expect(content).not.toHaveClass(/two-columns/);
  const scroller = await box(card.locator('.scroller'));
  const c = await box(content);
  expect(c.width).toBeGreaterThan(scroller.width * 0.8);
  // Phone reading size: 16 px of the 375 px frame, scaled with the page
  const font = await content.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(font).toBeGreaterThan(12);
}
