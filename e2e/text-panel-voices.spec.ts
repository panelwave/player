import { test, expect, type Page } from '@playwright/test';
import { openPlayer, expectPanel, stubManifest, stubExternalImages } from './helpers/player';
import { panelDescriptionsManifest, DESCRIPTION_SRC } from './fixtures/panel-descriptions-manifest';

/**
 * The voice of a text panel (format 1.22 `DisplayTextLayer.audioAssetId`):
 * with Voices on it is read when the panel is shown, before the balloons;
 * with Describe panels on it is the panel's description — with both on it is
 * heard once. A text block on artwork is a voice line only.
 *
 * Playback is observed, not heard, as in panel-descriptions.spec.ts. The
 * takes are its silent ones: `hall` is the text panel's.
 */
declare global {
  interface Window {
    __plays?: string[];
  }
}

const TAGS: Record<string, string> = {
  [DESCRIPTION_SRC.hall]: 'title',
  [DESCRIPTION_SRC.lineHall]: 'title-balloon',
  [DESCRIPTION_SRC.gateEn]: 'desc-gate',
  [DESCRIPTION_SRC.lineGate]: 'line-gate',
  [DESCRIPTION_SRC.gateDe]: 'block-gate',
};

async function observePlayback(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__plays = [];
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      window.__plays!.push(this.currentSrc || this.src);
      setTimeout(() => this.dispatchEvent(new Event('ended')), 150);
      return Promise.resolve();
    };
  });
}

const plays = async (page: Page): Promise<string[]> =>
  (await page.evaluate(() => window.__plays ?? [])).map((src) => TAGS[src] ?? src.slice(0, 40));

/** Nothing more is played after what was expected. */
async function expectPlays(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => plays(page), { timeout: 15000 }).toEqual(expected);
  await page.waitForTimeout(500);
  expect(await plays(page)).toEqual(expected);
}

/** A text panel with a balloon, then the described gate, then (optionally) a text block on its artwork. */
function manifest(ui: { voicesDefault: boolean; descriptionsDefault: boolean }, options: { blockOnGate?: boolean } = {}) {
  const work = panelDescriptionsManifest({ descriptionsDefault: ui.descriptionsDefault }) as any;
  work.panelwave.version = '1.22.0';
  work.settings.ui.voicesDefault = ui.voicesDefault;
  const take = (id: string, src: string) => ({ id, category: 'audio', role: 'voiceover', durationMs: 100, variants: [{ src, mime: 'audio/wav' }] });
  work.assets.catalog.push(take('voice-layer:pTitle:title', DESCRIPTION_SRC.hall), take('voice-title', DESCRIPTION_SRC.lineHall), take('voice-layer:pGate:place', DESCRIPTION_SRC.gateDe));
  const chapter = work.chapters[0];
  const block = (id: string, text: string, audioAssetId: string, box = {}) => ({
    id, kind: 'displayText', z: 5, purpose: 'chapter', texts: { title: { 'en-US': text } }, audioAssetId, ...box,
  });
  chapter.panels.pTitle = {
    title: { 'en-US': 'Title' },
    layers: [block('ly-pTitle-bg', 'The Gate', 'voice-layer:pTitle:title')],
    speechBubbles: [{ id: 'b-title', text: { 'en-US': 'Hear that?' }, shape: { x: 0.1, y: 0.7, w: 0.3, h: 0.18 }, audioAssetId: 'voice-title' }],
    accessibility: { alt: { 'en-US': 'The Gate.' } },
  };
  if (options.blockOnGate) {
    chapter.panels.pGate.layers.push(block('place', 'Berlin, 1987', 'voice-layer:pGate:place', { x: 60, y: 60, width: 500, height: 160 }));
  }
  chapter.graph.entry = 'pTitle';
  chapter.graph.edges.unshift({ from: 'pTitle', to: 'pGate', transition: { type: 'none' } });
  chapter.pages[0].layout.placements.unshift({ panelId: 'pTitle', x: 0, y: 0, w: 0.5, h: 0.5 });
  chapter.pages[0].readingOrder.unshift('pTitle');
  work.settings.outputPresets = { 'mobile-portrait': { scrollView: true } };
  return work;
}

test.describe('the voice of a text panel', () => {
  test.beforeEach(async ({ page }) => {
    await observePlayback(page);
  });

  test('voices on: read first, then the balloons; the next panel follows as before', async ({ page }) => {
    await stubManifest(page, manifest({ voicesDefault: true, descriptionsDefault: false }));
    await openPlayer(page);
    await expectPanel(page, 'pTitle');
    await expectPlays(page, ['title', 'title-balloon']);
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pGate');
    await expectPlays(page, ['title', 'title-balloon', 'line-gate']);
  });

  test('descriptions on, voices off: the text panel is still read', async ({ page }) => {
    await stubManifest(page, manifest({ voicesDefault: false, descriptionsDefault: true }));
    await openPlayer(page);
    await expectPanel(page, 'pTitle');
    await expectPlays(page, ['title']);
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pGate');
    await expectPlays(page, ['title', 'desc-gate']);
  });

  test('both on: it is heard once, also when the reader comes back', async ({ page }) => {
    await stubManifest(page, manifest({ voicesDefault: true, descriptionsDefault: true }));
    await openPlayer(page);
    await expectPanel(page, 'pTitle');
    await expectPlays(page, ['title', 'title-balloon']);
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pGate');
    await expectPlays(page, ['title', 'title-balloon', 'desc-gate', 'line-gate']);
    await page.keyboard.press('ArrowLeft');
    await expectPanel(page, 'pTitle');
    await expectPlays(page, ['title', 'title-balloon', 'desc-gate', 'line-gate', 'title', 'title-balloon']);
  });

  test('a text block on artwork is a voice line; the panel keeps its own description', async ({ page }) => {
    await stubManifest(page, manifest({ voicesDefault: true, descriptionsDefault: true }, { blockOnGate: true }));
    await openPlayer(page);
    await expectPanel(page, 'pTitle');
    await expectPlays(page, ['title', 'title-balloon']);
    await page.keyboard.press('ArrowRight');
    await expectPanel(page, 'pGate');
    await expectPlays(page, ['title', 'title-balloon', 'desc-gate', 'block-gate', 'line-gate']);
  });

  test('vertical scroll view, both on: heard once, when the panel is the one being read', async ({ page }) => {
    await stubExternalImages(page);
    await stubManifest(page, manifest({ voicesDefault: true, descriptionsDefault: true }));
    await page.goto('/?view=scroll&scrollView=on');
    await expect(page.locator('pw-scroll-view .pw-scroll-item[data-key="pTitle#1"], pw-scroll-view pw-display-text-layer').first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await plays(page)).slice(0, 2), { timeout: 15000 }).toEqual(['title', 'title-balloon']);
    await page.waitForTimeout(500);
    expect((await plays(page)).filter((tag) => tag === 'title')).toHaveLength(1);
  });
});
