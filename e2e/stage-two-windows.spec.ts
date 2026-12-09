import { test, expect, BrowserContext, Page } from '@playwright/test';
import { expectStagePanel, settled } from './helpers/stage';
import { stageManifest } from './fixtures/stage-manifest';

/**
 * Stage mode with two windows (concept §9.4): *Open presenter window* opens
 * the reading again in the stage role and turns the first window into the
 * presenter console. The console runs no player; it shows the text to read
 * and the stage window's state, and every button and key is a command the
 * stage window runs. A closed stage window is reported and can be opened
 * again, where the reading stands.
 *
 * Both windows are in one browser context: the stubs are routed on the
 * context, so the stage window gets them too.
 */

/** 1x1 PNG for every external image. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQkbP5DwACJgFuhbKafgAAAABJRU5ErkJggg==',
  'base64'
);

async function stubContext(context: BrowserContext): Promise<void> {
  await context.route('**/assets/sample-manifest.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stageManifest()) })
  );
  await context.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
    (route) => route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
  );
}

/** Click a console control and wait for the stage window it opens. */
async function opensStage(context: BrowserContext, click: () => Promise<void>): Promise<Page> {
  const [stage] = await Promise.all([context.waitForEvent('page'), click()]);
  await expect(stage.locator('pw-stage .player-shell.pw-on-stage')).toBeVisible({ timeout: 30_000 });
  return stage;
}

test.describe('Stage mode: presenter window', () => {
  test.skip(({ isMobile }) => isMobile, 'two windows need a desktop: a phone has no second window to put on the projector');

  test('the console starts and steps the stage window; a closed stage window is opened again where the reading stands', async ({
    page,
    context,
  }) => {
    await stubContext(context);
    await page.goto('/?stage=1');
    const open = page.locator('pw-stage-start [data-stage-presenter]');
    await expect(open).toBeEnabled({ timeout: 30_000 });

    const stage = await opensStage(context, () => open.click());
    expect(new URL(stage.url()).searchParams.get('role')).toBe('stage');

    // This window is the console now: no player in it.
    const presenter = page.locator('pw-stage-presenter');
    await expect(presenter).toBeVisible();
    await expect(page.locator('pw-player-shell')).toHaveCount(0);

    // The stage window shows the cover until the console starts; a click there would arm the sound.
    await expect(stage.locator('.pw-stage-cover')).toBeVisible();
    await expect(stage.locator('[data-stage-arm-hint]')).toBeVisible();
    await expect(presenter.locator('[data-presenter-counter]')).toHaveText('1 / 5');
    await expect(presenter.locator('[data-note="arm"]')).toBeVisible();

    const start = presenter.locator('[data-presenter-start]');
    await expect(start).toBeEnabled({ timeout: 30_000 });
    await start.click();
    await expect(stage.locator('.pw-stage-cover')).toHaveCount(0);
    await settled(stage);
    await expectStagePanel(stage, 's1');
    await expect(presenter.locator('[data-presenter-elapsed]')).not.toHaveText('00:00:00', { timeout: 3_000 });

    // The clicker on the console steps the stage.
    await page.keyboard.press('ArrowRight');
    await settled(stage);
    await expectStagePanel(stage, 's2');
    await expect(presenter.locator('[data-presenter-counter]')).toHaveText('2 / 5');
    await expect(presenter.locator('[data-presenter-location]')).toHaveText('Page 1 · Panel 2');

    // The jump list.
    await page.keyboard.press('j');
    await presenter.locator('[data-presenter-jumps] button', { hasText: 'Page 2 · Panel 2' }).click();
    await settled(stage);
    await expectStagePanel(stage, 's4');
    await expect(presenter.locator('[data-presenter-counter]')).toHaveText('4 / 5');

    // The curtain, from a console button.
    await presenter.locator('[data-presenter-toggle="curtain"]').click();
    await expect(stage.locator('.pw-stage-curtain.is-down')).toBeVisible();
    await expect(presenter.locator('[data-presenter-toggle="curtain"]')).toHaveAttribute('aria-pressed', 'true');
    await presenter.locator('[data-presenter-toggle="curtain"]').click();
    await expect(stage.locator('.pw-stage-curtain.is-down')).toHaveCount(0);

    // The stage window is closed by mistake: the console says so and opens it again.
    await stage.close();
    await expect(presenter.locator('[data-note="lost"]')).toBeVisible({ timeout: 10_000 });
    const again = await opensStage(context, () => presenter.locator('[data-presenter-reopen]').click());
    await expect(presenter.locator('[data-note="lost"]')).toHaveCount(0, { timeout: 10_000 });
    await expect(presenter.locator('[data-presenter-location]')).toHaveText('Page 2 · Panel 2');
    await expect(presenter.locator('[data-presenter-start]')).toBeEnabled({ timeout: 30_000 });
    await presenter.locator('[data-presenter-start]').click();
    await settled(again);
    await expectStagePanel(again, 's4');
  });

  test('S on the start screen opens the presenter window too', async ({ page, context }) => {
    await stubContext(context);
    await page.goto('/?stage=1');
    await expect(page.locator('pw-stage-start [data-stage-presenter]')).toBeEnabled({ timeout: 30_000 });
    const stage = await opensStage(context, () => page.keyboard.press('s'));
    await expect(page.locator('pw-stage-presenter')).toBeVisible();
    await expect(stage.locator('.pw-stage-cover')).toBeVisible();
  });

  /**
   * The CMS practice window: the CMS opens its player page (`?embed=1`) and
   * puts the unpublished draft on stage over the embed bridge. *Use two
   * screens* there opens the stage window, which cannot load the draft by
   * itself: the practice window answers its hello with the work it holds.
   */
  test('the practice window a host opened uses two screens: the stage window gets the draft from it', async ({ page, context }) => {
    await stubContext(context);
    await page.goto('/assets/sample-manifest.json'); // the "CMS": any page on the player's origin
    const practiceOpened = context.waitForEvent('page');
    await page.evaluate((manifest) => {
      const host = window as unknown as { practice: Window | null };
      // Like the CMS: every hello from the practice window gets the draft (a reload says hello again).
      window.addEventListener('message', (event) => {
        if (event.source === host.practice && event.origin === window.location.origin && event.data?.type === 'pw:hello') {
          host.practice?.postMessage({ type: 'config', data: { manifest, locale: 'en-US', stage: true } }, window.location.origin);
        }
      });
      host.practice = window.open('/?embed=1', 'pw-rehearsal', 'popup');
    }, stageManifest());
    const practice = await practiceOpened;

    const twoScreens = practice.locator('pw-stage-start [data-stage-presenter]');
    await expect(twoScreens).toHaveText(/Use two screens/, { timeout: 30_000 });
    await expect(practice.locator('[data-stage-presenter-hint]')).toContainText('the text to read');
    await expect(practice.locator('.pw-stage-start-keys')).toContainText('Two screens: S');
    await expect(twoScreens).toBeEnabled();

    const stage = await opensStage(context, () => twoScreens.click());
    const stageUrl = new URL(stage.url());
    expect(stageUrl.searchParams.get('embed')).toBe('1');
    expect(stageUrl.searchParams.get('role')).toBe('stage');

    // The practice window is the console now, with the text to read; the stage window shows the cover.
    const presenter = practice.locator('pw-stage-presenter');
    await expect(presenter).toBeVisible();
    await expect(practice.locator('pw-player-shell')).toHaveCount(0);
    await expect(presenter.locator('[data-presenter-lines]')).toContainText('You are late.');
    await expect(presenter.locator('[data-presenter-counter]')).toHaveText('1 / 5');
    await expect(stage.locator('.pw-stage-cover')).toBeVisible();

    // The console starts and steps the stage window.
    const start = presenter.locator('[data-presenter-start]');
    await expect(start).toBeEnabled({ timeout: 30_000 });
    await start.click();
    await expect(stage.locator('.pw-stage-cover')).toHaveCount(0);
    await settled(stage);
    await expectStagePanel(stage, 's1');
    await practice.keyboard.press('ArrowRight');
    await settled(stage);
    await expectStagePanel(stage, 's2');
    await expect(presenter.locator('[data-presenter-counter]')).toHaveText('2 / 5');
  });
});
