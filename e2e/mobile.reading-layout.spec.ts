import { test } from '@playwright/test';
import { expectOneFullColumn } from './helpers/reading';

/** Scroll text reading layout (schema 1.16) on a phone — see helpers/reading.ts. */
test.describe('scroll text reading layout on a phone (schema 1.16)', () => {
  test('the phone page sets the text in one column over the full width', async ({ page }) => {
    await expectOneFullColumn(page);
  });
});
