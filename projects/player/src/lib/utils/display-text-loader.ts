/**
 * Text blocks load on demand.
 *
 * The text block engine (`utils/display-text.ts`, synced from the CMS) and
 * what draws it (`components/layers/display-text-layer/display-text-lettering.ts`)
 * are a chunk of their own: a work without text blocks never downloads it.
 * The chunk is asked for
 *
 * - as soon as a manifest with a text block is loaded (`ManifestService`), so
 *   it is there before the first one is shown;
 * - by the first `pw-display-text-layer` that is rendered, for hosts that
 *   render layers without loading a manifest through the service.
 *
 * Print renders wait for it (`displayTextRuntimeSettled`) before they report
 * ready.
 *
 * The chunk may import from the rest of the library only what the public API
 * exports — anything else makes the bundler move the whole library into a
 * shared chunk behind a re-exporting entry file (the size check fails then).
 */

/** The text block chunk. */
export type DisplayTextRuntime = typeof import('../components/layers/display-text-layer/display-text-lettering');

let pending: Promise<DisplayTextRuntime> | null = null;
let runtime: DisplayTextRuntime | null = null;

const ignore = (): void => undefined;

/**
 * Fetch the text block chunk. One request, shared by every caller; a failed
 * one is tried again by the next call.
 */
export function loadDisplayTextRuntime(): Promise<DisplayTextRuntime> {
  return (pending ??= import('../components/layers/display-text-layer/display-text-lettering').then(
    (loaded) => (runtime = loaded),
    (error: unknown) => {
      pending = null;
      console.warn('[PanelWave] The text block engine could not be loaded; text blocks are not drawn.', error);
      throw error;
    },
  ));
}

/** The chunk when it is there already — a text block is then drawn at once — else null. */
export function displayTextRuntime(): DisplayTextRuntime | null {
  return runtime;
}

/** Ask for the chunk without waiting for it. */
export function preloadDisplayTextRuntime(): void {
  loadDisplayTextRuntime().catch(ignore);
}

/** Resolves once a request for the chunk that has been made is over; at once when none was made. */
export function displayTextRuntimeSettled(): Promise<void> {
  return pending ? pending.then(ignore, ignore) : Promise.resolve();
}
