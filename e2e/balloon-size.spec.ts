import { expect, test, type Page } from '@playwright/test';
import { openPlayer, stubManifest } from './helpers/player';
import { openToolbar, playerOnly } from './helpers/footnotes';

/**
 * Balloon size for low-vision readers (format 1.20, §22 of the scroll-view
 * concept): on a tablet-sized screen panel view's balloons grow to at least
 * 18 / 26 px lettering, the choice keeps applying on the next panel and after
 * a reload, page view keeps normal balloons, phones get no switch.
 */
const FONT = 14;

function balloonManifest(ui: Record<string, unknown> = {}) {
  const ids = ['b1', 'b2', 'b3'];
  return {
    panelwave: { version: '1.20.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-e2e-balloon-size', title: { 'en-US': 'Balloon size' }, locales: ['en-US'], default_locale: 'en-US' },
    settings: { ui },
    assets: {
      catalog: ids.map((id) => ({
        id: `img-${id}`,
        category: 'image',
        variants: [{ src: `https://picsum.photos/seed/${id}/1200/1200`, w: 1200, h: 1200, mime: 'image/jpeg' }],
      })),
    },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'One' },
        panels: Object.fromEntries(
          ids.map((id) => [
            id,
            {
              layers: [{ id: `ly-${id}-bg`, kind: 'image', z: 0, assetId: `img-${id}` }],
              speechBubbles: [
                { id: `sb-${id}`, text: { 'en-US': 'Hi.' }, shape: { x: 0.4, y: 0.4, w: 0.2, h: 0.1 }, balloonConfig: { fontSize: FONT } },
              ],
            },
          ])
        ),
        graph: { entry: 'b1', edges: [{ from: 'b1', to: 'b2' }, { from: 'b2', to: 'b3' }] },
        pages: [
          {
            id: 'pg-1',
            readingOrder: ids,
            layout: {
              format: 'tablet-portrait',
              placements: ids.map((panelId, i) => ({ panelId, x: 0, y: i / 3, w: 1, h: 1 / 3 })),
            },
          },
        ],
      },
    ],
  };
}

/**
 * On-screen lettering (CSS px) of the current panel's balloon: the text's
 * font size × every transform above it (its drawn height over its layout
 * height). NaN while the balloon is being rebuilt, so `expect.poll` retries.
 */
async function letteringPx(page: Page): Promise<number> {
  const wrapper = page.locator('.t-frame .speech-bubble-wrapper').first();
  await expect(wrapper).toBeVisible();
  return wrapper
    .evaluate((el) => {
      const text = Array.from(el.querySelectorAll<HTMLElement>('div, span, p')).find(
        (n) => n.children.length === 0 && n.textContent?.trim() === 'Hi.'
      );
      if (!text || !text.offsetHeight) return NaN;
      return parseFloat(getComputedStyle(text).fontSize) * (text.getBoundingClientRect().height / text.offsetHeight);
    })
    .catch(() => NaN);
}

const sizeButton = (page: Page) => page.locator('[data-testid="balloon-size-btn"]');

test.describe('balloon size (format 1.20) on a tablet-sized screen', () => {
  test.use({ viewport: { width: 1024, height: 1366 } });

  test('Aa grows panel view balloons to 18 / 26 px; the size stays on the next panel and after a reload', async ({ page }) => {
    await stubManifest(page, balloonManifest());
    await openPlayer(page);
    await playerOnly(page);
    await expect.poll(() => letteringPx(page)).toBeLessThan(18);

    await openToolbar(page);
    await expect(sizeButton(page)).toHaveAttribute('data-size', 'normal');
    await sizeButton(page).click();
    await expect(sizeButton(page)).toHaveAttribute('data-size', 'large');
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(17.9);
    await sizeButton(page).click();
    await expect(sizeButton(page)).toHaveAttribute('data-size', 'extra-large');
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(25.9);

    // Next panel: still extra large.
    await playerOnly(page);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.t-frame [data-layer-id="ly-b2-bg"], .t-frame .panel-container[data-panel-id="b2"]').first()).toBeAttached();
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(25.9);

    // Reload: the stored choice applies again.
    await openPlayer(page);
    await playerOnly(page);
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(25.9);
  });

  test("the work's default applies, and a hidden switch shows no Aa button", async ({ page }) => {
    await stubManifest(page, balloonManifest({ balloonSizeDefault: 'large', showBalloonSizeToggle: false }));
    await openPlayer(page);
    await playerOnly(page);
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(17.9);
    await openToolbar(page);
    await expect(page.locator('.toolbar-container')).toHaveClass(/visible/);
    await expect(sizeButton(page)).toHaveCount(0);
  });

  test('picking Large in page view opens panel view', async ({ page }) => {
    await stubManifest(page, balloonManifest());
    await openPlayer(page, '', { view: 'default' });
    await expect(page.locator('.pt-frame .page-canvas')).toBeVisible();
    await openToolbar(page);
    await sizeButton(page).click();
    await expect(page.locator('.t-frame .speech-bubble-wrapper').first()).toBeVisible();
    await expect(page.locator('.pt-frame .page-canvas')).toHaveCount(0);
    await expect.poll(() => letteringPx(page)).toBeGreaterThanOrEqual(17.9);
  });
});

test.describe('balloon size (format 1.20) on a phone-sized screen', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('no Aa button and normal balloons, even with a stored choice', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('pw-preferences', JSON.stringify({ balloonSize: 'extra-large' })));
    await stubManifest(page, balloonManifest());
    await openPlayer(page);
    await playerOnly(page);
    await expect.poll(() => letteringPx(page)).toBeLessThan(18);
    await openToolbar(page);
    await expect(sizeButton(page)).toHaveCount(0);
  });
});
