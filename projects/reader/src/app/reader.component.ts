import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import {
  PlayerEmbedBridge,
  PlayerShellComponent,
  StageComponent,
  TrackingService,
  locationUrl,
  parseLocationSearch,
  parseBalloonSizeHostMode,
  parseScrollViewHostMode,
  type BalloonSizeHostMode,
  type ClosingActionEvent,
  type ClosingHost,
  type EmbedOptions,
  type PanelWaveManifest,
  type PlayerLocation,
  type PurchaseUiPolicy,
  type ScrollViewHostMode,
  type StageOptions,
} from 'player';
import {
  STAGE_URL_PARAMS,
  readBootConfig,
  readClosingForms,
  readEmbedOptions,
  stageEndCardUrl,
  type ReaderBootConfig,
} from './boot-config';
import { forReview } from './review-rules';
import { readRememberedLocale, rememberLocale, startLocale } from './start-locale';
import { releaseBootCover, removeBootCover } from './boot-cover';

type State = 'empty' | 'loading' | 'error' | 'ready';

/** While the reader scrolls the strip, the address follows at most once a second (the last position always lands). */
export const READER_ADDRESS_THROTTLE_MS = 1000;

/** The shell's `viewModeOverride` values a host can set live (`setOptions.viewMode`). */
type ViewModeOverride = 'auto' | 'panel' | 'canvas' | 'scroll';

/** Origin of the page that opened / frames the reader, from document.referrer. */
function referrerOrigin(): string | undefined {
  try {
    return document.referrer ? new URL(document.referrer).origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The public reader. Gating is left to the shell's PaywallService (manifest
 * `paywall.rules` + `x-locked` stubs, anonymous snapshot), so paywall and age
 * gates behave as in the player. A review link cuts every rule down to its
 * age part (`forReview`): paid parts open, age gates still ask.
 *
 * The address bar follows the reading position (`?page=` in page view,
 * `?panel=` in panel view, `?panel=…&view=scroll` in vertical scroll view,
 * nothing on the cover), so every page and panel has its own URL to bookmark
 * and share; opening such a URL starts there. While the strip scrolls, the
 * address is written at most once a second.
 *
 * Vertical scroll view: `view=page|panel|scroll` (from the reader server or
 * the link) names the view to open in; a `?page=` link opens page view.
 * Embedded, the reader offers scroll view only when the host names it
 * (`view=scroll`, `setOptions.viewMode` / `scrollView`) and never shows the
 * first-visit sheet.
 *
 * Embedded (`embed`), it speaks the embed protocol with the framing page
 * (`PlayerEmbedBridge`) and leaves the address bar alone; a `chapter` locks
 * it to one chapter — the chapter embeds of docs/MULTI_CHAPTER_EMBED.md.
 *
 * Sound credits: the page is the player and nothing around it — it shows no
 * creators and no imprint of its own, here or in the HTML the reader server
 * renders (title and link-preview tags only). So the credits of a work's
 * sounds (format 1.18 `attribution`) are the player's own "Sound credits"
 * sheet, reached from Contents and Settings, and `showSoundCredits` stays
 * at its default: switching it off would leave a credit the licence demands
 * (CC BY) with no place a reader can reach.
 *
 * Stage mode (`stage=1`, live readings): the work is shown with `pw-stage`
 * instead — no reader UI, the presenter clicks through it. `pw-stage` loads
 * the show as a chunk of its own, so readers never download it. The address
 * bar still follows the position; leaving the stage (`Escape`) turns the page
 * into the reader at that position. The embed bridge does not follow a stage.
 */
@Component({
  selector: 'pwr-root',
  imports: [PlayerShellComponent, StageComponent],
  templateUrl: './reader.component.html',
  styleUrl: './reader.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly bridge = inject(PlayerEmbedBridge);
  private readonly tracking = inject(TrackingService);
  private inFlight = false;

  readonly config: ReaderBootConfig = readBootConfig(window);
  readonly embedOptions = readEmbedOptions(window);

  /** Chapter the reader is locked to (chapter embeds). */
  readonly chapterScope = this.embedOptions.chapter;
  readonly autoplay = signal(this.embedOptions.autoplay ?? false);
  readonly showToolbar = signal(this.embedOptions.showToolbar ?? false);
  readonly showCover = signal(this.embedOptions.showCover ?? !this.chapterScope);
  readonly secondsPerPanel = signal(this.embedOptions.secondsPerPanel ?? 5);
  /** Analytics: which site embeds the reader (dashboard split "embedded vs. reader") and, v4, on which channel. */
  readonly trackingContext = this.config.embed
    ? {
        embedHost: this.embedOptions.embedOrigin ?? referrerOrigin() ?? 'unknown',
        ...(this.embedOptions.channel ? { channel: this.embedOptions.channel } : {}),
        ...(this.embedOptions.listing ? { listing: this.embedOptions.listing } : {}),
      }
    : undefined;
  /** v4: purchase UI policy (`pui`, `setOptions.purchaseUi`). */
  readonly purchaseUi = signal<PurchaseUiPolicy>(this.embedOptions.purchaseUi ?? 'in_place');
  /** v4: the host enlarges the frame where the browser has no fullscreen (`setOptions.hostFullscreen`). */
  readonly hostFullscreen = signal(false);
  /** `link_out` sends the reader to this work on its reader site. */
  readonly purchaseLinkUrl = `${window.location.origin}${window.location.pathname}`;
  /**
   * What the share buttons share in a frame: the work's public page (the
   * canonical address), not the frame's own address with its `origin` /
   * `bridge` parameters. The full reader shares its address with the reading
   * position (toolbar) or without it (closing page). Review links: none.
   */
  readonly shareUrl = this.config.embed ? stageEndCardUrl(document, window.location, this.config.mode) : undefined;
  /** Closing page (format 1.24): what the framing page handles itself (`config` / `setOptions.closingHost`). */
  private readonly hostClosing = signal<ClosingHost | null>(null);
  /** The closing forms this reader posts itself (stage 1b): what the API takes, unless the framing page takes it. */
  readonly closingForms = readClosingForms(window, this.config);
  /** What the shell's closing page may offer: the framing page's part plus the reader's own forms. */
  readonly closingHost = computed<ClosingHost | null>(() => {
    const host: ClosingHost = { ...(this.hostClosing() ?? {}) };
    if (this.closingForms.newsletter) host.newsletter = true;
    if (this.closingForms.feedback) host.feedback = true;
    return Object.keys(host).length ? host : null;
  });
  private shell?: PlayerShellComponent;
  /** Several chapter embeds share the device: each keeps a smaller image cache. */
  readonly imageCacheBudgetMb = this.config.embed && this.chapterScope ? 32 : undefined;

  /** Vertical scroll view: `off` in a frame unless the host names `scroll` (P15); hosts change it live. */
  readonly scrollView = signal<ScrollViewHostMode>(
    this.config.embed && this.embedOptions.view !== 'scroll' ? 'off' : 'auto'
  );
  /** `setOptions.viewMode` (live). */
  readonly viewModeOverride = signal<ViewModeOverride>('auto');
  /** Balloon size (format 1.20): `auto` = the reader's choice; a host may fix it (`config` / `setOptions`). */
  readonly balloonSize = signal<BalloonSizeHostMode>('auto');
  /** The first-visit sheet (page or scroll view?) belongs to the reader site, never to a frame. */
  readonly viewPrompt = !this.config.embed;
  /** The host set `scrollView` itself: a later `viewMode` does not touch it. */
  private scrollViewSet = false;
  private addressTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLocation: PlayerLocation | null = null;
  private lastAddressWrite = -Infinity;

  /** The shell, once mounted: the embed bridge follows it. */
  @ViewChild(PlayerShellComponent)
  set shellRef(shell: PlayerShellComponent | undefined) {
    this.shell = shell;
    if (shell && this.bridge.connected) {
      this.bridge.attach(shell);
    }
  }
  readonly state = signal<State>('loading');
  readonly manifest = signal<PanelWaveManifest | null>(null);
  readonly locale = signal('en-US');
  /** Position the URL links to (`?page=` / `?panel=`), read at start and when the stage is left. */
  start = parseLocationSearch(window.location.search);
  /** Stage mode: the options of the reading, the end card pointing at the work's public page. Null = the reader. */
  readonly stage = signal<StageOptions | null>(this.stageOf(this.embedOptions.stage));

  ngOnInit(): void {
    if (this.config.embed) {
      // v4 privacy mode: decided before the shell opens its analytics session.
      if (this.embedOptions.track === false) {
        this.tracking.setSuppressed(true);
      }
      this.bridge.connect({
        hostOrigin: this.embedOptions.embedOrigin ?? window.location.origin,
        handlers: { setOptions: (options) => this.applyOptions(options) },
        bridgeNonce: this.embedOptions.bridgeNonce,
        channel: this.embedOptions.channel ?? null,
        listing: this.embedOptions.listing ?? null,
      });
    }
    this.load();
  }

  ngOnDestroy(): void {
    this.bridge.disconnect();
    if (this.addressTimer) clearTimeout(this.addressTimer);
    this.addressTimer = null;
  }

  /** The view the shell opens in: what the link or the reader server names; a `?page=` link opens page view. */
  get initialViewMode(): 'page' | 'panel' | 'scroll' | undefined {
    return this.start.pageId ? undefined : this.embedOptions.view;
  }

  /** Live options from the framing page (`setOptions` / `config`). */
  private applyOptions(options: EmbedOptions): void {
    if (typeof options.autoplay === 'boolean') this.autoplay.set(options.autoplay);
    if (typeof options.showToolbar === 'boolean') this.showToolbar.set(options.showToolbar);
    if (typeof options.showCover === 'boolean') this.showCover.set(options.showCover);
    const seconds = Number(options.secondsPerPanel);
    if (Number.isFinite(seconds) && seconds > 0) this.secondsPerPanel.set(seconds);
    if (options.purchaseUi === 'in_place' || options.purchaseUi === 'link_out' || options.purchaseUi === 'hidden') {
      this.purchaseUi.set(options.purchaseUi);
    }
    if (typeof options.hostFullscreen === 'boolean') this.hostFullscreen.set(options.hostFullscreen);
    if ('closingHost' in options) {
      const host = options.closingHost;
      this.hostClosing.set(host && typeof host === 'object' ? host : null);
    }
    const scrollView = parseScrollViewHostMode(options.scrollView);
    if (scrollView) {
      this.scrollViewSet = true;
      this.scrollView.set(scrollView);
    }
    const balloonSize = parseBalloonSizeHostMode(options.balloonSize);
    if (balloonSize) this.balloonSize.set(balloonSize);
    const viewMode = options.viewMode;
    if (viewMode === 'auto' || viewMode === 'panel' || viewMode === 'canvas' || viewMode === 'scroll') {
      // A host that asks for scroll view offers it (unless it switched it off itself).
      if (viewMode === 'scroll' && !this.scrollViewSet && this.scrollView() === 'off') this.scrollView.set('auto');
      this.viewModeOverride.set(viewMode);
    }
  }

  /**
   * A closing form was sent: the reader posts it to the work's API address
   * (unless the framing page takes that form) and hands the answer to the page.
   * The page only sends a newsletter address after the consent box was ticked.
   */
  onClosingAction(event: ClosingActionEvent): void {
    if (event.action !== 'newsletter' && event.action !== 'feedback') return;
    const url = this.closingForms[event.action];
    if (!url || this.hostClosing()?.[event.action]) return;
    const locale = this.locale();
    const body =
      event.action === 'newsletter'
        ? { email: event.email ?? '', consent: true, locale }
        : {
            ...(event.rating ? { rating: event.rating } : {}),
            ...(event.text ? { text: event.text } : {}),
            ...(event.email ? { email: event.email } : {}),
            locale,
          };
    const action = event.action;
    this.http
      .post<{ ok?: boolean; mode?: string }>(url, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) =>
          this.shell?.closingResult({ action, ok: true, ...(action === 'newsletter' && res?.mode === 'confirm' ? { confirm: true } : {}) }),
        error: () => this.shell?.closingResult({ action, ok: false }),
      });
  }

  load(): void {
    if (this.inFlight) {
      return;
    }
    if (!this.config.manifestUrl) {
      this.state.set('empty');
      removeBootCover(document);
      return;
    }
    this.state.set('loading');
    this.inFlight = true;
    this.http
      .get<PanelWaveManifest>(this.config.manifestUrl)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (manifest) => {
          this.inFlight = false;
          const defaultLocale = manifest.meta?.default_locale ?? 'en-US';
          this.locale.set(
            startLocale({
              available: manifest.meta?.locales ?? [defaultLocale],
              defaultLocale,
              urlLang: new URLSearchParams(window.location.search).get('lang'),
              configLocale: this.config.locale,
              remembered: readRememberedLocale(this.storage()),
              browser: navigator.languages ?? [navigator.language],
            })
          );
          this.manifest.set(this.config.mode === 'review' ? forReview(manifest) : manifest);
          this.state.set('ready');
          releaseBootCover(document);
        },
        error: () => {
          this.inFlight = false;
          this.state.set('error');
          removeBootCover(document);
        },
      });
  }

  /** A language the reader picked is remembered on this device for the next visit. */
  onLocaleChange(locale: string): void {
    if (locale === this.locale()) {
      return; // the shell echoing the locale it was given
    }
    this.locale.set(locale);
    rememberLocale(this.storage(), locale);
  }

  private storage(): Storage | undefined {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  }

  /**
   * The presenter left the stage: the page becomes the reader where the
   * reading was, and its address loses the stage parameters (a reload opens
   * the reader too).
   */
  onStageExit(): void {
    const url = new URL(window.location.href);
    for (const key of STAGE_URL_PARAMS) url.searchParams.delete(key);
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href);
    }
    this.start = parseLocationSearch(url.search);
    this.stage.set(null);
  }

  /** The reading's options, its end card pointing at the work's public page (none on a review link). */
  private stageOf(options: StageOptions | undefined): StageOptions | null {
    if (!options) return null;
    const url = stageEndCardUrl(document, window.location, this.config.mode);
    return { ...options, endCard: url ? { url } : {} };
  }

  /** The stage could not be loaded: the same error state as a manifest that fails. */
  onStageError(): void {
    this.state.set('error');
  }

  /**
   * Keep the address bar on the reading position (no history entry per
   * panel). In scroll view at most once a second; the last position is
   * written when the second is over.
   */
  onLocationChange(location: PlayerLocation): void {
    if (location.view !== 'scroll') {
      this.cancelPendingAddress();
      this.writeAddress(location);
      return;
    }
    const wait = this.lastAddressWrite + READER_ADDRESS_THROTTLE_MS - Date.now();
    if (wait <= 0 && !this.addressTimer) {
      this.writeAddress(location);
      return;
    }
    this.pendingLocation = location;
    this.addressTimer ??= setTimeout(() => {
      this.addressTimer = null;
      const pending = this.pendingLocation;
      this.pendingLocation = null;
      if (pending) this.writeAddress(pending);
    }, Math.max(0, wait));
  }

  private writeAddress(location: PlayerLocation): void {
    this.lastAddressWrite = Date.now();
    const next = locationUrl(window.location.href, location);
    if (next !== window.location.href) {
      window.history.replaceState(window.history.state, '', next);
    }
  }

  private cancelPendingAddress(): void {
    if (this.addressTimer) clearTimeout(this.addressTimer);
    this.addressTimer = null;
    this.pendingLocation = null;
  }
}
