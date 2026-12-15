/**
 * Which view a work opens in (format 1.20, concept §10.3). First match wins:
 *
 * 1. Stage mode and print renders keep their own rules (never scroll view).
 * 2. A view the host or the link names (`initialViewMode`, `?view=`); a page
 *    link opens page view.
 * 3. The reader's remembered choice, where scroll view is offered.
 * 4. The creator's start view (`startView: 'scroll' | 'page'`).
 * 5. `startView: 'ask'` (the default): the usual view, with the first-visit
 *    sheet on top.
 *
 * A panel link opens at its panel: in scroll view when step 3 or 4 says so,
 * else in panel view as before.
 */
import type { OutputPreset } from '../types';

/** A home preset's `startView`. */
export type ScrollStartView = NonNullable<OutputPreset['startView']>;

export type OpeningView = 'page' | 'panel' | 'scroll';

export interface OpeningViewInput {
  /** Scroll view is offered here (device class × home preset × host mode). */
  offered: boolean;
  /** The view the shell opens without scroll view: page view, or panel view for a panel link. */
  fallback: 'page' | 'panel';
  /** A view named by the host (`initialViewMode`) or the link (`?view=`). */
  named?: OpeningView | null;
  /** The work opens at a page link (`?page=` / `initialPageId`). */
  pageLink?: boolean;
  /** Stage mode or a print render. */
  excluded?: boolean;
  /** The reader's remembered choice (`PlayerPreferences.readingView`). */
  remembered?: 'page' | 'scroll' | null;
  /** The home format's `startView` (default `ask`). */
  startView?: ScrollStartView | null;
}

export interface OpeningViewResult {
  view: OpeningView;
  /** The first-visit sheet asks for the view (§10.2). */
  ask: boolean;
}

export function scrollOpeningView(input: OpeningViewInput): OpeningViewResult {
  const { offered, fallback } = input;
  if (input.excluded) {
    return { view: input.named && input.named !== 'scroll' ? input.named : fallback, ask: false };
  }
  if (input.pageLink) return { view: 'page', ask: false };
  if (input.named) {
    if (input.named !== 'scroll') return { view: input.named, ask: false };
    return { view: offered ? 'scroll' : fallback, ask: false };
  }
  if (!offered) return { view: fallback, ask: false };
  if (input.remembered === 'scroll') return { view: 'scroll', ask: false };
  if (input.remembered === 'page') return { view: fallback, ask: false };
  const start = input.startView ?? 'ask';
  if (start === 'scroll') return { view: 'scroll', ask: false };
  if (start === 'page') return { view: fallback, ask: false };
  return { view: fallback, ask: true };
}
