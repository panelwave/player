import { expect, test } from '@playwright/test';
import { openPlayer } from './helpers/player';
import {
  DEMO_WORK,
  expectArrowsFollowTheChoice,
  expectArrowsOnThePage,
  expectNoArrows,
  expectNoArrowsInPanelView,
  expectSmallestArrow,
} from './helpers/reading-arrows';

/** Reading arrows (format 1.23) on a desktop host — see helpers/reading-arrows.ts. */
test.describe('reading arrows (format 1.23)', () => {
  test('lie between their panels, on screen, and let clicks through', async ({ page }) => {
    await expectArrowsOnThePage(page);
  });

  test('stay at least 14 px long on screen', async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 420 });
    await expectSmallestArrow(page);
  });

  test('show the chosen path only', async ({ page }) => {
    await expectArrowsFollowTheChoice(page);
  });

  test('a page without arrows renders as before', async ({ page }) => {
    await expectNoArrows(page);
  });

  test('panel view has none', async ({ page }) => {
    await expectNoArrowsInPanelView(page);
  });

  test('the demo work shows its A4 page on a desktop', async ({ page }) => {
    await openPlayer(page, DEMO_WORK, { view: 'default' });
    await expect(page.locator('.pt-frame pw-reading-arrows path')).toHaveCount(2);
  });
});
