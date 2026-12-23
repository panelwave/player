import { ChangeDetectionStrategy, Component, DestroyRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  PlayerEmbedBridge,
  PlayerShellComponent,
  PrintContextService,
  StageComponent,
  TrackingService,
  parseBalloonSizeHostMode,
  parseScrollViewHostMode,
  type BalloonSizeHostMode,
  type ClosingHost,
  type EmbedOptions,
  type LinkedView,
  type PanelWaveManifest,
  type PlayerLocation,
  type PurchaseUiPolicy,
  type ScrollViewHostMode,
  type StageOptions,
} from 'player';
import {
  DEFAULT_CONFIG,
  PLACEHOLDER_TITLE,
  chooseLocale,
  embedParamsFromSearch,
  isManifestLike,
  localizedText,
  normalizeConfig,
  pageIdFromSearch,
  panelIdFromSearch,
  planBoot,
  stageFromSearch,
  viewSettings,
  type StandaloneConfig,
  type StandaloneWindow,
} from './boot';

type State = 'loading' | 'ready' | 'missing' | 'error';

/**
 * Standalone player: reads one work packaged next to index.html (exported
 * from the PanelWave CMS as "Package with player", or built by hand) and
 * shows it full-screen. Works from disk (file://) and from any static host.
 * No paywall, analytics or CMS connection: what is in the package is readable.
 *
 * Chapter embeds (docs/MULTI_CHAPTER_EMBED.md): `?chapter=` locks the page
 * to one chapter; with `?embed=1` on http(s) it speaks the embed protocol
 * with the framing page. From file:// the bridge stays off (opaque origins).
 *
 * Stage mode (live readings, `PANELWAVE_CONFIG.stage` or `?stage=1`): the
 * work is shown with `pw-stage`, offline as the rest of the package (its
 * chunk is part of main.js here). Leaving the stage (`Escape`) opens the
 * reader where the reading was.
 *
 * Vertical scroll view (`PANELWAVE_CONFIG.view / scrollView / viewPrompt`,
 * `?view=scroll`): as in the reader app — the strip's chunk is part of the
 * package, so it works offline too. In a frame it is off unless `view=scroll`.
 */
@Component({
  selector: 'pws-root',
  imports: [PlayerShellComponent, StageComponent],
  templateUrl: './standalone.component.html',
  styleUrl: './standalone.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StandaloneComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly bridge = inject(PlayerEmbedBridge);
  private readonly printContext = inject(PrintContextService);
  private readonly tracking = inject(TrackingService);

  readonly state = signal<State>('loading');
  readonly manifest = signal<PanelWaveManifest | null>(null);
  readonly config = signal<StandaloneConfig>({ ...DEFAULT_CONFIG });
  readonly locale = signal('en-US');
  /** Page from `?page=` (a manifest page id); undefined = the start of the work. */
  readonly pageId = signal<string | undefined>(undefined);
  readonly panelId = signal<string | undefined>(undefined);
  /** Chapter embed: the chapter the page is locked to. */
  readonly chapterScope = signal<string | undefined>(undefined);
  readonly autoplay = signal(false);
  readonly showToolbar = signal(DEFAULT_CONFIG.showToolbar);
  readonly showCover = signal(DEFAULT_CONFIG.showCover);
  readonly secondsPerPanel = signal(5);
  readonly imageCacheBudgetMb = signal<number | undefined>(undefined);
  /** Embed protocol v4: purchase UI policy and host fullscreen. */
  readonly purchaseUi = signal<PurchaseUiPolicy>('in_place');
  readonly hostFullscreen = signal(false);
  /** Closing page (format 1.24): what the framing page handles itself (`config` / `setOptions.closingHost`). */
  readonly closingHost = signal<ClosingHost | null>(null);
  /** Vertical scroll view: the view to open in, the host mode, the first-visit sheet, `setOptions.viewMode`. */
  readonly initialViewMode = signal<LinkedView | undefined>(undefined);
  readonly scrollView = signal<ScrollViewHostMode>('auto');
  readonly viewPrompt = signal(true);
  readonly viewModeOverride = signal<'auto' | 'panel' | 'canvas' | 'scroll'>('auto');
  /** Balloon size (format 1.20): `PANELWAVE_CONFIG.balloonSize`, then `setOptions`; `auto` = the reader's choice. */
  readonly balloonSize = signal<BalloonSizeHostMode>('auto');
  /** The host set `scrollView` itself: a later `viewMode` does not touch it. */
  private scrollViewSet = false;
  /** Stage mode: the options of the reading; undefined = the reader. */
  readonly stage = signal<StageOptions | undefined>(undefined);
  /** Where the reading is (the reader opens there when the stage is left). */
  private stageLocation: PlayerLocation | null = null;

  /** The shell, once mounted: the embed bridge follows it. */
  @ViewChild(PlayerShellComponent)
  set shellRef(shell: PlayerShellComponent | undefined) {
    if (shell && this.bridge.connected) {
      this.bridge.attach(shell);
    }
  }

  ngOnDestroy(): void {
    this.bridge.disconnect();
  }

  ngOnInit(): void {
    const plan = planBoot(window as unknown as StandaloneWindow, window.location.protocol);
    if (plan.kind === 'inline') {
      this.start(plan.manifest, plan.config);
    } else if (plan.kind === 'missing') {
      this.state.set('missing');
    } else {
      this.fetchPackage();
    }
  }

  onLocaleChange(locale: string): void {
    this.locale.set(locale);
  }

  onStageMoved(location: PlayerLocation): void {
    this.stageLocation = location;
  }

  /** The presenter left the stage: the reader opens where the reading was. */
  onStageExit(): void {
    const at = this.stageLocation;
    if (at && (at.view === 'page' || at.view === 'panel')) {
      this.pageId.set(at.view === 'page' ? at.pageId : undefined);
      this.panelId.set(at.view === 'page' ? undefined : at.panelId);
      this.showCover.set(false);
    }
    this.stage.set(undefined);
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
      this.closingHost.set(host && typeof host === 'object' ? host : null);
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

  private fetchPackage(): void {
    forkJoin({
      manifest: this.http.get<unknown>('./panelwave.json'),
      // The config is optional: a missing file means defaults.
      config: this.http.get<unknown>('./panelwave.config.json').pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ manifest, config }) => {
          if (isManifestLike(manifest)) {
            this.start(manifest, normalizeConfig(config));
          } else {
            this.state.set('error');
          }
        },
        error: () => this.state.set('error'),
      });
  }

  private start(manifest: PanelWaveManifest, config: StandaloneConfig): void {
    const locale = chooseLocale(manifest, window.location.search, config);
    this.config.set(config);
    this.locale.set(locale);
    this.pageId.set(pageIdFromSearch(window.location.search));
    this.panelId.set(panelIdFromSearch(window.location.search));
    this.stage.set(stageFromSearch(window.location.search, config));
    const embed = embedParamsFromSearch(window.location.search, config);
    this.chapterScope.set(embed.chapter);
    this.autoplay.set(embed.autoplay ?? false);
    this.showToolbar.set(embed.showToolbar ?? config.showToolbar);
    // A chapter page starts at its chapter, not on the work's cover.
    this.showCover.set(embed.showCover ?? (embed.chapter ? false : config.showCover));
    if (embed.secondsPerPanel) this.secondsPerPanel.set(embed.secondsPerPanel);
    if (embed.embed && embed.chapter) this.imageCacheBudgetMb.set(32);
    if (embed.purchaseUi) this.purchaseUi.set(embed.purchaseUi);
    const views = viewSettings(config, embed, this.pageId());
    this.initialViewMode.set(views.initialViewMode);
    this.scrollView.set(views.scrollView);
    this.viewPrompt.set(views.viewPrompt);
    if (config.balloonSize) this.balloonSize.set(config.balloonSize);
    // v4 privacy mode: decided before the shell opens its analytics session.
    if (embed.embed && embed.track === false) this.tracking.setSuppressed(true);
    const httpPage = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (embed.embed && httpPage && !config.print) {
      this.bridge.connect({
        hostOrigin: embed.origin ?? window.location.origin,
        handlers: { setOptions: (options) => this.applyOptions(options) },
        bridgeNonce: embed.bridgeNonce,
      });
    }
    // Print renders (CMS PDF export) get a hook for their print stylesheet.
    document.documentElement.classList.toggle('pw-print', !!config.print);
    this.printContext.configure(config.print ? config.printOptions : undefined);
    this.manifest.set(manifest);
    // The CMS export writes the title into index.html; a hand-built package
    // keeps the placeholder, so name the tab after the work instead.
    if (!document.title || document.title === PLACEHOLDER_TITLE) {
      const title = localizedText(manifest.meta?.title, locale, manifest.meta?.default_locale);
      if (title) document.title = title;
    }
    this.state.set('ready');
  }
}
