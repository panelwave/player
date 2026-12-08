import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  OnInit,
  ViewChild,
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
  type EmbedOptions,
  type PanelWaveManifest,
  type PlayerLocation,
  type PurchaseUiPolicy,
  type StageOptions,
} from 'player';
import { STAGE_URL_PARAMS, readBootConfig, readEmbedOptions, stageEndCardUrl, type ReaderBootConfig } from './boot-config';
import { forReview } from './review-rules';
import { readRememberedLocale, rememberLocale, startLocale } from './start-locale';
import { releaseBootCover, removeBootCover } from './boot-cover';

type State = 'empty' | 'loading' | 'error' | 'ready';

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
 * `?panel=` in panel view, nothing on the cover), so every page and panel
 * has its own URL to bookmark and share; opening such a URL starts there.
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
  /** Several chapter embeds share the device: each keeps a smaller image cache. */
  readonly imageCacheBudgetMb = this.config.embed && this.chapterScope ? 32 : undefined;

  /** The shell, once mounted: the embed bridge follows it. */
  @ViewChild(PlayerShellComponent)
  set shellRef(shell: PlayerShellComponent | undefined) {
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

  /** Keep the address bar on the reading position (no history entry per panel). */
  onLocationChange(location: PlayerLocation): void {
    const next = locationUrl(window.location.href, location);
    if (next !== window.location.href) {
      window.history.replaceState(window.history.state, '', next);
    }
  }
}
