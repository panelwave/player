import { test, expect, type Page } from '@playwright/test';
import { openPlayer, expectPanel, stubManifest } from './helpers/player';
import { closingWork } from './fixtures/closing-manifest';

/**
 * Closing page (format 1.24) on a phone (Pixel 7 emulation, panel view): a
 * swipe past the last panel opens it; its sections stand in one column, the
 * page scrolls on its own, and "Back to the story" returns to the last panel.
 */

/** Swipe on the viewport (synthetic touch events, as in mobile.gestures.spec.ts). */
async function swipeLeft(page: Page): Promise<void> {
  await page.locator('pw-viewport').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cy = rect.y + rect.height / 2;
    const startX = rect.x + rect.width / 2 + 60;
    const touchAt = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: cy });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touchAt(startX)], changedTouches: [touchAt(startX)], targetTouches: [touchAt(startX)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touchAt(startX - 120)], targetTouches: [] }));
  });
}

test('a swipe past the last panel opens it: one column, scrolls, Back returns', async ({ page }) => {
  await stubManifest(page, closingWork(true));
  await openPlayer(page);
  await expectPanel(page, 'pOne');
  await swipeLeft(page);
  await expectPanel(page, 'pTwo');
  await swipeLeft(page);

  const closingPage = page.locator('pw-closing-page');
  await expect(closingPage.getByRole('heading', { level: 2 })).toHaveText('Thank you for reading NIGHT SHIFT');
  await page.waitForTimeout(400); // the entry animation is over
  await page.screenshot({ path: test.info().outputPath('mobile-closing-page.png') });

  // one column: share below support, the support button as wide as its card
  const support = await closingPage.locator('[data-section="support"]').boundingBox();
  const share = await closingPage.locator('[data-section="share"]').boundingBox();
  const button = await closingPage.getByRole('link', { name: /Support NIGHT SHIFT/ }).boundingBox();
  expect(support && share && button).toBeTruthy();
  expect(share!.y).toBeGreaterThanOrEqual(support!.y + support!.height);
  expect(Math.abs(share!.x - support!.x)).toBeLessThan(2);
  expect(button!.width).toBeGreaterThan(support!.width * 0.8);
  // nothing wider than the screen
  const viewport = page.viewportSize()!;
  expect(await closingPage.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(support!.x + support!.width).toBeLessThanOrEqual(viewport.width);

  // the invitation at the foot is reached by scrolling the page
  const madeWith = closingPage.locator('[data-section="made-with"]');
  await madeWith.scrollIntoViewIfNeeded();
  await expect(madeWith).toBeInViewport();

  await closingPage.getByRole('button', { name: 'Back to the story' }).tap();
  await expect(closingPage).toHaveCount(0);
  await expectPanel(page, 'pTwo');
});
