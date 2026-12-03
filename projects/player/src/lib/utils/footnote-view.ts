/**
 * Footnote marks of one panel as a view draws them (format 1.17): marks on a
 * balloon go to pw-speech-bubbles, the rest (marks at a point, in the corner,
 * and balloon marks whose balloon is not shown) to pw-footnote-marks.
 *
 * A balloon is shown when the reader's speech toggle is on and the effective
 * panel (variants applied) has that bubble with some text — pw-speech-bubbles
 * skips bubbles without text, and the player never hides bubbles by
 * `visibleIf`.
 */
import type { Panel } from '../types';
import { footnotePlainText, type ResolvedFootnote } from './footnote-marks';

/** A footnote mark on a balloon, drawn by pw-speech-bubbles on the balloon body's outline. */
export interface BubbleFootnoteMark {
  /** The footnote the mark opens. */
  footnoteId: string;
  label: string;
  ariaLabel: string;
  title?: string;
}

export interface PanelFootnoteView {
  /** Balloon marks: bubble id → its marks, in footnote order. */
  bubbles: ReadonlyMap<string, readonly BubbleFootnoteMark[]>;
  /** Point and corner marks (incl. balloon marks whose balloon is not shown). */
  others: readonly ResolvedFootnote[];
}

const EMPTY_VIEW: PanelFootnoteView = Object.freeze({ bubbles: new Map(), others: [] });

/** Bubble ids of a panel that pw-speech-bubbles draws (a bubble without any text is skipped). */
export function shownBubbleIds(panel: Panel | null | undefined, speechEnabled: boolean): Set<string> {
  const ids = new Set<string>();
  if (!speechEnabled || !panel?.speechBubbles) return ids;
  for (const bubble of panel.speechBubbles) {
    const text = bubble?.text;
    if (bubble?.id && text && typeof text === 'object' && Object.values(text).some((v) => typeof v === 'string' && v !== '')) {
      ids.add(bubble.id);
    }
  }
  return ids;
}

/** Split a panel's resolved footnotes into balloon marks and point / corner marks. */
export function splitFootnotesForView(
  notes: readonly ResolvedFootnote[] | null | undefined,
  panel: Panel | null | undefined,
  speechEnabled: boolean,
  ariaLabel: (note: ResolvedFootnote) => string,
): PanelFootnoteView {
  if (!notes?.length) return EMPTY_VIEW;
  const shown = shownBubbleIds(panel, speechEnabled);
  const bubbles = new Map<string, BubbleFootnoteMark[]>();
  const others: ResolvedFootnote[] = [];
  for (const note of notes) {
    if (note.place.type === 'bubble' && shown.has(note.place.bubbleId)) {
      const list = bubbles.get(note.place.bubbleId) ?? [];
      list.push({ footnoteId: note.id, label: String(note.number), ariaLabel: ariaLabel(note), title: footnotePlainText(note) });
      bubbles.set(note.place.bubbleId, list);
    } else {
      others.push(note);
    }
  }
  return { bubbles, others };
}

/**
 * Per-panel memo of splitFootnotesForView, so template bindings get the same
 * objects until the notes, the panel, the speech toggle or the UI language
 * change (a new Map every change detection would re-render the balloons).
 */
export class FootnoteViewCache {
  private entries = new Map<string, { notes: unknown; panel: unknown; speech: boolean; lang: string; view: PanelFootnoteView }>();

  get(
    panelId: string,
    notes: readonly ResolvedFootnote[] | null | undefined,
    panel: Panel | null | undefined,
    speechEnabled: boolean,
    lang: string,
    ariaLabel: (note: ResolvedFootnote) => string,
  ): PanelFootnoteView {
    const hit = this.entries.get(panelId);
    if (hit && hit.notes === notes && hit.panel === panel && hit.speech === speechEnabled && hit.lang === lang) {
      return hit.view;
    }
    const view = splitFootnotesForView(notes, panel, speechEnabled, ariaLabel);
    this.entries.set(panelId, { notes, panel, speech: speechEnabled, lang, view });
    if (this.entries.size > 200) this.entries.delete(this.entries.keys().next().value as string);
    return view;
  }

  clear(): void {
    this.entries.clear();
  }
}
