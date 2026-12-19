import { test } from '@playwright/test';
import { expectEntrance, expectOnArtwork, expectPageView, expectPanelView, expectScrollView } from './helpers/text-panels';

/**
 * Text panels (format 1.22) on a phone — see helpers/text-panels.ts. The
 * phone pages are mobile-portrait: chapter 1's heading shares its page with
 * the picture, the quote with the intertitle.
 */

test.describe('text panels on a phone (format 1.22)', () => {
  test('panel view: the screen is the box; placeholders and a language switch', async ({ page }) => {
    await expectPanelView(page);
  });

  test('panel view: the intertitle comes in quietly and stays', async ({ page }) => {
    await expectEntrance(page);
  });

  test('page view: each text panel is set for its frame', async ({ page }) => {
    await expectPageView(page, 'pg1-mobile-1', ['p1-head']);
  });

  test('scroll view: strip height and no divider before a chapter heading', async ({ page }) => {
    await expectScrollView(page);
  });

  test('a title over a picture keeps its place on it, also where the phone crops the picture', async ({ page }) => {
    await expectOnArtwork(page, true);
  });
});
