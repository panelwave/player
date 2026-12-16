/**
 * First-visit sheet (format 1.20, concept §10.2)
 *
 * On a phone or tablet where the work offers vertical scroll view and opens
 * with `startView: 'ask'`, a sheet at the lower edge asks *How do you want to
 * read?* with two large cards: **Page by page** and **Vertical scroll**. The
 * cover (or first screen) stays visible above it. Picking a card emits `pick`;
 * swiping the sheet down, tapping outside it or pressing Escape emits
 * `dismiss`. The shell remembers the choice and counts dismissals
 * (`utils/view-prompt.ts`). A modal dialog: focus starts on the first card and
 * stays inside the sheet.
 */

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostBinding,
  HostListener,
  Input,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { uiText } from '../../../utils/ui-text';

export type ViewPromptChoice = 'page' | 'scroll';

/** English fallbacks (the source of the 13 translations). */
const VIEW_PROMPT_TEXT_EN: Record<string, string> = {
  'view_prompt.title': 'How do you want to read?',
  'view_prompt.page': 'Page by page',
  'view_prompt.scroll': 'Vertical scroll',
  'view_prompt.hint': 'You can switch any time in the menu.',
};

/** A downward drag longer than this (px) dismisses the sheet. */
export const VIEW_PROMPT_SWIPE_DISMISS = 64;

/** Movement below this (px) is still a tap. */
const DRAG_SLOP = 8;

let nextId = 0;

@Component({
  selector: 'pw-view-prompt',
  templateUrl: './view-prompt.component.html',
  styleUrls: ['./view-prompt.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewPromptComponent implements AfterViewInit {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly cdr = inject(ChangeDetectorRef);

  /** The reader's or the OS's reduced-motion setting: no slide-in, no snap-back animation. */
  @Input() reducedMotion = false;

  /** The reader picked a view. */
  @Output() pick = new EventEmitter<ViewPromptChoice>();

  /** Swipe down, tap outside or Escape. */
  @Output() dismiss = new EventEmitter<void>();

  @HostBinding('class.pw-motion-reduced') get motionReducedClass(): boolean {
    return this.reducedMotion;
  }

  readonly titleId = `pw-view-prompt-title-${++nextId}`;

  /** How far the sheet is dragged down (px). */
  dragY = 0;
  dragging = false;

  private pointerId: number | null = null;
  private startY = 0;
  /** A drag just ended: the click that follows it on a card is not a pick. */
  private suppressClickUntil = 0;

  t(key: string): string {
    return uiText(this.translate, key, VIEW_PROMPT_TEXT_EN[key]);
  }

  ngAfterViewInit(): void {
    queueMicrotask(() => this.focusables()[0]?.focus({ preventScroll: true }));
  }

  choose(view: ViewPromptChoice): void {
    if (Date.now() < this.suppressClickUntil) return;
    this.pick.emit(view);
  }

  onBackdrop(): void {
    this.dismiss.emit();
  }

  /** Escape dismisses; Tab and Shift+Tab stay inside the sheet. */
  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dismiss.emit();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = this.focusables();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey
      ? index <= 0 ? items.length - 1 : index - 1
      : index < 0 || index >= items.length - 1 ? 0 : index + 1;
    event.preventDefault();
    items[next].focus();
  }

  /** Focus that leaves the sheet (a screen reader's swipe, a click) comes back to the first card. */
  @HostListener('document:focusin', ['$event'])
  onDocumentFocusIn(event: FocusEvent): void {
    const target = event.target as Node | null;
    if (target && !this.host.nativeElement.contains(target)) {
      this.focusables()[0]?.focus({ preventScroll: true });
    }
  }

  onPointerDown(event: PointerEvent): void {
    if (this.pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.pointerId = event.pointerId;
    this.startY = event.clientY;
    this.dragging = false;
  }

  onPointerMove(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId) return;
    const dy = Math.max(0, event.clientY - this.startY);
    if (!this.dragging && dy < DRAG_SLOP) return;
    if (!this.dragging) {
      this.dragging = true;
      (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    }
    this.dragY = dy;
    this.cdr.markForCheck();
  }

  onPointerUp(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = null;
    if (!this.dragging) return;
    this.dragging = false;
    this.suppressClickUntil = Date.now() + 400;
    if (this.dragY >= VIEW_PROMPT_SWIPE_DISMISS) {
      this.dismiss.emit();
      return;
    }
    this.dragY = 0;
    this.cdr.markForCheck();
  }

  onPointerCancel(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.dragging = false;
    this.dragY = 0;
    this.cdr.markForCheck();
  }

  private focusables(): HTMLElement[] {
    return Array.from((this.host.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.pw-vp-card'));
  }
}
