import { expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { openPlayer } from './player';

/**
 * Panel footnotes (format 1.17) on the demo's "Footnotes" work
 * (projects/demo/src/assets/footnotes-manifest.json, the format sample 21):
 * chapter 1 on an A4 page and on two phone pages in a different order, a
 * listed source on a caption, a note at a point, a free-text source and a
 * listed source with a remark in a panel corner; chapter 2 restarts at 1.
 *
 * Numbers follow the page format shown (desktop picks the A4 pages, a phone
 * the phone pages) — see the sample's x-expected-footnote-numbers.
 */
export const FOOTNOTES_MANIFEST = '?manifest=assets/footnotes-manifest.json';

/** Expected labels per footnote id on chapter 1's first page. */
export const DESKTOP_LABELS = { 'fn-range': '1', 'fn-gallery': '2', 'fn-watch': '3', corner3: '4+' } as const;
export const PHONE_LABELS = { 'fn-range': '1', 'fn-gallery': '2', corner3: '3+' } as const;

/** The mark that opens `footnoteId` on the current page (balloon, point or corner mark). */
export function mark(page: Page, footnoteId: string): Locator {
  return page.locator(`.pt-frame .pw-fn-mark[data-footnote-ids~="${footnoteId}"]`);
}

export function sheet(page: Page): Locator {
  return page.locator('pw-footnote-sheet [role="dialog"]');
}

/**
 * The player alone on screen: the demo's header hidden (on a phone it covers
 * the top of the page) and the toolbar closed (it covers the bottom).
 */
export async function playerOnly(page: Page): Promise<void> {
  await page.addStyleTag({ content: '.demo-header { display: none !important; }' });
  const toolbar = page.locator('.toolbar-container');
  if (await toolbar.evaluate((el) => el.classList.contains('visible'))) {
    await page.locator('body').press('t');
    await expect(toolbar).not.toHaveClass(/visible/);
  }
}

export async function openFootnotesWork(page: Page, query = FOOTNOTES_MANIFEST): Promise<void> {
  await openPlayer(page, query, { view: 'default' });
  await playerOnly(page);
  await expect(page.locator('.pt-frame .page-canvas')).toBeVisible();
}

/**
 * Serve the work with panel `panelId` withheld the way the server does it for
 * a reader without access (PaywallLockService): content stripped, `x-locked`,
 * and `x-footnote-count` so the numbers after it stay.
 */
export async function serveWithLockedPanel(page: Page, panelId: string): Promise<void> {
  const file = join(process.cwd(), 'projects', 'demo', 'src', 'assets', 'footnotes-manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  const chapter = manifest.chapters[0];
  const panel = chapter.panels[panelId];
  chapter.panels[panelId] = { title: panel.title, 'x-locked': true, 'x-footnote-count': panel.footnotes.length };
  await page.route('**/assets/footnotes-manifest.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(manifest) })
  );
}

/** Open the toolbar (it starts hidden behind the PanelWave icon). */
export async function openToolbar(page: Page): Promise<void> {
  const icon = page.locator('pw-player-shell .floating-icon');
  if (await icon.isVisible()) await icon.click();
  await expect(page.locator('.toolbar-container')).toHaveClass(/visible/);
}

/**
 * Shared flow: marks with the format's numbers, a mark opens the sheet
 * without turning the page, the sheet shows the citation with its place and
 * a safe link, Escape closes it and returns focus to the mark.
 */
export async function expectFootnoteMarksAndSheet(page: Page, labels: { 'fn-range': string; 'fn-gallery': string; corner3: string }): Promise<void> {
  await openFootnotesWork(page);

  // The caption's source sits on the balloon, the note at its point, p1-3's two in its corner.
  const onBalloon = mark(page, 'fn-range');
  await expect(onBalloon).toHaveText(labels['fn-range']);
  await expect(page.locator('.pt-frame pw-speech-bubbles .pw-fn-mark[data-footnote-ids="fn-range"]')).toHaveCount(1);
  await expect(mark(page, 'fn-gallery')).toHaveText(labels['fn-gallery']);
  await expect(page.locator('.pt-frame pw-footnote-marks .pw-fn-mark[data-footnote-ids="fn-gallery"]')).toHaveCount(1);
  const corner = mark(page, 'fn-oil');
  await expect(corner).toHaveText(labels.corner3);
  await expect(corner).toHaveAttribute('data-footnote-ids', 'fn-interview fn-oil');

  // A mark opens the sheet; the page stays.
  const panelOnPage = page.locator('.pt-frame .panel-container[data-panel-id="p1-1"]');
  await mark(page, 'fn-gallery').click();
  await expect(sheet(page)).toBeVisible();
  await expect(panelOnPage).toBeVisible();
  const active = sheet(page).locator('.pw-fn-item.is-active');
  await expect(active).toHaveAttribute('data-footnote-id', 'fn-gallery');
  await expect(active).toContainText('gallery');
  await expect(mark(page, 'fn-gallery')).toHaveAttribute('aria-expanded', 'true');

  // Escape closes it; focus returns to the mark.
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(mark(page, 'fn-gallery')).toBeFocused();

  // The corner mark lists both footnotes of its panel; the listed source shows its place and link.
  await corner.click();
  await expect(sheet(page).locator('.pw-fn-item')).toHaveCount(2);
  const oil = sheet(page).locator('[data-footnote-id="fn-oil"]');
  await expect(oil).toContainText('Lights of the Northern Coast');
  await expect(oil).toContainText('pp. 61–63');
  await expect(oil).toContainText('winter average');
  const link = oil.locator('a.l');
  await expect(link).toHaveAttribute('href', 'https://example.org/lights-of-the-northern-coast/chapter-4');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');

  // Another mark switches the open sheet.
  await onBalloon.click();
  await expect(sheet(page).locator('.pw-fn-item')).toHaveCount(2);
  await expect(sheet(page).locator('.pw-fn-item.is-active')).toHaveAttribute('data-footnote-id', 'fn-range');
  await expect(sheet(page).locator('.pw-fn-item.is-active')).toContainText('Example Press, 2019, p. 45.');
  await sheet(page).locator('.pw-fn-sheet-close').click();
  await expect(sheet(page)).toHaveCount(0);
}
