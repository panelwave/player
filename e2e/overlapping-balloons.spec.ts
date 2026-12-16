import { test } from '@playwright/test';
import { expectTailBoxTakesNoTap, expectTapBringsBalloonToFront } from './helpers/overlap';

/** Overlapping balloons — see helpers/overlap.ts. */
test.describe('overlapping balloons', () => {
  test('a click on a covered balloon brings it to the front', async ({ page }) => {
    await expectTapBringsBalloonToFront(page, false);
  });

  test('only the balloon as drawn takes the click, not the box of a long tail', async ({ page }) => {
    await expectTailBoxTakesNoTap(page);
  });
});
