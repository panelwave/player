import { test, expect } from '@playwright/test';
import { openPlayer } from './helpers/player';

/**
 * Sound credits on a phone (Pixel 7 emulation, `mobile` project): the entry
 * at the foot of Contents is a target a thumb can hit, and the sheet fits the
 * screen — nothing of it lies beside the screen, its links can be tapped, and
 * a tap beside it closes it and leaves Contents open.
 */
test.describe('sound credits on a phone (format 1.18)', () => {
  test('the entry can be tapped and the sheet fits the screen', async ({ page }) => {
    await openPlayer(page, '?manifest=assets/sound-effects-manifest.json');
    await page.getByRole('button', { name: /^open table of contents$/i }).tap();
    const contents = page.locator('pw-toc-overlay [role="dialog"]');
    await expect(contents).toBeVisible();

    const entry = page.locator('pw-toc-overlay').getByRole('button', { name: 'Sound credits' });
    const target = (await entry.boundingBox())!;
    expect(target.height).toBeGreaterThanOrEqual(24);
    expect(target.width).toBeGreaterThanOrEqual(24);
    await entry.tap();

    const sheet = page.locator('pw-sound-credits [role="dialog"]');
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    // no row is wider than the sheet: long addresses wrap
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(sheet.locator('li .n')).toHaveText(['Door slam', 'Tap', 'Whoosh']);
    await expect(sheet.getByRole('link', { name: 'github.com/panelwave/player' })).toBeVisible();

    // a tap beside the sheet closes it; Contents is still there
    const backdrop = (await page.locator('pw-sound-credits').boundingBox())!;
    await page.touchscreen.tap(backdrop.x + backdrop.width / 2, box.y / 2 + backdrop.y / 2);
    await expect(sheet).toHaveCount(0);
    await expect(contents).toBeVisible();
  });
});
