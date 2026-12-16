/**
 * Vertical scroll view loads on demand (format 1.20, concept T7).
 *
 * The strip's controller, path walker and layout are a chunk of their own
 * (`components/scroll-view/scroll-chunk.ts`); the strip, the cards and the
 * first-visit sheet are loaded by the shell's `@defer` blocks. A desktop or
 * page-view reader downloads none of it. The shell prefetches the chunk as
 * soon as scroll view is offered on the device, and at boot when the reader's
 * remembered view or the link asks for it.
 */
import type { ScrollViewController } from '../services/scroll-view.controller';

/** What `loadScrollView()` gives. */
export interface ScrollKit {
  /** The strip's state: items, current / seen / settled, append / cut / restore (provided per strip). */
  readonly ScrollViewController: typeof ScrollViewController;
}

let pending: Promise<ScrollKit> | null = null;
let loaded: ScrollKit | null = null;

/**
 * The scroll kit; fetches its chunk on first use. One request, shared by
 * every caller; a failed one is tried again by the next call.
 */
export function loadScrollView(): Promise<ScrollKit> {
  return (pending ??= import('../components/scroll-view/scroll-chunk').then(
    (kit) => (loaded = kit),
    (error: unknown) => {
      pending = null;
      console.warn('[PanelWave] Vertical scroll view could not be loaded.', error);
      throw error;
    }
  ));
}

/** The kit when its chunk has arrived, else null (the shell then waits for `loadScrollView()`). */
export function scrollKit(): ScrollKit | null {
  return loaded;
}
