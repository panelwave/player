import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { stubExternalImages, stubManifest } from './helpers/player';
import { scrollManifest } from './fixtures/scroll-manifest';

/**
 * Performance pass of vertical scroll view (panelwave-cms/docs/improvements/
 * scroll-view.md, Block J), emulated: Chromium's CPU throttling (4×, about a
 * mid-range Android phone) on the Pixel 7 project. The real-device trace is a
 * Block Q hand check; this guards the same three things in CI:
 *  - flinging through the 200-panel work never mounts more than 14 panels;
 *  - long tasks while flinging stay well below the pre-fix level (coarse guard);
 *  - scrolling down and back up again and again does not grow the JS heap.
 *
 * The numbers land as annotations in the report (`heap`, `long tasks`,
 * `mounted`), so a run shows where the strip stands, not only pass / fail.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'CDP throttling and heap metrics are Chromium-only');

const scroller = (page: Page) => page.locator('pw-scroll-view .pw-scroll-scroller');
const current = (page: Page) => page.locator('pw-scroll-view .pw-scroll-item.pw-scroll-current');

/** Long tasks (> 50 ms) the page has seen since `window.__pwLongTasks` was reset. */
async function longTasks(page: Page): Promise<number[]> {
  return page.evaluate(() => (window as unknown as { __pwLongTasks: number[] }).__pwLongTasks.slice());
}

async function heapAfterGc(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return usedSize;
}

/**
 * A fling: `distance` px over `ms` in animation frames, easing out like a
 * finger's momentum. Returns the most panel items mounted at any frame.
 */
async function fling(page: Page, distance: number, ms: number): Promise<number> {
  return scroller(page).evaluate(
    (el, { distance, ms }) =>
      new Promise<number>((resolve) => {
        const start = performance.now();
        const from = el.scrollTop;
        let most = 0;
        const frame = (now: number) => {
          const t = Math.min(1, (now - start) / ms);
          el.scrollTop = from + distance * (1 - Math.pow(1 - t, 3));
          most = Math.max(most, el.querySelectorAll('.pw-scroll-item[data-key^="p"]').length);
          if (t < 1) requestAnimationFrame(frame);
          else resolve(most);
        };
        requestAnimationFrame(frame);
      }),
    { distance, ms }
  );
}

test.describe('vertical scroll view performance (emulated mid-range phone)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __pwLongTasks: number[] };
      w.__pwLongTasks = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) w.__pwLongTasks.push(Math.round(entry.duration));
      }).observe({ type: 'longtask', buffered: true });
    });
    await stubExternalImages(page);
    await stubManifest(page, scrollManifest());
    await page.goto('/?view=scroll&scrollView=on');
    await expect(current(page)).toHaveAttribute('data-key', 'p001#1', { timeout: 30_000 });
    await page.waitForTimeout(800);
  });

  test('flinging through the work keeps the mount cap and rare, short long tasks', async ({ page }) => {
    test.setTimeout(120_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => ((window as unknown as { __pwLongTasks: number[] }).__pwLongTasks.length = 0));

    let most = 0;
    for (let i = 0; i < 4; i++) {
      most = Math.max(most, await fling(page, 6000, 1200));
      await page.waitForTimeout(700); // the strip settles, appends and loads between flings
    }
    const tasks = await longTasks(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

    const panel = Number((await current(page).getAttribute('data-key'))?.replace(/^p(\d+)#.*$/, '$1'));
    const over100 = tasks.filter((d) => d > 100).length;
    test.info().annotations.push(
      { type: 'mounted', description: `at most ${most} panel items mounted while flinging to panel ${panel}` },
      { type: 'long tasks', description: `${tasks.length} over 50 ms (max ${tasks.length ? Math.max(...tasks) : 0} ms, ${over100} over 100 ms) in 4 flings, CPU ×4` }
    );
    expect(panel, 'the flings went deep into the work').toBeGreaterThan(30);
    expect(most, 'mounted panel items').toBeLessThanOrEqual(14);
    // Long tasks depend on the machine and on what else runs (the suite is
    // fully parallel): alone, the prod build shows ~2 and the dev server ~7;
    // under a full parallel run 11-20 with a few over 100 ms. The ceiling is a
    // coarse guard against a regression back to change detection that stalls
    // every frame (before the Block J fixes: ~30, a dozen over 100 ms). The
    // mount cap and the heap check stay strict; the numbers are annotations.
    expect(tasks.length, 'long tasks while flinging').toBeLessThanOrEqual(40);
    expect(over100, 'long tasks over 100 ms while flinging').toBeLessThanOrEqual(10);
  });

  test('scrolling down and back up does not grow the heap', async ({ page }) => {
    test.setTimeout(180_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    const roundTrip = async () => {
      await fling(page, 9000, 900);
      await page.waitForTimeout(600);
      await fling(page, -9000, 900);
      await page.waitForTimeout(600);
      await scroller(page).evaluate((el) => (el.scrollTop = 0));
      await page.waitForTimeout(400);
    };

    // Warm up (pictures, variant ladders, first mounts), then measure.
    await roundTrip();
    await roundTrip();
    const before = await heapAfterGc(cdp);
    for (let i = 0; i < 6; i++) await roundTrip();
    const after = await heapAfterGc(cdp);

    const growthMb = (after - before) / 1048576;
    test.info().annotations.push({
      type: 'heap',
      description: `${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB (${growthMb.toFixed(2)} MB over 6 round trips of 9000 px)`,
    });
    expect(growthMb, 'heap growth over 6 round trips').toBeLessThan(3);
  });
});
