import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openPlayer, expectPanel, currentPanelLayer, stubManifest } from './helpers/player';

/**
 * Sound credits (format 1.18 `attribution` on audio catalog items): the
 * "Sound credits" sheet names the sounds of a work and where they come from.
 * Its entries — in Settings and at the foot of Contents — are there only for
 * a work whose sounds carry an attribution, and a host can switch them off
 * (`showSoundCredits: false`, here the demo's `?soundCredits=0`). Credits the
 * licence demands come first; only http(s) addresses are links, and those
 * open in a new tab without handing over the opener or the referrer.
 *
 * The sheet is a chunk of its own: a work without attributions never
 * downloads it, and a work with them only when a reader opens the sheet.
 */
const manifest = {
  panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json', generator: 'panelwave-e2e/1.0' },
  meta: { id: 'work-e2e-credits', title: { 'en-US': 'Sound credits E2E', 'de-DE': 'Sound-Nachweise E2E' }, locales: ['en-US', 'de-DE'], default_locale: 'en-US' },
  assets: {
    catalog: [
      // an image with an attribution is no sound: not listed
      { id: 'img-bg', category: 'image', alt: { 'en-US': 'bg' }, attribution: { title: 'A picture', author: 'Nobody' }, variants: [{ src: 'https://picsum.photos/id/1060/1280/720', w: 1280, h: 720, mime: 'image/jpeg' }] },
      // no credit is demanded: after the required ones, by title
      { id: 'aud-whoosh', category: 'audio', role: 'sfx', attribution: { title: 'Whoosh', author: 'PanelWave', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' }, variants: [{ src: '/e2e-credits/whoosh.wav', mime: 'audio/wav' }] },
      // demanded (CC BY): first, by title
      { id: 'aud-zap', category: 'audio', role: 'sfx', attribution: { title: 'Zap', author: 'Jane Doe', source: 'https://sounds.example.org/jane/zap/', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', changes: 'converted and normalised', required: true }, variants: [{ src: '/e2e-credits/zap.wav', mime: 'audio/wav' }] },
      { id: 'aud-alarm', category: 'audio', role: 'sfx', attribution: { title: 'Alarm', author: 'Sam Roe', source: 'http://archive.example.net/alarm', license: 'CC-BY-3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/', required: true }, variants: [{ src: '/e2e-credits/alarm.wav', mime: 'audio/wav' }] },
      // addresses that are no web addresses never become links
      { id: 'aud-risky', category: 'audio', role: 'sfx', attribution: { title: 'Risky', source: 'javascript:alert(document.domain)', license: 'Custom', licenseUrl: 'data:text/html,<script>alert(1)</script>' }, variants: [{ src: '/e2e-credits/risky.wav', mime: 'audio/wav' }] },
      // a sound that says nothing about its origin: not listed
      { id: 'aud-silent', category: 'audio', role: 'sfx', variants: [{ src: '/e2e-credits/silent.wav', mime: 'audio/wav' }] },
    ],
  },
  chapters: [
    {
      id: 'ch-e2e-credits',
      title: { 'en-US': 'Chapter', 'de-DE': 'Kapitel' },
      panels: {
        pOne: { title: { 'en-US': 'One' }, layers: [{ kind: 'image', id: 'ly-pOne-bg', assetId: 'img-bg', z: 0 }] },
        pTwo: { title: { 'en-US': 'Two' }, layers: [{ kind: 'image', id: 'ly-pTwo-bg', assetId: 'img-bg', z: 0 }] },
      },
      graph: { entry: 'pOne', edges: [{ from: 'pOne', to: 'pTwo' }] },
    },
  ],
};

/** A string only the sheet has (the id of its heading). */
const SHEET_MARKER = 'pw-sound-credits-title';

/** The scripts the page loads that hold the "Sound credits" sheet. Call before the page opens. */
function watchSheetCode(page: Page): { files: string[]; settled: () => Promise<void> } {
  const files: string[] = [];
  const reads: Promise<void>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    reads.push(
      response.text().then(
        (body) => {
          if (body.includes(SHEET_MARKER)) files.push(new URL(response.url()).pathname);
        },
        () => undefined
      )
    );
  });
  return { files, settled: async () => void (await Promise.all(reads)) };
}

const sheet = (page: Page): Locator => page.locator('pw-sound-credits [role="dialog"]');
const settingsEntry = (page: Page): Locator => page.locator('pw-settings-modal').getByRole('button', { name: 'Sound credits' });
const contentsEntry = (page: Page): Locator => page.locator('pw-toc-overlay').getByRole('button', { name: 'Sound credits' });
const openSettings = (page: Page) => page.getByRole('button', { name: /^open settings$/i }).click();
const openContents = (page: Page) => page.getByRole('button', { name: /^open table of contents$/i }).click();

async function openWork(page: Page, query = '', work: unknown = manifest): Promise<void> {
  await stubManifest(page, work);
  await openPlayer(page, query);
  await expectPanel(page, 'pOne');
}

test.describe('sound credits (format 1.18)', () => {
  test('a work without attributions offers no sound credits and never loads the sheet', async ({ page }) => {
    const code = watchSheetCode(page);
    await openPlayer(page);
    await expectPanel(page, 'p1-1');

    await openSettings(page);
    await expect(page.locator('pw-settings-modal [role="dialog"]')).toBeVisible();
    await expect(settingsEntry(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    await openContents(page);
    await expect(page.locator('pw-toc-overlay [role="dialog"]')).toBeVisible();
    await expect(contentsEntry(page)).toHaveCount(0);

    await code.settled();
    expect(code.files).toEqual([]);
  });

  test('Settings offers the sheet: required credits first, each with its licence, source and changes', async ({ page }) => {
    const code = watchSheetCode(page);
    await openWork(page);
    await openSettings(page);
    await expect(settingsEntry(page)).toBeVisible();
    // not before a reader asks for it
    await code.settled();
    expect(code.files).toEqual([]);

    await settingsEntry(page).click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole('heading', { name: 'Sound credits' })).toBeVisible();
    await code.settled();
    expect(code.files.length).toBe(1);

    // the two the licence demands come first, each group by title; the image and the silent sound are not listed
    const rows = sheet(page).locator('li');
    await expect(rows).toHaveCount(4);
    await expect(rows.locator('.n')).toHaveText(['Alarm', 'Zap', 'Risky', 'Whoosh']);
    expect(await rows.evaluateAll((items) => items.map((li) => li.hasAttribute('data-required')))).toEqual([true, true, false, false]);

    const zap = rows.nth(1);
    await expect(zap).toContainText('by Jane Doe');
    await expect(zap.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
    await expect(zap.getByRole('link', { name: 'sounds.example.org/jane/zap' })).toHaveAttribute('href', 'https://sounds.example.org/jane/zap/');
    await expect(zap).toContainText('Changes');
    await expect(zap).toContainText('converted and normalised');
    await expect(rows.nth(3).getByRole('link', { name: 'CC0 1.0' })).toBeVisible();

    await page.screenshot({ path: test.info().outputPath('sound-credits.png') });
  });

  test('links are safe: only web addresses are links, in a new tab, without opener or referrer', async ({ page }) => {
    await openWork(page);
    await openSettings(page);
    await settingsEntry(page).click();
    await expect(sheet(page)).toBeVisible();

    const links = await sheet(page)
      .locator('a')
      .evaluateAll((anchors) => anchors.map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })));
    expect(links.map((link) => link.href)).toEqual([
      'https://creativecommons.org/licenses/by/3.0/',
      'http://archive.example.net/alarm',
      'https://creativecommons.org/licenses/by/4.0/',
      'https://sounds.example.org/jane/zap/',
      'https://creativecommons.org/publicdomain/zero/1.0/',
    ]);
    for (const link of links) {
      expect(link.href).toMatch(/^https?:\/\//);
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }

    // what is no web address is shown as text and can be read, not followed
    const risky = sheet(page).locator('li[data-sound="aud-risky"]');
    await expect(risky.locator('a')).toHaveCount(0);
    await expect(risky).toContainText('javascript:alert(document.domain)');
    await expect(risky).toContainText('Custom');
    await expect(risky).not.toContainText('data:text/html');

    // a link opens a new tab that cannot reach back and is not told where the reader came from
    // (the address is answered here: the test must not depend on a site on the internet)
    await page.context().route('https://creativecommons.org/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>licence</title>' })
    );
    const [popup] = await Promise.all([page.waitForEvent('popup'), sheet(page).getByRole('link', { name: 'CC BY 4.0' }).click()]);
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(await popup.evaluate(() => ({ opener: window.opener === null, referrer: document.referrer }))).toEqual({ opener: true, referrer: '' });
    await popup.close();
    await expect(sheet(page)).toBeVisible();
  });

  test('the sheet lies over Settings: Esc closes it alone, the focus stays inside it and returns to its entry', async ({ page }, testInfo) => {
    await openWork(page);
    await openSettings(page);
    const settings = page.locator('pw-settings-modal [role="dialog"]');
    // an unsaved change in Settings survives the visit to the credits
    const autoplay = page.locator('pw-settings-modal').getByLabel('Enable Autoplay');
    await autoplay.check();
    await settingsEntry(page).click();
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page)).toBeFocused();

    const results = await new AxeBuilder({ page }).include('pw-sound-credits').analyze();
    await testInfo.attach('axe-sound-credits', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

    // Tab walks the sheet's own controls and comes round again
    await page.keyboard.press('Tab');
    await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(sheet(page).locator('a').last()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();

    // the story behind does not move
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    await expect(currentPanelLayer(page, 'pTwo')).toHaveCount(0);
    await expectPanel(page, 'pOne');

    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(settingsEntry(page)).toBeFocused();
    await expect(autoplay).toBeChecked();

    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
  });

  test('Contents offers the sheet at its foot; the close button and a press beside the sheet close it', async ({ page }) => {
    await openWork(page);
    await openContents(page);
    const contents = page.locator('pw-toc-overlay [role="dialog"]');
    await expect(contents).toBeVisible();
    await expect(page.locator('pw-toc-overlay .toc-footer').getByRole('button', { name: 'Sound credits' })).toBeVisible();

    await contentsEntry(page).click();
    await expect(sheet(page)).toBeVisible();
    // keys do not reach the list of chapters below: Enter would jump to a chapter and close Contents
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toBeVisible();
    await expect(contents).toBeVisible();

    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(contents).toBeVisible();

    await contentsEntry(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.locator('pw-sound-credits').click({ position: { x: 8, y: 8 } });
    await expect(sheet(page)).toHaveCount(0);
    await expect(contents).toBeVisible();
  });

  test('a long list scrolls inside the sheet, with the keyboard too, under a heading that stays', async ({ page }) => {
    const long = JSON.parse(JSON.stringify(manifest)) as typeof manifest;
    for (let i = 1; i <= 40; i++) {
      const n = String(i).padStart(2, '0');
      long.assets.catalog.push({ id: `aud-extra-${n}`, category: 'audio', role: 'sfx', attribution: { title: `Extra ${n}`, author: 'Someone', license: 'CC0-1.0' }, variants: [{ src: `/e2e-credits/extra-${n}.wav`, mime: 'audio/wav' }] } as never);
    }
    await openWork(page, '', long);
    await openSettings(page);
    await settingsEntry(page).click();

    const box = sheet(page);
    await expect(box.locator('li')).toHaveCount(44);
    expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(box.locator('li').last()).not.toBeInViewport();

    await page.keyboard.press('End');
    await expect(box.locator('li').last()).toBeInViewport();
    await expect(box.getByRole('heading', { name: 'Sound credits' })).toBeInViewport();
    await expect(box.getByRole('button', { name: 'Close' })).toBeInViewport();
  });

  test('a host that prints the credits itself switches the entries off', async ({ page }) => {
    const code = watchSheetCode(page);
    await openWork(page, '?soundCredits=0');

    await openSettings(page);
    await expect(page.locator('pw-settings-modal [role="dialog"]')).toBeVisible();
    await expect(settingsEntry(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    await openContents(page);
    await expect(page.locator('pw-toc-overlay [role="dialog"]')).toBeVisible();
    await expect(contentsEntry(page)).toHaveCount(0);

    await code.settled();
    expect(code.files).toEqual([]);
  });

  test('the sheet speaks the reader\'s language', async ({ page }) => {
    await openWork(page);
    await page.getByRole('button', { name: 'Select language' }).click();
    await page.locator('.language-item', { hasText: 'de-DE' }).click();
    await page.getByRole('button', { name: 'Einstellungen öffnen' }).click();
    await page.locator('pw-settings-modal').getByRole('button', { name: 'Sound-Nachweise' }).click();

    await expect(sheet(page).getByRole('heading', { name: 'Sound-Nachweise' })).toBeVisible();
    const zap = sheet(page).locator('li[data-sound="aud-zap"]');
    await expect(zap).toContainText('von Jane Doe');
    await expect(zap.locator('.k')).toHaveText(['Lizenz', 'Quelle', 'Änderungen']);
    await expect(sheet(page).getByRole('button', { name: 'Schließen' })).toBeVisible();
  });

  test('the demo work Sound Effects names its sounds', async ({ page }) => {
    await openPlayer(page, '?manifest=assets/sound-effects-manifest.json');
    await openContents(page);
    await contentsEntry(page).click();

    const rows = sheet(page).locator('li');
    await expect(rows.locator('.n')).toHaveText(['Door slam', 'Tap', 'Whoosh']);
    const door = sheet(page).locator('li[data-sound="aud-door-slam"]');
    await expect(door.getByRole('link', { name: 'CC0 1.0' })).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/');
    await expect(door.getByRole('link', { name: 'github.com/panelwave/player' })).toHaveAttribute('href', 'https://github.com/panelwave/player');
  });
});
