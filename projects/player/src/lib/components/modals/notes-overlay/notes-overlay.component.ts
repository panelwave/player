/**
 * Notes Overlay (format 1.17)
 * The reader's "Notes & sources" overview: every footnote of the work by
 * chapter, in number order, and the work's source list. Activating a note
 * goes to its panel and opens the footnote sheet there — also when the marks
 * are switched off. Follows the shell's modal contract (visible input +
 * close output); opened from the toolbar.
 */

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { PwIconComponent } from '../../icon/pw-icon.component';
import { FootnoteItemComponent } from '../footnote-sheet/footnote-item.component';
import { footnoteText } from '../../overlays/footnote-marks/footnote-marks.component';
import { footnoteLinkLabel, footnoteSheetItems, type FootnoteSheetItem } from '../footnote-sheet/footnote-sheet.component';
import type { NotesOverview } from '../../../services/footnote.service';
import { renderSafeMarkdown } from '../../../utils/safe-markdown';

interface OverviewChapterView {
  chapterId: string;
  heading: string;
  isCurrent: boolean;
  rows: (FootnoteSheetItem & { panelId: string })[];
}

interface OverviewSourceView {
  id: string;
  citationHtml: string;
  url: string | null;
  urlLabel: string;
}

@Component({
  selector: 'pw-notes-overlay',
  imports: [PwIconComponent, FootnoteItemComponent],
  templateUrl: './notes-overlay.component.html',
  styleUrls: ['./notes-overlay.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotesOverlayComponent implements OnChanges {
  private readonly translate = inject(TranslateService, { optional: true });

  @Input() visible = false;

  /** Every footnote of the work and the source list (FootnoteService.overview). */
  @Input() overview: NotesOverview = { chapters: [], sources: [] };

  /** The chapter being read (listed with a marker). */
  @Input() currentChapterId: string | null = null;

  /** The reader's footnote toggle (shown as a switch when `showToggle`). */
  @Input() marksEnabled = true;

  /** Offer the switch that hides the marks (ui.controls.showFootnotesToggle). */
  @Input() showToggle = true;

  @Output() close = new EventEmitter<void>();

  /** A note was chosen: go to its panel and open it. */
  @Output() openNote = new EventEmitter<{ chapterId: string; panelId: string; footnoteId: string }>();

  /** The switch was flipped. */
  @Output() marksEnabledChange = new EventEmitter<boolean>();

  chapters: OverviewChapterView[] = [];
  sources: OverviewSourceView[] = [];

  t(key: string, params?: Record<string, unknown>): string {
    return footnoteText(this.translate, key, params);
  }

  ngOnChanges(): void {
    const overview = this.overview ?? { chapters: [], sources: [] };
    this.chapters = overview.chapters.map((c) => ({
      chapterId: c.chapterId,
      heading: c.title ? `${this.t('chapter_n', { n: c.number })} · ${c.title}` : this.t('chapter_n', { n: c.number }),
      isCurrent: c.chapterId === this.currentChapterId,
      rows: c.panels.flatMap((p) => footnoteSheetItems(p.notes).map((item) => ({ ...item, panelId: p.panelId }))),
    }));
    this.sources = overview.sources.map((s) => ({
      id: s.id,
      citationHtml: renderSafeMarkdown(s.citation).replace(/^<p>([\s\S]*)<\/p>$/, '$1'),
      url: s.url,
      urlLabel: s.url ? footnoteLinkLabel(s.url) : '',
    }));
  }

  get empty(): boolean {
    return this.chapters.length === 0 && this.sources.length === 0;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.visible) this.close.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close.emit();
  }

  choose(chapterId: string, row: { panelId: string; id: string }): void {
    this.openNote.emit({ chapterId, panelId: row.panelId, footnoteId: row.id });
  }

  onToggle(event: Event): void {
    this.marksEnabledChange.emit((event.target as HTMLInputElement).checked);
  }
}
