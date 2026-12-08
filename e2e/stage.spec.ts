import { test, expect } from '@playwright/test';
import { stubManifest } from './helpers/player';
import { expectStagePage, expectStagePanel, openStage, settled, stageKey } from './helpers/stage';
import { stageManifest } from './fixtures/stage-manifest';

/**
 * Stage mode (live readings, docs/STAGE_MODE.md): the demo app shows the
 * work with `pw-stage` for `?stage=1`. The start screen arrives with Block E;
 * until then the reading starts on the first step.
 */
test.describe('stage mode', () => {
  test('a reading: no reader chrome, a click and the clicker step on, the end card closes it', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await expect(page.locator('pw-toolbar')).toHaveCount(0);
    await expect(page.locator('pw-stage .nav-arrow')).toHaveCount(0);
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(0);
    await settled(page);

    await page.locator('pw-stage .pw-stage').click();
    await settled(page);
    await expectStagePanel(page, 's2');
    for (const id of ['s3', 's4', 's5']) {
      await stageKey(page, 'PageDown');
      await expectStagePanel(page, id);
    }

    await stageKey(page, 'PageDown');
    const card = page.locator('pw-stage .pw-stage-end');
    await expect(card).toContainText('The end');
    await expect(card).toContainText('Night Shift');
    await expect(card).toContainText('Made with PanelWave');

    // Previous goes back into the story.
    await stageKey(page, 'PageUp');
    await expect(card).toHaveCount(0);
    await expectStagePanel(page, 's5');
  });

  test('L shows the balloons for this reading only; a reload starts without them', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);

    await stageKey(page, 'l');
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(1);

    await page.reload();
    await expect(page.locator('pw-stage .player-shell.pw-on-stage')).toBeVisible({ timeout: 30_000 });
    await expectStagePanel(page, 's1');
    await expect(page.locator('pw-stage pw-speech-bubbles')).toHaveCount(0);
  });

  test('page then panels: each page whole, then its panels', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page, 'steps=page-then-panels');
    await expectStagePage(page, 's1');
    await settled(page);

    const order: [kind: 'page' | 'panel', panelId: string][] = [
      ['panel', 's1'],
      ['panel', 's2'],
      ['page', 's3'],
      ['panel', 's3'],
      ['panel', 's4'],
      ['page', 's5'],
      ['panel', 's5'],
    ];
    for (const [kind, id] of order) {
      await stageKey(page, 'ArrowRight');
      if (kind === 'page') await expectStagePage(page, id);
      else await expectStagePanel(page, id);
    }
    await stageKey(page, 'ArrowRight');
    await expect(page.locator('pw-stage .pw-stage-end')).toBeVisible();
  });

  test('a decision: the stage chooser waits for the presenter, a digit chooses', async ({ page }) => {
    await stubManifest(page, stageManifest({ choice: true }));
    await openStage(page);
    await settled(page);
    await stageKey(page, 'ArrowRight');
    await stageKey(page, 'ArrowRight');
    await expectStagePanel(page, 's3');

    await stageKey(page, 'ArrowRight');
    const chooser = page.getByRole('dialog', { name: 'Choose your path' });
    await expect(chooser).toBeVisible();
    await expect(chooser.locator('.branch-chooser-option')).toHaveCount(2);

    // Next does not pick an option for the audience.
    await stageKey(page, 'ArrowRight');
    await expect(chooser).toBeVisible();
    await expectStagePanel(page, 's3');

    await stageKey(page, '2');
    await expect(chooser).toHaveCount(0);
    await expectStagePanel(page, 's5');
  });

  test('digits and Enter jump to a page; Escape leaves the stage for the reader', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);

    await page.keyboard.press('2');
    await expect(page.locator('pw-stage .pw-stage-digits')).toContainText('2');
    await stageKey(page, 'Enter');
    await expectStagePanel(page, 's3');

    await page.keyboard.press('Escape');
    await expect(page.locator('pw-stage')).toHaveCount(0);
    await expect(page.locator('pw-player-shell .player-content')).toBeVisible();
  });
});
