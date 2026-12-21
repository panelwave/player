/**
 * The reading arrow chunk is loaded on demand: one request, the engine behind
 * it, and the viewport's copy of the shortest on-screen length.
 */
import {
  READING_ARROW_MIN_SCREEN_PX,
  loadReadingArrowsRuntime,
  readingArrowsRuntime,
  readingArrowsRuntimeSettled,
} from './reading-arrows-loader';

describe('reading-arrows-loader', () => {
  it('loads the chunk once and hands it out at once afterwards', async () => {
    const first = loadReadingArrowsRuntime();
    expect(loadReadingArrowsRuntime()).toBe(first);
    const runtime = await first;
    expect(typeof runtime.layoutReadingArrows).toBe('function');
    // (a module namespace has no toString: Jasmine cannot print it, so no toBe)
    expect(readingArrowsRuntime() === runtime).toBeTrue();
    await expectAsync(readingArrowsRuntimeSettled()).toBeResolved();
  });

  it("keeps the viewport's shortest arrow equal to the engine's", async () => {
    const runtime = await loadReadingArrowsRuntime();
    expect(READING_ARROW_MIN_SCREEN_PX).toBe(runtime.READING_ARROW_MIN_SCREEN_PX);
  });
});
