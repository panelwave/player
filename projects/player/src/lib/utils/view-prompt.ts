/**
 * The first-visit sheet's dismiss state (format 1.20, concept §10.2).
 *
 * Dismissing the sheet (swipe down, tap outside, Escape) opens page view for
 * this visit, and the sheet asks again on the next visit, at most twice: after
 * the second dismissal it stops asking until the reader picks a view in the
 * menu. The count lives in localStorage under `pw-view-prompt`, for every work
 * on the device, next to the remembered choice (`PlayerPreferences.readingView`).
 */

/** localStorage key of the sheet's dismiss state. */
export const VIEW_PROMPT_STORAGE_KEY = 'pw-view-prompt';

/** After this many dismissals the sheet stops asking. */
export const VIEW_PROMPT_MAX_DISMISSALS = 2;

interface ViewPromptState {
  dismissals: number;
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** How often the reader dismissed the sheet on this device. */
export function viewPromptDismissals(): number {
  try {
    const raw = storage()?.getItem(VIEW_PROMPT_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<ViewPromptState> | null;
    const count = Number(parsed?.dismissals);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  } catch {
    return 0;
  }
}

/** May the sheet ask on this visit (fewer than two dismissals)? */
export function viewPromptAllowed(): boolean {
  return viewPromptDismissals() < VIEW_PROMPT_MAX_DISMISSALS;
}

/** The reader dismissed the sheet. */
export function recordViewPromptDismissal(): void {
  try {
    const state: ViewPromptState = { dismissals: viewPromptDismissals() + 1 };
    storage()?.setItem(VIEW_PROMPT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the sheet asks again next time.
  }
}

/** The reader picked a view (sheet or menu): the dismiss count no longer matters. */
export function clearViewPromptDismissals(): void {
  try {
    storage()?.removeItem(VIEW_PROMPT_STORAGE_KEY);
  } catch {
    // Ignore blocked storage.
  }
}
