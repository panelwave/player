/**
 * Closing page (format 1.24) — what every host loads.
 *
 * The page itself (`pw-closing-page`, its view model and its texts) is a lazy
 * chunk (`components/closing-page/`), rendered by the
 * shell's `@defer` blocks: a work without a closing page never downloads it.
 * The main bundle keeps only this file: whether a work has a closing page
 * and the host API types. Address checks and the share address live in the
 * chunk (`closing-view.ts`).
 *
 * The player never talks to a payment provider or a mail service: a section
 * opens an https address in a new tab, or hands an action to the host
 * (`closingAction`), which says up front what it handles (`closingHost`).
 */
import type { Closing, LocalizedString, PanelWaveManifest } from '../types';

/** What the host handles itself; the rest falls back to the manifest's addresses. */
export interface ClosingHost {
  /** Checkout mode: the host opens a payment for the amount the reader picked. */
  support?: boolean;
  /** Newsletter form: the host takes the address and runs the double opt-in. */
  newsletter?: boolean;
  /** Feedback form: the host stores the rating and text. */
  feedback?: boolean;
}

/** What the reader did on the closing page (`closingAction` output). */
export type ClosingActionEvent =
  | { action: 'support'; amount?: number; currency?: string; tierFrom?: number; url?: string }
  | { action: 'share'; target: string }
  | { action: 'newsletter'; email?: string; url?: string }
  | { action: 'feedback'; rating?: number; text?: string; email?: string; url?: string }
  | { action: 'link'; url: string }
  | { action: 'made_with'; url: string };

/** The kinds of `ClosingActionEvent`. */
export type ClosingActionKind = ClosingActionEvent['action'];

/** The host's answer to a form or checkout action (`closingResult()`). */
export interface ClosingResult {
  action: 'support' | 'newsletter' | 'feedback';
  ok: boolean;
  /** Shown to the reader instead of the player's own text. */
  message?: string;
  /** Newsletter: a confirmation e-mail is on its way (double opt-in); the page asks the reader to confirm. */
  confirm?: boolean;
}

const said = (value: LocalizedString | undefined): boolean =>
  !!value && typeof value === 'object' && Object.values(value).some((text) => typeof text === 'string' && text.trim() !== '');

/**
 * Does the closing block have something to show besides the invitation to
 * build a work (`madeWith`)? Only then does the work end with a closing page.
 */
export function closingHasContent(closing: Closing | null | undefined): boolean {
  if (!closing || typeof closing !== 'object') return false;
  return (
    said(closing.headline) ||
    said(closing.body) ||
    !!closing.support ||
    !!closing.share ||
    !!closing.newsletter ||
    !!closing.feedback ||
    (Array.isArray(closing.links) && closing.links.length > 0)
  );
}

/** The manifest's closing block when the work ends with a closing page, else null. */
export function manifestClosing(manifest: Pick<PanelWaveManifest, 'closing'> | null | undefined): Closing | null {
  const closing = manifest?.closing;
  return closingHasContent(closing) ? (closing as Closing) : null;
}
