import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { openPlayer, stubManifest } from './player';

/**
 * Reading arrows (format 1.23) on the demo's "Reading Arrows" work
 * (projects/demo/src/assets/reading-arrows-manifest.json, the format sample
 * 28): chapter 1 has two A4 pages with arrows and four phone pages of the same
 * panels without any; chapter 2 is one A4 page with a choice (c1 → c2-left or
 * c2-right → c3). The desktop and the phone spec share these assertions; a
 * phone gets the A4 pages alone, so it has to show them.
 */
const FILE = join(resolve(__dirname, '..', '..'), 'projects', 'demo', 'src', 'assets', 'reading-arrows-manifest.json');

interface PageLike { id: string; layout: { format: string }; readingArrows?: unknown[] }
interface ManifestLike { chapters: { id: string; pages: PageLike[] }[] }

/** The demo work with its A4 pages only, optionally one chapter, in another page format or without arrows. */
function arrowManifest(options: { chapter?: string; format?: string; arrows?: boolean } = {}): ManifestLike {
  const manifest = JSON.parse(readFileSync(FILE, 'utf8')) as ManifestLike;
  if (options.chapter) manifest.chapters = manifest.chapters.filter((c) => c.id === options.chapter);
  for (const chapter of manifest.chapters) {
    chapter.pages = chapter.pages.filter((p) => p.layout.format === 'a4-portrait');
    for (const page of chapter.pages) {
      if (options.format) page.layout.format = options.format;
      if (options.arrows === false) delete page.readingArrows;
    }
  }
  return manifest;
}

const arrows = (page: Page): Locator => page.locator('.pt-frame .page-canvas > pw-reading-arrows path');
const panel = (page: Page, id: string): Locator => page.locator(`.pt-frame .panel-container[data-panel-id="${id}"]`);

const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};

/** Two arrows between their panels, wholly on screen; a click on one belongs to what lies under it. */
export async function expectArrowsOnThePage(page: Page): Promise<void> {
  await stubManifest(page, arrowManifest());
  await openPlayer(page, '', { view: 'default' });
  await expect(arrows(page)).toHaveCount(2);

  const stage = await box(page.locator('.page-stage'));
  for (const index of [0, 1]) {
    const a = await box(arrows(page).nth(index));
    expect(a.x).toBeGreaterThanOrEqual(stage.x);
    expect(a.y).toBeGreaterThanOrEqual(stage.y);
    expect(a.x + a.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(a.y + a.height).toBeLessThanOrEqual(stage.y + stage.height);
  }

  // p1 → p2 is a step down: the arrow lies across the gutter between them, taller than wide.
  const down = await box(arrows(page).nth(0));
  const [p1, p2, p3] = [await box(panel(page, 'p1')), await box(panel(page, 'p2')), await box(panel(page, 'p3'))];
  expect(down.height).toBeGreaterThan(down.width);
  expect(down.y + down.height / 2).toBeGreaterThan(p1.y + p1.height);
  expect(down.y + down.height / 2).toBeLessThan(p2.y);
  // p2 → p3 leads to the tall panel beside them.
  const across = await box(arrows(page).nth(1));
  expect(across.width).toBeGreaterThan(across.height);
  expect(across.x + across.width / 2).toBeGreaterThan(p2.x + p2.width);
  expect(across.x + across.width / 2).toBeLessThan(p3.x);

  // The arrow's tip lies on p3; the panel gets the pointer, not the arrow.
  const under = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('[data-panel-id]')?.getAttribute('data-panel-id') ?? null,
    [p3.x + 2, across.y + across.height / 2],
  );
  expect(across.x + across.width).toBeGreaterThan(p3.x + 2);
  expect(under).toBe('p3');
}

/** On a page much larger than the screen an arrow stays visible: 14 CSS px. */
export async function expectSmallestArrow(page: Page): Promise<void> {
  await stubManifest(page, arrowManifest({ format: 'bigscreen-landscape' }));
  await openPlayer(page, '', { view: 'default' });
  await expect(arrows(page)).toHaveCount(2);
  const length = async () => (await box(arrows(page).nth(0))).height;
  // The hand-drawn outline may differ from the clean one by 3 % per side.
  await expect.poll(length).toBeGreaterThanOrEqual(14 * 0.94);
}

/** No arrow shows a path before the choice; after it, the arrow leads to the chosen panel. */
export async function expectArrowsFollowTheChoice(page: Page): Promise<void> {
  await stubManifest(page, arrowManifest({ chapter: 'ch-2' }));
  await openPlayer(page, '', { view: 'default' });
  await expect(panel(page, 'c2-left').locator('.branch-placeholder')).toBeVisible();
  await expect(panel(page, 'c2-right').locator('.branch-placeholder')).toBeVisible();
  await expect(arrows(page)).toHaveCount(0);

  await panel(page, 'c1').getByRole('button', { name: 'The right light' }).click();
  await expect(panel(page, 'c2-right').locator('.branch-placeholder')).toHaveCount(0);
  await expect(panel(page, 'c2-left').locator('.branch-placeholder')).toBeVisible();
  // c1 → c2-right and c2-right → c3; the arrow of the panel not taken stays away.
  await expect(arrows(page)).toHaveCount(2);
  const right = await box(panel(page, 'c2-right'));
  const first = await box(arrows(page).nth(0));
  expect(first.x + first.width / 2).toBeGreaterThan(right.x);
  expect(first.x + first.width / 2).toBeLessThan(right.x + right.width);
}

/** A work without arrows has no trace of them, and panel view never shows one. */
export async function expectNoArrows(page: Page): Promise<void> {
  await stubManifest(page, arrowManifest({ arrows: false }));
  await openPlayer(page, '', { view: 'default' });
  await expect(panel(page, 'p1')).toBeVisible();
  await expect(page.locator('pw-reading-arrows svg')).toHaveCount(0);
}

export async function expectNoArrowsInPanelView(page: Page): Promise<void> {
  await stubManifest(page, arrowManifest());
  await openPlayer(page);
  await expect(page.locator('.viewport-panel .t-frame .panel-container')).toBeVisible();
  await expect(page.locator('pw-reading-arrows')).toHaveCount(0);
}

export const DEMO_WORK = '?manifest=assets/reading-arrows-manifest.json';
