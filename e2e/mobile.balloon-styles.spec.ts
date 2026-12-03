import { test } from '@playwright/test';
import { expectStyledPage, expectStyledPanelView } from './helpers/balloon-styles';

/** Balloon styles (format 1.17.0) on a phone (Pixel 7 project): same looks as on a desktop. */
test.describe('balloon styles on a phone (format 1.17.0)', () => {
  test('page view draws every type in every look', async ({ page }) => {
    await expectStyledPage(page);
  });

  test('panel view draws the balloons of the panel', async ({ page }) => {
    await expectStyledPanelView(page);
  });
});
