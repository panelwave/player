/**
 * Closing page (format 1.24) — `pw-closing-page`.
 *
 * The page from the creator after the last panel: a thank-you, a call to
 * support the work with its steps and perks, share buttons, a newsletter
 * invitation, a way to send feedback, further links, and the invitation to
 * build a work with PanelWave. Sections in the fixed order of the format.
 *
 * Two places:
 * - page view and panel view: a layer over the last panel (the shell's
 *   `@defer`), with a Back button; Esc and Back (arrow key, toolbar) are the
 *   shell's and close it. The focus moves to the headline when it opens.
 * - vertical scroll view (`inline`): below the strip's end card, in the flow.
 *
 * The page never talks to a payment provider or a mail service: buttons open
 * https addresses in a new tab (`rel="noopener noreferrer"`), and every action
 * is tracked here (`closing_action`) and goes out through `action` (the shell
 * hands it to the host). `closing_view` is the shell's (once per session).
 *
 * Forms (stage 1b): where the host takes them (`closingHost`), the newsletter
 * and feedback sections are forms. The page checks what it can (address,
 * consent box, a rating or a text), hands the entry to the host
 * (`action`: newsletter { email } / feedback { rating, text, email }) and
 * waits for its answer (`result`); the tracking never carries what the reader
 * wrote. A filled honeypot field is answered with the thank-you and sent
 * nowhere.
 *
 * The component is a lazy chunk of its own (the shell's `@defer` blocks): a
 * work without a closing page never downloads it. It may import from the rest
 * of the library only what the public API exports (see `utils/closing-page.ts`).
 */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import type { PanelWaveManifest } from '../../types';
import { TrackingService } from '../../services/tracking.service';
import { PwIconComponent } from '../icon/pw-icon.component';
import { qrModules } from '../../utils/qr';
import { uiText } from '../../utils/ui-text';
import { resolveLocalizedString } from '../../utils/locale-utils';
import { manifestClosing, type ClosingActionEvent, type ClosingHost, type ClosingResult } from '../../utils/closing-page';
import { openShareService, type SharePlatform } from '../../utils/share-targets';
import { closingShareUrl, closingView, formatAmount, type ClosingTierView, type ClosingView } from './closing-view';

/** English fallback for the `closing.*` keys (see assets/i18n/en.json). */
export const CLOSING_TEXT_EN: Record<string, string> = {
  thanks: 'Thank you for reading',
  back: 'Back to the story',
  support_title: 'Support this work',
  support: 'Support',
  any_amount: 'Any amount',
  from_amount: 'From {{amount}}',
  suggested: 'Suggested: {{amount}}',
  in_production: 'In production',
  share_title: 'Share',
  share_native: 'Share…',
  copy_link: 'Copy link',
  copied: 'Link copied',
  qr_show: 'QR code',
  qr_hide: 'Hide QR code',
  qr_label: 'QR code of the link to this work',
  newsletter_title: 'Newsletter',
  subscribe: 'Subscribe',
  feedback_title: 'Feedback',
  write_feedback: 'Write feedback',
  links_title: 'More',
  made_with: 'Want to build a work like this? See panelwave.org.',
  made_with_button: 'Go to panelwave.org',
  new_tab: '(opens in a new tab)',
  result_ok: 'Thank you!',
  result_error: 'That did not work. Please try again.',
  email_label: 'Your e-mail address',
  email_optional: 'Your e-mail address (optional, if you would like an answer)',
  email_invalid: 'Please enter a valid e-mail address.',
  consent_needed: 'Please tick the box to agree.',
  privacy: 'Privacy policy',
  send: 'Send',
  sending: 'Sending…',
  newsletter_confirm: 'Almost done: please confirm the link in the e-mail we have just sent you.',
  newsletter_done: 'Thank you! You are on the list.',
  rating_label: 'Your rating',
  stars: '{{count}} of 5 stars',
  message_label: 'Your message',
  feedback_empty: 'Give a rating or write a few words.',
  feedback_done: 'Thank you! Your message goes straight to the creator.',
};

/** A plausible e-mail address (the host checks it again). */
const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/;
/** Longest feedback text (the API's limit). */
export const FEEDBACK_MAX = 2000;
/** How long the page waits for the host's answer before it lets the reader try again. */
const RESULT_TIMEOUT_MS = 30000;

/** Where a form is: being filled in, sent and waiting for the host, done, or failed. */
export type ClosingFormState = 'idle' | 'sending' | 'done' | 'error';

/** Labels of the share buttons: the share dialog's keys where it has one. */
const SHARE_LABEL_KEYS: Record<SharePlatform, [string, string]> = {
  native: ['closing.share_native', 'Share…'],
  twitter: ['share.twitter', 'Twitter'],
  facebook: ['share.facebook', 'Facebook'],
  reddit: ['share.reddit', 'Reddit'],
  email: ['share.email', 'Email'],
  copy: ['closing.copy_link', 'Copy link'],
  qr: ['closing.qr_show', 'QR code'],
};

let nextId = 0;

@Component({
  selector: 'pw-closing-page',
  imports: [PwIconComponent],
  templateUrl: './closing-page.component.html',
  styleUrls: ['./closing-page.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.pw-closing-inline]': 'inline',
    '[class.pw-closing-layer]': '!inline',
    '[class.pw-closing-reduced-motion]': 'reducedMotion',
  },
})
export class ClosingPageComponent implements OnChanges, AfterViewInit, OnDestroy {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly tracking = inject(TrackingService, { optional: true });
  private readonly hostElement: HTMLElement = inject(ElementRef).nativeElement;

  /**
   * The work: its closing block, title (shared when the creator wrote no
   * share text), default language (fallback of every text), and the
   * `distribution` addresses (canonical: what is shared; checkout: checkout
   * mode's fallback). The shell passes the manifest whole, so its template
   * (part of the entry bundle) stays short.
   */
  @Input() manifest: PanelWaveManifest | null | undefined = null;
  /** The reader's language. */
  @Input() locale = 'en-US';
  /** The cover, shown small beside the headline (layer only). */
  @Input() coverUrl = '';
  /**
   * The host's share address. Without one: `distribution.canonical`, else
   * this page's address without the reading position. The page adds the
   * reader's language (`?lang=`).
   */
  @Input() shareUrl: string | null | undefined = '';
  /** What the host handles itself. */
  @Input() host: ClosingHost | null = null;
  /** In the vertical scroll view's flow, below the end card: no Back button, no cover. */
  @Input() inline = false;
  @Input() reducedMotion = false;
  /** The host's last answer to a form or checkout action (`closingResult()`). */
  @Input() result: ClosingResult | null = null;

  /** The reader wants to go back to the last panel (layer only). */
  @Output() back = new EventEmitter<void>();
  /** Something the reader did on the page (already tracked as `closing_action`). */
  @Output() action = new EventEmitter<ClosingActionEvent>();
  /** The page was rendered (the shell sends `closing_view` once per session). */
  @Output() shown = new EventEmitter<void>();

  view: ClosingView | null = null;
  /** The work's title in the reader's language. */
  workTitle = '';
  /** The address the share buttons share ('' = no share section). */
  shareLink = '';
  readonly titleId = `pw-closing-title-${nextId}`;
  readonly ratingName = `pw-closing-rating-${nextId++}`;

  /** The QR code of the share address is shown. */
  qrOpen = false;
  qrPath = '';
  qrSize = 0;
  /** "Link copied" is shown. */
  copied = false;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  readonly starValues = [1, 2, 3, 4, 5];
  readonly feedbackMax = FEEDBACK_MAX;
  /** The newsletter form. */
  nlEmail = '';
  nlConsent = false;
  nlTrap = '';
  nlState: ClosingFormState = 'idle';
  /** What is wrong with the entry ('' = nothing), shown under the form. */
  nlProblem = '';
  /** The feedback form. */
  fbRating = 0;
  fbText = '';
  fbEmail = '';
  fbTrap = '';
  fbState: ClosingFormState = 'idle';
  fbProblem = '';
  private readonly waiting: Partial<Record<'newsletter' | 'feedback', ReturnType<typeof setTimeout>>> = {};
  private lastResult: ClosingResult | null = null;

  ngOnChanges(): void {
    const manifest = this.manifest;
    const closing = manifestClosing(manifest);
    const defaultLocale = manifest?.meta?.default_locale || this.locale;
    const distribution = manifest?.distribution;
    this.workTitle = resolveLocalizedString(manifest?.meta?.title, this.locale, defaultLocale);
    this.shareLink = closingShareUrl(
      this.shareUrl || distribution?.canonical,
      typeof location !== 'undefined' ? location.href : '',
      this.locale,
    );
    this.view = closing
      ? closingView(closing, {
          locale: this.locale,
          defaultLocale,
          host: this.host,
          checkoutUrl: distribution?.checkout?.url ?? null,
          shareUrl: this.shareLink,
        })
      : null;
    if (this.qrOpen) this.buildQr();
    if (this.result !== this.lastResult) {
      this.lastResult = this.result;
      this.takeResult(this.result);
    }
  }

  ngAfterViewInit(): void {
    this.shown.emit();
    // The layer takes the focus to its headline, so a screen reader starts
    // there and Tab continues into the page.
    if (!this.inline) {
      this.hostElement.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    }
  }

  ngOnDestroy(): void {
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    for (const timer of Object.values(this.waiting)) clearTimeout(timer);
  }

  /** A `closing.*` UI string (English fallback). */
  t(key: string, params?: Record<string, unknown>): string {
    return uiText(this.translate, 'closing.' + key, CLOSING_TEXT_EN[key], params);
  }

  /** The host's answer for a section, as the text to show ('' = none). */
  resultText(action: ClosingResult['action']): string {
    const result = this.result;
    if (!result || result.action !== action) return '';
    if (result.message?.trim()) return result.message.trim();
    if (result.ok && action === 'newsletter' && result.confirm) return this.t('newsletter_confirm');
    return this.t(result.ok ? 'result_ok' : 'result_error');
  }

  /** What a form says under its button: sending, the thank-you, or the error ('' while it is filled in). */
  formStatus(form: 'newsletter' | 'feedback'): string {
    const state = form === 'newsletter' ? this.nlState : this.fbState;
    if (state === 'sending') return this.t('sending');
    if (state === 'idle') return '';
    const result = this.result?.action === form && this.result.ok === (state === 'done') ? this.result : null;
    if (result?.message?.trim()) return result.message.trim();
    if (state === 'error') return this.t('result_error');
    if (form === 'feedback') return this.t('feedback_done');
    return this.t(result?.confirm ? 'newsletter_confirm' : 'newsletter_done');
  }

  /** The newsletter form was sent. */
  onNewsletterSubmit(event?: Event): void {
    event?.preventDefault();
    if (this.nlState === 'sending' || this.nlState === 'done') return;
    const email = this.nlEmail.trim();
    if (!EMAIL_RE.test(email)) return this.problem('newsletter', this.t('email_invalid'));
    if (!this.nlConsent) return this.problem('newsletter', this.t('consent_needed'));
    if (this.nlTrap.trim()) return this.pretendSent('newsletter');
    this.nlProblem = '';
    this.nlState = 'sending';
    this.wait('newsletter');
    this.send({ action: 'newsletter', email });
  }

  /** The feedback form was sent. */
  onFeedbackSubmit(event?: Event): void {
    event?.preventDefault();
    if (this.fbState === 'sending' || this.fbState === 'done') return;
    const stars = !!this.view?.feedbackForm?.stars;
    const rating = stars && this.fbRating >= 1 && this.fbRating <= 5 ? this.fbRating : 0;
    const text = this.fbText.trim().slice(0, FEEDBACK_MAX);
    const email = this.fbEmail.trim();
    if (!rating && !text) return this.problem('feedback', this.t('feedback_empty'));
    if (email && !EMAIL_RE.test(email)) return this.problem('feedback', this.t('email_invalid'));
    if (this.fbTrap.trim()) return this.pretendSent('feedback');
    this.fbProblem = '';
    this.fbState = 'sending';
    this.wait('feedback');
    this.send({ action: 'feedback', ...(rating ? { rating } : {}), ...(text ? { text } : {}), ...(email ? { email } : {}) });
  }

  setRating(value: number): void {
    this.fbRating = value;
    if (this.fbProblem) this.fbProblem = '';
  }

  /** Input handlers (the chunk carries no forms module). */
  inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement | null)?.value ?? '';
  }

  inputChecked(event: Event): boolean {
    return !!(event.target as HTMLInputElement | null)?.checked;
  }

  private problem(form: 'newsletter' | 'feedback', message: string): void {
    if (form === 'newsletter') this.nlProblem = message;
    else this.fbProblem = message;
    this.cdr.markForCheck();
  }

  /** A filled honeypot: look done, send nothing. */
  private pretendSent(form: 'newsletter' | 'feedback'): void {
    if (form === 'newsletter') this.nlState = 'done';
    else this.fbState = 'done';
    this.cdr.markForCheck();
  }

  /** Wait for the host's answer; without one the reader may try again. */
  private wait(form: 'newsletter' | 'feedback'): void {
    clearTimeout(this.waiting[form]);
    this.waiting[form] = setTimeout(() => {
      delete this.waiting[form];
      if (form === 'newsletter' && this.nlState === 'sending') this.nlState = 'error';
      if (form === 'feedback' && this.fbState === 'sending') this.fbState = 'error';
      this.cdr.markForCheck();
    }, RESULT_TIMEOUT_MS);
  }

  /** The host answered: done (the form gives way to the thank-you) or failed (the entry stays). */
  private takeResult(result: ClosingResult | null): void {
    if (!result || (result.action !== 'newsletter' && result.action !== 'feedback')) return;
    clearTimeout(this.waiting[result.action]);
    delete this.waiting[result.action];
    const state: ClosingFormState = result.ok ? 'done' : 'error';
    if (result.action === 'newsletter') this.nlState = state;
    else this.fbState = state;
  }

  amount(value: number): string {
    return formatAmount(value, this.view?.support?.currency ?? '', this.locale);
  }

  /** A step's title: the creator's, else "Any amount" / "From €6". */
  tierTitle(tier: ClosingTierView): string {
    if (tier.title) return tier.title;
    return tier.from <= 0 ? this.t('any_amount') : this.t('from_amount', { amount: this.amount(tier.from) });
  }

  shareLabel(target: SharePlatform): string {
    if (target === 'qr' && this.qrOpen) return this.t('qr_hide');
    if (target === 'copy' && this.copied) return this.t('copied');
    const [key, english] = SHARE_LABEL_KEYS[target];
    return uiText(this.translate, key, english);
  }

  shareIcon(target: SharePlatform): string {
    switch (target) {
      case 'native':
        return 'lucideShare2';
      case 'email':
        return 'lucideMail';
      case 'copy':
        return this.copied ? 'lucideCheck' : 'lucideClipboard';
      case 'qr':
        return 'lucideLayoutGrid';
      default:
        return 'lucideExternalLink';
    }
  }

  /** Support link clicked (the anchor opens the page itself). */
  onSupport(url: string, tierFrom?: number): void {
    this.send({ action: 'support', url, ...(tierFrom !== undefined ? { tierFrom } : {}) });
  }

  onLink(kind: 'newsletter' | 'feedback', url: string): void {
    this.send({ action: kind, url });
  }

  onExtraLink(url: string): void {
    this.send({ action: 'link', url });
  }

  onMadeWith(url: string): void {
    this.send({ action: 'made_with', url });
  }

  /**
   * Track the action (`closing_action`: the action, the share target, the
   * step — never an address, an amount or a text) and hand it on.
   */
  private send(event: ClosingActionEvent): void {
    this.tracking?.track('closing_action', {
      action: event.action,
      ...(event.action === 'share' ? { target: event.target } : {}),
      ...(event.action === 'support' && event.tierFrom !== undefined ? { tierFrom: event.tierFrom } : {}),
    });
    this.action.emit(event);
  }

  async onShare(target: SharePlatform): Promise<void> {
    const share = this.view?.share;
    const url = this.shareLink;
    if (!share || !url) return;
    const title = share.text || this.workTitle;
    switch (target) {
      case 'native':
        try {
          await navigator.share({ title: this.workTitle, text: share.text || this.workTitle, url });
        } catch {
          return; // cancelled: nothing was shared
        }
        break;
      case 'copy':
        if (!(await this.copy(url))) return;
        break;
      case 'qr':
        this.qrOpen = !this.qrOpen;
        if (this.qrOpen) this.buildQr();
        this.cdr.markForCheck();
        if (!this.qrOpen) return;
        break;
      default:
        openShareService(target, url, title, share.text);
    }
    this.send({ action: 'share', target });
  }

  private buildQr(): void {
    const qr = qrModules(this.shareLink, 4);
    this.qrPath = qr?.path ?? '';
    this.qrSize = qr?.size ?? 0;
  }

  private async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }
    this.copied = true;
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => {
      this.copiedTimer = null;
      this.copied = false;
      this.cdr.markForCheck();
    }, 2000);
    this.cdr.markForCheck();
    return true;
  }
}
