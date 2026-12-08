/**
 * Sound Credits (format 1.18)
 * The sheet that names the sounds of a work and where they come from: per
 * sound its title and author, the licence and the source as links, and what
 * was changed. Required credits (the licence demands them, CC BY) come first.
 * After the sounds, the voices from a voice library (format 1.19
 * `meta.voice_credits`): the voice's name, who shared it and their page.
 *
 * A modal dialog like the player's other sheets — Esc, the close button or a
 * press on the backdrop closes it — that lies over the sheet it was opened
 * from (Settings, Contents): while it is open no key reaches that sheet or
 * the story, Tab stays inside it, and closing it puts the focus back where
 * it was. A long list scrolls inside the sheet — it is the dialog itself
 * that scrolls, so the arrow and page keys work wherever the focus is in it.
 *
 * Part of the sound-credits chunk (`sound-credits-sheet.ts`): the shell
 * creates it when a reader opens it. It may import from the rest of the
 * library only what the public API exports (see `utils/sound-credits.ts`).
 */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { PwIconComponent } from '../../icon/pw-icon.component';
import { addressLabel, licenseLabel, type SoundCredit } from './sound-credits-list';

/** English fallback for the `sound_credits.*` keys (see assets/i18n/en.json). */
export const SOUND_CREDITS_TEXT_EN: Record<string, string> = {
  title: 'Sound credits',
  close: 'Close',
  by: 'by {{author}}',
  license: 'Licence',
  source: 'Source',
  changes: 'Changes',
  untitled: 'Untitled sound',
  voice: 'Voice',
};

/** A credit with the texts of its two links. */
interface CreditRow extends SoundCredit {
  licenseText: string;
  sourceText: string;
}

@Component({
  selector: 'pw-sound-credits',
  imports: [PwIconComponent],
  templateUrl: './sound-credits.component.html',
  styleUrls: ['./sound-credits.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(click)': 'onBackdrop($event)' },
})
export class SoundCreditsComponent implements AfterViewInit, OnDestroy {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  rows: CreditRow[] = [];

  /** The credits to list, in their order (`soundCredits(manifest)`). */
  @Input() set credits(credits: readonly SoundCredit[] | null | undefined) {
    this.rows = (credits ?? []).map((credit) => ({
      ...credit,
      licenseText: licenseLabel(credit.license) || (credit.licenseUrl ? addressLabel(credit.licenseUrl) : ''),
      sourceText: credit.sourceUrl ? addressLabel(credit.sourceUrl) : credit.source,
    }));
  }

  /** Close requested (Esc, close button, press on the backdrop). */
  @Output() close = new EventEmitter<void>();

  /** Where the focus was when the sheet opened (its entry), restored on close. */
  private returnFocus: HTMLElement | null = null;

  /**
   * Every key press while the sheet is open, before anyone else sees it
   * (capture on the window): the sheet below and the story stay still.
   */
  private readonly onKeydown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close.emit();
    } else if (event.key === 'Tab') {
      this.keepFocusInside(event);
    }
  };

  constructor() {
    window.addEventListener('keydown', this.onKeydown, true);
  }

  ngAfterViewInit(): void {
    const active = document.activeElement as HTMLElement | null;
    this.returnFocus = active && active !== document.body ? active : null;
    this.box?.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    window.removeEventListener('keydown', this.onKeydown, true);
    const target = this.returnFocus;
    this.returnFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }

  /** Translate a `sound_credits.*` UI string (English fallback). */
  t(key: string, params?: Record<string, unknown>): string {
    const full = 'sound_credits.' + key;
    const value = this.translate?.instant(full, params) as unknown;
    if (typeof value === 'string' && value !== full) return value;
    return (SOUND_CREDITS_TEXT_EN[key] ?? key).replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name: string) => String(params?.[name] ?? ''));
  }

  onBackdrop(event: Event): void {
    if (event.target === this.host) this.close.emit();
  }

  private get box(): HTMLElement | null {
    return this.host.querySelector('[role=dialog]');
  }

  /** Tab from the last control goes to the first, Shift+Tab from the first to the last. */
  private keepFocusInside(event: KeyboardEvent): void {
    const box = this.box;
    const stops = Array.from(box?.querySelectorAll<HTMLElement>('a[href],button') ?? []);
    const edge = stops[event.shiftKey ? 0 : stops.length - 1];
    const active = document.activeElement;
    if (!box || !edge) return;
    if (active === edge || !box.contains(active) || (event.shiftKey && active === box)) {
      event.preventDefault();
      stops[event.shiftKey ? stops.length - 1 : 0].focus();
    }
  }
}
