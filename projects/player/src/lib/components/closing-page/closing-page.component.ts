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
};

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
  readonly titleId = `pw-closing-title-${nextId++}`;

  /** The QR code of the share address is shown. */
  qrOpen = false;
  qrPath = '';
  qrSize = 0;
  /** "Link copied" is shown. */
  copied = false;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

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
  }

  /** A `closing.*` UI string (English fallback). */
  t(key: string, params?: Record<string, unknown>): string {
    return uiText(this.translate, 'closing.' + key, CLOSING_TEXT_EN[key], params);
  }

  /** The host's answer for a section, as the text to show ('' = none). */
  resultText(action: ClosingResult['action']): string {
    const result = this.result;
    if (!result || result.action !== action) return '';
    return result.message?.trim() || this.t(result.ok ? 'result_ok' : 'result_error');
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
