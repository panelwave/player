import { expect, test, type Page } from '@playwright/test';
import { stubExternalImages, stubManifest } from './helpers/player';
import { scrollManifest } from './fixtures/scroll-manifest';

/**
 * Vertical scroll view is a lazy chunk (scroll-view concept T7): a desktop
 * reader downloads none of it, even when the work offers scroll view on
 * phones. Chunks are recognised by class names only their templates use.
 */
function scrollChunks(page: Page): string[] {
  const found: string[] = [];
  page.on('response', async (response) => {
    if (!/\.js(\?|$)/.test(response.url())) return;
    const body = await response.text().catch(() => '');
    if (body.includes('pw-scroll-scroller')) found.push('strip');
    if (body.includes('pw-vp-backdrop')) found.push('sheet');
  });
  return found;
}

test('a desktop reader downloads no scroll-view code', async ({ page }) => {
  const found = scrollChunks(page);
  await stubExternalImages(page);
  await stubManifest(page, { ...scrollManifest(12), settings: { outputPresets: { 'mobile-portrait': { scrollView: true } } } });
  await page.goto('/');
  await expect(page.locator('.player-content')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(found).toEqual([]);
});
