import { test } from '@playwright/test';
import { expectTailBoxTakesNoTap, expectTapBringsBalloonToFront } from './helpers/overlap';

/** Overlapping balloons on a phone, where balloons grow and overlap — see helpers/overlap.ts. */
test.describe('overlapping balloons on a phone', () => {
  test('a tap on a covered balloon brings it to the front', async ({ page }) => {
    await expectTapBringsBalloonToFront(page, true);
  });

  test('only the balloon as drawn takes the tap, not the box of a long tail', async ({ page }) => {
    await expectTailBoxTakesNoTap(page);
  });
});
