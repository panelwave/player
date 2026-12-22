import { Component, OnDestroy, OnInit, inject, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  EmbedStateService,
  ManifestService,
  PlayerShellComponent,
  StageComponent,
  UserGestureService,
  locationUrl,
  parseChapterRef,
  parseLinkedView,
  parseLocationSearch,
  parseScrollViewHostMode,
  parseBalloonSizeHostMode,
  parseStageOptions,
} from 'player';
import { DevToolsComponent, type DevScrollChoice, type DevToolsEvent } from './dev-tools/dev-tools.component';
import type {
  Chapter,
  ClosingHost,
  EntitlementSnapshot,
  PanelWaveManifest,
  PlayerLocation,
  PlayerPanelChangeEvent,
  ScrollViewHostMode,
  BalloonSizeHostMode,
  StageOptions,
  UITheme,
} from 'player';
import { snapshotFromEntitlements } from './entitlements';
import {
  EMBED_ERROR_LIMIT,
  EMBED_PROTOCOL_VERSION,
  hostOriginFromSearch,
  isEmbedInboundMessage,
  manifestFingerprint,
  sameVariableValue,
  type EmbedConfigData,
  type EmbedInboundMessage,
  type EmbedOptions,
  type EmbedOutboundMessage,
  type EmbedStateSnapshot,
} from './embed-bridge';

/** `pw:state` is posted at most once per this many ms after a change. */
const STATE_DEBOUNCE_MS = 100;

/**
 * The window an embedded demo page answers: the page framing it, else — in
 * embed mode — the window that opened it (the CMS rehearsal window for live
 * readings). Null when there is neither.
 */
export function embedHostWindow(win: { parent: unknown; opener: unknown }, embedMode: boolean): Window | null {
  if (win.parent && win.parent !== win) {
    return win.parent as Window;
  }
  if (embedMode && win.opener && win.opener !== win) {
    return win.opener as Window;
  }
  return null;
}

/**
 * The origin the bridge trusts: `?origin=`, else this page's own. The stage
 * window of a two-screen rehearsal (`embed=1&role=stage`, opened by *Use two
 * screens*) has the same player page as its host, so its own origin.
 */
export function embedHostOrigin(search: string, ownOrigin: string): string {
  const params = new URLSearchParams(search);
  if (params.get('embed') === '1' && params.get('role') === 'stage') {
    return ownOrigin;
  }
  return hostOriginFromSearch(search, ownOrigin);
}

/** `source` is a window `win` opened (its `opener`); false when that cannot be read. */
export function openedBy(source: unknown, win: Window): boolean {
  try {
    return !!source && (source as Window).opener === win;
  } catch {
    return false;
  }
}

@Component({
    selector: 'app-root',
    imports: [PlayerShellComponent, StageComponent, DevToolsComponent],
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'PanelWave Player Demo';
  manifest: PanelWaveManifest | null = null;
  loading = true;
  error: string | null = null;

  /**
   * Embed mode: driven by a host page via postMessage (the CMS preview
   * embeds this app at /player/index.html and posts config into the
   * iframe — see docs/EMBED_PROTOCOL.md). Hides the demo chrome and waits
   * for config instead of loading a bundled sample.
   */
  embedMode = false;
  locale = 'en-US';
  autoplay = false;
  viewModeOverride: 'auto' | 'panel' | 'canvas' | 'scroll' = 'auto';

  /** Shell inputs the embed config / `setOptions` drive (defaults = the shell's). */
  pageFormat = 'auto';
  secondsPerPanel = 5;
  showCover = true;
  reducedMotion = false;
  /** Host's `muted`: applied through the shell's master audio toggle once it is ready. */
  muted?: boolean;
  /** Closing page (format 1.24): what the host handles itself (`config` / `setOptions.closingHost`). */
  closingHost: ClosingHost | null = null;
  /** The host asked for the closing page (`showClosing`); shown once the shell is ready. */
  private closingWanted = false;
  /** The current shell has sent `ready` (false while a new one loads). */
  private shellReady = false;

  /** View to open in (`?view=panel|page|scroll` or the embed config's `initialViewMode`); default: the shell's. */
  initialViewMode?: 'page' | 'panel' | 'scroll';

  /**
   * Vertical scroll view as set by `?scrollView=auto|on|off`, the host
   * (`setOptions.scrollView`) or the dev tools; null = the default (see
   * `shellScrollView`).
   */
  scrollView: ScrollViewHostMode | null = null;

  /** Balloon size (format 1.20) from `?balloonSize=`, `setOptions.balloonSize` or the dev tools; `auto` = the reader's choice. */
  balloonSize: BalloonSizeHostMode = 'auto';

  /**
   * The shell's `scrollView`: what was set, else `auto` (phones and tablets
   * where the work offers it). Embedded, scroll view stays off unless the
   * host names `scroll` as a view (P15 of the scroll-view concept).
   */
  get shellScrollView(): ScrollViewHostMode {
    if (this.scrollView) return this.scrollView;
    if (!this.embedMode) return 'auto';
    return this.initialViewMode === 'scroll' || this.viewModeOverride === 'scroll' ? 'auto' : 'off';
  }

  /** The dev tools' *Vertical scroll* choice, from `scrollView` and `viewModeOverride`. */
  get devScroll(): DevScrollChoice {
    if (this.viewModeOverride === 'scroll') return 'open';
    return this.scrollView === 'on' ? 'offered' : this.scrollView === 'off' ? 'off' : 'auto';
  }

  /** Position a shared link opens (`?page=` / `?panel=`), as in the reader; where the reader reopens after a stage. */
  start = parseLocationSearch(window.location.search);

  /** Panel to open at: the embed config's `initialPanelId`, else `?panel=`. */
  initialPanelId?: string = this.start.panelId;

  /** Chapter embed: play only this chapter (`?chapter=<id or uuid>`, or the embed config's `chapterScope`). */
  chapterScope?: string = parseChapterRef(new URLSearchParams(window.location.search).get('chapter'));

  /**
   * Stage mode (live readings): `?stage=1` (with `steps=`, `to=`, `motion=`,
   * `loop=`) shows the work with `pw-stage` instead of the reader — used by
   * the E2E suite, and the dev tools' *Stage* switch. `Escape` leaves the
   * stage for the reader.
   */
  stage: StageOptions | null = parseStageOptions(window.location.search);
  /** Where the reader was when the stage was switched on (null: where the link or the embed config points). */
  stageAt: { pageId?: string; panelId?: string } | null = null;
  /** The last position reader or stage reported (embed mode: where a switch between them continues). */
  private lastLocation: PlayerLocation | null = null;

  /** Toolbar in embed mode (protocol v2 `showToolbar`); the demo itself always shows it. */
  embedShowToolbar = false;

  /**
   * Dev/testing hook: `?deny=<panelId>[,<panelId>…]` installs an
   * entitlement adapter that denies access to the listed panels, so the
   * shell's gating path (navigation blocked, error state) can be
   * exercised without a real entitlement backend — used by the E2E suite.
   */
  entitlementAdapter?: {
    hasAccess(panelId: string): Promise<boolean>;
    getContext(): Promise<Record<string, unknown>>;
  };

  /**
   * What the simulated reader owns, passed to the shell's
   * `entitlementSnapshot`. Sources: the embed host's config `entitlements`
   * (the CMS preview's entitlement simulator), or `?entitlements=` in the
   * same comma-separated syntax. Undefined = the shell's anonymous reader.
   */
  entitlementSnapshot?: EntitlementSnapshot;

  /** The host's entitlement tokens as last given (echoed in `pw:state`). */
  entitlementTokens: string[] | null = null;

  /**
   * Initial variable values passed to the shell (seeded privileged at
   * init, so manifest-declared read-only variables can be populated).
   * Sources: the embed host's config message, or the dev/testing hook
   * `?vars=<url-encoded JSON>` — e.g. ?vars={"user.age":12}.
   */
  initialVariables?: Record<string, unknown>;

  /**
   * Dev/testing hook: `?byUrl=1` hands the shell the manifest URL
   * (`manifestUrl` input) instead of the parsed object, exercising the
   * shell's own loading path.
   */
  shellManifestUrl?: string;

  /**
   * Dev/testing hook: `?soundCredits=0` switches the player's "Sound
   * credits" entries off (`showSoundCredits`), as a host does that prints
   * the credits itself.
   */
  showSoundCredits = true;

  /**
   * Origin the embed bridge talks to and accepts messages from:
   * `?origin=<host origin>`, else this app's own origin (same-origin embed,
   * which is how the CMS serves `/player/`). Never `'*'`.
   */
  readonly hostOrigin = embedHostOrigin(window.location.search, window.location.origin);

  /** The running shell (undefined while no manifest is loaded). */
  readonly shell = viewChild(PlayerShellComponent);

  /** Fingerprint of the manifest the shell runs; a config with another one restarts. */
  private manifestKey: string | null = null;
  /** Manifest of the last config, for `restart` without a new manifest. */
  private lastManifest: PanelWaveManifest | null = null;
  /** Variables of the last config, diffed on a no-restart config. */
  private lastVariables: Record<string, unknown> = {};
  /** Errors since the last (re)start, oldest first (capped). */
  private bridgeErrors: string[] = [];
  private stateTimer: number | null = null;
  private loadStartedAt: number | null = null;

  private readonly manifestService = inject(ManifestService);
  private readonly embedState = inject(EmbedStateService);
  private readonly gesture = inject(UserGestureService);

  private readonly onEmbedMessage = (event: MessageEvent): void => {
    if (event.origin !== this.hostOrigin) {
      return;
    }
    const message = event.data;
    if (!isEmbedInboundMessage(message)) {
      return;
    }
    this.embedMode = true;
    this.handleEmbedMessage(message);
  };

  /**
   * Two-screen rehearsal: the stage window this page opened (*Use two
   * screens*) says hello like any embedded player. This page holds the work
   * its own host gave it, so it answers in the host's place: the stage window
   * gets the same work, on stage in the stage role. Only a window this page
   * opened, on this page's origin, is answered.
   */
  private readonly onStageWindowHello = (event: MessageEvent): void => {
    if (event.origin !== window.location.origin || (event.data as { type?: unknown } | null)?.type !== 'pw:hello') {
      return;
    }
    if (!openedBy(event.source, window)) {
      return;
    }
    const config = this.stageWindowConfig();
    if (!config) {
      return;
    }
    try {
      (event.source as Window).postMessage({ type: 'config', data: config }, window.location.origin);
    } catch {
      // the stage window closed meanwhile
    }
  };

  /** Available demo manifests (the player is re-created on switch). */
  readonly demos = [
    { id: 'sample', label: 'Sample Comic', url: 'assets/sample-manifest.json' },
    {
      id: 'video-sequencing',
      label: 'Video Sequencing',
      url: 'assets/video-sequencing-manifest.json',
    },
    {
      id: 'canvas',
      label: 'Infinite Canvas',
      url: 'assets/canvas-manifest.json',
    },
    {
      id: 'widgets',
      label: 'Content Widgets',
      url: 'assets/widgets-manifest.json',
    },
    {
      id: 'framed',
      label: 'Framed Placements',
      url: 'assets/framed-manifest.json',
    },
    {
      id: 'borders',
      label: 'Panel Borders',
      url: 'assets/panel-borders-manifest.json',
    },
    {
      id: 'balloon-styles',
      label: 'Balloon Styles',
      url: 'assets/balloon-styles-manifest.json',
    },
    {
      id: 'custom-fonts',
      label: 'Custom Fonts',
      url: 'assets/custom-fonts-manifest.json',
    },
    {
      id: 'sound-effects',
      label: 'Sound Effects',
      url: 'assets/sound-effects-manifest.json',
    },
    {
      id: 'reading',
      label: 'Reading Layout',
      url: 'assets/reading-layout-manifest.json',
    },
    {
      id: 'footnotes',
      label: 'Footnotes',
      url: 'assets/footnotes-manifest.json',
    },
    {
      id: 'text-panels',
      label: 'Text Panels',
      url: 'assets/text-panels-manifest.json',
    },
    {
      id: 'reading-arrows',
      label: 'Reading Arrows',
      url: 'assets/reading-arrows-manifest.json',
    },
  ];

  activeDemo = 'sample';

  /** Live widget theme from the embed host (`setTheme`, protocol v3), on top of `ui.theme`. */
  themeOverride: UITheme | null = null;

  /** Responsive preview frames (CSS px). 'fill' = the whole window. */
  readonly devices = [
    { id: 'fill', label: 'Fill window', width: 0, height: 0 },
    { id: 'phone', label: 'Phone (390 × 844)', width: 390, height: 844 },
    { id: 'phone-landscape', label: 'Phone landscape (844 × 390)', width: 844, height: 390 },
    { id: 'tablet', label: 'Tablet (820 × 1180)', width: 820, height: 1180 },
    { id: 'desktop', label: 'Desktop (1440 × 900)', width: 1440, height: 900 },
  ];
  device = 'fill';

  /** Dev tools drawer state (`?devtools=1` opens it on load). */
  devToolsOpen = false;
  debugOverlay = false;
  events: DevToolsEvent[] = [];
  panelChanges = 0;
  loadMs: number | null = null;
  private static readonly MAX_EVENTS = 200;

  get frameWidth(): string | null {
    const d = this.devices.find((x) => x.id === this.device);
    return d && d.width ? d.width + 'px' : null;
  }

  get frameHeight(): string | null {
    const d = this.devices.find((x) => x.id === this.device);
    return d && d.height ? d.height + 'px' : null;
  }

  private readonly http = inject(HttpClient);

  ngOnInit() {
    window.addEventListener('message', this.onEmbedMessage);
    window.addEventListener('message', this.onStageWindowHello);

    const params = new URLSearchParams(window.location.search);
    this.devToolsOpen = params.get('devtools') === '1';
    const view = parseLinkedView(params.get('view'));
    if (view) {
      this.initialViewMode = view;
    }
    this.scrollView = parseScrollViewHostMode(params.get('scrollView')) ?? null;
    this.balloonSize = parseBalloonSizeHostMode(params.get('balloonSize')) ?? 'auto';
    const device = params.get('device');
    if (device && this.devices.some((d) => d.id === device)) {
      this.device = device;
    }

    const vars = params.get('vars');
    if (vars) {
      try {
        const parsed = JSON.parse(vars);
        if (parsed && typeof parsed === 'object') {
          this.initialVariables = parsed;
        }
      } catch {
        console.warn('Ignoring invalid ?vars= JSON');
      }
    }

    const entitlements = params.get('entitlements');
    if (entitlements !== null) {
      this.entitlementSnapshot = snapshotFromEntitlements(entitlements);
    }

    this.showSoundCredits = params.get('soundCredits') !== '0';

    const deny = params.get('deny');
    if (deny) {
      const denied = new Set(deny.split(','));
      this.entitlementAdapter = {
        hasAccess: (panelId: string) => Promise.resolve(!denied.has(panelId)),
        getContext: () => Promise.resolve({}),
      };
    }

    // Embed mode without an explicit manifest: wait for the host's config
    // message instead of flashing the bundled sample.
    if (params.get('embed') === '1' || this.isFramed()) {
      this.embedMode = true;
      this.loading = false;
      // The CMS preview speaks the v3 feature set (no port, progress, …) plus
      // stage mode: `stage` in config / setOptions (its rehearsal window).
      this.postToHost({ type: 'pw:hello', protocol: EMBED_PROTOCOL_VERSION, capabilities: ['stage'] });
      return;
    }

    // Load an arbitrary manifest via ?manifest=<url> — e.g. a CMS preview link
    // (http://localhost:4200/api/preview/<token>/manifest). Falls back to the
    // bundled sample. The manifest endpoint sends Access-Control-Allow-Origin: *
    // so this works cross-origin (run the demo on a free port, e.g. --port 4300,
    // while the CMS frontend keeps :4200 for its /api proxy).
    const manifestUrl = params.get('manifest') || 'assets/sample-manifest.json';
    if (params.get('byUrl') === '1') {
      this.shellManifestUrl = manifestUrl;
    }
    this.loadManifest(manifestUrl);
  }

  ngOnDestroy() {
    window.removeEventListener('message', this.onEmbedMessage);
    window.removeEventListener('message', this.onStageWindowHello);
    if (this.stateTimer !== null) {
      window.clearTimeout(this.stateTimer);
      this.stateTimer = null;
    }
  }

  /** Running inside an iframe (the CMS preview embed). Separate for tests. */
  protected isFramed(): boolean {
    return window.self !== window.top;
  }

  /**
   * The host window the bridge posts to: the framing page, else — in embed
   * mode — the window that opened this one (the CMS rehearsal window for live
   * readings, `window.open`). Null otherwise. Separate for tests.
   */
  protected hostWindow(): Window | null {
    return embedHostWindow(window, this.embedMode);
  }

  // ── Embed bridge (protocol v1) ─────────────────────────────────────────

  private handleEmbedMessage(message: EmbedInboundMessage): void {
    switch (message.type) {
      case 'config':
        if (message.data && typeof message.data === 'object') {
          this.handleConfig(message.data);
        }
        break;
      case 'navigate':
        if (typeof message.panelId === 'string') {
          void this.navigateToPanel(message.panelId);
        }
        break;
      case 'setVariable':
        if (typeof message.key === 'string') {
          this.setVariableLive(message.key, message.value);
        }
        break;
      case 'setLocale':
        if (typeof message.locale === 'string') {
          this.setLocaleLive(message.locale);
        }
        break;
      case 'setEntitlements':
        this.setEntitlementsLive(message.entitlements);
        this.scheduleState();
        break;
      case 'setOptions':
        if (message.data && typeof message.data === 'object') {
          this.applyOptions(message.data);
          this.scheduleState();
        }
        break;
      case 'getState':
        this.postState();
        break;
      case 'restart':
        this.restart();
        break;
      case 'hostGesture':
        this.gesture.markInteracted();
        break;
      case 'setTheme':
        // v3: live widget theme (CMS theme manager preview).
        if (message.theme === null || (message.theme && typeof message.theme === 'object')) {
          this.themeOverride = message.theme;
        }
        break;
      case 'closingResult':
        // The host's answer to a closing-page action it handles (format 1.24).
        if (typeof message.ok === 'boolean') {
          this.shell()?.closingResult({
            action: message.action,
            ok: message.ok,
            message: typeof message.message === 'string' ? message.message : undefined,
          });
        }
        break;
      case 'showClosing':
        // The CMS preview while the closing page is edited: a `config` with the
        // edited work recreates the shell, so the page opens once it is ready.
        this.closingWanted = true;
        this.showClosingWhenReady();
        break;
    }
  }

  /**
   * `config`: the shell is (re)created on the first manifest, on
   * `restart: true` and when the manifest changed; otherwise locale,
   * entitlements, options and variables are applied to the running story.
   */
  private handleConfig(data: EmbedConfigData): void {
    this.error = null;
    const manifest = data.manifest ?? this.lastManifest;
    const key = data.manifest ? manifestFingerprint(data.manifest) : this.manifestKey;
    const recreate = !!manifest && (!this.manifest || data.restart === true || key !== this.manifestKey);

    if ('locale' in data) {
      this.locale = typeof data.locale === 'string' ? data.locale : 'en-US';
    }
    this.setEntitlementsLive(data.entitlements);
    this.applyOptions(data, recreate);
    if (typeof data.initialPanelId === 'string') {
      this.initialPanelId = data.initialPanelId;
    }
    const initialView = parseLinkedView(data.initialViewMode);
    if (initialView) {
      this.initialViewMode = initialView;
    }
    if ('chapterScope' in data) {
      // Read by the shell at (re)start, like initialPanelId.
      this.chapterScope = parseChapterRef(data.chapterScope);
    }

    const variables = data.variables && typeof data.variables === 'object' ? data.variables : undefined;
    if (recreate) {
      this.initialVariables = variables;
      this.lastVariables = variables ?? {};
      this.lastManifest = manifest;
      this.manifestKey = key;
      this.createShell(manifest as PanelWaveManifest);
      return;
    }
    if (!this.manifest) {
      // No work yet (a config without a manifest): remember the seed for the first load.
      this.initialVariables = variables;
      this.lastVariables = variables ?? {};
    } else if (variables) {
      this.applyVariablesLive(variables);
    }
    if (!recreate && this.shell()) {
      // A re-posted locale is applied even when the reader switched in between.
      if ('locale' in data) {
        this.setLocaleLive(this.locale);
      }
      this.scheduleState();
    }
  }

  /** Destroy and re-create the shell so the work initializes cleanly. */
  private createShell(manifest: PanelWaveManifest): void {
    this.shellReady = false;
    this.manifest = null;
    this.loading = false;
    this.resetMetrics();
    this.bridgeErrors = [];
    this.loadStartedAt = performance.now();
    setTimeout(() => {
      this.manifest = manifest;
    });
  }

  /** `restart`: the same work from the start, with the current config. */
  private restart(): void {
    if (!this.lastManifest) {
      return;
    }
    this.error = null;
    this.initialVariables = Object.keys(this.lastVariables).length ? { ...this.lastVariables } : undefined;
    this.createShell(this.lastManifest);
  }

  /**
   * Shell inputs the host can change live. `showCover` is read by the shell
   * at (re)start; `false` additionally drops a cover that is showing.
   */
  private applyOptions(options: EmbedOptions, starting = false): void {
    if ('autoplay' in options) {
      this.autoplay = options.autoplay === true;
    }
    if ('viewMode' in options) {
      this.viewModeOverride =
        options.viewMode === 'panel' || options.viewMode === 'canvas' || options.viewMode === 'scroll' ? options.viewMode : 'auto';
    }
    if ('scrollView' in options) {
      this.scrollView = parseScrollViewHostMode(options.scrollView) ?? null;
    }
    if ('balloonSize' in options) {
      this.balloonSize = parseBalloonSizeHostMode(options.balloonSize) ?? 'auto';
    }
    if ('pageFormat' in options) {
      this.pageFormat = typeof options.pageFormat === 'string' && options.pageFormat ? options.pageFormat : 'auto';
    }
    if ('secondsPerPanel' in options) {
      const seconds = Number(options.secondsPerPanel);
      this.secondsPerPanel = Number.isFinite(seconds) && seconds > 0 ? seconds : 5;
    }
    if ('reducedMotion' in options) {
      this.reducedMotion = options.reducedMotion === true;
    }
    if ('showToolbar' in options) {
      this.embedShowToolbar = options.showToolbar === true;
    }
    if ('showCover' in options) {
      this.showCover = options.showCover !== false;
      const shell = this.shell();
      if (!starting && !this.showCover && shell?.coverVisible) {
        shell.hideCover();
      }
    }
    if ('muted' in options) {
      this.muted = typeof options.muted === 'boolean' ? options.muted : undefined;
      if (!starting) {
        this.applyMuted();
      }
    }
    if ('stage' in options) {
      this.applyStage(options.stage);
    }
    if ('closingHost' in options) {
      const host = options.closingHost;
      this.closingHost = host && typeof host === 'object' ? host : null;
    }
  }

  /** `showClosing`: the closing page over the current panel (the cover goes), once the shell is ready. */
  private showClosingWhenReady(): void {
    const shell = this.shell();
    if (!this.closingWanted || !shell || !this.shellReady) {
      return;
    }
    this.closingWanted = false;
    shell.hideCover();
    shell.openClosingPage();
  }

  /**
   * `stage` from the host: `true` or options put the work on stage where the
   * reader is, `false` / `null` take it back to the reader where the stage
   * stood; new options for a running stage replace its options.
   */
  private applyStage(value: unknown): void {
    if (value !== null && typeof value !== 'boolean' && (typeof value !== 'object' || Array.isArray(value))) {
      return; // not a stage value: ignored, as other malformed options are
    }
    const parsed = parseStageOptions(value as StageOptions | boolean | null);
    // The work came over the bridge. A window of its own (the rehearsal) hands it on to the
    // stage window it opens (onStageWindowHello); a framed page (the CMS preview) opens none.
    const next = parsed && this.isFramed() ? { ...parsed, presenter: false } : parsed;
    if (!next) {
      this.setStage(false);
    } else if (this.stage) {
      this.stage = next;
    } else {
      this.setStage(true, next);
    }
  }

  /**
   * The `config` the stage window of a two-screen rehearsal gets from this
   * page: the work, language, entitlements and variables this page holds from
   * its host, on stage in the stage role (the console then sends the start
   * screen's choices over the stage link). Null unless this page is a window
   * of its own that got its work over the bridge and shows it on stage.
   */
  stageWindowConfig(): EmbedConfigData | null {
    if (!this.embedMode || !this.stage || !this.lastManifest || this.isFramed()) {
      return null;
    }
    return {
      manifest: this.lastManifest,
      locale: this.locale,
      ...(this.entitlementTokens ? { entitlements: this.entitlementTokens } : {}),
      variables: this.lastVariables,
      autoplay: false,
      showCover: false,
      restart: true,
      stage: { ...this.stage, role: 'stage' },
    };
  }

  /** The host's `muted` wins over the work default and the stored preference. */
  private applyMuted(): void {
    const shell = this.shell();
    if (shell && typeof this.muted === 'boolean') {
      shell.setAudioEnabled(!this.muted);
    }
  }

  private setEntitlementsLive(tokens: unknown): void {
    const snapshot = snapshotFromEntitlements(tokens);
    this.entitlementSnapshot = snapshot;
    this.entitlementTokens = snapshot
      ? typeof tokens === 'string'
        ? tokens.split(',').map((t) => t.trim()).filter(Boolean)
        : (tokens as string[]).filter((t): t is string => typeof t === 'string')
      : null;
  }

  private setLocaleLive(locale: string): void {
    this.locale = locale;
    // The input binding only fires on a changed value; the reader may have
    // switched locales in the player meanwhile, so tell the shell directly.
    this.shell()?.onLocaleChange(locale);
    this.scheduleState();
  }

  /** Live variable write — no restart, conditional content reacts at once. */
  private setVariableLive(key: string, value: unknown): void {
    const shell = this.shell();
    this.lastVariables = { ...this.lastVariables, [key]: value };
    if (!shell) {
      this.initialVariables = { ...(this.initialVariables ?? {}), [key]: value };
      return;
    }
    shell.seedVariable(key, value);
    this.scheduleState();
  }

  /** A re-posted `config.variables`: write what changed, reset what was removed to its default. */
  private applyVariablesLive(variables: Record<string, unknown>): void {
    const shell = this.shell();
    if (!shell) {
      return;
    }
    const previous = this.lastVariables;
    this.lastVariables = { ...variables };
    for (const [key, value] of Object.entries(variables)) {
      if (!(key in previous) || !sameVariableValue(previous[key], value)) {
        shell.seedVariable(key, value);
      }
    }
    for (const key of Object.keys(previous)) {
      if (key in variables) {
        continue;
      }
      const def = shell.variableDefinitions.find((d) => d.id === key);
      if (def && 'default' in def) {
        shell.seedVariable(key, def.default);
      }
    }
    this.scheduleState();
  }

  /** `navigate`: jump to any panel of the work (leaves the cover if it is showing). */
  private async navigateToPanel(panelId: string): Promise<void> {
    const shell = this.shell();
    if (!shell) {
      return;
    }
    const located = this.manifestService.getPanel(panelId);
    if (!located) {
      this.pushError(`navigate: unknown panel "${panelId}"`);
      this.scheduleState();
      return;
    }
    await shell.navigateToPanel(located.chapterId, panelId);
    if (shell.coverVisible) {
      shell.hideCover();
    }
    this.scheduleState();
  }

  private pushError(message: string): void {
    this.bridgeErrors = [...this.bridgeErrors, message].slice(-EMBED_ERROR_LIMIT);
  }

  /** Post the live state once, 100 ms after the last change. */
  private scheduleState(): void {
    if (!this.embedMode) {
      return;
    }
    if (this.stateTimer !== null) {
      window.clearTimeout(this.stateTimer);
    }
    this.stateTimer = window.setTimeout(() => {
      this.stateTimer = null;
      this.postState();
    }, STATE_DEBOUNCE_MS);
  }

  private postState(): void {
    this.postToHost({ type: 'pw:state', data: this.buildState() });
  }

  /** The live state snapshot (`pw:state`). */
  buildState(): EmbedStateSnapshot {
    return this.embedState.build(this.shell(), {
      entitlements: this.entitlementTokens,
      errors: this.bridgeErrors,
      loadTimeMs: this.loadMs,
    });
  }

  /** Forward a shell output to the host as `pw:event`. */
  emitToHost(name: string, data: unknown): void {
    if (!this.embedMode) {
      return;
    }
    this.postToHost({ type: 'pw:event', name, data });
  }

  private postToHost(message: EmbedOutboundMessage): void {
    const host = this.hostWindow();
    if (!host) {
      return;
    }
    try {
      host.postMessage(message, this.hostOrigin);
    } catch (e) {
      console.warn('Embed bridge: could not post to host', e);
    }
  }

  // ── Demo chrome ────────────────────────────────────────────────────────

  /**
   * The dev tools' *Vertical scroll* choice: `auto` (the device rule),
   * `offered` (on any screen, in the toolbar's view menu), `open` (switch to
   * it now) or `off`. The address keeps it for a reload.
   */
  setDevBalloonSize(size: BalloonSizeHostMode): void {
    this.balloonSize = parseBalloonSizeHostMode(size) ?? 'auto';
    if (this.embedMode) return;
    const url = new URL(window.location.href);
    if (this.balloonSize !== 'auto') url.searchParams.set('balloonSize', this.balloonSize);
    else url.searchParams.delete('balloonSize');
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href);
    }
  }

  setDevScroll(choice: DevScrollChoice): void {
    this.scrollView = choice === 'auto' ? null : choice === 'off' ? 'off' : 'on';
    if (choice === 'open') {
      this.viewModeOverride = 'scroll';
    } else if (this.viewModeOverride === 'scroll') {
      this.viewModeOverride = 'auto';
    }
    if (this.embedMode) return;
    const url = new URL(window.location.href);
    if (this.scrollView) url.searchParams.set('scrollView', this.scrollView);
    else url.searchParams.delete('scrollView');
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href);
    }
  }

  setDevice(id: string): void {
    if (this.devices.some((d) => d.id === id)) {
      this.device = id;
    }
  }

  toggleDevTools(): void {
    this.devToolsOpen = !this.devToolsOpen;
  }

  /** Load any manifest by URL (the manifest selector's free-form input). */
  loadFromUrl(event: Event, url: string): void {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      return;
    }
    this.activeDemo = '';
    this.manifest = null;
    this.loadManifest(trimmed);
  }

  /** Load a manifest from a local JSON file (no server round trip). */
  loadFromFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const started = performance.now();
    this.loading = true;
    this.error = null;
    file.text().then(
      (text) => {
        try {
          const parsed = JSON.parse(text) as PanelWaveManifest;
          this.activeDemo = '';
          this.manifest = null;
          this.resetMetrics();
          this.loadMs = Math.round(performance.now() - started);
          setTimeout(() => {
            this.manifest = parsed;
            this.loading = false;
          });
          this.log('manifestLoaded', { source: file.name });
        } catch (e) {
          this.loading = false;
          this.error = `${file.name} is not valid JSON: ${e instanceof Error ? e.message : e}`;
        }
      },
      (e: unknown) => {
        this.loading = false;
        this.error = `Could not read ${file.name}: ${e instanceof Error ? e.message : e}`;
      }
    );
  }

  /** Append a shell event to the dev-tools log (newest first, capped). */
  log(type: string, payload: unknown): void {
    let detail: string;
    try {
      detail = typeof payload === 'string' ? payload : JSON.stringify(payload, (_k, v) => (typeof v === 'object' && v && 'layers' in v ? '[…]' : v));
    } catch {
      detail = String(payload);
    }
    if (detail && detail.length > 240) detail = detail.slice(0, 240) + '…';
    this.events = [{ at: Date.now(), type, detail }, ...this.events].slice(0, AppComponent.MAX_EVENTS);
  }

  private resetMetrics(): void {
    this.events = [];
    this.panelChanges = 0;
    this.loadMs = null;
  }

  /** Switch to another demo manifest (destroys and re-creates the player). */
  selectDemo(demoId: string) {
    const demo = this.demos.find((d) => d.id === demoId);
    if (!demo || this.activeDemo === demoId) {
      return;
    }
    this.activeDemo = demoId;
    this.manifest = null;
    this.loadManifest(demo.url);
  }

  private loadManifest(url: string) {
    this.loading = true;
    this.error = null;
    this.resetMetrics();
    const started = performance.now();
    this.http.get<PanelWaveManifest>(url)
      .subscribe({
        next: (manifest) => {
          this.manifest = manifest;
          this.loading = false;
          this.loadMs = Math.round(performance.now() - started);
          this.log('manifestLoaded', { source: url });
        },
        error: (err) => {
          this.error = `Failed to load manifest: ${err.message}`;
          this.loading = false;
          console.error('Error loading manifest:', err);
        }
      });
  }

  // ── Shell outputs ──────────────────────────────────────────────────────

  onPlayerReady() {
    this.log('ready', '');
    this.shellReady = true;
    if (this.embedMode) {
      if (this.loadStartedAt !== null) {
        this.loadMs = Math.round(performance.now() - this.loadStartedAt);
        this.loadStartedAt = null;
      }
      this.applyMuted();
      this.postToHost({ type: 'pw:ready' });
      this.emitToHost('ready', {});
      this.scheduleState();
      this.showClosingWhenReady();
    }
  }

  /** The address bar follows the reading position, as in the reader. */
  onLocationChange(location: PlayerLocation): void {
    this.lastLocation = location;
    this.emitToHost('locationChange', location);
    this.scheduleState();
    if (this.embedMode) {
      return;
    }
    const next = locationUrl(window.location.href, location);
    if (next !== window.location.href) {
      window.history.replaceState(window.history.state, '', next);
    }
  }

  onPanelChange(event: PlayerPanelChangeEvent) {
    this.panelChanges++;
    this.log('panelChange', { panel: event.panelId, previous: event.previousPanelId ?? null, chapter: event.chapter.id });
    // Ids only: the panel and chapter objects carry every layer of the chapter.
    this.emitToHost('panelChange', {
      panelId: event.panelId,
      previousPanelId: event.previousPanelId ?? null,
      chapterId: event.chapter.id,
    });
    this.scheduleState();
  }

  onChapterChange(chapter: Chapter): void {
    this.log('chapterChange', { chapter: chapter.id });
    this.emitToHost('chapterChange', { chapterId: chapter.id, title: chapter.title ?? null });
    this.scheduleState();
  }

  /** Outputs with small, cloneable payloads: logged and forwarded as they are. */
  onShellEvent(name: string, data: unknown): void {
    this.log(name, data);
    this.emitToHost(name, data);
    if (name !== 'cameraChange') {
      this.scheduleState();
    }
  }

  /** `Escape` on stage: back to the reader (the host hears `stageExit`). */
  onStageExit(): void {
    this.log('stageExit', {});
    this.emitToHost('stageExit', {});
    this.setStage(false);
  }

  /**
   * The dev tools' *Stage* switch (and leaving the stage): the work moves
   * between reader and stage at the position the address bar holds, and the
   * address gains or loses `stage=1`, so a reload keeps the choice.
   */
  setStage(on: boolean, options?: StageOptions): void {
    if (on === !!this.stage) return;
    const url = new URL(window.location.href);
    const here = this.embedMode ? this.lastPosition() : parseLocationSearch(url.search);
    if (on) {
      if (here) this.stageAt = here;
      this.stage = options ?? parseStageOptions(true);
      url.searchParams.set('stage', '1');
    } else {
      this.stage = null;
      for (const key of ['stage', 'steps', 'to', 'motion', 'loop', 'role']) url.searchParams.delete(key);
      if (here) {
        this.start = here;
        this.initialPanelId = here.panelId;
      }
    }
    if (!this.embedMode && url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href);
    }
  }

  /** Embed mode: the last reported position as page / panel ids (null before the first). */
  private lastPosition(): { pageId?: string; panelId?: string } | null {
    const at = this.lastLocation;
    if (!at || (!at.pageId && !at.panelId)) return null;
    return { ...(at.pageId ? { pageId: at.pageId } : {}), ...(at.panelId ? { panelId: at.panelId } : {}) };
  }

  onError(error: Error) {
    console.error('Player error:', error);
    this.error = error.message;
    this.log('error', error.message);
    this.pushError(error.message);
    this.emitToHost('error', { message: error.message });
    this.scheduleState();
  }
}
