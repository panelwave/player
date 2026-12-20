import { expect, test } from '@playwright/test';
import { openPlayer } from './helpers/player';
import { DEMO_WORK, expectArrowsFollowTheChoice, expectArrowsOnThePage, expectSmallestArrow } from './helpers/reading-arrows';

/**
 * Reading arrows (format 1.23) on a phone (Pixel 7 project): page view fits
 * the page to its panels and cuts what lies outside, so an arrow must lie
 * inside their box.
 */
test.describe('reading arrows on a phone (format 1.23)', () => {
  test('lie between their panels, on screen, and let clicks through', async ({ page }) => {
    await expectArrowsOnThePage(page);
  });

  test('stay at least 14 px long on screen', async ({ page }) => {
    await expectSmallestArrow(page);
  });

  test('show the chosen path only', async ({ page }) => {
    await expectArrowsFollowTheChoice(page);
  });

  test('the phone pages of the demo work have none', async ({ page }) => {
    await openPlayer(page, DEMO_WORK, { view: 'default' });
    await expect(page.locator('.pt-frame .panel-container').first()).toBeVisible();
    await expect(page.locator('pw-reading-arrows svg')).toHaveCount(0);
  });
});
