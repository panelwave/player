/**
 * The scroll-view chunk (format 1.20, concept T7): the strip's state — the
 * controller with its path walker and layout. The strip, the panel body, the
 * cards and the first-visit sheet are template parts the shell loads with
 * `@defer`; they land next to this file's modules in lazily fetched chunks.
 *
 * Loaded by `loadScrollView()` (`utils/scroll-loader.ts`); never import this
 * file statically, or the strip ends up in every host's first download. Its
 * modules may import from the rest of the library only what the main entry
 * exports (public API or `ɵ`-prefixed internal exports) — anything else
 * makes the bundler move the whole library into a shared chunk behind a
 * re-exporting entry file.
 */
export { ScrollViewController } from '../../services/scroll-view.controller';
// Re-exported so that the prefetch also warms the strip and its cards: the
// shell's `@defer` block then renders from modules already here.
export { ScrollViewComponent } from './scroll-view.component';
export {
  ScrollChoiceCardComponent,
  ScrollEndCardComponent,
  ScrollLockedCardComponent,
  ScrollStopCardComponent,
} from './scroll-cards.component';
