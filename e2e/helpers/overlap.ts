import { expect, type Page } from '@playwright/test';
import { openPlayer, stubManifest } from './player';
import { overlappingBalloonsManifest } from '../fixtures/overlapping-balloons-manifest';

/**
 * Overlapping balloons (see fixtures/overlapping-balloons-manifest.ts): a
 * tap on the visible part of a balloon covered by another brings it to the
 * front, so it can be read; only the balloon as drawn takes the tap, not
 * the box around a long tail.
 */

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const wrapper = (page: Page, id: string) => page.locator(`.speech-bubble-wrapper[data-bubble-id="${id}"]`);

/** The balloon's box on screen, or null while it is re-rendered. */
function boxNow(page: Page, id: string): Promise<Box | null> {
  return page.evaluate((bubbleId) => {
    const el = document.querySelector(`.speech-bubble-wrapper[data-bubble-id="${bubbleId}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, id);
}

async function box(page: Page, id: string): Promise<Box> {
  const b = await boxNow(page, id);
  expect(b, `balloon ${id} rendered`).not.toBeNull();
  return b!;
}

/** The balloon (bubble id) a reader's tap at (x, y) lands on, or null. */
function balloonAt(page: Page, x: number, y: number): Promise<string | null> {
  return page.evaluate(([px, py]) => {
    const hit = document.elementFromPoint(px, py);
    return hit?.closest<HTMLElement>('.speech-bubble-wrapper')?.dataset['bubbleId'] ?? null;
  }, [x, y] as const);
}

async function tapAt(page: Page, x: number, y: number, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Open the fixture with the demo header out of the way. */
async function openOverlapWork(page: Page): Promise<void> {
  await stubManifest(page, overlappingBalloonsManifest());
  await openPlayer(page);
  await page.addStyleTag({ content: '.demo-header { display: none !important; }' });
  await expect(wrapper(page, 'cap-front')).toBeVisible({ timeout: 15000 });
  await expect(wrapper(page, 'talk')).toBeVisible();
  // The layout settles (resize, font re-render): wait until the balloons stop moving.
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await Promise.all(['cap-back', 'cap-front', 'talk'].map((id) => boxNow(page, id))));
      const settled = now === last && !now.includes('null');
      last = now;
      return settled;
    }, { intervals: [300] })
    .toBe(true);
}

/** A point where a tap lands on balloon `id` outside `other`'s box (scanned, the shapes are not boxes). */
async function pointOnlyOn(page: Page, id: string, other: Box): Promise<{ x: number; y: number }> {
  const b = await box(page, id);
  for (let fy = 0.1; fy < 0.95; fy += 0.08) {
    for (let fx = 0.1; fx < 0.95; fx += 0.08) {
      const x = b.left + (b.right - b.left) * fx;
      const y = b.top + (b.bottom - b.top) * fy;
      if (x > other.left && x < other.right && y > other.top && y < other.bottom) continue;
      if ((await balloonAt(page, x, y)) === id) return { x, y };
    }
  }
  throw new Error(`no visible part of balloon ${id} outside the other balloon`);
}

/** The caption in front where the two captions overlap (measured now: the layout may move). */
async function captionInFront(page: Page): Promise<string | null> {
  const back = await boxNow(page, 'cap-back');
  const front = await boxNow(page, 'cap-front');
  if (!back || !front) return null;
  const x = (Math.max(back.left, front.left) + Math.min(back.right, front.right)) / 2;
  const y = (Math.max(back.top, front.top) + Math.min(back.bottom, front.bottom)) / 2;
  return balloonAt(page, x, y);
}

export async function expectTapBringsBalloonToFront(page: Page, touch: boolean): Promise<void> {
  await openOverlapWork(page);
  const back = await box(page, 'cap-back');
  const front = await box(page, 'cap-front');

  // The fixture's captions overlap; the later one is in front at first.
  expect(Math.min(back.right, front.right) - Math.max(back.left, front.left), 'captions overlap').toBeGreaterThan(10);
  expect(Math.min(back.bottom, front.bottom) - Math.max(back.top, front.top), 'captions overlap').toBeGreaterThan(10);
  await expect.poll(() => captionInFront(page)).toBe('cap-front');

  // A tap on the visible part of the covered caption brings it to the front.
  const backOnly = await pointOnlyOn(page, 'cap-back', front);
  await tapAt(page, backOnly.x, backOnly.y, touch);
  await expect.poll(() => captionInFront(page)).toBe('cap-back');

  // Tapping the other one brings that one back to the front.
  const frontOnly = await pointOnlyOn(page, 'cap-front', await box(page, 'cap-back'));
  await tapAt(page, frontOnly.x, frontOnly.y, touch);
  await expect.poll(() => captionInFront(page)).toBe('cap-front');
}

export async function expectTailBoxTakesNoTap(page: Page): Promise<void> {
  await openOverlapWork(page);
  // The box of `talk` spans its body and its long tail. Scanned across it,
  // taps on the drawn balloon reach it; the empty rest of the box (beside
  // the tail) lets them through to whatever lies below.
  const talk = await box(page, 'talk');
  let onBalloon = 0;
  let through = 0;
  for (let fy = 0.05; fy < 1; fy += 0.1) {
    for (let fx = 0.05; fx < 1; fx += 0.1) {
      const hit = await balloonAt(page, talk.left + (talk.right - talk.left) * fx, talk.top + (talk.bottom - talk.top) * fy);
      if (hit === 'talk') onBalloon++;
      else through++;
    }
  }
  expect(onBalloon, 'taps on the drawn balloon reach it').toBeGreaterThan(5);
  expect(through, 'taps beside the tail pass through').toBeGreaterThan(20);
}
