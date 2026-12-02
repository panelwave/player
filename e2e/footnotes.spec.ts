import { expect, test } from '@playwright/test';
import { DESKTOP_LABELS, expectFootnoteMarksAndSheet, mark, openFootnotesWork, openToolbar, playerOnly, serveWithLockedPanel, sheet } from './helpers/footnotes';
import { openPlayer } from './helpers/player';

/** Panel footnotes (format 1.17) on a desktop host — see helpers/footnotes.ts. */
test.describe('panel footnotes (format 1.17)', () => {
  test('page view: marks numbered for the A4 pages, the sheet opens, switches and closes', async ({ page }) => {
    await expectFootnoteMarksAndSheet(page, DESKTOP_LABELS);
    await expect(mark(page, 'fn-watch')).toHaveText(DESKTOP_LABELS['fn-watch']);
  });

  test('the toolbar hides the marks; the overview still opens every note', async ({ page }) => {
    await openFootnotesWork(page);
    await openToolbar(page);
    const toggle = page.locator('.toolbar-btn.footnotes-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.pt-frame .pw-fn-mark')).toHaveCount(0);

    await page.locator('.toolbar-btn.notes-btn').click();
    const overview = page.locator('pw-notes-overlay [role="dialog"]');
    await expect(overview).toBeVisible();
    await expect(overview.locator('.pw-notes-chapter')).toHaveText(['Chapter 1 · The Keeper', 'Chapter 2 · The Storm']);
    await expect(overview.locator('.pw-notes-source')).toHaveCount(2);

    // Chapter 2's note: the reader goes there and its sheet opens (marks stay off).
    await overview.locator('.pw-fn-item button.o').last().click();
    await expect(overview).toHaveCount(0);
    await expect(page.locator('.pt-frame .panel-container[data-panel-id="p2-2"]')).toBeVisible();
    await expect(sheet(page).locator('.pw-fn-item.is-active')).toHaveAttribute('data-footnote-id', 'fn-oars');
    await expect(sheet(page).locator('.pw-fn-item .n').first()).toHaveText('2');
    await expect(page.locator('.pt-frame .pw-fn-mark')).toHaveCount(0);
  });

  test('panel view draws the marks of the current panel', async ({ page }) => {
    await openPlayer(page, '?manifest=assets/footnotes-manifest.json');
    await playerOnly(page);
    await expect(page.locator('.t-frame .pw-fn-mark[data-footnote-ids="fn-range"]')).toHaveCount(1);
    await expect(page.locator('.t-frame .pw-fn-mark[data-footnote-ids="fn-gallery"]')).toBeVisible();
    await page.locator('.t-frame .pw-fn-mark[data-footnote-ids="fn-gallery"]').click();
    await expect(sheet(page)).toBeVisible();
  });

  test('a withheld panel shows no marks and keeps the numbers after it', async ({ page }) => {
    await serveWithLockedPanel(page, 'p1-2');
    await openFootnotesWork(page);
    await expect(mark(page, 'fn-gallery')).toBeVisible();
    await expect(page.locator('.pt-frame .panel-container[data-panel-id="p1-2"] .pw-fn-mark')).toHaveCount(0);
    // p1-2's footnote keeps number 3, so p1-3's corner mark still reads 4+.
    await expect(mark(page, 'fn-oil')).toHaveText('4+');
  });
});
