import { Page, expect } from '@playwright/test';
import { stubExternalImages } from './player';

/**
 * Stage mode (live readings) helpers: the demo app shows `pw-stage` for
 * `?stage=1…`, which opens on the start screen. A stage drops a second step
 * within 250 ms (clicker bounce) and a click during a transition only
 * finishes it — so every helper waits until the step has landed and its
 * transition has run out.
 */

/**
 * Open the demo on stage (`query` without the leading `?`, e.g. `steps=pages`)
 * and press Start; `{ start: false }` stays on the start screen.
 */
export async function openStage(page: Page, query = '', options: { start?: boolean } = {}): Promise<void> {
  await stubExternalImages(page);
  await page.goto('/?stage=1' + (query ? '&' + query : ''));
  await expect(page.locator('pw-stage .player-shell.pw-on-stage')).toBeVisible({ timeout: 30_000 });
  if (options.start !== false) await startStage(page);
}

/** Press Start on the start screen; the story is on screen once it is gone. */
export async function startStage(page: Page): Promise<void> {
  const start = page.locator('pw-stage-start [data-stage-start]');
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.click();
  await expect(page.locator('pw-stage-start')).toHaveCount(0);
}

/** No transition is running (panel view, page view, a view switch) and the bounce window has passed. */
export async function settled(page: Page): Promise<void> {
  await expect(page.locator('pw-stage .t-frame-leave, pw-stage .pt-frame-leave, pw-stage .pw-view-enter')).toHaveCount(0);
  await page.waitForTimeout(300);
}

/** Press a key on stage and wait until the step has landed. */
export async function stageKey(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await settled(page);
}

/** Panel view shows `panelId` full screen. */
export async function expectStagePanel(page: Page, panelId: string): Promise<void> {
  await expect(page.locator('pw-stage .viewport-container.viewport-page')).toHaveCount(0);
  await expect(page.locator(`pw-stage .t-frame [data-layer-id="ly-${panelId}-bg"]`)).toBeVisible();
}

/** Page view shows the page that holds `panelId` (its panels visible as a whole). */
export async function expectStagePage(page: Page, panelId: string): Promise<void> {
  await expect(page.locator('pw-stage .viewport-container.viewport-page')).toBeVisible();
  await expect(page.locator(`pw-stage .panel-container[data-panel-id="${panelId}"]`)).toBeVisible();
}
