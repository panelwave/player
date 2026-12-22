import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openPlayer, expectPanel, stubExternalImages, stubManifest } from './helpers/player';

/**
 * Closing page (format 1.24 top-level `closing`): a page from the creator
 * after the work's last panel — thanks, support, share, links and the
 * "Made with PanelWave" invitation. In page, panel and canvas view it lies
 * over the last panel: Next at the end of the work opens it, Back, Esc and
 * its own back button return to the last panel. In scroll view it follows the
 * strip's end card.
 *
 * The page is a chunk of its own: a work without a closing page never
 * downloads it, and a work with one only when the reader gets there.
 */
const closing = {
  headline: { 'en-US': 'Thank you for reading NIGHT SHIFT' },
  body: { 'en-US': 'Part two is in the works.' },
  support: {
    mode: 'link',
    url: 'https://pay.example.org/night-shift',
    headline: { 'en-US': 'Support the next part' },
    button: { 'en-US': 'Support NIGHT SHIFT' },
  },
  share: { targets: ['copy', 'qr'] },
  links: [{ label: { 'en-US': 'The making-of' }, url: 'https://example.org/making-of' }],
};

function work(withClosing: boolean): unknown {
  return {
    panelwave: { version: '1.24.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json', generator: 'panelwave-e2e/1.0' },
    meta: {
      id: 'work-e2e-closing',
      title: { 'en-US': 'NIGHT SHIFT' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    distribution: { canonical: 'https://read.example.org/night-shift' },
    assets: {
      catalog: [{ id: 'img-bg', category: 'image', alt: { 'en-US': 'bg' }, variants: [{ src: 'https://picsum.photos/id/1060/1280/720', w: 1280, h: 720, mime: 'image/jpeg' }] }],
    },
    chapters: [
      {
        id: 'ch-e2e-closing',
        title: { 'en-US': 'Chapter' },
        panels: {
          pOne: { title: { 'en-US': 'One' }, layers: [{ kind: 'image', id: 'ly-pOne-bg', assetId: 'img-bg', z: 0 }] },
          pTwo: { title: { 'en-US': 'Two' }, layers: [{ kind: 'image', id: 'ly-pTwo-bg', assetId: 'img-bg', z: 0 }] },
        },
        graph: { entry: 'pOne', edges: [{ from: 'pOne', to: 'pTwo' }] },
      },
    ],
    ...(withClosing ? { closing } : {}),
  };
}

/** A string only the closing page's code has (a key of its English texts). */
const PAGE_MARKER = 'made_with_button';

/** The scripts the page loads that hold the closing page. Call before the page opens. */
function watchPageCode(page: Page): { files: string[]; settled: () => Promise<void> } {
  const files: string[] = [];
  const reads: Promise<void>[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() !== 'script') return;
    reads.push(
      response.text().then(
        (body) => {
          if (body.includes(PAGE_MARKER)) files.push(new URL(response.url()).pathname);
        },
        () => undefined
      )
    );
  });
  return { files, settled: async () => void (await Promise.all(reads)) };
}

const closingPage = (page: Page): Locator => page.locator('pw-closing-page');
const headline = (page: Page): Locator => closingPage(page).getByRole('heading', { level: 2 });

async function openWork(page: Page, withClosing = true): Promise<void> {
  await stubManifest(page, work(withClosing));
  await openPlayer(page);
  await expectPanel(page, 'pOne');
}

/** Read on to the last panel. */
async function toLastPanel(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await expectPanel(page, 'pTwo');
}

test.describe('closing page (format 1.24)', () => {
  test('a work without a closing page ends on its last panel and never loads the page', async ({ page }) => {
    const code = watchPageCode(page);
    await openWork(page, false);
    await toLastPanel(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    await expectPanel(page, 'pTwo');
    await expect(closingPage(page)).toHaveCount(0);

    await code.settled();
    expect(code.files).toEqual([]);
  });

  test('Next after the last panel opens it; Back, Esc and its back button return to the last panel', async ({ page }) => {
    const code = watchPageCode(page);
    await openWork(page);
    await toLastPanel(page);
    // not before the reader gets there
    await code.settled();
    expect(code.files).toEqual([]);

    await page.keyboard.press('ArrowRight');
    await expect(headline(page)).toHaveText('Thank you for reading NIGHT SHIFT');
    await expect(headline(page)).toBeFocused();
    await expect(closingPage(page)).toContainText('Part two is in the works.');
    await code.settled();
    expect(code.files.length).toBe(1);

    // the page is the end: Next goes nowhere
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    await expect(headline(page)).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(closingPage(page)).toHaveCount(0);
    await expectPanel(page, 'pTwo');

    await page.keyboard.press('ArrowRight');
    await expect(headline(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(closingPage(page)).toHaveCount(0);
    await expectPanel(page, 'pTwo');

    await page.keyboard.press('ArrowRight');
    await closingPage(page).getByRole('button', { name: 'Back to the story' }).click();
    await expect(closingPage(page)).toHaveCount(0);
    await expectPanel(page, 'pTwo');

    await page.screenshot({ path: test.info().outputPath('closing-page-closed.png') });
  });

  test('its links open in a new tab without opener or referrer; the made-with link carries the source marker', async ({ page }) => {
    await openWork(page);
    await toLastPanel(page);
    await page.keyboard.press('ArrowRight');
    await expect(headline(page)).toBeVisible();
    await page.waitForTimeout(400); // the entry animation is over
    await page.screenshot({ path: test.info().outputPath('closing-page.png') });

    const links = await closingPage(page)
      .locator('a')
      .evaluateAll((anchors) => anchors.map((a) => ({ href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel') })));
    expect(links.map((link) => link.href)).toEqual([
      'https://pay.example.org/night-shift',
      'https://example.org/making-of',
      'https://panelwave.org/?utm_source=reader&utm_medium=closing-page',
    ]);
    for (const link of links) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
    }
    await expect(closingPage(page).getByRole('link', { name: /Support NIGHT SHIFT/ })).toBeVisible();
    await expect(closingPage(page).locator('[data-section="made-with"]')).toBeVisible();

    await page.context().route('https://pay.example.org/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>pay</title>' })
    );
    const [popup] = await Promise.all([page.waitForEvent('popup'), closingPage(page).getByRole('link', { name: /Support NIGHT SHIFT/ }).click()]);
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toBe('https://pay.example.org/night-shift');
    expect(await popup.evaluate(() => ({ opener: window.opener === null, referrer: document.referrer }))).toEqual({ opener: true, referrer: '' });
    await popup.close();
    // the reader is still on the closing page
    await expect(headline(page)).toBeVisible();
  });

  test('share: the QR code and the copied link point at the work, not at the panel the reader is on', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openWork(page);
    await toLastPanel(page);
    await page.keyboard.press('ArrowRight');
    await expect(headline(page)).toBeVisible();

    const share = closingPage(page).locator('[data-section="share"]');
    await share.getByRole('button', { name: 'QR code' }).click();
    await expect(share.locator('svg.qr')).toBeVisible();
    await expect(share.getByRole('button', { name: 'Hide QR code' })).toHaveAttribute('aria-pressed', 'true');

    await share.getByRole('button', { name: 'Copy link' }).click();
    await expect(share.getByRole('button', { name: 'Link copied' })).toBeVisible();
    // the demo has no share address of its own: the work's canonical address, with the reader's language
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://read.example.org/night-shift?lang=en-US');
  });

  test('accessibility: no serious violations on the page', async ({ page }, testInfo) => {
    await openWork(page);
    await toLastPanel(page);
    await page.keyboard.press('ArrowRight');
    await expect(headline(page)).toBeVisible();
    // the entry animation is over
    await page.waitForTimeout(400);

    const results = await new AxeBuilder({ page }).include('pw-closing-page').analyze();
    await testInfo.attach('axe-closing-page', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
    expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  });

  test('scroll view: the page follows the end card, and the end card leaves sharing to it', async ({ page }) => {
    await stubExternalImages(page);
    await stubManifest(page, work(true));
    await page.goto('/?view=scroll&scrollView=on');
    const endCard = page.locator('pw-scroll-end-card');
    await endCard.scrollIntoViewIfNeeded({ timeout: 30_000 });
    await expect(endCard).toBeVisible();
    const inline = closingPage(page);
    await inline.scrollIntoViewIfNeeded();
    await expect(headline(page)).toHaveText('Thank you for reading NIGHT SHIFT');
    // no back button: the page is part of the strip
    await expect(inline.getByRole('button', { name: 'Back to the story' })).toHaveCount(0);
    await expect(inline.locator('[data-section="share"]')).toBeVisible();
    await expect(endCard.getByRole('button', { name: /share/i })).toHaveCount(0);
  });
});
