import { test, expect, type Page } from '@playwright/test';
import { openPlayer, expectPanel, stubManifest } from './helpers/player';
import { panelDescriptionsManifest, DESCRIPTION_SRC, GATE_DESCRIPTION } from './fixtures/panel-descriptions-manifest';

/**
 * Spoken panel descriptions (format 1.19): with Describe panels on, entering
 * a panel plays its description first and the balloons' lines after it; the
 * toggle is offered when the work asks for it, starts from the work's
 * default and keeps the reader's choice; the description is the main
 * image's alt text.
 *
 * Playback is observed, not heard: `HTMLMediaElement.play` is stubbed to
 * record the element's `src` and to fire `ended` shortly after.
 */
declare global {
  interface Window {
    __plays?: string[];
  }
}

const TAKE_MS = 150;
const DESCRIBE = 'Hear/mute the panel descriptions';

async function observePlayback(page: Page): Promise<void> {
  await page.addInitScript((takeMs: number) => {
    window.__plays = [];
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      window.__plays!.push(this.currentSrc || this.src);
      setTimeout(() => this.dispatchEvent(new Event('ended')), takeMs);
      return Promise.resolve();
    };
  }, TAKE_MS);
}

async function plays(page: Page): Promise<string[]> {
  const tags: Record<string, string> = {
    [DESCRIPTION_SRC.gateEn]: 'desc-gate-en',
    [DESCRIPTION_SRC.gateDe]: 'desc-gate-de',
    [DESCRIPTION_SRC.hall]: 'desc-hall',
    [DESCRIPTION_SRC.lineGate]: 'line-gate',
    [DESCRIPTION_SRC.lineHall]: 'line-hall',
  };
  const raw = await page.evaluate(() => window.__plays ?? []);
  return raw.map((src) => tags[src] ?? src.slice(0, 40));
}

const toolbarButton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function showToolbar(page: Page): Promise<void> {
  if (!(await page.locator('.toolbar-container.visible').count())) {
    await page.keyboard.press('t');
  }
  await expect(toolbarButton(page, "Hear/mute the characters' voices")).toBeVisible();
}

test.describe('spoken panel descriptions', () => {
  test.beforeEach(async ({ page }) => {
    await observePlayback(page);
  });

  test('a described panel plays its description first, then its lines', async ({ page }) => {
    await stubManifest(page, panelDescriptionsManifest());
    await openPlayer(page);
    await expectPanel(page, 'pGate');

    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['desc-gate-en', 'line-gate']);

    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pHall');
    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['desc-gate-en', 'line-gate', 'desc-hall', 'line-hall']);

    // A panel without a description: nothing more.
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pQuiet');
    await page.waitForTimeout(400);
    expect(await plays(page)).toEqual(['desc-gate-en', 'line-gate', 'desc-hall', 'line-hall']);
  });

  test('off by default: the toggle describes the current panel and the choice is kept', async ({ page }) => {
    await stubManifest(page, panelDescriptionsManifest({ descriptionsDefault: 'omit' }));
    await openPlayer(page);
    await expectPanel(page, 'pGate');
    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['line-gate']);
    await showToolbar(page);

    const describe = toolbarButton(page, DESCRIBE);
    await expect(describe).toHaveAttribute('aria-pressed', 'false');
    await describe.click();
    await expect(describe).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['line-gate', 'desc-gate-en']);

    await page.reload();
    await expectPanel(page, 'pGate');
    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['desc-gate-en', 'line-gate']);
    await showToolbar(page);
    await expect(toolbarButton(page, DESCRIBE)).toHaveAttribute('aria-pressed', 'true');
  });

  test('the reader\'s language picks the take; a switch reads the panel again', async ({ page }) => {
    await stubManifest(page, panelDescriptionsManifest());
    await openPlayer(page);
    await expectPanel(page, 'pGate');
    await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(['desc-gate-en', 'line-gate']);

    await showToolbar(page);
    await toolbarButton(page, 'Select language').click();
    await page.locator('.language-item', { hasText: 'de-DE' }).click();
    await expect.poll(() => plays(page), { timeout: 15000 }).toContain('desc-gate-de');
  });

  test('without ui.controls.showDescriptionsToggle no toggle is offered', async ({ page }) => {
    await stubManifest(page, panelDescriptionsManifest({ toggle: false, descriptionsDefault: 'omit' }));
    await openPlayer(page);
    await expectPanel(page, 'pGate');
    await showToolbar(page);
    await expect(toolbarButton(page, DESCRIBE)).toHaveCount(0);
  });

  test('the description is the alt text of the panel\'s main image', async ({ page }) => {
    await stubManifest(page, panelDescriptionsManifest({ descriptionsDefault: 'omit' }));
    await openPlayer(page);
    await expectPanel(page, 'pGate');
    await expect(page.locator('.t-frame [data-layer-id="ly-pGate-bg"] img')).toHaveAttribute('alt', GATE_DESCRIPTION['en-US']);

    // A panel without one keeps the asset's alt.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pQuiet');
    await expect(page.locator('.t-frame [data-layer-id="ly-pQuiet-bg"] img')).toHaveAttribute('alt', 'img-quiet (asset alt)');
  });
});
