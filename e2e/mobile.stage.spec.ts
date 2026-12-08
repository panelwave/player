import { test, expect } from '@playwright/test';
import { stubManifest } from './helpers/player';
import { expectStagePanel, openStage, settled } from './helpers/stage';
import { stageManifest } from './fixtures/stage-manifest';

/**
 * Stage mode on a phone or tablet (a reading from a tablet on the lectern):
 * a tap in the left third steps back, anywhere else steps on.
 */
test.describe('stage mode (touch)', () => {
  test('tap zones: right two thirds next, left third previous', async ({ page }) => {
    await stubManifest(page, stageManifest());
    await openStage(page);
    await expectStagePanel(page, 's1');
    await settled(page);

    const stage = page.locator('pw-stage .pw-stage');
    const box = (await stage.boundingBox())!;
    const tap = async (fraction: number) => {
      await stage.tap({ position: { x: box.width * fraction, y: box.height / 2 } });
      await settled(page);
    };

    await tap(0.8);
    await expectStagePanel(page, 's2');
    await tap(0.5);
    await expectStagePanel(page, 's3');
    await tap(0.15);
    await expectStagePanel(page, 's2');
    await expect(page.locator('pw-toolbar')).toHaveCount(0);
  });
});
