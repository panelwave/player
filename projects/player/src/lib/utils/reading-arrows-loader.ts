/**
 * Reading arrows load on demand.
 *
 * The reading arrow engine (`utils/reading-arrows.ts`, synced from the CMS)
 * is a chunk of its own: a work without reading arrows never downloads it.
 * The chunk is asked for
 *
 * - as soon as a manifest with a reading arrow is loaded (`ManifestService`),
 *   so it is there before the first page with arrows is shown;
 * - by the first `pw-reading-arrows` with arrows to draw, for hosts that
 *   render pages without loading a manifest through the service.
 *
 * Print renders wait for it (`readingArrowsRuntimeSettled`) before they report
 * ready.
 *
 * The chunk may import from the rest of the library only what the public API
 * exports — anything else makes the bundler move the whole library into a
 * shared chunk behind a re-exporting entry file (the size check fails then).
 * Nothing in the main bundle may import a value from `reading-arrows.ts`
 * either, or the engine stays in the main bundle.
 */

/** The reading arrow chunk. */
export type ReadingArrowsRuntime = typeof import('./reading-arrows');

/**
 * The shortest a reading arrow is drawn on screen, in CSS px: a copy of the
 * engine's `READING_ARROW_MIN_SCREEN_PX` for the viewport, which needs it
 * before the chunk is there (a spec keeps the two equal).
 */
export const READING_ARROW_MIN_SCREEN_PX = 14;

let pending: Promise<ReadingArrowsRuntime> | null = null;
let runtime: ReadingArrowsRuntime | null = null;

const ignore = (): void => undefined;

/**
 * Fetch the reading arrow chunk. One request, shared by every caller; a
 * failed one is tried again by the next call.
 */
export function loadReadingArrowsRuntime(): Promise<ReadingArrowsRuntime> {
  return (pending ??= import('./reading-arrows').then(
    (loaded) => (runtime = loaded),
    (error: unknown) => {
      pending = null;
      console.warn('[PanelWave] The reading arrow engine could not be loaded; reading arrows are not drawn.', error);
      throw error;
    },
  ));
}

/** The chunk when it is there already — arrows are then drawn at once — else null. */
export function readingArrowsRuntime(): ReadingArrowsRuntime | null {
  return runtime;
}

/** Ask for the chunk without waiting for it. */
export function preloadReadingArrowsRuntime(): void {
  loadReadingArrowsRuntime().catch(ignore);
}

/** Resolves once a request for the chunk that has been made is over; at once when none was made. */
export function readingArrowsRuntimeSettled(): Promise<void> {
  return pending ? pending.then(ignore, ignore) : Promise.resolve();
}
