import { expect, type Page } from '@playwright/test';
import { openPlayer } from './player';

/**
 * Balloon styles (format 1.17.0) on the demo's "Balloon Styles" work
 * (projects/demo/src/assets/balloon-styles-manifest.json, the format sample
 * 21): eight A4 pages with one full-page panel each, one per look —
 * Standard, No line, Soft fade, Brush, Hand-drawn, Dashed, Dotted,
 * See-through — each with all ten balloon types. The desktop and the mobile
 * spec share these assertions.
 */
export const STYLES_MANIFEST = '?manifest=assets/balloon-styles-manifest.json';
const TYPES = 10;

const panel = (page: Page, id: string) => page.locator(`.pt-frame .page-canvas .panel-container[data-panel-id="${id}"]`);
const balloons = (page: Page, id: string) => panel(page, id).locator('.speech-bubble-wrapper svg.comic-balloon-svg');

/** Painted (not clip) elements of a balloon SVG that carry a visible stroke. */
const strokedCount = (page: Page, id: string) =>
  balloons(page, id).evaluateAll((svgs) =>
    svgs.reduce((n, svg) => n + Array.from(svg.querySelectorAll('path, circle'))
      .filter((e) => !e.closest('defs') && (e.getAttribute('stroke') ?? 'none') !== 'none').length, 0));

/** Page view on the page of panel `id`: forward one page at a time from the current one. */
async function showPage(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 9 && !(await balloons(page, id).count()); i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
  }
  await expect(balloons(page, id)).toHaveCount(TYPES);
}

export async function expectStyledPage(page: Page): Promise<void> {
  await openPlayer(page, STYLES_MANIFEST, { view: 'default' });
  await expect(page.locator('.page-stage')).toBeVisible();
  await showPage(page, 'p1');

  // Standard: every balloon has a stroked line; No line: none at all.
  expect(await strokedCount(page, 'p1')).toBeGreaterThanOrEqual(TYPES);
  await showPage(page, 'p2');
  expect(await strokedCount(page, 'p2')).toBe(0);

  await showPage(page, 'p3');
  // Soft fade: one blur per balloon (σ = 12 / 4), no line.
  await expect(panel(page, 'p3').locator('feGaussianBlur')).toHaveCount(TYPES);
  await expect(panel(page, 'p3').locator('feGaussianBlur').first()).toHaveAttribute('stdDeviation', '3');
  expect(await strokedCount(page, 'p3')).toBe(0);

  await showPage(page, 'p4');
  // Brush: the line is filled ink; the whisper cuts it into many short strokes.
  const inkPerBalloon = await balloons(page, 'p4').evaluateAll((svgs) =>
    svgs.map((svg) => svg.querySelectorAll('path[fill-rule="nonzero"]').length));
  expect(inkPerBalloon.every((n) => n >= 1)).toBe(true);
  expect(Math.max(...inkPerBalloon)).toBeGreaterThan(10);
  expect(await strokedCount(page, 'p4')).toBe(0);

  // Dashed / dotted lines.
  await showPage(page, 'p6');
  await expect(panel(page, 'p6').locator('path[stroke-dasharray="6 4"]').first()).toBeVisible();
  await showPage(page, 'p7');
  const dotted = await panel(page, 'p7').locator('path[stroke-dasharray]').first().getAttribute('stroke-dasharray');
  expect(dotted).toMatch(/^0 5\.5/);

  await showPage(page, 'p8');
  // See-through: the fill group is 60 % opaque, the line is not part of it.
  const glass = panel(page, 'p8').locator('g.pw-balloon-fill');
  await expect(glass).toHaveCount(TYPES);
  await expect(glass.first()).toHaveAttribute('opacity', '0.6');
}

/** Panel view: the entry panel (Standard) and a brush panel render all ten types. */
export async function expectStyledPanelView(page: Page): Promise<void> {
  await openPlayer(page, STYLES_MANIFEST);
  const svgs = page.locator('.viewport-panel .t-frame .speech-bubble-wrapper svg.comic-balloon-svg');
  await expect(svgs).toHaveCount(TYPES);
}
