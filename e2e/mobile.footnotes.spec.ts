import { expect, test } from '@playwright/test';
import { PHONE_LABELS, expectFootnoteMarksAndSheet, mark, openFootnotesWork, sheet } from './helpers/footnotes';

/**
 * Panel footnotes (format 1.17) on a phone (Pixel 7 project): the phone pages
 * order chapter 1 differently, so the numbers differ from A4 — and a mark is
 * a 16 px disc with a 24 px target.
 */
test.describe('panel footnotes on a phone (format 1.17)', () => {
  test('page view: marks numbered for the phone pages, the sheet opens and closes', async ({ page }) => {
    await expectFootnoteMarksAndSheet(page, PHONE_LABELS);
  });

  test('marks are at least 16 px and a tap outside closes the sheet', async ({ page }) => {
    await openFootnotesWork(page);
    const box = await mark(page, 'fn-gallery').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(15.5);
    // Balloons (and the marks on them) render once more when the fonts arrive; a tap
    // that lands while a mark is being replaced is lost — tap again until the sheet opens.
    await page.evaluate(() => document.fonts.ready);
    await expect(async () => {
      await mark(page, 'fn-gallery').tap();
      await expect(sheet(page)).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await page.locator('.pt-frame .panel-container[data-panel-id="p1-3"]').tap({ position: { x: 24, y: 24 } });
    await expect(sheet(page)).toHaveCount(0);
  });
});
