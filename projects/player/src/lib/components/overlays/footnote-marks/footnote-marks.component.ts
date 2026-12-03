/**
 * Footnote Marks Overlay (format 1.17)
 * Draws a panel's footnote marks that sit at a point of the artwork or in the
 * panel corner (marks on a balloon are drawn by pw-speech-bubbles). Same
 * overlay contract as pw-hotspots-overlay: absolutely positioned host over
 * the panel's image box, container size from the parent, pointer events only
 * on the marks. A tap on a mark never reaches the page-turn / dead-click
 * handlers below it.
 */

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import {
  clampFootnotePoint,
  cornerMarkCenter,
  cornerMarkLabel,
  footnoteMarkWidth,
  footnotePlainText,
  type ResolvedFootnote,
} from '../../../utils/footnote-marks';
import { uiText } from '../../../utils/ui-text';

/** English fallback for the `footnotes.*` keys (see assets/i18n/en.json). */
export const FOOTNOTE_TEXT_EN: Record<string, string> = {
  mark_note: 'Footnote {{n}}',
  mark_source: 'Source {{n}}',
  mark_several: 'Footnotes {{list}}',
  note: 'Note',
  source: 'Source',
  title: 'Notes & sources',
  close: 'Close',
  open_link: 'Open link',
  notes: 'Notes',
  sources: 'Sources',
  chapter_n: 'Chapter {{n}}',
  overview_empty: 'This work has no notes or sources.',
  toggle: 'Notes',
  toggle_label: 'Show/hide the footnote marks',
  overview_open: 'Open notes & sources',
  show_marks: 'Show footnote marks',
  go_to_panel: 'Go to the panel',
};

/** Translate a `footnotes.*` UI string (English fallback). */
export function footnoteText(translate: TranslateService | null, key: string, params?: Record<string, unknown>): string {
  return uiText(translate, 'footnotes.' + key, FOOTNOTE_TEXT_EN[key], params);
}

/** One drawn mark: a single footnote at a point, or every corner footnote of the panel. */
export interface FootnoteMarkView {
  key: string;
  /** The footnote the mark opens (the first one for the corner mark). */
  footnoteId: string;
  /** Every footnote the mark stands for. */
  ids: string[];
  label: string;
  ariaLabel: string;
  title: string;
  /** Centre in container units. */
  left: number;
  top: number;
}

@Component({
  selector: 'pw-footnote-marks',
  imports: [],
  templateUrl: './footnote-marks.component.html',
  styleUrls: ['./footnote-mark.css', './footnote-marks.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FootnoteMarksComponent implements OnChanges {
  private readonly translate = inject(TranslateService, { optional: true });

  /** The footnotes this overlay draws (their place: point or corner — balloon ones fall back here). */
  @Input() notes: readonly ResolvedFootnote[] = [];

  /** Image box size: px in panel / page view, world units in canvas view. */
  @Input() containerWidth = 0;
  @Input() containerHeight = 0;

  /** The visible part of the image box (a framed placement's frame), normalized. */
  @Input() visibleX = 0;
  @Input() visibleY = 0;
  @Input() visibleW = 1;
  @Input() visibleH = 1;

  /** Mark height in container units. */
  @Input() markSize = 20;

  /** Distance of the corner mark from the frame edge, container units (panel border + 6 px). */
  @Input() inset = 8;

  /** Right-to-left work: the corner mark sits bottom-left. */
  @Input() rtl = false;

  /** False: render-only (no tab stops, no clicks). */
  @Input() interactive = true;

  /** The footnote whose sheet is open (its mark shows as expanded). */
  @Input() activeId: string | null = null;

  /** A mark was activated (click / tap / Enter / Space): the footnote to open. */
  @Output() footnoteActivate = new EventEmitter<string>();

  marks: FootnoteMarkView[] = [];

  ngOnChanges(): void {
    this.marks = this.computeMarks();
  }

  t(key: string, params?: Record<string, unknown>): string {
    return footnoteText(this.translate, key, params);
  }

  isActive(mark: FootnoteMarkView): boolean {
    return !!this.activeId && mark.ids.includes(this.activeId);
  }

  activate(mark: FootnoteMarkView, event: Event): void {
    event.stopPropagation();
    if (!this.interactive) return;
    event.preventDefault();
    this.footnoteActivate.emit(mark.footnoteId);
  }

  /** Pointer / touch starts on a mark must not start a pan, swipe or canvas tap. */
  stop(event: Event): void {
    event.stopPropagation();
  }

  private computeMarks(): FootnoteMarkView[] {
    const w = this.containerWidth;
    const h = this.containerHeight;
    if (!(w > 0 && h > 0) || !this.notes?.length) return [];
    const win = this.window();
    const size = Math.max(1, this.markSize);
    const marks: FootnoteMarkView[] = [];
    const corner: ResolvedFootnote[] = [];

    for (const note of this.notes) {
      const place = note.place.type === 'bubble' ? note.fallbackPlace : note.place;
      if (place.type !== 'point') {
        corner.push(note);
        continue;
      }
      const label = String(note.number);
      const halfX = footnoteMarkWidth(label, size) / 2 / w;
      const halfY = size / 2 / h;
      const p = clampFootnotePoint(place.x, place.y, win, halfX, halfY);
      marks.push({
        key: note.id,
        footnoteId: note.id,
        ids: [note.id],
        label,
        ariaLabel: this.t(note.kind === 'source' ? 'mark_source' : 'mark_note', { n: note.number }),
        title: footnotePlainText(note),
        left: p.x * w,
        top: p.y * h,
      });
    }

    if (corner.length) {
      const numbers = corner.map((n) => n.number);
      const label = cornerMarkLabel(numbers);
      const width = footnoteMarkWidth(label, size);
      const frameW = win.w * w;
      const frameH = win.h * h;
      const c = cornerMarkCenter(frameW, frameH, size, this.inset, this.rtl);
      // The label can be wider than the disc: keep it inside the frame.
      const dx = width > size ? (this.rtl ? (width - size) / 2 : -(width - size) / 2) : 0;
      const single = corner.length === 1 ? corner[0] : null;
      marks.push({
        key: 'corner',
        footnoteId: corner[0].id,
        ids: corner.map((n) => n.id),
        label,
        ariaLabel: single
          ? this.t(single.kind === 'source' ? 'mark_source' : 'mark_note', { n: single.number })
          : this.t('mark_several', { list: numbers.join(', ') }),
        title: corner.map((n) => `${n.number} ${footnotePlainText(n, 80)}`).join('\n'),
        left: win.x * w + c.x + dx,
        top: win.y * h + c.y,
      });
    }
    return marks;
  }

  private window(): { x: number; y: number; w: number; h: number } {
    const f = (v: number, fallback: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
    const x = f(this.visibleX, 0);
    const y = f(this.visibleY, 0);
    return { x, y, w: Math.max(0.001, Math.min(1 - x, f(this.visibleW, 1))), h: Math.max(0.001, Math.min(1 - y, f(this.visibleH, 1))) };
  }
}
