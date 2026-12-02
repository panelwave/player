/**
 * Footnote Sheet (format 1.17)
 * The footnotes of one panel, opened from a footnote mark: a non-modal dialog
 * docked to the lower edge of the player, so the panel stays visible behind
 * it. Lists every footnote of the panel (number, kind, citation with its
 * place, text, link), with the activated one scrolled into view and focused.
 * Esc, the close button or a click outside closes it; focus returns to where
 * it was (the mark). Rendered by the shell only while open.
 */

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { PwIconComponent } from '../../icon/pw-icon.component';
import { FootnoteItemComponent } from './footnote-item.component';
import { footnoteText } from '../../overlays/footnote-marks/footnote-marks.component';
import { footnoteCitationLine, type ResolvedFootnote } from '../../../utils/footnote-marks';
import { renderSafeMarkdown } from '../../../utils/safe-markdown';

/** One footnote as the sheet shows it (Markdown rendered once). */
export interface FootnoteSheetItem {
  id: string;
  number: number;
  kind: 'note' | 'source';
  citationHtml: string;
  textHtml: string;
  url: string | null;
  urlLabel: string;
}

/** "https://example.org/a/b/" → "example.org/a/b" (what the link row shows). */
export function footnoteLinkLabel(url: string): string {
  const short = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return short.length > 60 ? `${short.slice(0, 59)}…` : short;
}

/** The sheet's view of resolved footnotes. */
export function footnoteSheetItems(notes: readonly ResolvedFootnote[]): FootnoteSheetItem[] {
  return notes.map((note) => ({
    id: note.id,
    number: note.number,
    kind: note.kind,
    citationHtml: inlineMarkdown(footnoteCitationLine(note)),
    textHtml: renderSafeMarkdown(note.text),
    url: note.url,
    urlLabel: note.url ? footnoteLinkLabel(note.url) : '',
  }));
}

/** A one-line Markdown fragment without the paragraph wrapper. */
function inlineMarkdown(source: string): string {
  if (!source) return '';
  return renderSafeMarkdown(source).replace(/^<p>([\s\S]*)<\/p>$/, '$1');
}

@Component({
  selector: 'pw-footnote-sheet',
  imports: [PwIconComponent, FootnoteItemComponent],
  templateUrl: './footnote-sheet.component.html',
  styleUrls: ['./footnote-sheet.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FootnoteSheetComponent implements OnChanges, AfterViewInit, OnDestroy {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly host = inject(ElementRef<HTMLElement>);

  /** The panel's footnotes (resolved, numbered). */
  @Input() notes: readonly ResolvedFootnote[] = [];

  /** The footnote the reader activated. */
  @Input() activeId: string | null = null;

  /** Optional heading (the panel's title); default "Notes & sources". */
  @Input() heading = '';

  /** Close requested (Esc, close button, click outside). */
  @Output() close = new EventEmitter<void>();

  items: FootnoteSheetItem[] = [];

  /** Where focus was when the sheet opened (the mark), restored on close. */
  private returnFocus: HTMLElement | null = null;
  private viewReady = false;

  t(key: string, params?: Record<string, unknown>): string {
    return footnoteText(this.translate, key, params);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['notes']) {
      this.items = footnoteSheetItems(this.notes ?? []);
    }
    if (this.viewReady && (changes['activeId'] || changes['notes'])) {
      queueMicrotask(() => this.focusActive());
    }
  }

  ngAfterViewInit(): void {
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    this.returnFocus = active && active !== document.body ? active : null;
    this.viewReady = true;
    queueMicrotask(() => this.focusActive());
  }

  ngOnDestroy(): void {
    const target = this.returnFocus;
    this.returnFocus = null;
    if (target && target.isConnected && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  /** A press outside the sheet closes it — except on a footnote mark, which switches the sheet. */
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: Event): void {
    const target = event.target as Element | null;
    if (!target || this.host.nativeElement.contains(target)) return;
    if (typeof target.closest === 'function' && target.closest('.pw-fn-mark')) return;
    this.close.emit();
  }

  isActive(item: FootnoteSheetItem): boolean {
    return item.id === this.activeId;
  }

  private focusActive(): void {
    const root = this.host.nativeElement as HTMLElement;
    const id = this.activeId;
    const el = (id ? root.querySelector(`[data-footnote-id="${CSS.escape(id)}"]`) : null) as HTMLElement | null;
    const target = el ?? (root.querySelector('.pw-fn-sheet') as HTMLElement | null);
    if (!target) return;
    target.scrollIntoView?.({ block: 'nearest' });
    target.focus({ preventScroll: true });
  }
}
