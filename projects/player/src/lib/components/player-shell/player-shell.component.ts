/**
 * Player Shell Component
 * Main container component that orchestrates the entire PanelWave player
 */

import {
  Component,
  Input,
  Output,
  EventEmitter,
  OnInit,
  OnChanges,
  OnDestroy,
  AfterViewChecked,
  SimpleChanges,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  HostListener,
  ElementRef,
  ViewChild,
  ViewContainerRef,
  NgZone,
  inject,
  type ComponentRef,
} from '@angular/core';

import { HttpClient } from '@angular/common/http';
import { Subject, Subscription, distinctUntilChanged, skip, takeUntil } from 'rxjs';
import { TranslatePipe, TranslateLoader } from '@ngx-translate/core';
import { CustomTranslateLoader } from '../../utils/translation-loader';

import { PlayerEvent } from '../../types';
import type {
  PanelWaveManifest,
  Panel,
  Page,
  Chapter,
  LocaleCode,
  Character as ManifestCharacter,
  Transition,
  VideoLayer,
  VideoTrackingPayload,
  CameraMove,
  ViewMode,
  BalloonConfig,
  Hotspot,
  HotspotGoToAction,
  VariableContext,
  VariableDefinition,
  LocalizedString,
  Mutation,
  Edge,
  PlayerPanelChangeEvent,
  PlayerChapterCompleteEvent,
  PlayerNavigationAttempt,
  PlayerViewChange,
  VariableStore,
  Closing,
} from '../../types';
import type { Character as RosterCharacter } from '../modals/character-roster/character-roster.component';

import { PlayerStateService } from '../../services/player-state.service';
import { ManifestService } from '../../services/manifest.service';
import { VariableStoreService } from '../../services/variable-store.service';
import { FlowEngineService } from '../../services/flow-engine.service';
import { TranslationService } from '../../services/translation.service';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { resolveStartMode } from '../../utils/video-config-utils';
import { videoInstanceId } from '../../utils/video-instance-id';
import { shouldReduceMotion } from '../../utils/animation-utils';
import { panelAnimationPlayTime } from '../../utils/camera-move';
import { BUBBLE_READ_MS, lastBubbleShowAtMs } from '../../utils/bubble-timing-utils';
import { sfxRuntimeSettled } from '../../utils/sfx-loader';
import { readingArrowsRuntimeSettled } from '../../utils/reading-arrows-loader';
import { displayTextRuntimeSettled } from '../../utils/display-text-loader';
import { SFX_READ_MS, lastSfxShowAtMs } from '../../utils/sfx-utils';
import { loadSoundCredits, manifestHasSoundCredits } from '../../utils/sound-credits';
import type { SoundCreditsComponent } from '../modals/sound-credits/sound-credits-sheet';
import {
  manifestClosing,
  type ClosingActionEvent,
  type ClosingHost,
  type ClosingResult,
} from '../../utils/closing-page';
import { evaluateJsonLogic } from '../../utils/json-logic-utils';
import { resolvePanelVariant, resolvePanels } from '../../utils/variant-utils';
import { extrasFromManifest, type CatalogLike } from '../../utils/extras-utils';
import { chapterEntry, chapterReadingOrder, isChapterEndPanel, previousInReadingOrder } from '../../utils/reading-order';
import { pageAspectRatio, pageFormatsOf, pagesForFormat, pickPageFormat } from '../../utils/page-format-utils';
import { OUTPUT_FORMAT_ASPECT } from '../../utils/focus-rect-utils';
import { resolvePageBackground } from '../../utils/page-background';
import { locationUrl, type PlayerLocation } from '../../utils/player-location';
import { workLocales } from '../../utils/work-locales';
import { coverImageSizes, coverImageSrc, coverImageVariants, THUMBNAIL_WIDTH } from '../../utils/thumbnail-utils';
import { AssetUrlService } from '../../services/asset-url.service';
import { PreloadService } from '../../services/preload.service';
import { ImageCacheService } from '../../services/image-cache.service';
import { PANELWAVE_ICON_DATA_URI } from '../../utils/brand';

import { ViewportComponent, type ViewportPreloadTarget } from '../viewport/viewport.component';
import {
  ScrollCardDirective,
  ScrollViewComponent,
  type ScrollFootnoteEvent,
  type ScrollHotspotEvent,
} from '../scroll-view/scroll-view.component';
import { ViewPromptComponent, type ViewPromptChoice } from '../overlays/view-prompt/view-prompt.component';
import {
  ScrollChoiceCardComponent,
  ScrollEndCardComponent,
  ScrollLockedCardComponent,
  ScrollStopCardComponent,
  type ScrollChoiceRow,
} from '../scroll-view/scroll-cards.component';
import type { ScrollViewController, ScrollStripContext } from '../../services/scroll-view.controller';
import { loadScrollView, scrollKit } from '../../utils/scroll-loader';
import type { ScrollChoiceOption, ScrollPathItem, ScrollPathSource } from '../../utils/scroll-path';
import {
  scrollDeviceClass,
  scrollViewOffer,
  type ScrollDeviceClass,
  type ScrollViewHostMode,
  type ScrollViewOffer,
} from '../../utils/scroll-device';
import { scrollOpeningView, type OpeningViewResult } from '../../utils/scroll-opening';
import {
  balloonSizeFloorPx,
  balloonSizeToggleOffered as balloonSizeSwitchOffered,
  chosenBalloonSize,
  effectiveBalloonSize,
  nextBalloonSize,
  parseBalloonSize,
  type BalloonSize,
  type BalloonSizeHostMode,
  type BalloonSizeInputs,
} from '../../utils/balloon-size';
import { clearViewPromptDismissals, recordViewPromptDismissal, viewPromptAllowed } from '../../utils/view-prompt';
import { CanvasStageComponent } from '../canvas-stage/canvas-stage.component';
import { CanvasCameraService, CameraState } from '../../services/canvas-camera.service';
import { ToolbarComponent } from '../toolbar/toolbar.component';
import { LanguageModalComponent } from '../modals/language-modal/language-modal.component';
import { ThumbnailStripComponent } from '../overlays/thumbnail-strip/thumbnail-strip.component';
import { TocOverlayComponent } from '../modals/toc-overlay/toc-overlay.component';
import {
  PaywallOverlayComponent,
  type PaywallAction,
} from '../overlays/paywall-overlay/paywall-overlay.component';
import { PaywallService } from '../../services/paywall.service';
import { HttpEntitlementAdapter } from '../../entitlement/http-entitlement.adapter';
import type { EntitlementSnapshot } from '../../entitlement/paywall-evaluator';
import type { PaywallGate } from '../../types/entitlement.types';
import { SettingsModalComponent, type Preferences } from '../modals/settings-modal/settings-modal.component';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { BubbleVoiceService } from '../../services/bubble-voice.service';
import { PanelDescriptionService } from '../../services/panel-description.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { isLockedPanel } from '../../utils/panel-lock';
import { CharacterRosterComponent } from '../modals/character-roster/character-roster.component';
import { ExtrasViewerComponent, type Extra } from '../modals/extras-viewer/extras-viewer.component';
import { ActionModalComponent } from '../modals/action-modal/action-modal.component';
import { AgeGateComponent, type AgeVerificationResult } from '../overlays/age-gate/age-gate.component';
import { BranchChooserComponent, type BranchChoice } from '../modals/branch-chooser/branch-chooser.component';
import { HotspotActionService, type HotspotUiEffect } from '../../services/hotspot-action.service';
import { branchVisibility, buildBranchGraph, type BranchGraph } from '../../utils/branch-visibility';
import { ShareModalComponent } from '../modals/share-modal/share-modal.component';
import { CommentsDrawerComponent } from '../modals/comments-drawer/comments-drawer.component';
import { PwIconComponent } from '../icon/pw-icon.component';
import { ThemeService, type PwThemeOverride } from '../../services/theme.service';
import { FontLoaderService } from '../../services/font-loader.service';
import { isPrintRender } from '../../utils/widget-utils';
import { WidgetPlaybackService, type VideoModalRequest, type WidgetEvent } from '../../services/widget-playback.service';
import { VideoModalComponent } from '../modals/video-modal/video-modal.component';
import { FootnoteSheetComponent } from '../modals/footnote-sheet/footnote-sheet.component';
import { NotesOverlayComponent } from '../modals/notes-overlay/notes-overlay.component';
import { FootnoteService, type NotesOverview } from '../../services/footnote.service';
import { PrintContextService } from '../../services/print-context.service';
import type { ResolvedFootnote } from '../../utils/footnote-marks';
import { StageContextService, provideStageContext } from '../../services/stage-context.service';
import {
  STAGE_CURTAIN_DUCK,
  STAGE_END_MUSIC_FADE_MS,
  STAGE_SCREEN_FADE_MS,
  normalizeStageOptions,
  stageTransitionFor,
} from '../../utils/stage-options';
import { stageRangeReport, type StageRangeReport } from '../../utils/stage-report';
import { stagePreloadPlan, type StagePreloadPlan } from '../../utils/stage-preload';
import type { StagePreloadFonts } from '../../services/stage-preloader.service';
import type { StageLiveState, StageOptions, StageRef, StageStepMode } from '../../types/stage.types';
import {
  buildStageSteps,
  resolveStageRef,
  stageRangeSteps,
  stageSfxCues,
  type ResolvedStageRef,
  type StageStep,
} from '../../utils/stage-steps';
import { stageSoundTestSource, type StageSoundTestSource } from '../../utils/stage-sound-test';
import { resolveAudioAsset } from '../../utils/audio-asset-utils';
import { stageHotspotChoices, stageSkippedInteractions } from '../../utils/stage-interactions';
// Rendered only inside `@defer` blocks: a lazy chunk (format 1.24, concept T4).
import { ClosingPageComponent } from '../closing-page/closing-page.component';

/** Stage mode: the mouse pointer hides after this long without movement. */
export const STAGE_CURSOR_IDLE_MS = 2000;

/** `manifestCharacters` of a work without characters (stable identity for OnPush inputs). */
const NO_CHARACTERS: ManifestCharacter[] = [];

/** Scroll view: a panel current for less than this sends no `dwell_time` (the dashboard's threshold). */
export const SCROLL_DWELL_MIN_MS = 1000;

/**
 * Factory function for TranslateLoader
 */
export function createTranslateLoader(http: HttpClient): TranslateLoader {
  // Use CustomTranslateLoader to load JSON translation files
  return new CustomTranslateLoader(http);
}

/**
 * Entitlement adapter interface
 * Provides entitlement and paywall functionality
 *
 * An adapter decides NAVIGATION only. It wins over the manifest's paywall
 * rules, so with an adapter the rules no longer lock rendering: a panel the
 * adapter refuses is still rendered. A move to it is stopped at the gate,
 * but a refused entry panel (initial load, bookmark resume) gets the paywall
 * raised OVER its rendered content, and page / canvas view show it in full.
 * Hosts must not rely on an adapter to hide content: strip it on the server
 * (`"x-locked": true` stubs stay locked regardless) or pass an
 * `entitlementSnapshot`, which locks rendering as well.
 */
export interface EntitlementAdapter {
  /**
   * Check if user has access to a specific panel
   */
  hasAccess(panelId: string): Promise<boolean>;

  /**
   * Get entitlement context
   */
  getContext(): Promise<Record<string, unknown>>;

  /**
   * Handle purchase flow
   */
  purchase?(productId: string): Promise<boolean>;
}

/**
 * Player Shell Component
 * Main orchestrator for the PanelWave player
 */
@Component({
    selector: 'pw-player-shell',
    providers: [
      CanvasCameraService,
      ThemeService,
      WidgetPlaybackService,
      FootnoteService,
      FontLoaderService,
      provideStageContext(),
    ],
    imports: [
    TranslatePipe,
    ViewportComponent,
    CanvasStageComponent,
    ToolbarComponent,
    ThumbnailStripComponent,
    TocOverlayComponent,
    PaywallOverlayComponent,
    SettingsModalComponent,
    LanguageModalComponent,
    CharacterRosterComponent,
    ExtrasViewerComponent,
    ActionModalComponent,
    AgeGateComponent,
    BranchChooserComponent,
    ShareModalComponent,
    CommentsDrawerComponent,
    PwIconComponent,
    VideoModalComponent,
    FootnoteSheetComponent,
    NotesOverlayComponent,
    ScrollViewComponent,
    ScrollCardDirective,
    ViewPromptComponent,
    ScrollChoiceCardComponent,
    ScrollEndCardComponent,
    ScrollLockedCardComponent,
    ScrollStopCardComponent,
    ClosingPageComponent
],
    templateUrl: './player-shell.component.html',
    styleUrls: ['./player-shell.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class PlayerShellComponent implements OnInit, OnChanges, AfterViewChecked, OnDestroy {
  /**
   * Manifest to load
   */
  @Input() manifest?: PanelWaveManifest;

  /**
   * Manifest URL (alternative to providing manifest directly)
   */
  @Input() manifestUrl?: string;

  /**
   * Entitlement adapter for paywall integration. Gates navigation only: a
   * refused entry panel gets the paywall over its rendered content (see
   * {@link EntitlementAdapter}); don't rely on it to hide content.
   */
  @Input() entitlementAdapter?: EntitlementAdapter;

  /**
   * What the reader owns. Supplying this switches the manifest's
   * `paywall.rules` on: gated panels stop navigation and raise the paywall
   * overlay instead of erroring out.
   *
   * Omit it and an anonymous snapshot is used, which is the correct default —
   * a reader who has bought nothing sees the free preview and the gate. A
   * work with no paywall rules is unaffected either way.
   */
  @Input() entitlementSnapshot?: EntitlementSnapshot;

  /**
   * Endpoint that returns the reader's entitlement snapshot, with `{workId}`
   * substituted. When set, the shell fetches the snapshot itself instead of
   * the host passing `entitlementSnapshot`.
   */
  @Input() entitlementEndpoint?: string;

  /** Bearer token identifying the reader to `entitlementEndpoint`. */
  @Input() readerToken?: string;

  /**
   * Emitted when a reader acts on the paywall overlay: `purchase` /
   * `subscribe` (with the chosen option's `productId` — a product id or a
   * subscription tier), `login` or `dismiss`. The host owns checkout — the
   * player never talks to a payment provider itself; call
   * `refreshEntitlements()` (or pass a new `entitlementSnapshot`) afterwards.
   */
  @Output() paywallAction = new EventEmitter<{ action: PaywallAction; gate: PaywallGate; productId?: string }>();

  /**
   * Emitted after the reader answers an `age_gate` rule's overlay (verified or
   * not). The result is also persisted on the device so returning readers are
   * not asked again.
   */
  @Output() ageVerified = new EventEmitter<AgeVerificationResult>();

  /**
   * Emitted when the reader likes / unlikes the work. The like is persisted
   * locally (per work); a host with accounts may mirror it server-side.
   */
  @Output() likeChange = new EventEmitter<{ workId: string; liked: boolean }>();

  /**
   * Emitted when the reader sets / clears the bookmark. The bookmark is
   * persisted locally (per work) and resumed on the next load when the host
   * gives no explicit initial position.
   */
  @Output() bookmarkChange = new EventEmitter<{
    workId: string;
    chapterId: string;
    panelId: string;
    bookmarked: boolean;
  }>();

  /**
   * The fullscreen button was used where the browser has no Fullscreen API
   * (WebViews) and the host said it can enlarge the frame (`hostFullscreen`):
   * `fullscreen` is the state the reader asked for (embed protocol v4).
   */
  @Output() fullscreenRequest = new EventEmitter<{ fullscreen: boolean }>();

  /**
   * Host-supplied initial variable values, keyed by variable id and
   * applied once at initialization through a privileged path: unlike
   * runtime mutations, these MAY seed variables the manifest declares
   * `readOnly` — the intended channel for externally-sourced facts
   * (e.g. a verified `user.age` from the host's account system) that
   * in-story content and the settings UI must not be able to change.
   * Values land in each definition's declared scope (global for
   * undeclared ids); the entitlement adapter's context is applied after
   * and wins on collisions.
   */
  @Input() initialVariables?: Record<string, unknown>;

  /**
   * Initial locale
   */
  @Input() locale: LocaleCode = 'en-US';

  /**
   * Initial chapter ID
   */
  @Input() initialChapterId?: string;

  /**
   * Initial panel ID. Without `initialChapterId` the chapter holding the
   * panel is looked up. A panel link opens in panel view.
   */
  @Input() initialPanelId?: string;

  /**
   * Initial page (manifest page id, e.g. from a `?page=` link): opens that
   * page in page view. On a screen whose page format differs, the page
   * showing the same panels opens. Wins over `initialPanelId`.
   */
  @Input() initialPageId?: string;

  /**
   * View to open in. Default: page view when the work has pages (after the
   * cover), panel view for a panel link. `scroll` opens the vertical scroll
   * view where it is offered (see `scrollView`), else the default.
   */
  @Input() initialViewMode?: 'page' | 'panel' | 'scroll';

  /**
   * Link the share dialog offers. Default: the current address with the
   * reading position (`?page=` / `?panel=`, see `locationUrl`).
   */
  @Input() shareUrl?: string;

  /**
   * Closing page (format 1.24): what the host handles itself — checkout with
   * an amount (`support`), the newsletter form, the feedback form. A section
   * whose action the host does not handle falls back to the manifest's
   * address or is not shown. The player never talks to a payment provider or
   * a mail service.
   */
  @Input() closingHost: ClosingHost | null = null;

  /**
   * The reader acted on the closing page: `support`, `share`, `newsletter`,
   * `feedback`, `link`, `made_with` (tracked as `closing_action` by the page).
   * Links have opened already; for the actions the host handles
   * (`closingHost`) it answers with `closingResult()`. Embeds get it as the
   * `closingAction` event.
   */
  @Output() closingAction = new EventEmitter<ClosingActionEvent>();

  /**
   * The reading position changed: cover, page, panel or canvas — for hosts
   * that keep it in the address bar (`locationUrl`) so pages and panels
   * can be bookmarked and shared.
   */
  @Output() locationChange = new EventEmitter<PlayerLocation>();

  /**
   * Enable autoplay
   */
  @Input() autoplay = false;

  /**
   * Seconds per panel in autoplay mode. With the default author timing this
   * only applies to panels without an authored `durationMs` (and the cover);
   * once the reader picks a speed in the toolbar it applies to every panel.
   */
  @Input() secondsPerPanel = 5;

  /**
   * Page view format: 'auto' (default) shows the page sequence of the
   * authored output format that suits the screen (phone → mobile-portrait,
   * 4K → bigscreen-landscape, …); a format id forces that sequence when the
   * work has pages for it.
   */
  @Input() pageFormat = 'auto';

  /**
   * Show the work's cover (`meta.cover` / `extras.cover`) before the first
   * panel when reading starts at the beginning. It also heads the thumbnail
   * strip and the table of contents.
   */
  @Input() showCover = true;

  /**
   * Force reduced motion (host override). Reduced motion is also on when the
   * reader enabled it in Settings or the OS asks for it — see `motionReduced`.
   */
  @Input() reducedMotion = false;

  /** The reader's in-player "Reduced motion" preference (Settings). */
  private prefReducedMotion = false;
  /** Live `prefers-reduced-motion: reduce` media query. */
  private osReducedMotion = shouldReduceMotion();
  private reducedMotionQuery?: MediaQueryList;
  private readonly onReducedMotionQueryChange = (e: MediaQueryListEvent): void => {
    this.osReducedMotion = e.matches;
    this.cdr.markForCheck();
  };

  /**
   * Effective reduced-motion state for every transition the shell drives
   * (panel/page transitions in the viewport, canvas camera glides): the host
   * input, the reader's setting, or the OS preference.
   */
  get motionReduced(): boolean {
    // On stage the presenter's motion level is the only source: an OS
    // preference only seeds it (to `calm`), so a venue laptop with "reduce
    // motion" switched on does not silently kill every transition.
    const stageMotion = this.stageContext.motion;
    if (stageMotion) return stageMotion === 'none';
    return this.reducedMotion || this.prefReducedMotion || this.osReducedMotion;
  }

  /**
   * Show toolbar by default
   */
  @Input() showToolbar = false;

  /**
   * View-mode override for hosts (e.g. the CMS preview harness):
   * 'auto' (default) keeps the manifest-driven behavior (canvas chapters
   * auto-enter canvas view); 'panel' forces classic panel view; 'canvas'
   * enters canvas view whenever the chapter allows it.
   */
  @Input() viewModeOverride: 'auto' | 'panel' | 'canvas' | 'scroll' = 'auto';

  /**
   * Vertical scroll view (format 1.20): `auto` offers it on phones (and on
   * tablets) where the work's home preset switches it on; `on` offers it on
   * any screen with the mobile-portrait values (the CMS preview, demos);
   * `off` never. Embeds pass `off` unless their host asks for it. Never on
   * stage or in print. `viewModeOverride: 'scroll'` implies `on`.
   */
  @Input() scrollView: ScrollViewHostMode = 'auto';

  /**
   * Balloon size for low-vision readers (format 1.20): `auto` = the reader's
   * choice, else the work's `settings.ui.balloonSizeDefault`; `normal` /
   * `large` / `extra-large` fix the size and hide the reader's switch (the
   * CMS preview). Applies only in panel view on screens that are not phones.
   */
  @Input() balloonSize: BalloonSizeHostMode = 'auto';

  /** The first-visit sheet may ask how the reader wants to read (embeds pass false). */
  @Input() viewPrompt = true;

  /** The view changed (toolbar menu, the first-visit sheet, a host input). */
  @Output() viewChange = new EventEmitter<PlayerViewChange>();

  /**
   * Play only this chapter (its manifest `id` or its CMS `chapterId`):
   * reading starts at its entry, next / previous and page turns stop at its
   * ends, the table of contents and thumbnails list only it, and jumps out
   * of it (cross-chapter edges, hotspot `goTo`, `navigateToPanel`) are
   * refused with a `navigationAttempt` carrying `blocked: 'outside-scope'`.
   * Used by chapter embeds (`docs/MULTI_CHAPTER_EMBED.md`). Read on (re)load.
   */
  @Input() chapterScope?: string;

  /**
   * Suspend autoplay while the player is less than half on screen or the
   * browser tab is hidden, and resume it (from the start of the current
   * panel's dwell time) when it is back. Default on.
   */
  @Input() pauseAutoplayWhenHidden = true;

  /**
   * Memory budget of the decoded-image cache in MB (default 100). Pages with
   * several player instances (one per chapter embed) lower it.
   */
  @Input() imageCacheBudgetMb?: number;

  /**
   * Register the web fonts the manifest declares (format 1.17 `font` catalog
   * items) before the first render. Default on; hosts that serve every font
   * themselves turn it off. A family the host page already declares always
   * wins.
   */
  @Input() loadManifestFonts = true;

  /**
   * Extra fields for the analytics `session_start` event, e.g. `embedHost`
   * (the origin of the page that embeds the player) for chapter embeds.
   * Read on (re)load.
   */
  @Input() trackingContext?: Record<string, string | number | boolean>;

  /**
   * Purchase UI policy (embed protocol v4 `pui`): `in_place` shows the
   * paywall's options; `link_out` only a neutral link to `purchaseLinkUrl`;
   * `hidden` a lock without price or link (app hosts under store rules).
   */
  @Input() purchaseUi: 'in_place' | 'link_out' | 'hidden' = 'in_place';

  /** Where `link_out` sends the reader (the work on its reader site). */
  @Input() purchaseLinkUrl?: string;

  /**
   * The host can enlarge the frame itself (embed protocol v4): where the
   * browser has no Fullscreen API, the fullscreen button stays and emits
   * `fullscreenRequest` instead.
   */
  @Input() hostFullscreen = false;

  /**
   * Host-side widget theme on top of the manifest's `ui.theme` (schema
   * 1.10+), e.g. a live theme preview in an authoring tool. Fields set here
   * win; the manifest is not changed. Applied live.
   */
  @Input() themeOverride?: PwThemeOverride | null;

  /**
   * Offer "Sound credits" in the settings sheet and at the foot of the
   * contents overlay when the work has sounds with an attribution (format
   * 1.18). Default on. Turn it off only when the host shows these credits
   * itself: a credit the licence demands (CC BY) must stay reachable for the
   * audience.
   */
  @Input() showSoundCredits = true;

  /**
   * Stage mode (live readings, docs/STAGE_MODE.md): `true` or an options
   * object turns the player into a display for a reading — no reader UI,
   * balloons hidden, sound effects and music on, nothing counted, nothing
   * written to the reader's preferences. Usually set through `pw-stage`, which
   * adds the start screen, the clicker input and the end card; hosts that
   * bring their own chrome set it here. Applied live.
   */
  @Input() stage: StageOptions | boolean | null = null;

  /** The stage context of this player (shared with an enclosing `pw-stage`). */
  readonly stageContext = inject(StageContextService);

  /** Tracking was suppressed by stage mode (and is released when it ends). */
  private stageSuppressedTracking = false;

  /** Stage cursor hiding (pointer listener outside Angular), while on stage. */
  private stageCursor: { dispose(): void } | null = null;
  private readonly zone = inject(NgZone);

  /** Memo of {@link displayTransition}: the viewport restarts on a new object. */
  private stageTransitionMemo: { source: Transition | null; key: string; value: Transition | null } | null = null;

  /** The curtain's duck is on music and ambience. */
  private stageCurtainDucked = false;
  /** Stage settings the audio was synced with (cue mode, music end, start screen); see onStageLiveChange. */
  private stageAudioKey = '';
  /** The end card is up: the reading's sound has faded out and stays out until the presenter steps back. */
  private stageAudioEnded = false;

  /** Manifest id of the chapter `chapterScope` resolved to (set on load). */
  scopedChapterId?: string;

  /** Chapters the table of contents and the thumbnail strip list. */
  listedChapters: Chapter[] = [];

  /** Chapter whose completion was last reported (re-armed on chapter change). */
  private completedChapterId?: string;
  /** Chapter of the current visit (completion is reported once per visit). */
  private visitChapterId?: string;
  /** A page-view video queue finished while off screen: turn the page on return. */
  private pendingQueueAdvance = false;

  /** The player is at least half on screen and its tab is visible. */
  private onScreen = true;
  /** Autoplay is on but its timers are suspended while off screen. */
  private autoplaySuspended = false;
  private visibilityObserver?: IntersectionObserver;
  private readonly onDocumentVisibilityChange = (): void => this.updateOnScreen();
  private hostIntersecting = true;

  /**
   * Player ready
   */
  @Output() ready = new EventEmitter<void>();

  /**
   * The current panel changed. Carries the panel's id (`panelId`, its key in
   * `chapter.panels`) and the id of the panel before it (`previousPanelId`).
   */
  @Output() panelChange = new EventEmitter<PlayerPanelChangeEvent>();

  /**
   * Chapter changed
   */
  @Output() chapterChange = new EventEmitter<Chapter>();

  /**
   * Error occurred
   */
  @Output() error = new EventEmitter<Error>();

  /**
   * Locale changed
   */
  @Output() localeChange = new EventEmitter<LocaleCode>();

  /**
   * Variable changed
   */
  @Output() variableChange = new EventEmitter<{ key: string; value: unknown }>();

  /**
   * Navigation attempted
   */
  @Output() navigationAttempt = new EventEmitter<PlayerNavigationAttempt>();

  /**
   * The reader reached the end of a chapter: an end panel (panel / canvas
   * view) or the chapter's last page on the reader's path (page view).
   * Fires once per chapter visit; entering another chapter re-arms it.
   */
  @Output() chapterComplete = new EventEmitter<PlayerChapterCompleteEvent>();

  /**
   * Autoplay was switched on or off — by the reader's toolbar, the
   * `autoplay` input, or by itself at the end of the work (chapter scope:
   * the chapter). Not emitted for an off-screen suspension.
   */
  @Output() autoplayChange = new EventEmitter<boolean>();

  /**
   * A reader acted on a content widget layer (schema 1.10+): `download`,
   * `play` / `pause` / `ended` (audio player, video modal), `open` / `close`
   * (video modal, iframe shown).
   */
  @Output() widgetEvent = new EventEmitter<WidgetEvent>();

  /**
   * Camera moved in canvas view (throttled).
   */
  @Output() cameraChange = new EventEmitter<CameraState>();

  /**
   * Destroy subject
   */
  private destroy$ = new Subject<void>();

  /**
   * Loading state
   */
  loading = true;

  /**
   * Error state
   */
  hasError = false;

  /**
   * Error message
   */
  errorMessage = '';

  /**
   * Current panel
   */
  currentPanel?: Panel;

  /**
   * Transition for the current panel change, passed to the viewport
   * (resolved edge transition on next, reversed edge transition on
   * previous, null for jumps).
   */
  viewportTransition: Transition | null = null;

  /**
   * Current page (for page view)
   */
  currentPage?: Page;

  /** Cache for {@link pageBackground}: the page lookup runs once per panel. */
  private pageBackgroundCache: { key: unknown[]; color: string } | null = null;

  /**
   * Current chapter
   */
  currentChapter?: Chapter;

  /**
   * Toolbar visibility
   */
  toolbarVisible = false;

  /**
   * Modal visibility states
   */
  tocVisible = false;

  /**
   * Gate blocking the panel the reader tried to open, or null.
   *
   * Held locally rather than in PlayerStateService: the library contains TWO
   * classes of that name — `services/player-state.service.ts` (the one this
   * shell injects and public-api exports) and `state/player-state.service.ts`
   * (which has paywallGate state and showPaywallGate/hidePaywallGate, but is
   * exported nowhere and used by nothing). Reconciling them is a separate
   * change; wiring the paywall through the dead one would be worse than
   * keeping this local.
   */
  paywallGate: PaywallGate | null = null;
  paywallVisible = false;
  /** Product id / tier of the overlay option the reader just picked. */
  paywallProductId?: string;
  /** Adapter built from `entitlementEndpoint`, when the host supplied one. */
  private httpEntitlement?: HttpEntitlementAdapter;

  /**
   * Age gate raised by an `age_gate` paywall rule. The navigation it
   * interrupted is remembered and resumed once the reader passes.
   */
  ageGateVisible = false;
  ageGateMinimumAge = 18;
  private pendingAgeGatedNavigation: {
    chapterId: string;
    panelId: string;
    transition?: Transition;
    cameraMove?: CameraMove;
    mutations?: Mutation[];
  } | null = null;

  /** Reader's like / bookmark for this work (persisted per work on the device). */
  liked = false;
  bookmarked = false;

  /** Branch chooser ("Choices" toolbar button). */
  branchChooserVisible = false;
  branchChoices: BranchChoice[] = [];
  settingsVisible = false;
  languageModalVisible = false;
  charactersVisible = false;
  extrasVisible = false;
  shareVisible = false;
  commentsVisible = false;
  thumbnailsVisible = false;

  /**
   * Action modal state (hotspot openModal action)
   */
  actionModalVisible = false;
  actionModalTitle: LocalizedString | null = null;
  actionModalContent: LocalizedString | null = null;

  /**
   * Extras flattened from the manifest's keyed blocks, plus the item a
   * hotspot openExtras action wants preselected
   */
  extrasList: Extra[] = [];
  extrasInitialId?: string;

  /**
   * Variable context passed to the viewport/canvas for hotspot visibleIf
   * evaluation. Refreshed on navigation and after mutations are applied.
   */
  variableContext: VariableContext | null = null;

  /**
   * Variant-resolved view of the current panel: what the viewport
   * renders and what autoplay/video timing read. Equals `currentPanel`
   * (same reference) when no variant applies. `currentPanel` itself
   * stays the raw manifest panel — identity comparisons depend on it.
   */
  effectivePanel?: Panel;

  /** Id of the variant applied to the current panel, if any. */
  activeVariantId?: string;

  /** Variant-resolved panels of the current chapter (page/canvas views). */
  resolvedPanels: Record<string, Panel> = {};

  /**
   * Manual variant selection per panel id (Alt toolbar cycling):
   * a variant id forces that variant, `null` forces the base panel,
   * absence means automatic condition-based selection. Session-scoped.
   */
  private readonly variantOverrides = new Map<string, string | null>();

  /**
   * The manifest's variable definitions (registered with the store at
   * init; passed to the settings modal's Variables tab).
   */
  variableDefinitions: VariableDefinition[] = [];

  /**
   * Snapshot of current variable values, rebuilt each time the settings
   * modal opens (the modal edits a local copy and emits on save).
   */
  settingsVariableValues: Record<string, unknown> = {};

  /**
   * View mode
   */
  viewMode: ViewMode = 'panel';

  /** Vertical scroll view is offered here (§10.1 of the scroll-view concept). */
  scrollViewAvailable = false;
  private scrollOffer: ScrollViewOffer | null = null;
  /** The strip while scroll view is open. */
  scrollController: ScrollViewController | null = null;
  private scrollSubscription: Subscription | null = null;
  /** Scroll view: the panel that plays (sound, voices, description), once scrolling settled (P12). */
  private stripSoundPanelId: string | undefined;
  /** Scroll view: the last panel that played — timeline music follows it, so a fling does not cut it (§9.2). */
  private stripMusicPanelId: string | undefined;
  /** >0 while the shell itself writes to the store for the strip (no re-plan for its own writes). */
  private stripMuted = 0;
  /** Counts store changes, to tell whether a hotspot action changed the story state. */
  private storeVersion = 0;
  private stripReplanQueued = false;
  /** The store before each choice on the strip, by decision key (*Change choice*). */
  private readonly stripSnapshots = new Map<string, VariableStore>();
  private readonly stripGates = new Map<string, PaywallGate | null>();
  private readonly stripFootnoteMemo = new Map<string, ReadonlyMap<string, readonly ResolvedFootnote[]> | null>();
  private readonly stripRowsMemo = new Map<string, { item: ScrollPathItem; locale: string; rows: ScrollChoiceRow[] }>();
  // By template reference, not by class: the strip is a lazy chunk (`@defer`, concept T7).
  @ViewChild('strip') private scrollViewComponent?: ScrollViewComponent;
  /** Autoplay was on when scroll view opened: it comes back when the reader leaves it. */
  private autoplayBeforeScroll = false;
  /** Where a resumed scroll-view bookmark starts inside its panel. */
  private resumeScrollOffset?: number;
  /** The first-visit sheet should ask for the view (§10.2). */
  viewPromptDue = false;
  /** The device class scroll view was last offered for (`none` on desktops). */
  private scrollDevice: ScrollDeviceClass = 'none';
  /** A switch to scroll view waiting for its chunk (`changeView`); any other switch cancels it. */
  private scrollKitWaiting: { source: PlayerViewChange['source'] } | null = null;
  private availableViewsMemo: { key: string; value: ViewMode[] } | null = null;
  private readingOrderMemo: { chapter: Chapter; format: string | null; order: string[] } | null = null;
  /** The page format a running strip took its order from. */
  private stripFormat: string | null = null;

  /**
   * Page view available (has pages defined)
   */
  pageViewAvailable = false;

  /**
   * Canvas view available for the current chapter (chapter has a canvas
   * layout AND some output preset enables canvasView — schema 1.4).
   */
  canvasViewAvailable = false;

  /**
   * Panels the trail has visited in the current chapter (drives canvas
   * reveal modes and revisit-jumps).
   */
  visitedPanelIds: string[] = [];

  /**
   * Page view and choices: the reader's choices so far (choice panel →
   * the panel the chosen hotspot jumped to). Panels off the chosen path —
   * and the branches of choices still ahead — show as placeholders in page
   * view; pages made up of off-path panels only are skipped.
   */
  private madeChoices = new Map<string, string>();
  /**
   * Snapshot of `madeChoices` for the views (new identity on every change so
   * OnPush children see it): marks the goTo hotspot taken as selected.
   */
  chosenPaths: ReadonlyMap<string, string> = new Map();
  private branchGraph: { manifest: unknown; graph: BranchGraph } | null = null;
  /** Placeholders in page view (off the path, or behind a choice not made yet). */
  hiddenPanelIds: ReadonlySet<string> = new Set();
  /** Off the chosen path for good (pages of these only are skipped). */
  unchosenPanelIds: ReadonlySet<string> = new Set();

  private refreshBranchVisibility(): void {
    this.chosenPaths = new Map(this.madeChoices);
    const manifest = this.manifestService.getManifest();
    if (!manifest?.chapters?.length) {
      this.hiddenPanelIds = this.unchosenPanelIds = new Set();
      return;
    }
    if (this.branchGraph?.manifest !== manifest) {
      this.branchGraph = { manifest, graph: buildBranchGraph(manifest.chapters) };
    }
    const { hidden, unchosen } = branchVisibility(this.branchGraph.graph, this.madeChoices);
    this.hiddenPanelIds = hidden;
    this.unchosenPanelIds = unchosen;
  }

  /** A page whose panels are all off the chosen path: page navigation skips it. */
  private isPageOffPath(page: Page): boolean {
    const ids = (page.layout?.placements ?? []).map((placement) => placement.panelId);
    return ids.length > 0 && ids.every((id) => this.unchosenPanelIds.has(id));
  }

  /**
   * Autoplay timer
   */
  private autoplayTimer?: ReturnType<typeof setTimeout>;

  /**
   * Autoplay enabled state
   */
  autoplayEnabled = false;

  /**
   * Autoplay dwell time source: 'author' plays each panel for its authored
   * `durationMs` (the CMS timeline), 'manual' for the reader's chosen
   * `secondsPerPanel`.
   */
  autoplayTiming: 'author' | 'manual' = 'author';

  /** Page format of the page sequence page view shows (null: pages carry none). */
  activePageFormat: string | null = null;

  /** Cover image (screen-sized and thumbnail), empty when the work has none. */
  coverUrl = '';
  coverThumbUrl = '';
  /** The cover's variants as `srcset` / `sizes` (empty: `coverUrl` alone). */
  coverSrcset = '';
  coverSizes = '';

  /** The cover is shown in place of the story (before the first panel). */
  coverVisible = false;

  /** Upcoming panels the viewport warms (reading-order look-ahead). */
  preloadTargets: ViewportPreloadTarget[] = [];

  /** PanelWave icon on the button that opens the toolbar. */
  readonly panelwaveIcon = PANELWAVE_ICON_DATA_URI;

  // ---------------------------------------------------------------------------
  // Footnotes (format 1.17)
  // ---------------------------------------------------------------------------

  /** Does the work have footnotes or a source list (toolbar entries)? */
  get hasFootnotes(): boolean {
    return this.footnoteService.hasFootnotes();
  }

  /** The reader may switch the marks (work has footnotes, ui.controls.showFootnotesToggle not false). */
  get footnotesToggleOffered(): boolean {
    return this.hasFootnotes && this.manifestService.getManifest()?.ui?.controls?.showFootnotesToggle !== false;
  }

  /** The reader may switch the spoken panel descriptions (ui.controls.showDescriptionsToggle, format 1.19). */
  get descriptionsToggleOffered(): boolean {
    return this.manifestService.getManifest()?.ui?.controls?.showDescriptionsToggle === true;
  }

  // ── Balloon size for low-vision readers (format 1.20, §22) ───────────────

  /** What decides the size: the host input, the work's settings.ui, the reader's stored choice. */
  private balloonSizeInputs(): BalloonSizeInputs {
    const ui = this.manifestService.getManifest()?.settings?.ui;
    return {
      host: this.balloonSize,
      workDefault: ui?.balloonSizeDefault,
      workOffersToggle: ui?.showBalloonSizeToggle !== false,
      stored: this.playerState.getPreferences().balloonSize,
    };
  }

  /** The size chosen for this work (Settings shows it; `session_start` reports it). */
  get balloonSizeChosen(): BalloonSize {
    return chosenBalloonSize(this.balloonSizeInputs());
  }

  /** The reader gets the switch: the work offers it, the host leaves it open, no phone, no stage, no print. */
  get balloonSizeToggleOffered(): boolean {
    return balloonSizeSwitchOffered({
      workOffersToggle: this.manifestService.getManifest()?.settings?.ui?.showBalloonSizeToggle !== false,
      host: this.balloonSize,
      phone: this.scrollDevice === 'phone',
      excluded: this.stageActive || isPrintRender(),
    });
  }

  /** Panel view's balloon lettering floor for the viewport: 9 / 18 / 26 px (normal off panel view and on phones). */
  get panelMinLetteringPx(): number {
    const panelView = this.viewMode === 'panel' && !this.stageActive && !isPrintRender();
    return balloonSizeFloorPx(
      effectiveBalloonSize(this.balloonSizeInputs(), { panelView, phone: this.scrollDevice === 'phone' })
    );
  }

  /**
   * The reader picked a size (Settings, the toolbar's Aa button). Stored with
   * the other preferences, so it keeps applying on every panel, visit and
   * work. Large or Extra large picked in page view opens panel view, where
   * they show.
   */
  setBalloonSize(size: BalloonSize): void {
    if (!parseBalloonSize(size)) return;
    this.playerState.updatePreference('balloonSize', size);
    if (size !== 'normal' && this.viewMode === 'page') this.changeView('panel', 'menu');
    this.cdr.markForCheck();
  }

  /** Toolbar Aa button: Normal → Large → Extra large → Normal. */
  onCycleBalloonSize(): void {
    this.setBalloonSize(nextBalloonSize(this.balloonSizeChosen));
  }

  /** Marks drawn: the reader's toggle, or in a print render the print option. */
  get footnoteMarksShown(): boolean {
    if (isPrintRender()) return this.printContext.footnotes === 'show';
    if (this.stageActive) return false;
    return this.footnotesEnabled;
  }

  // ── Stage mode (live readings) ────────────────────────────────────────────

  /** Stage mode is on: no reader UI, the stage rules of docs/STAGE_MODE.md apply. */
  get stageActive(): boolean {
    return this.stageContext.active;
  }

  /**
   * The start screen is up: the story is neither drawn nor heard yet (as
   * under the reader's cover). Start mounts the first step fresh, so its
   * motion, timed sound effects and music begin with the reading.
   */
  get stageWaiting(): boolean {
    return this.stageContext.waiting;
  }

  /** Balloons and captions drawn: the reader's toggle, on stage the presenter's (`L`). */
  get shownSpeech(): boolean {
    return this.stageActive ? this.stageContext.showsBalloons : this.speechEnabled;
  }

  /** Colour around the picture on stage (black surround); null = the page colour. */
  get stageSurround(): string | null {
    return this.stageContext.settings?.surround === 'black' ? '#000' : null;
  }

  /**
   * The transition handed to the viewport: off stage the authored one; on
   * stage the stage rule (fallback fade, *Calm* mapping, *None* cuts).
   * Memoized — the viewport reads the input when the panel changes, and a
   * new object per check would be wasted work for the change detector.
   */
  get displayTransition(): Transition | null {
    const settings = this.stageContext.settings;
    if (!settings) return this.viewportTransition;
    const source = this.viewportTransition;
    const key = `${settings.motion}|${settings.transition.type}|${settings.transition.durationMs}|${settings.transition.easing}|${settings.transition.dir ?? ''}`;
    const memo = this.stageTransitionMemo;
    if (memo && memo.source === source && memo.key === key) return memo.value;
    const value = stageTransitionFor(source, settings);
    this.stageTransitionMemo = { source, key, value };
    return value;
  }

  /**
   * Read the `stage` input into the stage context. Called before the first
   * load (so tracking is held before a session opens) and on every change.
   */
  private applyStageInput(): void {
    const wasActive = this.stageContext.active;
    const settings = normalizeStageOptions(this.stage, { osReducedMotion: shouldReduceMotion() });
    this.stageContext.configure(settings);
    this.stageTransitionMemo = null;
    if (settings) {
      // P12: a reading is not counted — no session, no panel views, no dwell.
      if (!this.trackingService.isSuppressed()) {
        this.trackingService.setSuppressed(true);
        this.stageSuppressedTracking = true;
      }
      if (!wasActive) this.enterStage();
      this.startStageCursor();
    } else {
      this.stopStageCursor();
      if (wasActive) this.updateScrollAvailability();
    }
    // Switched off mid-load, tracking stays held until the next load: the
    // session that opened on stage is never counted (see reload()).
  }

  /**
   * Clear the reader UI for the stage (also when stage mode is switched on
   * mid-read). The reader's autoplay stops: on stage the StageController
   * steps (booth loop, `A`), so the stage's own rules (range, cues, choices) hold.
   */
  private enterStage(): void {
    if (this.viewMode === 'scroll') {
      this.setViewMode('panel');
    }
    this.scrollViewAvailable = false;
    this.scrollOffer = null;
    this.toolbarVisible = false;
    this.thumbnailsVisible = false;
    this.tocVisible = this.settingsVisible = this.languageModalVisible = this.charactersVisible = false;
    this.extrasVisible = this.shareVisible = this.commentsVisible = this.notesVisible = false;
    this.actionModalVisible = false;
    this.footnoteSheet = null;
    this.autoplayHeldByFootnote = false;
    this.closeSoundCredits();
    if (this.coverVisible) this.hideCover();
    if (this.autoplayEnabled) {
      this.stopAutoplay();
      this.autoplayEnabled = false;
    }
  }

  /**
   * Hide the mouse pointer after {@link STAGE_CURSOR_IDLE_MS} without
   * movement — a pointer parked on the projected picture is the most visible
   * thing in the room. Runs outside Angular and only toggles a host class.
   */
  private startStageCursor(): void {
    if (this.stageCursor || typeof window === 'undefined') return;
    const el = this.host.nativeElement as HTMLElement;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const hide = (): void => el.classList.add('pw-stage-cursor-hidden');
    const onMove = (): void => {
      el.classList.remove('pw-stage-cursor-hidden');
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(hide, STAGE_CURSOR_IDLE_MS);
    };
    this.zone.runOutsideAngular(() => {
      el.addEventListener('pointermove', onMove, { passive: true });
      onMove();
    });
    this.stageCursor = {
      dispose: () => {
        el.removeEventListener('pointermove', onMove);
        if (timer !== null) clearTimeout(timer);
        el.classList.remove('pw-stage-cursor-hidden');
      },
    };
  }

  private stopStageCursor(): void {
    this.stageCursor?.dispose();
    this.stageCursor = null;
  }

  /** Give tracking back to the host. What was held during the reading is dropped, not sent. */
  private releaseStageTracking(): void {
    if (!this.stageSuppressedTracking) return;
    this.stageSuppressedTracking = false;
    this.trackingService.setSuppressed(false, { dropHeld: true });
  }

  // Stage navigation API: the primitives StageController steps with. Public
  // for hosts that bring their own stage chrome (docs/STAGE_MODE.md).

  /** The current position as a stage step (page view: a page step). */
  get stagePosition(): StageStep | null {
    const chapterId = this.currentChapter?.id;
    const panelId = this.getCurrentPanelId();
    if (!chapterId || !panelId) return null;
    if (this.viewMode === 'page' && this.currentPage) {
      return { kind: 'page', chapterId, panelId, pageId: this.currentPage.id };
    }
    const pageId = this.findPageContainingPanel(panelId)?.id;
    return { kind: 'panel', chapterId, panelId, ...(pageId ? { pageId } : {}) };
  }

  /** A panel / page transition or a canvas camera flight is running. */
  get transitionRunning(): boolean {
    if (this.viewMode === 'canvas') return this.canvasCamera.isAnimating;
    return !!this.viewportComponent?.transitioning;
  }

  /**
   * Finish a running transition or camera flight at once: the incoming
   * panel / page stands. Returns whether one was running.
   */
  finishTransitionNow(): boolean {
    const done =
      this.viewMode === 'canvas' ? this.canvasCamera.finish() : (this.viewportComponent?.finishTransitionNow() ?? false);
    if (done) this.cdr.markForCheck();
    return done;
  }

  /** Switch between page and panel view. False when the view is not available here. */
  showView(mode: 'page' | 'panel'): boolean {
    if (this.viewMode === mode) return true;
    if (mode === 'page' && !this.findPageContainingPanel()) return false;
    this.setViewMode(mode);
    // Sound effects on cue wait for their click in panel view only.
    if (this.stageActive) this.syncPanelAudio();
    this.cdr.markForCheck();
    return this.viewMode === mode;
  }

  /** The page of the active format that shows a panel (default: the current one). */
  pageOfPanel(panelId?: string, chapterId?: string): Page | undefined {
    const id = panelId ?? this.getCurrentPanelId();
    const chapter = chapterId
      ? this.manifestService.getChapter(chapterId)
      : (id && this.findChapterOfPanel(id)) || this.currentChapter;
    return this.findPageContainingPanel(id, chapter ?? undefined);
  }

  /**
   * Where *next* goes from the current panel, without moving: the next panel
   * (into the next chapter at a chapter end), `'decision'` where the reader
   * chooses, null at the end of the work or of the chapter scope.
   */
  peekNextPanel(): Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'> | 'decision' | null {
    const chapter = this.currentChapter;
    const panelId = this.getCurrentPanelId();
    if (!chapter || !panelId) return null;
    if (this.isDecisionAhead()) return 'decision';
    const settings = this.manifestService.getManifest()?.settings;
    const result = this.flowEngine.getNextInChapter(
      chapter,
      panelId,
      this.variableStore.createContext(chapter.id),
      this.flowEngine.getDefaultTransition(settings),
      undefined,
      this.orderFormat
    );
    let target: { chapterId: string; panelId: string } | null = null;
    if (result.nextPanelId) {
      const chapterId = this.manifestService.getPanel(result.nextPanelId)?.chapterId ?? chapter.id;
      target = this.inScope(chapterId) ? { chapterId, panelId: result.nextPanelId } : null;
    } else if (isChapterEndPanel(chapter, panelId, this.orderFormat)) {
      const next = this.adjacentChapter(1);
      const first = chapterEntry(next, this.orderFormat);
      if (next && first) target = { chapterId: next.id, panelId: first };
    }
    if (!target) return null;
    const pageId = this.pageOfPanel(target.panelId, target.chapterId)?.id;
    return { ...target, ...(pageId ? { pageId } : {}) };
  }

  /** Where *next page* goes from the current page (page view), without moving. */
  peekNextPage(): Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'> | 'decision' | null {
    const chapter = this.currentChapter;
    const page = this.currentPage;
    if (!chapter || !page) return null;
    if (this.pendingDecisionOnPage()) return 'decision';
    const pages = this.chapterPages(chapter);
    const index = pages.findIndex((candidate) => candidate.id === page.id);
    let next = index >= 0 ? pages.slice(index + 1).find((candidate) => !this.isPageOffPath(candidate)) : undefined;
    let nextChapter: Chapter = chapter;
    if (!next) {
      const adjacent = this.adjacentChapter(1);
      next = this.chapterPages(adjacent).find((candidate) => !this.isPageOffPath(candidate));
      if (adjacent) nextChapter = adjacent;
    }
    const panelId = next ? this.firstPanelOf(next) : undefined;
    return next && panelId ? { chapterId: nextChapter.id, panelId, pageId: next.id } : null;
  }

  /**
   * Go to a stage step: its panel full screen, or its page as a whole. A
   * jump, not a step — it plays the stage transition (a cross-fade).
   */
  async goToStageStep(step: Pick<StageStep, 'kind' | 'chapterId' | 'panelId' | 'pageId'>): Promise<void> {
    if (step.panelId !== this.getCurrentPanelId() || step.chapterId !== this.currentChapter?.id) {
      await this.navigateToPanel(step.chapterId, step.panelId);
    }
    if (step.kind === 'page') {
      this.showView('page');
      const page = step.pageId ? this.chapterPages(this.currentChapter).find((p) => p.id === step.pageId) : undefined;
      if (page && page !== this.currentPage && this.viewMode === 'page') this.showPage(page);
    } else {
      this.showView('panel');
    }
    this.cdr.markForCheck();
  }

  /** Close the branch chooser without choosing (stage: *previous* at a decision). */
  dismissBranchChooser(): void {
    this.branchChooserVisible = false;
    this.cdr.markForCheck();
  }

  /** Every step of the reading in a step mode (chapter scope and active page format applied). */
  stageSteps(mode: StageStepMode): StageStep[] {
    return buildStageSteps(this.manifestService.getManifest(), {
      mode,
      pageFormat: this.activePageFormat,
      ...(this.scopedChapterId ? { chapterIds: [this.scopedChapterId] } : {}),
    });
  }

  /** A stage reference (range start / end) resolved against the loaded work. */
  resolveStageRef(ref: StageRef | null | undefined): ResolvedStageRef | null {
    return resolveStageRef(this.manifestService.getManifest(), ref, this.activePageFormat);
  }

  /**
   * What the start screen's sound test plays for this reading: the first
   * music (else ambience) of its range in the active format, from where the
   * reading would hear it; a tone when there is none.
   */
  stageSoundTestSource(): StageSoundTestSource {
    const manifest = this.manifestService.getManifest();
    const range = this.stageContext.settings?.range ?? {};
    const steps = this.stageSteps('panels');
    const panelOf = (ref: ResolvedStageRef | null, last: boolean): string | undefined => {
      if (!ref) return undefined;
      if (ref.panelId) return ref.panelId;
      const matching = steps.filter((step) => (ref.pageId ? step.pageId === ref.pageId : step.chapterId === ref.chapterId));
      return (last ? matching[matching.length - 1] : matching[0])?.panelId;
    };
    const seconds = Number(manifest?.settings?.ui?.secondsPerPanel);
    const base = manifest?.assets?.base;
    return stageSoundTestSource(manifest, {
      format: this.activePageFormat,
      fromPanelId: panelOf(this.resolveStageRef(range.from), false) ?? this.getCurrentPanelId(),
      toPanelId: panelOf(this.resolveStageRef(range.to), true),
      ...(Number.isFinite(seconds) && seconds > 0 ? { defaultPanelMs: seconds * 1000 } : {}),
      assetRole: (assetId) => {
        const resolved = resolveAudioAsset(this.manifestService.getAsset(assetId), base);
        return 'error' in resolved ? undefined : resolved.role;
      },
    });
  }

  /** Cue mode: play the sound of one sound effect of the shown panel now (StageController's cue step). */
  fireStageSfx(panelId: string, layerId: string): boolean {
    return this.panelAudio.fireSfx(panelId, layerId);
  }

  /**
   * How long autoplay stays on the current step on stage (the booth loop,
   * `A`): the reader's author timing — the panel's (or page's) dwell, never
   * cutting short an authored animation, the last timed balloon or sound
   * effect, plus a spoken description.
   */
  stageDwellMs(): number {
    return this.autoplayDwellMs();
  }

  /**
   * The end card is up (true) or the presenter stepped back into the story
   * (false): the music and every sound of the panel fade out over
   * {@link STAGE_END_MUSIC_FADE_MS}; back in the story they follow the panel again.
   */
  stageEndAudio(ended: boolean): void {
    if (ended === this.stageAudioEnded) return;
    this.stageAudioEnded = ended;
    if (ended) {
      this.panelAudio.stopAll(STAGE_END_MUSIC_FADE_MS);
      this.sequenceAudio.stopAll(STAGE_END_MUSIC_FADE_MS);
    }
    this.syncPanelAudio();
  }

  /**
   * What the start screen says about the reading's range (concept §9.1, §13):
   * panels, locked panels (Start is refused), panels waiting for the age
   * check, recorded descriptions, video panels, content warnings, cued sound
   * effects. The range runs from `range.from` (else the current position) to
   * `range.to` (else the end of the work or the chapter scope).
   */
  stageRangeReport(): StageRangeReport {
    return stageRangeReport(
      this.manifestService.getManifest(),
      this.stageRangePanelIds(),
      (panelId) => {
        if (!this.paywallService.isPanelLocked(panelId)) return null;
        return this.paywallService.evaluate(panelId).reason === 'age_verification_required' ? 'age' : 'locked';
      }
    );
  }

  /** Raise the age check for the range's panels that wait for it (start screen). */
  stagePromptAgeGate(): void {
    this.promptAgeGate(this.stageRangeReport().ageLocked);
  }

  /** The panels of the reading's range, in reading order (see {@link stageRangeReport}). */
  stageRangePanelIds(): string[] {
    const settings = this.stageContext.settings;
    const position = this.stagePosition;
    const from =
      this.resolveStageRef(settings?.range.from) ??
      (position ? { chapterId: position.chapterId, panelId: position.panelId } : null);
    return stageRangeSteps(this.stageSteps('panels'), from, this.resolveStageRef(settings?.range.to)).map(
      (step) => step.panelId
    );
  }

  /**
   * What the stage preloader fetches for the range (concept §10.5): pictures
   * at the variant for `widthPx` device pixels, posters, sounds, timeline
   * music — keyed by the URLs the renderers and the audio services ask for.
   */
  stagePreloadPlan(widthPx: number): StagePreloadPlan {
    const manifest = this.manifestService.getManifest();
    const base = manifest?.assets?.base;
    return stagePreloadPlan(manifest, this.stageRangePanelIds(), widthPx, {
      asset: (assetId) => this.manifestService.getAsset(assetId, this.locale),
      imageUrl: (src) => this.assetUrl.url(src, 'image'),
      audioUrl: (assetId) => {
        const resolved = resolveAudioAsset(this.manifestService.getAsset(assetId), base);
        return 'error' in resolved ? null : resolved.url;
      },
    });
  }

  /** The work's fonts, for the stage preloader. */
  stagePreloadFonts(): StagePreloadFonts {
    return { total: this.fontLoader.faceCount, load: (onSettled) => this.fontLoader.loadEach(onSettled) };
  }

  /** A live toggle changed (balloons, lettering, descriptions, sound): mixer and view follow. */
  private onStageLiveChange(): void {
    this.applyAudioPreferences();
    // How sound follows the panels (cue mode, music end, the start screen) changed: re-sync it.
    const settings = this.stageContext.settings;
    const audioKey = settings ? `${settings.sfxCue}|${settings.music.onEnd}|${this.stageContext.waiting}` : '';
    if (audioKey !== this.stageAudioKey) {
      this.stageAudioKey = audioKey;
      this.syncPanelAudio();
    }
    this.cdr.markForCheck();
  }

  /** The current chapter's footnotes, numbered for the page format shown, in the reader's language. */
  get chapterFootnotes(): ReadonlyMap<string, readonly ResolvedFootnote[]> | null {
    return this.footnoteService.chapterFootnotes(this.currentChapter, this.footnoteFormat, this.locale);
  }

  /** The page format numbers follow: the one shown (page view picks it), null = every page. */
  private get footnoteFormat(): string | null {
    return this.activePageFormat ?? null;
  }

  /** The footnotes of the panel whose sheet is open. */
  get footnoteSheetNotes(): readonly ResolvedFootnote[] {
    const sheet = this.footnoteSheet;
    return (sheet && this.sheetFootnotes(sheet)?.get(sheet.panelId)) || [];
  }

  /** The footnotes the sheet's panel is numbered in: its own chapter in scroll view, else the current one. */
  private sheetFootnotes(sheet: { chapterId?: string }): ReadonlyMap<string, readonly ResolvedFootnote[]> | null {
    return this.viewMode === 'scroll' && sheet.chapterId ? this.stripFootnotes(sheet.chapterId) : this.chapterFootnotes;
  }

  /**
   * The sheet's panel is shown: on the current page (page view), in the
   * strip (scroll view: the reader reads on while it is open), else the
   * current panel.
   */
  private footnoteSheetPanelShown(panelId: string): boolean {
    if (this.viewMode === 'page') return this.currentPagePanelIds.includes(panelId);
    if (this.viewMode === 'scroll') return (this.scrollController?.indexOfPanel(panelId) ?? -1) >= 0;
    return this.getCurrentPanelId() === panelId;
  }

  /** The "Notes & sources" overview content. */
  get notesOverview(): NotesOverview {
    return this.footnoteService.overview(this.footnoteFormat, this.locale);
  }

  /** Right-to-left work (settings.ui.mangaMode): corner and balloon marks sit on the left. */
  get footnotesRtl(): boolean {
    return this.manifestService.getManifest()?.settings?.ui?.mangaMode === true;
  }

  /** A footnote mark was activated: open (or switch) the sheet. */
  onFootnoteActivate(event: { panelId: string; footnoteId: string }): void {
    const note = this.chapterFootnotes?.get(event.panelId)?.find((n) => n.id === event.footnoteId);
    if (!note) return;
    this.footnoteSheet = { panelId: event.panelId, footnoteId: event.footnoteId };
    this.trackingService.track('footnoteOpen', {
      panelId: event.panelId,
      chapterId: this.currentChapter?.id,
      footnoteId: event.footnoteId,
      kind: note.kind,
    });
    this.cdr.markForCheck();
  }

  closeFootnoteSheet(): void {
    if (!this.footnoteSheet) return;
    this.footnoteSheet = null;
    if (this.autoplayHeldByFootnote) {
      this.autoplayHeldByFootnote = false;
      if (this.autoplayEnabled && !this.autoplayTimer) {
        this.startAutoplay();
      }
    }
    this.cdr.markForCheck();
  }

  onToggleFootnotes(): void {
    this.setFootnotesEnabled(!this.footnotesEnabled);
  }

  /** Footnote marks on/off; the overview keeps every note reachable. */
  setFootnotesEnabled(enabled: boolean): void {
    if (this.footnotesEnabled === enabled) return;
    this.footnotesEnabled = enabled;
    this.playerState.updatePreference('footnotes', enabled);
    if (!enabled) this.closeFootnoteSheet();
    this.trackingService.track('footnotes_toggle', { enabled });
    this.cdr.markForCheck();
  }

  onOpenNotes(): void {
    this.notesVisible = true;
  }

  /** Overview: go to the note's panel and open its sheet there. */
  async onNotesOpenNote(target: { chapterId: string; panelId: string; footnoteId: string }): Promise<void> {
    this.notesVisible = false;
    this.footnoteSheet = null;
    const here = this.currentChapter?.id === target.chapterId
      && (this.getCurrentPanelId() === target.panelId || this.currentPagePanelIds.includes(target.panelId));
    if (!here) {
      await this.navigateToPanel(target.chapterId, target.panelId);
    }
    this.onFootnoteActivate({ panelId: target.panelId, footnoteId: target.footnoteId });
  }

  /** The sheet is shown: open, and its panel is on screen with footnotes. */
  get footnoteSheetOpen(): boolean {
    const sheet = this.footnoteSheet;
    if (!sheet || this.coverVisible) return false;
    return this.footnoteSheetPanelShown(sheet.panelId) && this.footnoteSheetNotes.length > 0;
  }

  /** The sheet belongs to a panel that is no longer shown (panel / page / chapter change): close it. */
  private closeFootnoteSheetIfGone(): void {
    const sheet = this.footnoteSheet;
    if (!sheet) return;
    if (!this.footnoteSheetPanelShown(sheet.panelId) || !this.sheetFootnotes(sheet)?.get(sheet.panelId)?.length) {
      this.closeFootnoteSheet();
    }
  }

  /** Panels on the current page (page view): all of them are "current" in the thumbnail strip. */
  get currentPagePanelIds(): string[] {
    if (this.viewMode !== 'page' || !this.currentPage || this.coverVisible) {
      return [];
    }
    return (this.currentPage.layout?.placements ?? []).map((placement) => placement.panelId);
  }

  /**
   * Speech-bubble toggle state. Every bubble is implicitly subject to this
   * (schema 1.3) — per-bubble visibleIf is reserved for story logic.
   * Initialized from the manifest's settings.ui.speechDefault.
   */
  speechEnabled = true;

  /**
   * Audio toggle state: the music and ambient buses and the sound outside
   * the buses (video, audio widgets) — not sound effects, voices or spoken
   * descriptions, which have their own toggles.
   * Reader preference when set, else the manifest's settings.ui.audioDefault.
   */
  audioEnabled = true;

  /**
   * SFX toggle state (sfx bus, which also carries `ui` sounds). Reader
   * preference when set, else the manifest's settings.ui.sfxDefault.
   */
  sfxEnabled = true;

  /**
   * Voices toggle state: the balloons' spoken lines (BubbleVoiceService) and
   * the voiceover bus. Reader preference when set, else the manifest's
   * settings.ui.voicesDefault (schema 1.12; off unless the work sets it).
   */
  voicesEnabled = false;

  /**
   * Describe-panels toggle state (format 1.19): each panel's spoken
   * description (`accessibility.audioAssetId`) plays when the reader enters
   * it (PanelDescriptionService). Reader preference when set, else the
   * manifest's settings.ui.descriptionsDefault (off unless the work sets it).
   */
  descriptionsEnabled = false;

  /**
   * Footnotes toggle state (format 1.17): whether the footnote marks show on
   * the panels. Reader preference when set, else the manifest's
   * settings.ui.footnotesDefault (default on). A print render follows the
   * print options instead (marks only with the "Notes & sources" appendix).
   */
  footnotesEnabled = true;

  /** The open footnote sheet: the panel and the footnote the reader activated. */
  /** The open footnote sheet; `chapterId` in scroll view (the strip spans chapters). */
  footnoteSheet: { panelId: string; footnoteId: string; chapterId?: string } | null = null;

  /** The "Notes & sources" overview (toolbar). */
  notesVisible = false;

  /** Autoplay waits while the footnote sheet is open and continues when it closes. */
  private autoplayHeldByFootnote = false;

  private readonly footnoteService = inject(FootnoteService);
  private readonly printContext = inject(PrintContextService);

  // ---------------------------------------------------------------------------
  // Sound credits (format 1.18)
  // ---------------------------------------------------------------------------

  /** The work has sounds with an attribution (set on load). */
  hasSoundCredits = false;

  /** Where the sheet is created: after the other sheets, so it lies over the one it was opened from. */
  @ViewChild('soundCreditsOutlet', { read: ViewContainerRef }) private soundCreditsOutlet?: ViewContainerRef;
  /** The panel / page viewport (absent in canvas view and behind the cover). */
  @ViewChild(ViewportComponent) private viewportComponent?: ViewportComponent;
  private soundCreditsRef: ComponentRef<SoundCreditsComponent> | null = null;
  /** The reader asked for the sheet and its chunk is on the way. */
  private soundCreditsWanted = false;

  /** The entries in Settings and Contents show: the work has credits and the host has not switched them off. */
  get soundCreditsOffered(): boolean {
    return this.showSoundCredits && this.hasSoundCredits;
  }

  /** The "Sound credits" sheet is open. */
  get soundCreditsOpen(): boolean {
    return !!this.soundCreditsRef;
  }

  /**
   * Open the "Sound credits" sheet (its chunk is fetched on first use). Does
   * nothing for a work without credits. Also for hosts that open it from a
   * menu of their own.
   */
  async openSoundCredits(): Promise<void> {
    if (this.soundCreditsRef || this.soundCreditsWanted || !this.hasSoundCredits) return;
    this.soundCreditsWanted = true;
    const kit = await loadSoundCredits().catch(() => null);
    const outlet = this.soundCreditsOutlet;
    const wanted = this.soundCreditsWanted;
    this.soundCreditsWanted = false;
    if (!kit || !outlet || !wanted) return;
    const ref = (this.soundCreditsRef = outlet.createComponent(kit.SoundCreditsComponent));
    ref.setInput('credits', kit.soundCredits(this.manifestService.getManifest()));
    ref.instance.close.subscribe(() => this.closeSoundCredits());
    // The view around the outlet went away (reload, error screen): the sheet went with it.
    ref.onDestroy(() => {
      if (this.soundCreditsRef === ref) this.soundCreditsRef = null;
    });
    this.cdr.markForCheck();
  }

  closeSoundCredits(): void {
    this.soundCreditsWanted = false;
    this.soundCreditsRef?.destroy();
    this.cdr.markForCheck();
  }

  // ---------------------------------------------------------------------------
  // Closing page (format 1.24)
  // ---------------------------------------------------------------------------

  /** The work's closing block when it ends with a closing page (set on load), else null. */
  closing: Closing | null = null;

  /**
   * Where the closing page was opened: it stays open only while the reader is
   * still there — a jump (contents, thumbnails), another view or the cover
   * closes it without further bookkeeping.
   */
  private closingAt: { view: ViewMode; panel: Panel | null; page: Page | null } | null = null;

  /** Page / panel / canvas view: the closing page lies over the last panel. */
  get closingOpen(): boolean {
    const at = this.closingAt;
    return (
      !!at &&
      at.view === this.viewMode &&
      at.panel === (this.currentPanel ?? null) &&
      at.page === (this.currentPage ?? null) &&
      !this.coverVisible &&
      !this.stageActive
    );
  }

  /** The host's last answer to a form or checkout action, shown by the page. */
  closingResultState: ClosingResult | null = null;

  /** `closing_view` was sent in this session. */
  private closingViewTracked = false;

  /**
   * The work ends with a closing page here: it has one, the reader is not on
   * stage, and a chapter embed shows it only when its chapter is the work's
   * last.
   */
  get closingOffered(): boolean {
    if (!this.closing || this.stageActive) return false;
    if (this.scopedChapterId) {
      const chapters = this.loadedManifest?.chapters ?? [];
      return chapters[chapters.length - 1]?.id === this.scopedChapterId;
    }
    return true;
  }

  /**
   * Open the closing page over the last panel (page, panel and canvas view).
   * Next at the end of the work does this; hosts may call it too (the CMS
   * preview shows the page while it is edited). Returns whether it opened.
   */
  openClosingPage(): boolean {
    if (!this.closingOffered || this.viewMode === 'scroll' || this.coverVisible) return false;
    if (!this.closingOpen) {
      this.closingAt = { view: this.viewMode, panel: this.currentPanel ?? null, page: this.currentPage ?? null };
      this.cdr.markForCheck();
    }
    return true;
  }

  /** Back to the last panel. */
  closeClosingPage(): void {
    if (!this.closingAt) return;
    this.closingAt = null;
    this.cdr.markForCheck();
  }

  /** The closing page was rendered (layer or the scroll view's flow): `closing_view`, once per session. */
  onClosingShown(): void {
    if (this.closingViewTracked) return;
    this.closingViewTracked = true;
    this.trackingService.track('closing_view', { view: this.viewMode });
  }

  /** The host's answer to a form or checkout action: the page shows a thank-you or the error. */
  closingResult(result: ClosingResult): void {
    this.closingResultState = { ...result };
    this.cdr.markForCheck();
  }

  /**
   * Snapshot handed to the settings modal's Preferences tab (rebuilt on open).
   */
  settingsPreferences: Preferences = {
    speech: true,
    audio: true,
    sfx: true,
    voices: false,
    footnotes: true,
    autoplay: false,
    secondsPerPanel: 5,
    mangaMode: false,
    reducedMotion: false,
    highContrast: false,
  };

  /**
   * Autoplay progress (0-100)
   */
  autoplayProgress = 0;

  /**
   * Autoplay progress interval
   */
  private autoplayProgressInterval?: ReturnType<typeof setInterval>;

  /**
   * Autoplay start time
   */
  private autoplayStartTime = 0;

  /**
   * Autoplay duration for current panel
   */
  private autoplayDuration = 0;

  /**
   * Video layer ids of the current panel that still owe a pass completion
   * before autoplay may advance (panel view, video panels — §4.5). Empty when
   * the wall-clock timer drives the advance instead.
   */
  private pendingVideoPasses = new Set<string>();

  /**
   * Fallback watchdog for panel-view on-view video panels (§4.5): guards
   * against a video that never reports a pass (corrupt/unreachable source
   * stalling forever) by force-advancing after a bounded wait. Canceled
   * when every pending video's pass arrives first, or when autoplay stops.
   */
  private videoWatchdogTimer?: ReturnType<typeof setTimeout>;

  /**
   * The panel the currently-armed watchdog belongs to. Any navigation away
   * from it invalidates a late-firing watchdog even if the timer itself
   * hasn't been cleared yet (belt-and-braces against a double advance).
   */
  private videoWatchdogPanel?: Panel;

  private readonly trackingService = inject(TrackingService);
  private readonly videoController = inject(VideoControllerService);
  private readonly videoSequencer = inject(VideoSequencerService);
  private readonly hotspotAction = inject(HotspotActionService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly audioEngine = inject(AudioEngineService);
  private readonly panelAudio = inject(PanelAudioService);
  private readonly bubbleVoice = inject(BubbleVoiceService);
  private readonly panelDescription = inject(PanelDescriptionService);
  private readonly sequenceAudio = inject(SequenceAudioService);

  /**
   * Reading order per panel id (1-based, across chapters), computed once per
   * manifest. Reported as `panelOrder` on panel_view / funnel events and as
   * `totalPanels` on session_start so the backend can compute exact
   * completion and funnel steps.
   */
  private analyticsPanelOrder = new Map<string, number>();
  private analyticsTotalPanels = 0;

  /** Analytics session lifecycle guards (one session per shell instance). */
  private analyticsSessionStarted = false;
  private analyticsSessionEnded = false;
  private workCompleteTracked = false;
  private lastTrackedPanelId?: string;
  /** `session_start` waits for the opening view (`initialView`, format 1.20). */
  private pendingSessionStart: Record<string, unknown> | null = null;
  private initialViewDone = false;
  /** Scroll view: the panel that is current and since when (`dwell_time`). */
  private stripDwell: { panelId: string; chapterId: string; since: number } | null = null;

  /** Id of the panel of the last `panelChange` emission (its `previousPanelId` source). */
  private lastPanelChangeId?: string;

  /** Locale of the last `lang_change` tracked (its `fromLocale` source); the work's start locale at load. */
  private lastTrackedLocale?: LocaleCode;

  /** Bound pagehide handler so add/removeEventListener match. */
  private readonly onPageHide = (): void => this.endAnalyticsSession();

  private readonly playerState = inject(PlayerStateService);
  private readonly manifestService = inject(ManifestService);
  private readonly variableStore = inject(VariableStoreService);
  private readonly flowEngine = inject(FlowEngineService);
  private readonly translationService = inject(TranslationService);
  private readonly canvasCamera = inject(CanvasCameraService);
  private readonly paywallService = inject(PaywallService);
  private readonly assetUrl = inject(AssetUrlService);
  private readonly preloadService = inject(PreloadService);
  private readonly imageCache = inject(ImageCacheService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly themeService = inject(ThemeService);
  private readonly fontLoader = inject(FontLoaderService);
  readonly widgetPlayback = inject(WidgetPlaybackService);
  /** Autoplay reached its advance while a widget played: advance once it stops. */
  private autoplayHeldByWidget = false;
  /**
   * Autoplay reached its advance while a panel description spoke: the panel
   * it waits on (advance once the description ends there), else null.
   */
  private autoplayHeldByDescription: string | null = null;
  /** The open video modal of a `videoPlayer` widget (schema 1.10+), or null. */
  videoModal: VideoModalRequest | null = null;

  /** The player is shown in fullscreen (kept in sync with the browser, Esc included). */
  isFullscreen = false;

  /** The browser can show the player in fullscreen (not e.g. on iPhone Safari). */
  readonly fullscreenAvailable =
    typeof document !== 'undefined' && !!document.fullscreenEnabled;

  /** ngOnInit ran: later input changes are live updates, not initial values. */
  private initialized = false;
  /** The state subscriptions are set up once per instance, not per (re)load. */
  private stateSubscribed = false;

  /**
   * Initialize component
   */
  ngOnInit(): void {
    this.initialized = true;
    // A reader who chose scroll view, or a link to it: fetch the strip while the manifest loads (T7).
    if (this.initialViewMode === 'scroll' || this.viewModeOverride === 'scroll' || this.rememberedReadingView() === 'scroll') {
      loadScrollView().catch(() => undefined);
    }
    this.toolbarVisible = this.showToolbar;
    this.themeService.attach(this.host.nativeElement);
    this.themeService.setOverride(this.themeOverride);
    this.watchReducedMotion();
    this.subscribeToVideoSignals();
    this.subscribeToWidgets();
    this.observeVisibility();
    this.stageContext.changes$
      .pipe(skip(1), takeUntil(this.destroy$))
      .subscribe(() => this.onStageLiveChange());
    // Before the first load: on stage, tracking is held before a session opens.
    this.applyStageInput();
    this.initializePlayer();
    // pagehide fires for both tab close and navigation (incl. bfcache) —
    // the last chance to flush the analytics queue.
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.onPageHide);
    }
  }

  /**
   * Inputs changed after init. The first round (before ngOnInit) is skipped:
   * ngOnInit reads every input itself, so nothing loads twice.
   */
  ngOnChanges(changes: SimpleChanges): void {
    if (!this.initialized) {
      return;
    }
    if (changes['manifest'] || changes['manifestUrl']) {
      // A new work: reload re-reads every other input as well.
      void this.reload();
      return;
    }
    if (changes['locale']) {
      this.applyLocale();
    }
    if (changes['themeOverride']) {
      this.themeService.setOverride(this.themeOverride);
    }
    if (changes['entitlementSnapshot']) {
      if (!this.entitlementSnapshot && !this.httpEntitlement) {
        this.paywallService.setSnapshot(null);
      }
      this.refreshEntitlements(this.entitlementSnapshot).catch(() => undefined);
    }
    if (changes['viewModeOverride']) {
      this.applyViewModeOverride();
    } else if (changes['scrollView'] && !changes['scrollView'].firstChange) {
      this.updateScrollAvailability();
    }
    if (changes['pageFormat']) {
      this.updatePageFormat();
    }
    if (changes['stage']) {
      this.applyStageInput();
    }
    if (changes['showToolbar'] && !this.stageActive) {
      this.toolbarVisible = this.showToolbar;
    }
    if (changes['pauseAutoplayWhenHidden'] && !this.pauseAutoplayWhenHidden && this.autoplaySuspended) {
      this.resumeAutoplay();
    }
    if (changes['autoplay'] && this.autoplay !== this.autoplayWanted) {
      this.onToggleAutoplay();
    } else if ((changes['secondsPerPanel'] || changes['reducedMotion']) && this.autoplayEnabled) {
      // Re-arm with the new timing / video start modes.
      this.startAutoplay();
    }
    this.cdr.markForCheck();
  }

  /**
   * Reload the work from the current `manifest` / `manifestUrl` inputs
   * (also the error screen's Retry). Story state of the previous load —
   * position, variables except persistent ones, open overlays, autoplay —
   * is reset; the analytics session of the previous work is closed.
   */
  async reload(): Promise<void> {
    this.stopAutoplay();
    this.autoplayEnabled = false;
    this.videoSequencer.reset();
    this.panelAudio.stopAll();
    this.sequenceAudio.stopAll();
    this.bubbleVoice.stopAll();
    this.panelDescription.stopAll();
    this.endAnalyticsSession();
    this.analyticsSessionStarted = this.analyticsSessionEnded = this.workCompleteTracked = false;
    this.closingViewTracked = false;
    this.pendingSessionStart = null;
    this.initialViewDone = false;
    this.stripDwell = null;
    this.lastTrackedPanelId = undefined;
    this.lastPanelChangeId = undefined;
    this.closePaywall();
    this.closeAgeGate();
    this.tocVisible = this.settingsVisible = this.languageModalVisible = this.charactersVisible = false;
    this.extrasVisible = this.shareVisible = this.commentsVisible = this.thumbnailsVisible = false;
    this.actionModalVisible = this.branchChooserVisible = false;
    this.notesVisible = false;
    this.footnoteSheet = null;
    this.autoplayHeldByFootnote = false;
    this.closeSoundCredits();
    this.variantOverrides.clear();
    this.variableStore.setDefinitions([]);
    for (const scope of ['global', 'chapter', 'page', 'session'] as const) {
      this.variableStore.resetScope(scope);
    }
    this.currentChapter = this.currentPanel = this.currentPage = this.effectivePanel = undefined;
    this.disposeStrip();
    this.viewMode = 'panel';
    this.autoplayBeforeScroll = false;
    this.resumeScrollOffset = undefined;
    this.viewPromptDue = false;
    this.visitedPanelIds = [];
    this.madeChoices.clear();
    this.chosenPaths = new Map();
    this.branchGraph = null;
    this.hiddenPanelIds = this.unchosenPanelIds = new Set();
    this.coverVisible = false;
    this.activePageFormat = null;
    this.scopedChapterId = undefined;
    this.listedChapters = [];
    this.completedChapterId = this.visitChapterId = undefined;
    this.autoplaySuspended = this.pendingQueueAdvance = false;
    this.preloadTargets = [];
    this.httpEntitlement = undefined;
    this.hasError = false;
    this.errorMessage = '';
    // A load that is no longer on stage is counted again from its own start.
    if (!this.stageActive) this.releaseStageTracking();
    await this.initializePlayer();
  }

  /** Content locale + GUI language follow `locale`. */
  private applyLocale(): void {
    this.playerState.setLocale(this.locale);
    this.translationService.setLanguage(this.locale);
    // Cover and extras images can have language versions (schema 1.11).
    const manifest = this.manifestService.getManifest();
    if (manifest) {
      this.resolveCover(manifest);
      this.buildExtrasList(manifest);
    }
    // Localized artwork can differ in size: the strip relayouts (pw-scroll-view follows `locale`).
    this.scrollController?.setContext(this.scrollContext());
  }

  /** Apply a changed `viewModeOverride` to the running view. */
  private applyViewModeOverride(): void {
    this.updateScrollAvailability();
    if (this.viewModeOverride === 'scroll') {
      if (this.scrollViewAvailable && this.viewMode !== 'scroll' && this.currentPanel) this.changeView('scroll', 'host');
      return;
    }
    if (this.viewMode === 'scroll' && this.viewModeOverride !== 'auto') {
      this.changeView('panel', 'host');
    }
    const before = this.viewMode;
    if (this.viewModeOverride === 'panel' && this.viewMode === 'page') {
      this.viewMode = 'panel';
      this.videoSequencer.reset();
    } else {
      this.updateCanvasAvailability();
    }
    if (this.viewMode === before) {
      return;
    }
    if (this.viewMode === 'canvas') {
      this.jumpCameraToCurrentPanel();
    }
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
  }

  /**
   * Cleanup on destroy
   */
  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.onPageHide);
    }
    this.reducedMotionQuery?.removeEventListener('change', this.onReducedMotionQueryChange);
    this.visibilityObserver?.disconnect();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onDocumentVisibilityChange);
    }
    this.endAnalyticsSession();
    this.disposeStrip();
    this.releaseStageTracking();
    this.stopStageCursor();
    if (this.stageActive) {
      this.stageContext.configure(null);
      this.applyAudioPreferences();
    }
    this.stopAutoplay();
    this.stopAutoplayProgress();
    this.videoSequencer.reset();
    this.panelAudio.stopAll();
    this.sequenceAudio.stopAll();
    this.bubbleVoice.stopAll();
    this.panelDescription.stopAll();
    this.destroy$.next();
    this.destroy$.complete();
  }

  /**
   * Follow both reduced-motion sources that can change at runtime: the OS
   * media query and the reader's Settings preference.
   */
  private watchReducedMotion(): void {
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.osReducedMotion = this.reducedMotionQuery.matches;
      this.reducedMotionQuery.addEventListener('change', this.onReducedMotionQueryChange);
    }
    this.playerState.preferences$?.pipe(takeUntil(this.destroy$)).subscribe((prefs) => {
      const next = !!prefs.reducedMotion;
      if (next !== this.prefReducedMotion) {
        this.prefReducedMotion = next;
        this.cdr.markForCheck();
      }
    });
  }

  /**
   * Subscribe to the media-driven auto-advance signals:
   * - `VideoControllerService.passComplete$` drives panel-view advance for
   *   video panels (precise, media-event based — §4.5);
   * - `VideoSequencerService.queueComplete` drives page-view advance once the
   *   last visible on-view video finished one pass (§4.3 step 6).
   * Both only navigate while autoplay is enabled.
   */
  private subscribeToVideoSignals(): void {
    this.videoController.passComplete$
      .pipe(takeUntil(this.destroy$))
      .subscribe((videoId) => this.onVideoPassComplete(videoId));

    this.videoSequencer.queueComplete
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.onVideoQueueComplete());
  }

  /**
   * Content widgets (schema 1.10+): reader actions go out as `widgetEvent`
   * and analytics (`download`, `widgetPlay`, `widgetOpen`); a playing widget
   * holds autoplay, which advances once the widget stops.
   */
  private subscribeToWidgets(): void {
    this.widgetPlayback.events$.pipe(takeUntil(this.destroy$)).subscribe((event) => {
      const panelId = event.panelId || this.getCurrentPanelId() || undefined;
      const payload = { ...event, panelId };
      this.widgetEvent.emit(payload);
      const tracked = event.type === 'download' ? 'download'
        : event.type === 'play' ? 'widgetPlay'
        : event.type === 'open' ? 'widgetOpen'
        : null;
      if (tracked) {
        this.trackingService.track(tracked, {
          panelId,
          chapterId: this.currentChapter?.id,
          layerId: event.layerId,
          kind: event.kind,
          ...(event.assetId ? { assetId: event.assetId } : {}),
        });
      }
    });
    this.widgetPlayback.videoRequests$.pipe(takeUntil(this.destroy$)).subscribe((request) => {
      this.videoModal = request;
      this.cdr.markForCheck();
    });
    this.widgetPlayback.active$.pipe(takeUntil(this.destroy$)).subscribe((active) => {
      if (!active && this.autoplayHeldByWidget) {
        this.autoplayHeldByWidget = false;
        if (this.autoplayEnabled) {
          this.startAutoplay();
          this.cdr.markForCheck();
        }
      }
    });
    // A description still speaking when autoplay was due: advance once it ends.
    this.panelDescription.speaking$.pipe(takeUntil(this.destroy$)).subscribe((key) => {
      const held = this.autoplayHeldByDescription;
      if (key === null && held !== null) {
        this.autoplayHeldByDescription = null;
        // Ended on the panel autoplay waits on (not cut short by the reader moving on).
        if (this.autoplayEnabled && held === (this.getCurrentPanelId() ?? '')) {
          void this.autoplayAdvance().then(() => {
            if (this.autoplayEnabled && !this.autoplayTimer && this.pendingVideoPasses.size === 0) {
              this.startAutoplay();
            }
            this.cdr.markForCheck();
          });
        }
      }
    });
  }

  /**
   * Live widget theme from a host (embed `setTheme`, protocol v3) — same
   * effect as the `themeOverride` input; `null` clears it.
   */
  setThemeOverride(theme: PwThemeOverride | null): void {
    this.themeOverride = theme;
    this.themeService.setOverride(theme);
  }

  /** Close the video modal and give focus back to the widget that opened it. */
  closeVideoModal(): void {
    const returnFocus = this.videoModal?.returnFocus;
    this.videoModal = null;
    this.cdr.markForCheck();
    if (returnFocus?.isConnected) {
      setTimeout(() => returnFocus.focus(), 0);
    }
  }

  /** Panel-view auto-advance for video panels (§4.5). */
  private onVideoPassComplete(videoId: string): void {
    if (
      !this.autoplayEnabled ||
      this.viewMode !== 'panel' ||
      this.pendingVideoPasses.size === 0 ||
      !this.pendingVideoPasses.has(videoId)
    ) {
      return;
    }
    this.pendingVideoPasses.delete(videoId);
    // Multiple video layers in one panel: advance when the longest pass
    // (i.e. the last outstanding video) completes.
    if (this.pendingVideoPasses.size > 0) {
      return;
    }
    // Media-driven advance won the race — the stall watchdog is now moot.
    this.clearVideoWatchdog();
    void this.navigateNext().then(() => {
      if (this.autoplayEnabled) {
        this.startAutoplay();
      }
    });
  }

  /** Page-view auto-advance when the video queue finishes (§4.3 step 6). */
  private onVideoQueueComplete(): void {
    if (!this.autoplayEnabled || this.viewMode !== 'page') {
      return;
    }
    if (this.pauseAutoplayWhenHidden && !this.onScreen) {
      // Turn the page once the player is back on screen.
      this.pendingQueueAdvance = true;
      this.autoplaySuspended = true;
      return;
    }
    void this.navigateToNextPage();
  }

  /**
   * Initialize player
   */
  private async initializePlayer(): Promise<void> {
    try {
      this.loading = true;

      // Load manifest
      if (this.manifestUrl) {
        await this.loadManifestFromUrl(this.manifestUrl);
      } else if (this.manifest) {
        await this.manifestService.loadManifestFromObject(this.manifest).toPromise();
      } else {
        throw new Error('No manifest or manifestUrl provided');
      }

      // Widget theme (schema 1.10+ ui.theme, branding as fallback).
      this.themeService.setUi(this.manifestService.getManifest()?.ui);

      // Web fonts the work declares (format 1.17): registered before anything
      // renders, downloaded on first use; print renders wait for all of them.
      if (this.loadManifestFonts) {
        this.fontLoader.register(this.manifestService.getManifest(), this.manifestService.getManifestUrl());
        if (isPrintRender()) await this.fontLoader.loadAll();
      } else {
        this.fontLoader.clear();
      }
      // Sound effects, text blocks (format 1.22) and reading arrows (1.23)
      // are drawn by chunks of their own (asked for when the manifest was
      // loaded): a print render is ready only with them.
      if (isPrintRender()) await Promise.all([sfxRuntimeSettled(), displayTextRuntimeSettled(), readingArrowsRuntimeSettled()]);

      // Register the manifest's variable definitions: initializes defaults
      // and arms type validation + the read-only guard for every later
      // set()/mutation.
      this.variableDefinitions = this.extractVariableDefinitions();
      this.variableStore.setDefinitions(this.variableDefinitions);

      // Host-supplied initial values (privileged: may seed read-only vars).
      if (this.initialVariables) {
        this.variableStore.seed(this.initialVariables);
      }

      // Arm the paywall: rules come from the manifest, the snapshot from the
      // host (or from entitlementEndpoint). A work with no paywall.rules is
      // unaffected — PaywallService reports every panel accessible.
      await this.configurePaywall();

      // Initialize entitlement context. Seeded (not set()) so entitlement
      // facts can populate read-only variables; applied after
      // initialVariables so the adapter's values win on collisions.
      if (this.entitlementAdapter) {
        const context = await this.entitlementAdapter.getContext();
        this.variableStore.seed(context);
      }

      // Set initial locale and configure translations
      this.applyLocale();
      this.lastTrackedLocale = this.locale;

      // Chapter scope (chapter embeds): resolve by manifest id or CMS uuid.
      const loadedManifest = this.manifestService.getManifest();
      const allChapters = loadedManifest?.chapters ?? [];
      this.scopedChapterId = undefined;
      if (this.chapterScope) {
        const scoped = allChapters.find(
          (chapter) => chapter.id === this.chapterScope || chapter.chapterId === this.chapterScope
        );
        if (!scoped) {
          throw new Error(`chapterScope not found: ${this.chapterScope}`);
        }
        this.scopedChapterId = scoped.id;
      }
      this.listedChapters = this.scopedChapterId
        ? allChapters.filter((chapter) => chapter.id === this.scopedChapterId)
        : allChapters;
      if (this.imageCacheBudgetMb && this.imageCacheBudgetMb > 0) {
        this.imageCache.setMemoryBudget(Math.round(this.imageCacheBudgetMb * 1024 * 1024));
      }

      // Check if page view is available
      this.pageViewAvailable = this.listedChapters.some(chapter =>
        chapter.pages && chapter.pages.length > 0
      );
      this.updatePageFormat();
      this.resolveCover(loadedManifest ?? null);
      this.updateScrollAvailability();

      // Initial speech / audio / SFX toggle state: the reader's stored
      // preference wins, else the work's settings.ui.*Default (default: on).
      this.initializeAudioPreferences(loadedManifest ?? null);

      // Configure tracking (consent requirements + event whitelist) from the
      // manifest so video events flow through the consent/whitelist pipeline.
      this.configureTracking(loadedManifest);

      // Flatten the manifest's keyed extras blocks for the extras viewer
      // (also the target of hotspot openExtras actions).
      this.buildExtrasList(loadedManifest ?? null);

      // Sounds that name their origin (format 1.18): the "Sound credits" entries.
      this.hasSoundCredits = manifestHasSoundCredits(loadedManifest);
      this.closing = manifestClosing(loadedManifest);
      this.closingAt = null;
      this.closingResultState = null;

      // Like / bookmark state for this work, from the device.
      this.restoreSocialState();

      // Placeholders for the branches of choices still ahead, before reading
      // starts: a page / panel link or a bookmark opens via navigateToPanel,
      // which (unlike a chapter start) never computes them — the reader's
      // address bar always carries ?page=, so every reload went that way and
      // page view showed every branch.
      this.refreshBranchVisibility();

      // Navigate to the initial position. A link (page / panel / chapter)
      // opens right there; otherwise reading starts on the cover — then the
      // first page, or the page the reader's bookmark is on.
      // Links outside the chapter scope are ignored (reading starts at the
      // scope's beginning instead).
      const anyLinkedPage = this.initialPageId ? this.findPageById(this.initialPageId) : undefined;
      const linkedPage = anyLinkedPage && this.inScope(anyLinkedPage.chapter.id) ? anyLinkedPage : undefined;
      const linkedPageStart = linkedPage ? this.firstPanelOf(linkedPage.page) : undefined;
      const initialChapterId =
        this.initialChapterId && this.inScope(this.initialChapterId) ? this.initialChapterId : undefined;
      const anyPanelChapterId = this.initialPanelId
        ? initialChapterId ?? this.findChapterOfPanel(this.initialPanelId)?.id
        : undefined;
      const panelChapterId = anyPanelChapterId && this.inScope(anyPanelChapterId) ? anyPanelChapterId : undefined;
      let linked = true;
      if (linkedPage && linkedPageStart) {
        await this.navigateToPanel(linkedPage.chapter.id, linkedPageStart);
      } else if (panelChapterId && this.initialPanelId) {
        await this.navigateToPanel(panelChapterId, this.initialPanelId);
      } else if (initialChapterId) {
        await this.navigateToChapter(initialChapterId);
      } else {
        linked = false;
        // A reading starts where the presenter says, never at a reader's bookmark.
        const bookmark = this.stageActive ? null : this.readBookmark();
        if (
          bookmark &&
          this.inScope(bookmark.chapterId) &&
          this.manifestService.getChapter(bookmark.chapterId)?.panels?.[bookmark.panelId]
        ) {
          await this.navigateToPanel(bookmark.chapterId, bookmark.panelId);
          this.resumeScrollOffset = bookmark.view === 'scroll' ? bookmark.offset : undefined;
        } else {
          await this.navigateToStart();
        }
        // On stage the cover is the start screen's business, not a step.
        this.coverVisible = this.showCover && !!this.coverUrl && !this.stageActive;
        this.syncPanelAudio();
        this.warmBehindCover();
      }
      const panelLink = linked && !linkedPage && !!panelChapterId;
      // Opening in scroll view: wait for its chunk (fetched since the offer was known, T7).
      if (this.openingView(panelLink ? 'panel' : 'page', linkedPage?.page).view === 'scroll') {
        await loadScrollView().catch(() => undefined);
      }
      this.enterInitialView(panelLink ? 'panel' : 'page', linkedPage?.page);
      this.initialViewDone = true;
      this.sendSessionStart();
      this.updatePreloadTargets();

      // Subscribe to state changes
      this.subscribeToStateChanges();

      // The host's `autoplay` input decides at start; the reader's toolbar
      // toggle takes over afterwards.
      if (this.autoplay && !this.autoplayWanted) {
        this.onToggleAutoplay();
      }

      this.loading = false;
      this.ready.emit();
      // A one-panel (one-page) chapter is complete as soon as it shows.
      this.checkChapterComplete();
    } catch (err) {
      this.handleError(err as Error);
    }
    // Async completion (e.g. a reload from ngOnChanges): repaint the OnPush view.
    this.cdr.markForCheck();
  }

  /**
   * Configure the TrackingService from the manifest's `tracking` section:
   * consent requirement, event whitelist and endpoint. Consent itself follows
   * the manifest's `defaultOptIn` (until an explicit consent UI overrides it
   * via `PlayerStateService.setTrackingConsent`).
   */
  private configureTracking(manifest: PanelWaveManifest | null): void {
    const tracking = manifest?.tracking;
    if (!tracking) {
      return;
    }
    this.trackingService.configure({
      consentRequired: tracking.consent?.required ?? true,
      eventWhitelist: tracking.eventWhitelist,
      endpoint: tracking.endpoint,
    });
    // CMS chapter uuids (when the manifest carries them) ride along with
    // every event that names a chapter.
    const uuids: Record<string, string> = {};
    for (const chapter of manifest?.chapters ?? []) {
      if (chapter.chapterId) uuids[chapter.id] = chapter.chapterId;
    }
    this.trackingService.setChapterUuids(uuids);
    if (tracking.consent?.defaultOptIn) {
      this.trackingService.setConsent(true);
    }

    // TrackingService's UUID is the single analytics session ID (embedding
    // hosts can override it via TrackingService.setSessionId before init).
    this.startAnalyticsSession(manifest!);
  }

  /**
   * Open the analytics session: compute the reading order across chapters
   * (graph traversal from each chapter's entry) and emit `session_start`
   * with device/locale/work-size context. Runs before the initial
   * navigation, so session_start precedes the first panel_view.
   */
  private startAnalyticsSession(manifest: PanelWaveManifest): void {
    if (this.analyticsSessionStarted) {
      return;
    }
    this.analyticsSessionStarted = true;

    this.analyticsPanelOrder.clear();
    let order = 0;
    for (const chapter of manifest.chapters ?? []) {
      for (const panelId of chapterReadingOrder(chapter, this.orderFormat)) {
        if (!this.analyticsPanelOrder.has(panelId)) {
          this.analyticsPanelOrder.set(panelId, ++order);
        }
      }
    }
    this.analyticsTotalPanels = order;

    this.pendingSessionStart = {
      ...(this.trackingContext ?? {}),
      deviceType: this.detectDeviceType(),
      locale: this.locale,
      totalPanels: this.analyticsTotalPanels,
    };
    if (this.initialViewDone) this.sendSessionStart();
  }

  /**
   * Emit the held `session_start` with the view the work opened in
   * (`initialView`: cover, page, panel, canvas or scroll) — after the opening
   * view is known, before the first `panel_view`.
   */
  private sendSessionStart(): void {
    const payload = this.pendingSessionStart;
    if (!payload) return;
    this.pendingSessionStart = null;
    this.trackingService.track('session_start', {
      ...payload,
      initialView: this.coverVisible ? 'cover' : this.viewMode,
      // Format 1.20: the reader's effective balloon size choice (normal on phones).
      balloonSize: this.scrollDevice === 'phone' ? 'normal' : this.balloonSizeChosen,
    });
  }

  /**
   * Scroll view: the time a panel was current goes out as `dwell_time` when
   * another item becomes current, the strip closes or the session ends. A
   * panel the reader only passed (under a second, the dashboard's threshold)
   * sends nothing.
   */
  private trackStripDwell(next: ScrollPathItem | null): void {
    const now = Date.now();
    const previous = this.stripDwell;
    this.stripDwell =
      next?.kind === 'panel' && next.panelId ? { panelId: next.panelId, chapterId: next.chapterId, since: now } : null;
    if (!previous) return;
    if (this.stripDwell?.panelId === previous.panelId) {
      this.stripDwell.since = previous.since;
      return;
    }
    const dwellMs = now - previous.since;
    if (dwellMs < SCROLL_DWELL_MIN_MS) return;
    this.trackingService.track('dwell_time', {
      panelId: previous.panelId,
      chapterId: previous.chapterId,
      view: 'scroll',
      dwellMs,
    });
  }

  /**
   * Coarse device class for analytics breakdowns (matches the dashboard's
   * device segments): touch + narrow = phone, touch + wide = tablet,
   * everything else desktop.
   */
  private detectDeviceType(): string {
    if (typeof window === 'undefined') {
      return 'desktop';
    }
    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
    if (coarsePointer) {
      return window.innerWidth < 768 ? 'phone' : 'tablet';
    }
    return 'desktop';
  }

  /**
   * Track a panel view (deduplicated against immediate re-emissions of the
   * same panel) and, on reaching an end panel of the last chapter, the
   * one-time `work_complete` signal.
   */
  private trackPanelView(panel: Panel, chapter: Chapter): void {
    const panelId = this.panelIdOf(panel, chapter);
    if (!panelId || panelId === this.lastTrackedPanelId) {
      return;
    }
    this.lastTrackedPanelId = panelId;

    this.trackingService.track('panel_view', {
      panelId,
      chapterId: chapter.id,
      panelOrder: this.analyticsPanelOrder.get(panelId) ?? 0,
      view: this.viewMode,
    });

    if (!this.workCompleteTracked && this.isEndOfWork(panelId, chapter)) {
      this.workCompleteTracked = true;
      this.trackingService.track('work_complete', {
        panelId,
        chapterId: chapter.id,
      });
    }
  }

  /**
   * A panel's id: its key in `chapter.panels`. Panels don't reliably carry
   * their own id (`Panel.id` is optional in the format), so resolve it by
   * identity, as getCurrentPanelId() does.
   */
  private panelIdOf(panel: Panel, chapter: Chapter): string | undefined {
    return Object.entries(chapter.panels ?? {}).find(([, p]) => p === panel)?.[0];
  }

  /**
   * An end panel of the manifest's last chapter: no outgoing edges, or —
   * in a chapter without edges — the last panel in reading order.
   */
  private isEndOfWork(panelId: string, chapter: Chapter): boolean {
    const chapters = this.manifestService.getManifest()?.chapters ?? [];
    if (chapters.length > 0 && chapters[chapters.length - 1]?.id !== chapter.id) {
      return false;
    }
    return isChapterEndPanel(chapter, panelId, this.orderFormat);
  }

  /**
   * Close the analytics session exactly once: emit `session_end` and flush
   * the queue via sendBeacon (survives tab close / navigation).
   */
  private endAnalyticsSession(): void {
    if (!this.analyticsSessionStarted || this.analyticsSessionEnded) {
      return;
    }
    this.analyticsSessionEnded = true;
    this.sendSessionStart();
    this.trackStripDwell(null);
    this.trackingService.track('session_end', {});
    this.trackingService.flushSync();
  }

  /**
   * Load manifest from URL
   */
  private async loadManifestFromUrl(url: string): Promise<void> {
    await this.manifestService.loadManifestFromUrl(url).toPromise();
  }

  /**
   * Subscribe to state changes
   */
  private subscribeToStateChanges(): void {
    if (this.stateSubscribed) {
      return;
    }
    this.stateSubscribed = true;
    // Listen to panel changes
    // The previously emitted panel: navigateToPanel sets this.currentPanel
    // before the state emits, so comparing against it never saw a change.
    let previousPanel: Panel | null = null;
    this.playerState.currentPanel$
      .pipe(takeUntil(this.destroy$))
      .subscribe((panel) => {
        if (panel && this.currentChapter) {
          if (previousPanel && panel !== previousPanel) {
            // Leaving a panel stops its audio / video widgets (audio players
            // with keepPlaying play on).
            this.widgetPlayback.pauseForNavigation();
          }
          previousPanel = panel;
          this.currentPanel = panel;
          // Resolve variants before emitting so consumers (and the
          // tracked event) see the effective panel state.
          this.refreshResolvedPanels();
          // Panels are keyed by id in chapter.panels; the lookup always hits
          // for a panel the shell navigated to ('' only guards the type).
          const panelId = this.panelIdOf(panel, this.currentChapter) ?? '';
          this.panelChange.emit({
            panel,
            chapter: this.currentChapter,
            panelId,
            previousPanelId: this.lastPanelChangeId,
          });
          // One `transition` per move between two panels (the flow analytics
          // aggregate edges from it); the first panel of a session has none.
          if (panelId && this.lastPanelChangeId && this.lastPanelChangeId !== panelId) {
            this.trackingService.track('transition', {
              fromPanelId: this.lastPanelChangeId,
              toPanelId: panelId,
              panelId,
              chapterId: this.currentChapter.id,
            });
          }
          this.lastPanelChangeId = panelId || undefined;
          // A footnote sheet belongs to its panel: it closes when the panel
          // (panel view) or its page (page view) is left.
          this.closeFootnoteSheetIfGone();
          // Scroll view counts a panel once it was seen (onStripSeen), not when it passes the reading line.
          if (this.viewMode !== 'scroll') this.trackPanelView(panel, this.currentChapter);
          this.updatePreloadTargets();
          if (!this.loading) {
            this.checkChapterComplete();
          }
        }
      });

    // A lock flipped (age confirmed, purchase, new snapshot): the current
    // panel's audio follows what the renderers show.
    this.paywallService.changes$.pipe(takeUntil(this.destroy$)).subscribe(() => this.syncPanelAudio());

    // Report locale changes — not the stream's current value at subscription
    // time (its 'en-US' default would overwrite a host's start locale).
    this.playerState.locale$
      .pipe(skip(1), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((locale) => {
        const fromLocale = this.lastTrackedLocale;
        this.lastTrackedLocale = locale;
        this.localeChange.emit(locale);
        if (fromLocale && fromLocale !== locale) {
          this.trackingService.track('lang_change', {
            from: fromLocale,
            to: locale,
            panelId: this.getCurrentPanelId(),
            chapterId: this.currentChapter?.id,
          });
        }
      });
  }

  /**
   * Navigate to start
   */
  private async navigateToStart(): Promise<void> {
    const manifest = this.manifestService.getManifest();
    if (!manifest) {
      throw new Error('No manifest loaded');
    }

    // Get first chapter (the scope's chapter for a chapter embed)
    const firstChapter = this.scopedChapterId
      ? this.manifestService.getChapter(this.scopedChapterId)
      : manifest.chapters[0];
    if (!firstChapter) {
      throw new Error('No chapters in manifest');
    }

    await this.navigateToChapter(firstChapter.id);
  }

  /**
   * Navigate to chapter
   */
  async navigateToChapter(chapterId: string): Promise<void> {
    if (!this.inScope(chapterId)) {
      this.navigationAttempt.emit({ direction: 'panel', target: chapterId, blocked: 'outside-scope' });
      return;
    }
    try {
      const chapter = this.manifestService.getChapter(chapterId);
      if (!chapter) {
        throw new Error(`Chapter not found: ${chapterId}`);
      }

      // The chapter's first panel: the graph's entry, or the first one on its pages.
      const firstPanelId = chapterEntry(chapter, this.orderFormat);

      // A chapter jump (TOC) into a gated entry stops like any other move:
      // the gate opens and the reader stays where they were.
      const hadPosition = !!this.currentPanel;
      if (firstPanelId && hadPosition && (await this.raiseGateIfBlocked(chapterId, firstPanelId))) {
        return;
      }

      this.currentChapter = chapter;
      this.chapterChange.emit(chapter);
      this.visitedPanelIds = [];
      this.refreshBranchVisibility();
      this.updateCanvasAvailability();

      if (firstPanelId) {
        const panelData = this.manifestService.getPanel(firstPanelId);
        if (panelData) {
          this.playerState.setCurrentPanel(panelData.panel);
          this.currentPanel = panelData.panel;
          this.refreshVariableContext();
        }
        // The initial position has nowhere else to be: the reader lands on
        // the entry and the gate opens over it (renderers show the locked
        // placeholder, never its content).
        if (!hadPosition) {
          await this.raiseGateIfBlocked(chapterId, firstPanelId);
        }
      }
      this.afterJump();
      this.cdr.markForCheck();
    } catch (err) {
      this.handleError(err as Error);
    }
  }

  /**
   * Navigate to panel
   * @param transition - Optional transition to render for this panel change
   *   (already resolved against the outputPresets default). Omitted for
   *   non-adjacent jumps (TOC, initial load), which swap instantly.
   * @param mutations - Variable mutations of the traversed edge. Applied only
   *   once the navigation is allowed (after the paywall / age gate), so a
   *   blocked attempt never changes story state.
   */
  async navigateToPanel(
    chapterId: string,
    panelId: string,
    transition?: Transition,
    cameraMove?: CameraMove,
    mutations?: Mutation[]
  ): Promise<void> {
    try {
      // The target may live in another chapter (a cross-chapter graph edge, a
      // hotspot goTo): the panel's own chapter wins over the caller's, so the
      // flow continues in that chapter's graph instead of re-entering it.
      chapterId = this.manifestService.getPanel(panelId)?.chapterId ?? chapterId;
      // A chapter embed never leaves its chapter.
      if (!this.inScope(chapterId)) {
        this.navigationAttempt.emit({ direction: 'panel', target: panelId, blocked: 'outside-scope' });
        return;
      }
      this.viewportTransition = transition ?? null;
      // Navigation stops at a gate: the reader stays on the last panel they
      // were entitled to see. Without a position yet (initial load, resumed
      // bookmark) the reader is placed on the panel under the gate instead —
      // renderers show the locked placeholder — unless a host adapter refused
      // (its decisions can't drive the placeholder).
      const blocked = await this.raiseGateIfBlocked(chapterId, panelId, transition, cameraMove, mutations);
      if (blocked && (this.currentPanel || this.entitlementAdapter)) {
        return;
      }

      const chapter = this.manifestService.getChapter(chapterId);
      if (!chapter) {
        throw new Error(`Chapter not found: ${chapterId}`);
      }

      const panelData = this.manifestService.getPanel(panelId);
      if (!panelData) {
        throw new Error(`Panel not found: ${panelId}`);
      }

      // Edge `action` mutations (schema: "applied when traversing this edge").
      if (mutations?.length && !blocked) {
        this.variableStore.applyMutations(mutations, { chapterId });
      }

      const chapterChanged = this.currentChapter !== chapter;
      const leavingPanelId = this.getCurrentPanelId();
      this.currentChapter = chapter;
      this.currentPanel = panelData.panel;
      this.playerState.setCurrentPanel(panelData.panel);
      this.refreshVariableContext();

      if (chapterChanged) {
        this.visitedPanelIds = [];
        this.updateCanvasAvailability();
      }
      if (leavingPanelId && !chapterChanged && !this.visitedPanelIds.includes(leavingPanelId)) {
        this.visitedPanelIds = [...this.visitedPanelIds, leavingPanelId];
      }
      if (!this.visitedPanelIds.includes(panelId)) {
        this.visitedPanelIds = [...this.visitedPanelIds, panelId];
      }

      // Canvas view: glide the camera to the target panel's framing.
      if (this.viewMode === 'canvas') {
        this.flyCameraToPanel(chapter, panelId, cameraMove);
      }
      this.afterJump(!!mutations?.length && !blocked);
      // Moves also arrive outside template events (video pass complete,
      // stall watchdog, autoplay timers): repaint the OnPush view.
      this.cdr.markForCheck();
      // No panelChange.emit here: setCurrentPanel() above already emitted it
      // through the currentPanel$ subscription (with variants resolved) —
      // emitting again handed every host each panel change twice.
    } catch (err) {
      this.handleError(err as Error);
    }
  }

  /**
   * Raise the gate in front of a panel the reader may not open: the age gate
   * for an unanswered age requirement (answered in-player), the paywall
   * otherwise. A host-supplied adapter still wins — it is the documented
   * override. Returns true when a gate was raised.
   */
  private async raiseGateIfBlocked(
    chapterId: string,
    panelId: string,
    transition?: Transition,
    cameraMove?: CameraMove,
    mutations?: Mutation[]
  ): Promise<boolean> {
    if (this.entitlementAdapter) {
      if (await this.entitlementAdapter.hasAccess(panelId)) {
        return false;
      }
      this.openPaywall(this.paywallService.gateFor(panelId, this.locale) ?? {
        scope: 'panel',
        refId: panelId,
        reason: PaywallService.readerMessage(null),
        lockReason: 'entitlement_required',
      });
      return true;
    }
    if (this.paywallService.canAccess(panelId)) {
      return false;
    }
    // Manifest paywall rules (schema `paywall.rules`) evaluated against what
    // the reader owns.
    if (this.paywallService.evaluate(panelId).reason === 'age_verification_required') {
      this.openAgeGate(chapterId, panelId, transition, cameraMove, mutations);
      return true;
    }
    const gate = this.paywallService.gateFor(panelId, this.locale);
    if (gate) {
      this.openPaywall(gate);
      return true;
    }
    return false;
  }

  /**
   * Rebuild the flat variable context handed to the viewport/canvas for
   * hotspot visibleIf evaluation. New object identity per call so OnPush
   * children re-evaluate.
   */
  private refreshVariableContext(): void {
    this.variableContext = this.variableStore.createContext(this.currentChapter?.id);
    this.refreshResolvedPanels();
  }

  /**
   * Re-resolve panel variants against the current variable context.
   * Called whenever variables change or the current panel/chapter moves,
   * so variant-driven content reacts immediately (spec: "Re-evaluate
   * variants" after every mutation).
   */
  private refreshResolvedPanels(): void {
    const panels = this.currentChapter?.panels ?? {};
    this.resolvedPanels = resolvePanels(panels, this.variableContext);

    if (!this.currentPanel) {
      this.effectivePanel = undefined;
      this.activeVariantId = undefined;
      this.syncPanelAudio();
      return;
    }

    const panelId = this.getCurrentPanelId();
    const forced = panelId !== undefined ? this.variantOverrides.get(panelId) : undefined;
    const resolved = resolvePanelVariant(this.currentPanel, this.variableContext, forced);
    this.effectivePanel = resolved.panel;
    this.activeVariantId = resolved.variantId;

    // A manual override on the current panel must also win in the
    // page/canvas panel record.
    if (panelId && this.resolvedPanels[panelId] !== resolved.panel) {
      this.resolvedPanels = { ...this.resolvedPanels, [panelId]: resolved.panel };
    }

    this.syncPanelAudio();
  }

  /**
   * Keep the audio engine's playing set in step with the effective panel
   * (variant-resolved, so a variant's `audio` override wins) and the
   * variable context its tracks' `visibleIf` conditions read.
   *
   * A panel the renderers lock (age gate, paywall, `x-locked` stub) stays
   * silent: it syncs with no panel, which stops its tracks. The shell
   * re-syncs on `PaywallService.changes$`, so the audio starts once the age
   * is confirmed or the purchase lands.
   */
  private syncPanelAudio(): void {
    const panelId = this.getCurrentPanelId();
    const panel = this.effectivePanel ?? this.currentPanel;
    const locked =
      panel !== undefined &&
      (isLockedPanel(panel) || (panelId !== undefined && this.paywallService.isPanelLocked(panelId)));
    // Under the cover, the start screen and the end card the story is silent.
    const silent = locked || this.coverVisible || this.stageWaiting || (this.stageAudioEnded && this.stageActive);
    if (this.viewMode === 'scroll') {
      this.syncStripAudio(panelId, panel, silent);
      return;
    }
    // On stage (a live reading): longer fades, music follows ranges instead of
    // the clock; with sound effects on cue their sounds wait for the
    // presenter's click — on a panel shown full screen.
    const stage = this.stageContext.settings;
    const holdSfx = !!stage && stage.sfxCue === 'click' && this.viewMode === 'panel';
    // Under the cover the story has not started yet: no panel audio.
    this.panelAudio.syncPanel(panelId, silent ? undefined : panel, this.variableContext, { live: !!stage, holdSfx });
    // Timeline music/ambience follows the reader's position on the work line
    // (silent under the cover and on locked panels too).
    this.sequenceAudio.syncPanel(
      silent ? undefined : panelId,
      this.activePageFormat,
      stage ? { live: true, onEnd: stage.music.onEnd } : {}
    );
    this.syncStageCue(silent ? undefined : panelId, silent ? undefined : panel, holdSfx);
    // The spoken description (format 1.19) is the current panel's only.
    this.panelDescription.setCurrentPanel(silent ? undefined : panelId);
  }

  /**
   * Scroll view (§9.2): panel sound, sound-effect sounds and the spoken
   * description follow the playing panel — the current one once scrolling
   * has settled, none while a fling passes. Timeline music runs in the live
   * mode of stage mode on the last playing panel: it does not stop inside a
   * panel and fades when the reader settles outside its range.
   */
  private syncStripAudio(panelId: string | undefined, panel: Panel | undefined, silent: boolean): void {
    const playing = !silent && panelId !== undefined && panelId === this.stripSoundPanelId;
    this.panelAudio.syncPanel(playing ? panelId : undefined, playing ? panel : undefined, this.variableContext);
    // A locked panel stops the music, as in panel view; a fling does not.
    const music = silent ? undefined : this.stripMusicPanelId;
    this.sequenceAudio.syncPanel(music, this.activePageFormat, { live: true });
    this.stageContext.setCue(null);
    this.panelDescription.setCurrentPanel(playing ? panelId : undefined);
  }

  /**
   * Sound effects on cue: the cue state of the shown panel, in step with its
   * held sounds. A new panel starts with none shown — or all, when the
   * presenter stepped back into it (no sound then); the same panel keeps its
   * state.
   */
  private syncStageCue(panelId: string | undefined, panel: Panel | undefined, hold: boolean): void {
    if (!hold || !panelId || !panel) {
      this.stageContext.setCue(null);
      return;
    }
    if (this.stageContext.cue?.panelId === panelId) return;
    const context = this.variableContext ?? {};
    const layers = stageSfxCues(panel, (layer) => !layer.visibleIf || !!evaluateJsonLogic(layer.visibleIf, context));
    const entry = this.stageContext.takeCueEntry();
    this.stageContext.setCue({ panelId, layers, shown: entry === 'end' ? layers.length : 0 });
  }

  /**
   * Hotspot activated in the viewport (click or keyboard): execute its
   * action, apply the returned UI effect, refresh the variable context so
   * visibleIf-dependent hotspots/variants update.
   */
  onHotspotActivate(evt: { hotspot: Hotspot; x: number; y: number; panelId: string | null }): void {
    this.trackHotspotClick(evt.panelId, evt.x, evt.y, evt.hotspot.id);
    const effect = this.hotspotAction.execute(evt.hotspot.action, {
      chapterId: this.currentChapter?.id,
    });
    if (effect.kind === 'navigate' && evt.panelId) {
      // A choice: its path appears in page view, the other options' panels stay placeholders.
      this.madeChoices.set(evt.panelId, effect.to);
      this.refreshBranchVisibility();
      if (this.currentChapter) {
        this.trackDecision(this.currentChapter.id, evt.panelId, effect.to, {
          choiceId: evt.hotspot.id,
          choiceLabel: this.localizedText(evt.hotspot.label),
          source: 'hotspot',
        });
      }
    }
    this.applyHotspotEffect(effect);
    this.refreshVariableContext();
  }

  private applyHotspotEffect(effect: HotspotUiEffect): void {
    switch (effect.kind) {
      case 'navigate':
        if (this.currentChapter) {
          void this.navigateToPanel(this.currentChapter.id, effect.to, effect.transition);
        }
        break;
      case 'openExtras':
        this.extrasInitialId = effect.extrasId;
        this.extrasVisible = true;
        break;
      case 'openModal':
        this.actionModalTitle = effect.title;
        this.actionModalContent = effect.content;
        this.actionModalVisible = true;
        break;
      case 'none':
        break;
    }
  }

  /**
   * Click on panel content that hit no hotspot
   */
  onDeadClick(evt: { x: number; y: number; panelId: string | null }): void {
    this.trackHotspotClick(evt.panelId, evt.x, evt.y);
  }

  /**
   * Track a hotspot_click event. Dead clicks (no hotspotId) reuse the same
   * event type with hit=false — the payload contract the CMS heatmap
   * endpoint queries: { panelId, chapterId, hotspotId?, x, y, hit }.
   */
  private trackHotspotClick(panelId: string | null, x: number, y: number, hotspotId?: string): void {
    this.trackingService.track('hotspot_click', {
      panelId: panelId ?? this.getCurrentPanelId() ?? undefined,
      chapterId: this.currentChapter?.id,
      hotspotId,
      x: Math.round(x * 10000) / 10000,
      y: Math.round(y * 10000) / 10000,
      hit: !!hotspotId,
    });
  }

  /**
   * Flatten the manifest's keyed Extras structure (cover/bonus_art/...) into
   * the viewer's flat list. Asset/thumbnail resolution is a pre-existing
   * viewer gap and stays out of scope here.
   */
  private buildExtrasList(manifest: PanelWaveManifest | null): void {
    // Media (images / video / audio / thumbnails) resolve through the asset
    // catalog; see utils/extras-utils.ts for the ExtraBlock mapping.
    // An extras-scoped paywall rule the reader does not satisfy locks its block.
    this.extrasList = extrasFromManifest(
      manifest?.extras as Record<string, unknown> | undefined,
      (assetId) => this.manifestService.getAsset(assetId, this.locale) as CatalogLike | null,
      // Character sheets list who is on them (one character, or an ensemble).
      (characterId) => manifest?.meta?.characters?.find((c) => c.id === characterId)?.name
    ).map((extra) => (this.paywallService.isExtraLocked(extra.id) ? { ...extra, gated: true } : extra));
  }

  /**
   * Canvas view is available when the current chapter has a canvas layout
   * and the active page format's output preset enables `canvasView` (schema
   * 1.4: a per-format switch, so a print format such as A4 keeps its pages).
   * Only while no page format is known (a work without pages) does any
   * preset with `canvasView` count. Entering a canvas chapter auto-switches
   * to canvas view; leaving one falls back to panel view.
   */
  private updateCanvasAvailability(): void {
    const presets = this.manifestService.getManifest()?.settings?.outputPresets ?? {};
    const format = this.activePageFormat;
    const enabled = format
      ? presets[format]?.canvasView === true
      : Object.values(presets).some((preset) => preset?.canvasView === true);
    this.canvasViewAvailable = enabled && !!this.currentChapter?.canvas;

    if (this.viewModeOverride === 'panel') {
      if (this.viewMode === 'canvas') {
        this.viewMode = 'panel';
      }
      return;
    }
    if (this.canvasViewAvailable && this.viewMode === 'panel') {
      this.viewMode = 'canvas';
    } else if (!this.canvasViewAvailable && this.viewMode === 'canvas') {
      this.viewMode = 'panel';
    }
  }

  /**
   * Fly (or, under reduced motion, jump) the canvas camera to a panel's
   * authored framing. The camera service caps travel speed; user input
   * during the glide cancels it (the reader owns the camera).
   */
  private flyCameraToPanel(chapter: Chapter, panelId: string, cameraMove?: CameraMove): void {
    const placement = chapter.canvas?.placements?.[panelId];
    if (!placement) {
      return;
    }
    const target = this.canvasCamera.frameForPlacement(placement);
    if (this.motionReduced) {
      // Reduced motion: no gliding, ever. (CameraMove.reducedMotionFallback
      // degrades to an instant reframe; a cross-fade is a future refinement.)
      this.canvasCamera.jumpTo(target);
      return;
    }
    void this.canvasCamera.flyTo(
      target,
      cameraMove ?? this.flowEngine.getDefaultCameraMove(this.manifestService.getManifest()?.settings)
    );
  }

  /**
   * Navigate to next panel
   */
  async navigateNext(): Promise<void> {
    if (!this.currentChapter || !this.currentPanel) {
      return;
    }
    // The closing page is the end: Next has nowhere further to go.
    if (this.closingOpen) {
      return;
    }
    if (this.viewMode === 'scroll') {
      this.navigationAttempt.emit({ direction: 'next' });
      this.stepStrip(1);
      return;
    }
    if (this.coverVisible) {
      this.hideCover();
      return;
    }

    this.navigationAttempt.emit({ direction: 'next' });

    // At a choice, "next" opens the branch chooser instead of silently taking
    // the highest-priority path.
    if (this.isDecisionAhead()) {
      this.onShowBranches();
      return;
    }

    try {
      const context = this.variableStore.createContext(this.currentChapter.id);
      const currentPanelId = this.getCurrentPanelId();
      if (!currentPanelId) return;

      const result = this.flowEngine.getNextInChapter(
        this.currentChapter,
        currentPanelId,
        context,
        this.flowEngine.getDefaultTransition(this.manifestService.getManifest()?.settings),
        this.flowEngine.getDefaultCameraMove(this.manifestService.getManifest()?.settings),
        this.orderFormat
      );

      if (result.nextPanelId) {
        await this.navigateToPanel(
          this.currentChapter.id,
          result.nextPanelId,
          result.transition,
          result.cameraMove,
          result.action
        );
      } else if (isChapterEndPanel(this.currentChapter, currentPanelId, this.orderFormat)) {
        // The chapter ends here: reading continues with the next chapter;
        // after the work's last panel comes its closing page (format 1.24).
        const next = this.adjacentChapter(1);
        if (next) {
          await this.navigateToChapter(next.id);
        } else if (this.atEndOfWork()) {
          this.openClosingPage();
        }
      }
    } catch (err) {
      this.handleError(err as Error);
    }
  }

  /**
   * Navigate to previous panel
   */
  async navigatePrevious(): Promise<void> {
    if (!this.currentChapter || !this.currentPanel || this.coverVisible) {
      return;
    }
    // Back from the closing page is the last panel.
    if (this.closingOpen) {
      this.closeClosingPage();
      return;
    }
    if (this.viewMode === 'scroll') {
      this.navigationAttempt.emit({ direction: 'previous' });
      this.stepStrip(-1);
      return;
    }

    this.navigationAttempt.emit({ direction: 'previous' });

    try {
      const currentPanelId = this.getCurrentPanelId();
      if (!currentPanelId) return;

      const previousPanels = this.flowEngine.getPreviousInChapter(this.currentChapter, currentPanelId, this.orderFormat);

      if (previousPanels.length > 0) {
        // Navigate to the first previous panel, replaying the traversed
        // edge's transition in reverse (slide left becomes slide right).
        const transition = this.flowEngine.getReturnTransition(
          this.currentChapter.graph,
          previousPanels[0],
          currentPanelId,
          this.flowEngine.getDefaultTransition(this.manifestService.getManifest()?.settings)
        );
        const cameraMove = this.flowEngine.getReturnCameraMove(
          this.currentChapter.graph,
          previousPanels[0],
          currentPanelId,
          this.flowEngine.getDefaultCameraMove(this.manifestService.getManifest()?.settings)
        );
        await this.navigateToPanel(this.currentChapter.id, previousPanels[0], transition, cameraMove);
      } else if (this.isFirstChapter(this.currentChapter)) {
        // Before the first panel comes the cover.
        this.showCoverPage();
      }
    } catch (err) {
      this.handleError(err as Error);
    }
  }

  /**
   * Toggle toolbar visibility
   */
  toggleToolbar(): void {
    this.toolbarVisible = !this.toolbarVisible;
  }

  /**
   * Show toolbar
   */
  showToolbarTemporarily(): void {
    this.toolbarVisible = true;

    // Auto-hide after 5 seconds. The timeout runs outside any template
    // event, so OnPush needs an explicit markForCheck to repaint.
    setTimeout(() => {
      if (this.toolbarVisible) {
        this.toolbarVisible = false;
        this.cdr.markForCheck();
      }
    }, 5000);
  }

  /**
   * Change locale
   */
  changeLocale(locale: LocaleCode): void {
    this.playerState.setLocale(locale);
  }

  /**
   * Set variable
   */
  setVariable(key: string, value: unknown, scope: 'global' | 'chapter' | 'page' | 'session' | 'persistent' = 'session'): void {
    this.variableStore.set(key, value, scope);
    // Conditional content (visibleIf, variants) reacts immediately.
    this.refreshVariableContext();
    this.variableChange.emit({ key, value });
  }

  /**
   * Host-side variable write after load (the CMS preview's live variable
   * editor, an embed bridge): the value lands in its definition's declared
   * scope, a read-only variable is seeded the privileged way
   * `initialVariables` uses, and conditional content reacts at once.
   * Emits `variableChange`; the story position is kept.
   */
  seedVariable(key: string, value: unknown): void {
    const def = this.variableDefinitions.find((d) => d.id === key);
    if (def?.readOnly) {
      this.variableStore.seed({ [key]: value });
    } else {
      this.variableStore.set(key, value, def?.scope ?? 'session', def ? this.scopeIdFor(def) : undefined);
    }
    this.refreshVariableContext();
    this.variableChange.emit({ key, value });
  }

  /**
   * Get variable
   */
  getVariable(key: string, scope: 'global' | 'chapter' | 'page' | 'session' | 'persistent' = 'session', scopeId?: string): unknown {
    return this.variableStore.get(key, scope, scopeId);
  }

  /**
   * Get current panel ID
   */
  getCurrentPanelId(): string | undefined {
    const chapter = this.currentChapter;
    const current = this.currentPanel;
    if (!current || !chapter) return undefined;
    // Templates call this many times per check: remember the last answer
    // (a scan of a 200-panel chapter showed up in the scroll-view profile).
    const cached = this.currentPanelIdCache;
    if (cached && cached.chapter === chapter && cached.panel === current) return cached.id;

    // Find the panel ID by searching in the chapter's panels
    for (const [panelId, panel] of Object.entries(chapter.panels)) {
      if (panel === current) {
        this.currentPanelIdCache = { chapter, panel, id: panelId };
        return panelId;
      }
    }

    return undefined;
  }

  /** The last `getCurrentPanelId()` answer, by chapter and panel object identity. */
  private currentPanelIdCache: { chapter: Chapter; panel: Panel; id: string } | null = null;

  /**
   * Handle error
   */
  private handleError(err: Error): void {
    console.error('Player error:', err);
    this.hasError = true;
    this.errorMessage = err.message;
    this.loading = false;
    this.error.emit(err);
  }

  /**
   * Toolbar event handlers
   */
  onToggleView(): void {
    // Cycle through the modes available for the current chapter:
    // panel -> page (if pages exist) -> canvas (if canvas exists) -> panel.
    // Page view keeps its historical behavior of being attempted whenever a
    // page contains the current panel, even without the manifest-level flag.
    const modes: ViewMode[] = ['panel'];
    if (this.pageViewAvailable || this.findPageContainingPanel()) {
      modes.push('page');
    }
    if (this.scrollViewAvailable) {
      modes.push('scroll');
    }
    if (this.canvasViewAvailable) {
      modes.push('canvas');
    }
    this.changeView(modes[(modes.indexOf(this.viewMode) + 1) % modes.length], 'menu');
  }

  /** The toolbar offers fullscreen: through the browser, or through a host that enlarges the frame. */
  get fullscreenOffered(): boolean {
    return this.fullscreenAvailable || this.hostFullscreen;
  }

  /**
   * Width / height of what the reader sees now, for hosts that size the frame
   * (embed protocol v4 `resize`): the current page in page view, else the
   * active page format's shape, else 16:9.
   */
  layoutAspect(): number {
    if (this.viewMode === 'page' && this.currentPage) {
      return pageAspectRatio(this.currentPage);
    }
    return (this.activePageFormat && OUTPUT_FORMAT_ASPECT[this.activePageFormat]) || 16 / 9;
  }

  /** Toolbar fullscreen button: show the player in fullscreen, or go back to the browser view. */
  toggleFullscreen(): void {
    if (typeof document === 'undefined') {
      return;
    }
    if (!this.fullscreenAvailable && this.hostFullscreen) {
      // A WebView without the Fullscreen API: the host enlarges the frame.
      this.isFullscreen = !this.isFullscreen;
      this.fullscreenRequest.emit({ fullscreen: this.isFullscreen });
      this.cdr.markForCheck();
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    } else {
      const element = this.host.nativeElement as HTMLElement;
      void element.requestFullscreen?.().catch(() => undefined);
    }
  }

  /** Follow fullscreen changes from any source (button, Esc, F11-less browser UI). */
  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.isFullscreen = !!document.fullscreenElement;
    this.cdr.markForCheck();
  }

  /**
   * Double-click on the viewport: a panel in page view opens large in panel
   * view; in panel view the reader goes back to the page.
   */
  onPanelDoubleClick(panelId: string | null): void {
    if (this.coverVisible || this.paywallVisible || this.ageGateVisible || this.stageActive) {
      return;
    }
    if (this.viewMode === 'page') {
      if (!panelId || !this.currentChapter) {
        return;
      }
      const chapterId = this.currentChapter.id;
      this.setViewMode('panel');
      if (panelId !== this.getCurrentPanelId()) {
        void this.navigateToPanel(chapterId, panelId).then(() => this.cdr.markForCheck());
      }
    } else if (this.viewMode === 'panel' && (this.pageViewAvailable || this.findPageContainingPanel())) {
      this.setViewMode('page');
    }
    this.cdr.markForCheck();
  }

  /** Viewport previous arrow: the previous page in page view, else the previous panel. */
  onViewportPrevious(): void {
    if (this.stageActive) return;
    if (this.viewMode === 'page') {
      void this.navigateToPreviousPage();
    } else {
      void this.navigatePrevious();
    }
  }

  /** Viewport next arrow: the next page in page view, else the next panel. */
  onViewportNext(): void {
    if (this.stageActive) return;
    if (this.viewMode === 'page') {
      void this.navigateToNextPage();
    } else {
      void this.navigateNext();
    }
  }

  /** Switch to a view mode, setting up the page / video sequence / camera it needs. */
  private setViewMode(newMode: ViewMode): void {
    if (newMode === 'scroll') {
      this.enterScrollView();
      return;
    }
    if (this.viewMode === 'scroll') {
      this.leaveScrollView();
    }
    if (newMode === 'page') {
      // Switch to page view - find page containing current panel
      this.currentPage = this.findPageContainingPanel();
      if (this.currentPage) {
        this.viewMode = 'page';
        // Start the page-view video sequence; video components register as
        // they render and visibility drives the queue.
        this.startPageSequence();
        this.promptAgeGateForPage();
      } else {
        console.warn('No page found for current panel');
      }
    } else if (newMode === 'canvas') {
      this.viewMode = 'canvas';
      this.videoSequencer.reset();
      this.jumpCameraToCurrentPanel();
    } else {
      // Switch to panel view
      this.viewMode = 'panel';
      this.videoSequencer.reset();
    }

    this.closeFootnoteSheetIfGone();
    this.updatePreloadTargets();

    // Re-arm autoplay for the new view mode (video panels vs wall clock).
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
  }

  // ── Vertical scroll view (format 1.20) ────────────────────────────────────

  /** The views the toolbar offers here, in menu order (§10.5). */
  get availableViews(): ViewMode[] {
    const views: ViewMode[] = [];
    if (this.pageViewAvailable || this.viewMode === 'page' || this.findPageContainingPanel()) views.push('page');
    views.push('panel');
    if (this.scrollViewAvailable || this.viewMode === 'scroll') views.push('scroll');
    if (this.canvasViewAvailable) views.push('canvas');
    const key = views.join('|');
    if (this.availableViewsMemo?.key !== key) this.availableViewsMemo = { key, value: views };
    return this.availableViewsMemo.value;
  }

  /** Toolbar view menu. */
  onSelectView(mode: ViewMode): void {
    this.changeView(mode, 'menu');
  }

  /** Switch the view and report it (`viewChange`). */
  changeView(mode: ViewMode, source: PlayerViewChange['source']): void {
    const from = this.viewMode;
    this.scrollKitWaiting = null;
    if (from === mode || this.stageActive) return;
    // Scroll view before its chunk arrived (a tap right after opening): switch once it is here.
    if (mode === 'scroll' && !scrollKit()) {
      const waiting = (this.scrollKitWaiting = { source });
      loadScrollView().then(
        () => {
          if (this.scrollKitWaiting !== waiting) return;
          this.changeView('scroll', source);
        },
        () => {
          if (this.scrollKitWaiting === waiting) this.scrollKitWaiting = null;
        }
      );
      return;
    }
    this.setViewMode(mode);
    if (this.viewMode !== from) {
      this.viewChange.emit({ from, to: this.viewMode, source });
      this.trackingService.track('view_change', { from, to: this.viewMode, source });
      // §10.4: on a phone or tablet the menu's page / scroll pick is remembered;
      // panel and canvas view are not a reading-view choice.
      if (
        source === 'menu' &&
        (this.viewMode === 'page' || this.viewMode === 'scroll') &&
        this.scrollViewAvailable &&
        this.scrollDevice !== 'none'
      ) {
        this.rememberReadingView(this.viewMode);
      }
    }
    if (source === 'menu') this.viewPromptDue = false;
    this.cdr.markForCheck();
  }

  // ── First-visit sheet (§10.2) ─────────────────────────────────────────────

  /** The sheet is on screen: due, and nothing that blocks the story (paywall, age gate) is open. */
  get viewPromptVisible(): boolean {
    return (
      this.viewPromptDue &&
      this.scrollViewAvailable &&
      !this.stageActive &&
      this.viewMode !== 'scroll' &&
      !this.paywallVisible &&
      !this.ageGateVisible
    );
  }

  /** The reader picked a view in the sheet: remember it and open it. */
  onViewPromptPick(view: ViewPromptChoice): void {
    if (!this.viewPromptDue) return;
    this.viewPromptDue = false;
    this.rememberReadingView(view);
    if (view === 'scroll') {
      this.changeView('scroll', 'prompt');
    } else if (this.viewMode !== 'page' && (this.pageViewAvailable || this.findPageContainingPanel())) {
      this.changeView('page', 'prompt');
    }
    this.cdr.markForCheck();
  }

  /** Swipe down, tap outside, Escape: page view for this visit; the sheet asks again next time (at most twice). */
  onViewPromptDismiss(): void {
    if (!this.viewPromptDue) return;
    this.viewPromptDue = false;
    recordViewPromptDismissal();
    this.cdr.markForCheck();
  }

  /** Store the reader's page / scroll choice for every work on this device. */
  private rememberReadingView(view: 'page' | 'scroll'): void {
    if (this.playerState.getPreferences().readingView !== view) {
      this.playerState.updatePreference('readingView', view);
    }
    clearViewPromptDismissals();
  }

  /** The reader scrolled the strip down: the toolbar and its button step aside. */
  get scrollChromeHidden(): boolean {
    return this.viewMode === 'scroll' && !!this.scrollController?.chromeHidden();
  }

  /**
   * Scroll view: the work's page colour lies behind the strip, which has no
   * pages of its own. Null in the other views (see {@link pageBackground}).
   */
  get stripBackground(): string | null {
    return this.viewMode === 'scroll' ? resolvePageBackground(null, this.manifestService.getManifest()?.settings) : null;
  }

  /** How far the reader is through the current chapter (0–1): the progress line in scroll view. */
  get scrollProgress(): number {
    const chapter = this.currentChapter;
    const panelId = this.getCurrentPanelId();
    if (!chapter || !panelId) return 0;
    const format = this.orderFormat;
    if (this.readingOrderMemo?.chapter !== chapter || this.readingOrderMemo.format !== format) {
      this.readingOrderMemo = { chapter, format, order: chapterReadingOrder(chapter, format) };
    }
    const order = this.readingOrderMemo.order;
    const index = order.indexOf(panelId);
    return order.length && index >= 0 ? (index + 1) / order.length : 0;
  }

  /**
   * The page format whose pages order a chapter without edges. A running strip
   * keeps the one it started with, so turning the device does not reorder it.
   */
  private get orderFormat(): string | null {
    return this.viewMode === 'scroll' && this.scrollController ? this.stripFormat : this.activePageFormat;
  }

  /**
   * The reader's remembered choice between page and scroll view. The
   * first-visit sheet and the view menu store it; until then there is none.
   */
  private rememberedReadingView(): 'page' | 'scroll' | null {
    return this.playerState.getPreferences().readingView ?? null;
  }

  /**
   * Is scroll view offered here (§10.1)? Device class (by the short side, so
   * rotating keeps it) × the home preset's `scrollView` × the host's
   * `scrollView` / `viewModeOverride`; never on stage or in print. Leaves
   * scroll view when it is no longer offered.
   */
  private updateScrollAvailability(): void {
    const manifest = this.manifestService.getManifest();
    const win = typeof window !== 'undefined' ? window : undefined;
    const coarse = !!win?.matchMedia?.('(pointer: coarse)')?.matches;
    const device = scrollDeviceClass(win?.innerWidth ?? 0, win?.innerHeight ?? 0, coarse);
    this.scrollDevice = device;
    const mode: ScrollViewHostMode =
      this.viewModeOverride === 'scroll' && this.scrollView !== 'off' ? 'on' : this.scrollView;
    const excluded = !manifest || this.stageActive || isPrintRender();
    this.scrollOffer = excluded ? null : scrollViewOffer(manifest?.settings?.outputPresets, device, mode);
    this.scrollViewAvailable = !!this.scrollOffer;
    // Offered here: fetch the chunk now, so a switch later is instant (T7).
    if (this.scrollViewAvailable) loadScrollView().catch(() => undefined);
    if (!this.scrollViewAvailable && this.viewMode === 'scroll') {
      this.changeView('panel', 'host');
    }
  }

  private scrollContext(): ScrollStripContext {
    return {
      homeFormat: this.scrollOffer?.homeFormat ?? 'mobile-portrait',
      preset: this.scrollOffer?.preset ?? null,
      getAsset: (assetId) => this.manifestService.getAsset(assetId, this.locale),
    };
  }

  /** The reader's path for the strip, as panel view would walk it (decisions, locks, age gates, scope). */
  private scrollSource(): ScrollPathSource {
    const manifest = this.manifestService.getManifest();
    const settings = manifest?.settings;
    const pageFormat = this.stripFormat;
    const ageOnly = (panelId: string): boolean =>
      !this.entitlementAdapter && this.paywallService.evaluate(panelId).reason === 'age_verification_required';
    // A decision (concept §7.2): two or more open edges with a label, else a
    // hotspot choice (`goTo` hotspots to two or more panels, the stage rule).
    const choices = (chapter: Chapter, panelId: string, context: Record<string, unknown>, panel: Panel): ScrollChoiceOption[] => {
      const edges = (chapter.graph?.edges ?? []).filter(
        (edge) =>
          edge.from === panelId &&
          (!edge.condition || evaluateJsonLogic(edge.condition, context)) &&
          !!this.localizedText(authoredEdgeLabel(edge))
      );
      if (edges.length > 1) return edges.map((edge) => ({ to: edge.to, edge }));
      return stageHotspotChoices(panel?.hotspots, (hotspot) => !hotspot.visibleIf || evaluateJsonLogic(hotspot.visibleIf, context)).map(
        (hotspot) => ({ to: (hotspot.action as HotspotGoToAction).to, hotspot })
      );
    };
    return {
      chapters: manifest?.chapters ?? [],
      inScope: (chapterId) => this.inScope(chapterId),
      chapterOf: (panelId) => this.manifestService.getPanel(panelId)?.chapterId,
      pageFormat,
      next: (chapter, panelId, context) =>
        this.flowEngine.getNextInChapter(
          chapter,
          panelId,
          context,
          this.flowEngine.getDefaultTransition(settings),
          this.flowEngine.getDefaultCameraMove(settings),
          pageFormat
        ),
      isDecision: (chapter, panelId, context, panel) => choices(chapter, panelId, context, panel).length > 1,
      choices,
      isLocked: (_chapterId, panelId, panel) =>
        (isLockedPanel(panel) || this.paywallService.isPanelLocked(panelId)) && !ageOnly(panelId),
      needsAgeGate: (_chapterId, panelId) => this.paywallService.isPanelLocked(panelId) && ageOnly(panelId),
    };
  }

  /**
   * Open scroll view at the current place (§10.4): from page view at the
   * page's first panel in reading order, else at the current panel; from the
   * cover with the cover item. Autoplay is suspended while it is open.
   */
  private enterScrollView(options: { offset?: number } = {}): void {
    if (!this.scrollOffer || !this.currentChapter || this.viewMode === 'scroll' || !scrollKit()) return;
    const pageStart = this.viewMode === 'page' && this.currentPage ? this.firstPanelIdOf(this.currentPage) : undefined;
    const panelId = pageStart ?? this.getCurrentPanelId();
    if (!panelId) return;
    if (this.autoplayEnabled) {
      this.stopAutoplay();
      this.autoplayEnabled = false;
      this.autoplayBeforeScroll = true;
    }
    const cover = this.coverVisible && !!this.coverUrl;
    this.videoSequencer.reset();
    this.viewMode = 'scroll';
    this.thumbnailsVisible = false;
    this.coverVisible = false;
    this.startStrip(this.currentChapter.id, panelId, { cover, offset: options.offset });
    this.closeFootnoteSheetIfGone();
    this.updatePreloadTargets();
    this.syncPanelAudio();
  }

  /** Close the strip; the shell keeps the current panel. Autoplay comes back if scroll view suspended it. */
  private leaveScrollView(): void {
    this.disposeStrip();
    this.viewMode = 'panel';
    if (this.autoplayBeforeScroll) {
      this.autoplayBeforeScroll = false;
      this.autoplayEnabled = true;
    }
  }

  /** A new strip at a panel (the path from the chapter's entry above it, §7.5). */
  private startStrip(chapterId: string, panelId: string, options: { cover?: boolean; offset?: number } = {}): void {
    this.disposeStrip();
    const kit = scrollKit();
    if (!kit) return;
    this.stripFormat = this.activePageFormat;
    const controller = new kit.ScrollViewController(this.scrollSource(), () => this.variableStore.clone(), this.scrollContext());
    controller.start(chapterId, panelId, { cover: options.cover, divider: !options.cover, fromEntry: true, offset: options.offset });
    const subscription = new Subscription();
    subscription.add(controller.commits$.subscribe((items) => this.onStripCommits(items)));
    subscription.add(controller.currentChange$.subscribe((item) => this.onStripCurrent(item)));
    subscription.add(controller.seen$.subscribe((item) => this.onStripSeen(item)));
    subscription.add(controller.activeChange$.subscribe((item) => this.onStripActive(item)));
    // A store change that is not a commit (a hotspot, the settings, an
    // entitlement, the age gate): the strip below the reader is planned again (§7.3).
    subscription.add(
      this.variableStore.store.pipe(skip(1)).subscribe(() => {
        this.storeVersion++;
        if (!this.stripMuted) this.scheduleStripReplan();
      })
    );
    subscription.add(
      this.paywallService.changes$.subscribe(() => {
        this.stripGates.clear();
        if (!this.stripMuted) this.scheduleStripReplan();
      })
    );
    this.stripSnapshots.clear();
    this.stripGates.clear();
    this.stripFootnoteMemo.clear();
    this.scrollSubscription = subscription;
    this.scrollController = controller;
    const start = controller.currentItem();
    if (start) this.onStripCurrent(start);
    this.onStripActive(controller.activeItem());
    this.cdr.markForCheck();
  }

  private disposeStrip(): void {
    this.trackStripDwell(null);
    this.scrollSubscription?.unsubscribe();
    this.scrollSubscription = null;
    this.scrollController = null;
    this.stripSoundPanelId = undefined;
    this.stripMusicPanelId = undefined;
    this.stripSnapshots.clear();
    this.stripGates.clear();
    this.stripFootnoteMemo.clear();
    this.stripRowsMemo.clear();
  }

  /**
   * T3: an item became current for the first time — the edge effects of the
   * items up to it go to the live store, in reading order (the strip planned
   * further down on exactly that state).
   */
  private onStripCommits(items: ScrollPathItem[]): void {
    this.stripMuted++;
    try {
      for (const item of items) {
        if (item.effects?.length) {
          this.variableStore.applyMutations(item.effects, { chapterId: item.effectsChapterId ?? item.chapterId });
        }
      }
    } finally {
      this.stripMuted--;
    }
    this.refreshVariableContext();
    this.cdr.markForCheck();
  }

  /** The panel under the reading line is the shell's current panel (toolbar, location, bookmarks). */
  private onStripCurrent(item: ScrollPathItem): void {
    this.trackStripDwell(item);
    if (item.kind !== 'panel' || !item.panelId) return;
    const chapter = this.manifestService.getChapter(item.chapterId);
    const panel = chapter?.panels?.[item.panelId];
    if (!chapter || !panel || (this.currentChapter === chapter && this.currentPanel === panel)) return;
    const chapterChanged = this.currentChapter !== chapter;
    const leavingPanelId = this.getCurrentPanelId();
    this.currentChapter = chapter;
    if (chapterChanged) {
      this.chapterChange.emit(chapter);
      this.visitedPanelIds = [];
      this.updateCanvasAvailability();
    } else if (leavingPanelId && !this.visitedPanelIds.includes(leavingPanelId)) {
      this.visitedPanelIds = [...this.visitedPanelIds, leavingPanelId];
    }
    if (!this.visitedPanelIds.includes(item.panelId)) {
      this.visitedPanelIds = [...this.visitedPanelIds, item.panelId];
    }
    this.currentPanel = panel;
    this.playerState.setCurrentPanel(panel);
    this.refreshVariableContext();
    this.syncBookmarkFlag();
    this.cdr.markForCheck();
  }

  /**
   * The playing panel changed (§9.2): its sound starts once scrolling has
   * settled, and stops (with the leave fade) when a fling takes the reader
   * on. Timeline music keeps the last playing panel's place until the
   * reader settles somewhere else.
   */
  private onStripActive(item: ScrollPathItem | null): void {
    const panelId = item?.kind === 'panel' ? item.panelId : undefined;
    if (panelId === this.stripSoundPanelId) return;
    this.stripSoundPanelId = panelId;
    if (panelId) this.stripMusicPanelId = panelId;
    this.syncPanelAudio();
  }

  /** Scroll view counts a panel as viewed once it was seen (P16). */
  private onStripSeen(item: ScrollPathItem): void {
    const chapter = this.manifestService.getChapter(item.chapterId);
    const panel = item.panelId ? chapter?.panels?.[item.panelId] : undefined;
    if (chapter && panel) this.trackPanelView(panel, chapter);
  }

  /**
   * A jump while scroll view is open (contents, chapter jump, a link):
   * scroll to the panel when the strip has it and the store did not change,
   * else start a new strip there.
   */
  private followInStrip(storeChanged: boolean): void {
    const controller = this.scrollController;
    const chapterId = this.currentChapter?.id;
    const panelId = this.getCurrentPanelId();
    if (!controller || !chapterId || !panelId) return;
    const index = storeChanged ? -1 : controller.indexOfPanel(panelId);
    if (index >= 0 && this.scrollViewComponent) {
      if (index !== controller.current()) this.scrollViewComponent.scrollToIndex(index);
      return;
    }
    if (index >= 0 && controller.currentItem()?.panelId === panelId) return;
    this.startStrip(chapterId, panelId);
  }

  /** Next / previous in scroll view (J / K, the host API): the adjacent panel to the top. */
  private stepStrip(direction: 1 | -1): void {
    // From the item J / K focused last: a smooth scroll still on its way moves the current panel ahead.
    const focused = this.scrollViewComponent?.focusedIndex?.() ?? -1;
    const index = this.scrollController?.adjacentIndex(direction, focused >= 0 ? focused : undefined) ?? -1;
    if (index >= 0) {
      this.scrollViewComponent?.scrollToIndex(index, this.motionReduced ? 'auto' : 'smooth', { focus: true });
    }
  }

  /** A tap on a strip panel: the toolbar's button comes back, or the toolbar toggles. */
  onStripTap(): void {
    if (this.scrollChromeHidden) {
      this.scrollController?.toggleChrome();
    } else {
      this.toggleToolbar();
    }
    this.cdr.markForCheck();
  }

  /**
   * A hotspot on a strip panel (concept §7.3). A `goTo` of the hotspot
   * choice whose card is open below the panel chooses that option. Any
   * other `goTo` scrolls down to its target when the path below already
   * leads there, else the strip continues at the target after this panel
   * (the reader's place: the current panel when that is further down).
   * Other actions run as in panel view; a store change re-plans below.
   */
  onStripHotspot(event: ScrollHotspotEvent): void {
    const controller = this.scrollController;
    const { item, hotspot } = event;
    if (!controller) return;
    const index = controller.indexOfKey(item.key);
    if (index < 0) return;
    this.trackHotspotClick(item.panelId ?? null, event.x, event.y, hotspot.id);
    const card = controller.items()[index + 1];
    if (card?.kind === 'decision' && hotspot.action?.type === 'goTo') {
      const option = card.options?.findIndex((o) => o.hotspot?.id === hotspot.id) ?? -1;
      if (option >= 0) {
        // Its card decides: open → choose there; taken → *Change choice* in the card.
        if (!card.chosen) this.onStripChoose(index + 1, card, option);
        return;
      }
    }
    const before = this.storeVersion;
    let effect: HotspotUiEffect;
    this.stripMuted++;
    try {
      controller.commitThrough(Math.max(index, controller.current()));
      effect = this.hotspotAction.execute(hotspot.action, { chapterId: item.chapterId });
    } finally {
      this.stripMuted--;
    }
    const storeChanged = this.storeVersion !== before;
    this.refreshVariableContext();
    if (effect.kind === 'navigate') {
      if (item.panelId) {
        this.madeChoices.set(item.panelId, effect.to);
        this.refreshBranchVisibility();
        this.trackDecision(item.chapterId, item.panelId, effect.to, {
          choiceId: hotspot.id,
          choiceLabel: this.localizedText(hotspot.label),
          source: 'hotspot',
        });
      }
      this.jumpInStrip(index, effect.to, storeChanged);
    } else {
      this.applyHotspotEffect(effect);
      if (storeChanged) this.scheduleStripReplan();
    }
    this.cdr.markForCheck();
  }

  /** A `goTo` from strip item `from` to `panelId` (see {@link onStripHotspot}). */
  private jumpInStrip(from: number, panelId: string, storeChanged: boolean): void {
    const controller = this.scrollController;
    if (!controller) return;
    const targetChapter = this.manifestService.getPanel(panelId)?.chapterId;
    if (targetChapter && !this.inScope(targetChapter)) {
      this.navigationAttempt.emit({ direction: 'panel', target: panelId, blocked: 'outside-scope' });
      return;
    }
    // From the reader's place, never above what the live store already holds.
    let at = Math.max(from, controller.current(), controller.committedIndex);
    if (controller.items()[at]?.kind === 'decision') at--;
    const smooth: ScrollBehavior = this.motionReduced ? 'auto' : 'smooth';
    if (!storeChanged) {
      const ahead = controller.items().findIndex((it, i) => i > at && it.kind === 'panel' && it.panelId === panelId);
      if (ahead >= 0) {
        this.scrollViewComponent?.scrollToIndex(ahead, smooth);
        return;
      }
    }
    let target = -1;
    this.stripMuted++;
    try {
      target = controller.jumpAfter(at, panelId);
    } finally {
      this.stripMuted--;
    }
    this.scrollViewComponent?.refresh();
    if (target >= 0) this.scrollViewComponent?.scrollToIndex(target, smooth);
  }

  // ── Strip cards (concept §6.1, §7.2, §11) ────────────────────────────────

  /** The rows of a choice card: the options' labels (edge label, hotspot label, target title; else "Option N"). */
  stripChoiceRows(item: ScrollPathItem): ScrollChoiceRow[] {
    const memo = this.stripRowsMemo.get(item.key);
    if (memo && memo.item === item && memo.locale === this.locale) return memo.rows;
    const chapter = this.manifestService.getChapter(item.chapterId);
    const rows = (item.options ?? []).map((option) => ({ label: chapter ? this.stripOptionLabel(option, chapter) : '' }));
    this.stripRowsMemo.set(item.key, { item, locale: this.locale, rows });
    return rows;
  }

  stripChosenIndex(item: ScrollPathItem): number | null {
    if (!item.chosen) return null;
    const index = (item.options ?? []).findIndex((option) => option.to === item.chosen);
    return index >= 0 ? index : null;
  }

  private stripOptionLabel(option: ScrollChoiceOption, chapter: Chapter): string {
    if (option.edge) return this.branchLabel(option.edge, chapter);
    return (
      this.localizedText(option.hotspot?.label) || this.localizedText(this.manifestService.getPanel(option.to)?.panel.title)
    );
  }

  /**
   * The reader picked an option of the card at `index` (P10): the effects up
   * to the card are committed, the choice's own effects applied, and the
   * branch is appended below the card. The store before the choice is kept
   * for *Change choice*.
   */
  onStripChoose(index: number, item: ScrollPathItem, optionIndex: number): void {
    const controller = this.scrollController;
    const option = item.options?.[optionIndex];
    const chapter = this.manifestService.getChapter(item.chapterId);
    if (!controller || !option || !chapter || !item.panelId || item.chosen) return;
    if (controller.items()[index]?.key !== item.key) return;
    const label = this.stripOptionLabel(option, chapter);
    this.stripMuted++;
    try {
      controller.commitThrough(index);
      this.stripSnapshots.set(item.key, this.variableStore.snapshot());
      if (option.hotspot) {
        this.trackDecision(chapter.id, item.panelId, option.to, {
          choiceId: option.hotspot.id,
          choiceLabel: label,
          source: 'hotspot',
          index: optionIndex,
        });
        this.hotspotAction.execute(option.hotspot.action, { chapterId: chapter.id });
      } else {
        this.trackDecision(chapter.id, item.panelId, option.to, {
          choiceId: `${item.panelId}->${option.to}`,
          choiceLabel: label,
          source: 'branch',
          index: optionIndex,
        });
        if (option.edge?.action?.length) {
          this.variableStore.applyMutations(option.edge.action, { chapterId: chapter.id });
        }
      }
      this.madeChoices.set(item.panelId, option.to);
      controller.chooseOnLive(option.to);
    } finally {
      this.stripMuted--;
    }
    this.refreshBranchVisibility();
    this.refreshVariableContext();
    this.scrollViewComponent?.refresh();
    this.cdr.markForCheck();
  }

  /** *Change choice* (P10): the branch below the card goes and the story state is the one before the choice. */
  onStripChangeChoice(index: number, item: ScrollPathItem): void {
    const controller = this.scrollController;
    if (!controller || controller.items()[index]?.key !== item.key || !item.chosen) return;
    const snapshot = this.stripSnapshots.get(item.key);
    this.stripMuted++;
    try {
      if (snapshot) this.variableStore.restore(snapshot);
      controller.cutAfter(index);
    } finally {
      this.stripMuted--;
    }
    this.stripSnapshots.delete(item.key);
    if (item.panelId) this.madeChoices.delete(item.panelId);
    this.refreshBranchVisibility();
    this.refreshVariableContext();
    this.scrollViewComponent?.refresh();
    this.cdr.markForCheck();
  }

  /** The paywall gate of a lock card (null: an `x-locked` stub without a rule to offer). */
  stripGate(item: ScrollPathItem): PaywallGate | null {
    if (!item.panelId) return null;
    const key = `${item.panelId}|${this.locale}`;
    if (!this.stripGates.has(key)) this.stripGates.set(key, this.paywallService.gateFor(item.panelId, this.locale) ?? null);
    return this.stripGates.get(key) ?? null;
  }

  /** A lock card's action: the host's, as from the paywall overlay (the card stays until the entitlement changes). */
  onStripPaywallAction(gate: PaywallGate, action: PaywallAction): void {
    if (action === 'dismiss') return;
    const productId = action === 'purchase' || action === 'subscribe' ? this.paywallProductId : undefined;
    this.trackingService.track('paywallAction', { ...this.paywallEventPayload(gate), action, productId });
    this.paywallAction.emit({ action, gate, ...(productId ? { productId } : {}) });
    this.paywallProductId = undefined;
  }

  stripMinimumAge(item: ScrollPathItem): number {
    return (item.panelId ? this.paywallService.ruleFor(item.panelId)?.minimumAge : undefined) ?? 18;
  }

  /** The gate card was answered: a pass unlocks (the entitlement change re-plans the strip). */
  onStripAgeVerify(result: AgeVerificationResult): void {
    this.ageVerified.emit(result);
    if (!result.verified || result.age === undefined) return;
    this.persistAgeVerification(result.age);
    this.paywallService.setSnapshot({ ...this.paywallService.getSnapshot(), ageVerified: true, age: result.age });
    this.cdr.markForCheck();
  }

  /** *Back to top* on the end card. */
  onStripTop(): void {
    this.scrollViewComponent?.scrollToIndex(0, this.motionReduced ? 'auto' : 'smooth');
  }

  /** The loop guard's *Continue in panel view* (§7.4): panel view at the panel the strip stopped in front of. */
  onStripStop(item: ScrollPathItem): void {
    this.changeView('panel', 'menu');
    if (item.panelId) void this.navigateToPanel(item.chapterId, item.panelId);
  }

  /** A footnote mark on a strip panel: the sheet opens for that panel (it stays while the reader reads on). */
  onStripFootnote(event: ScrollFootnoteEvent): void {
    const { item, footnoteId } = event;
    if (!item.panelId) return;
    const note = this.stripFootnotes(item.chapterId)?.get(item.panelId)?.find((n) => n.id === footnoteId);
    if (!note) return;
    this.footnoteSheet = { panelId: item.panelId, footnoteId, chapterId: item.chapterId };
    this.trackingService.track('footnoteOpen', { panelId: item.panelId, chapterId: item.chapterId, footnoteId, kind: note.kind });
    this.cdr.markForCheck();
  }

  /** A chapter's footnotes for the strip, numbered as the current chapter's (memoized per chapter, format and language). */
  readonly stripFootnotes = (chapterId: string): ReadonlyMap<string, readonly ResolvedFootnote[]> | null => {
    const key = `${chapterId}|${this.footnoteFormat ?? ''}|${this.locale}`;
    if (!this.stripFootnoteMemo.has(key)) {
      const chapter = this.manifestService.getChapter(chapterId);
      this.stripFootnoteMemo.set(key, chapter ? this.footnoteService.chapterFootnotes(chapter, this.footnoteFormat, this.locale) : null);
    }
    return this.stripFootnoteMemo.get(key) ?? null;
  };

  /** Re-plan the strip once, after the current task (several store changes in a row count once). */
  private scheduleStripReplan(): void {
    if (this.stripReplanQueued) return;
    this.stripReplanQueued = true;
    queueMicrotask(() => {
      this.stripReplanQueued = false;
      if (this.viewMode !== 'scroll' || !this.scrollController) return;
      this.scrollViewComponent?.replan();
      this.cdr.markForCheck();
    });
  }

  onStripLocked(item: ScrollPathItem): void {
    if (item.panelId) this.onLockedPanelActivate(item.panelId);
  }

  /** Land the canvas camera on the current panel (entering canvas view). */
  private jumpCameraToCurrentPanel(): void {
    const panelId = this.getCurrentPanelId();
    const placement = panelId ? this.currentChapter?.canvas?.placements?.[panelId] : undefined;
    if (placement) {
      this.canvasCamera.jumpTo(this.canvasCamera.frameForPlacement(placement));
    }
  }

  /**
   * Tap on a placed panel in canvas view. Traverses the matching out-edge of
   * the current panel when its condition passes (the graph still gates
   * movement); otherwise allows a revisit-jump to already-visited panels.
   * Taps on unrelated panels are ignored — free roaming never mutates story
   * state.
   */
  onCanvasPanelTap(panelId: string): void {
    if (!this.currentChapter) {
      return;
    }
    const currentPanelId = this.getCurrentPanelId();
    if (!currentPanelId || panelId === currentPanelId) {
      return;
    }
    const context = this.variableStore.createContext(this.currentChapter.id);
    const edge = this.currentChapter.graph.edges.find(
      (candidate) =>
        candidate.from === currentPanelId &&
        candidate.to === panelId &&
        (!candidate.condition || evaluateJsonLogic(candidate.condition, context))
    );
    if (edge) {
      this.navigationAttempt.emit({ direction: 'panel', target: panelId });
      void this.navigateToPanel(
        this.currentChapter.id,
        panelId,
        edge.transition,
        edge.cameraMove ??
          this.flowEngine.getDefaultCameraMove(this.manifestService.getManifest()?.settings),
        edge.action
      );
      return;
    }
    if (this.visitedPanelIds.includes(panelId)) {
      this.navigationAttempt.emit({ direction: 'panel', target: panelId });
      void this.navigateToPanel(this.currentChapter.id, panelId);
    }
  }

  /**
   * The manifest actually loaded — from `manifest` or fetched via
   * `manifestUrl`. Everything that lists the work (ToC, thumbnails) binds to
   * this, never to the `manifest` input, which is unset for URL loading.
   */
  get loadedManifest(): PanelWaveManifest | undefined {
    return this.manifestService.getManifest() ?? undefined;
  }

  /** Balloon defaults for the canvas stage (same source as the viewport). */
  get manifestBalloonConfig(): BalloonConfig | null {
    return this.manifestService.getManifest()?.settings?.typography?.balloon_config ?? null;
  }

  /** Manifest characters for speech-bubble styling in canvas view. */
  get manifestCharacters(): ManifestCharacter[] {
    // One shared empty list: a fresh `[]` per check would re-render every OnPush child that takes it.
    return this.manifestService.getManifest()?.meta?.characters ?? NO_CHARACTERS;
  }

  /** Manifest preload settings for the canvas stage's neighbor warming. */
  get manifestPreloadSettings() {
    return this.manifestService.getManifest()?.settings?.preload ?? null;
  }

  onLocaleChange(locale: LocaleCode): void {
    // Content locale and GUI language stay in sync.
    this.locale = locale;
    this.applyLocale();
  }

  onToggleSpeech(): void {
    this.setSpeechEnabled(!this.speechEnabled);
  }

  onToggleAudio(): void {
    this.setAudioEnabled(!this.audioEnabled);
  }

  onToggleSfx(): void {
    this.setSfxEnabled(!this.sfxEnabled);
  }

  onToggleVoices(): void {
    this.setVoicesEnabled(!this.voicesEnabled);
  }

  onToggleDescriptions(): void {
    this.setDescriptionsEnabled(!this.descriptionsEnabled);
  }

  /**
   * Speech bubbles on/off. Since format 1.12 this only hides the balloons;
   * their spoken lines follow the Voices toggle, so a reader can listen
   * without reading.
   */
  setSpeechEnabled(enabled: boolean): void {
    if (this.speechEnabled === enabled) {
      return;
    }
    this.speechEnabled = enabled;
    this.playerState.updatePreference('speech', enabled);
    this.applyAudioPreferences();
    this.trackingService.track('speech_toggle', { enabled });
  }

  /**
   * Master audio on/off: every engine bus and video sound.
   */
  setAudioEnabled(enabled: boolean): void {
    if (this.audioEnabled === enabled) {
      return;
    }
    this.audioEnabled = enabled;
    this.playerState.updatePreference('audio', enabled);
    this.applyAudioPreferences();
    this.trackingService.track('audio_toggle', { enabled });
  }

  /**
   * Sound effects on/off (sfx bus incl. `ui` sounds).
   */
  setSfxEnabled(enabled: boolean): void {
    if (this.sfxEnabled === enabled) {
      return;
    }
    this.sfxEnabled = enabled;
    this.playerState.updatePreference('sfx', enabled);
    this.applyAudioPreferences();
    this.trackingService.track('sfx_toggle', { enabled });
  }

  /**
   * Voices on/off: the balloons' spoken lines (BubbleVoiceService) and the
   * voiceover bus (narration tracks).
   */
  setVoicesEnabled(enabled: boolean): void {
    if (this.voicesEnabled === enabled) {
      return;
    }
    this.voicesEnabled = enabled;
    this.playerState.updatePreference('voices', enabled);
    this.applyAudioPreferences();
    this.trackingService.track('voices_toggle', { enabled });
  }

  /**
   * Describe panels on/off (format 1.19): on plays the current panel's
   * spoken description now, off stops one that is speaking.
   */
  setDescriptionsEnabled(enabled: boolean): void {
    if (this.descriptionsEnabled === enabled) {
      return;
    }
    this.descriptionsEnabled = enabled;
    this.playerState.updatePreference('descriptions', enabled);
    this.applyAudioPreferences();
    this.trackingService.track('descriptions_toggle', { enabled });
  }

  /**
   * Seed the toggle states once the manifest is loaded: a preference the
   * reader set explicitly (this or an earlier session) wins over the work's
   * `settings.ui.speechDefault` / `audioDefault` / `sfxDefault` (default on) /
   * `voicesDefault` (default off) / `descriptionsDefault` (default off).
   */
  private initializeAudioPreferences(manifest: PanelWaveManifest | null): void {
    const ui = manifest?.settings?.ui;
    const prefs = this.playerState.getPreferences();
    const pick = (key: 'speech' | 'audio' | 'sfx' | 'voices', workDefault: boolean | undefined): boolean =>
      this.playerState.hasPersistedPreference(key) ? prefs[key] : workDefault !== false;

    this.speechEnabled = pick('speech', ui?.speechDefault);
    this.audioEnabled = pick('audio', ui?.audioDefault);
    this.sfxEnabled = pick('sfx', ui?.sfxDefault);
    // Voices are off unless the work says otherwise (voicesDefault defaults to false).
    this.voicesEnabled = this.playerState.hasPersistedPreference('voices') ? prefs.voices : ui?.voicesDefault === true;
    // Spoken panel descriptions (format 1.19): off unless the work or the reader says otherwise.
    this.descriptionsEnabled = this.playerState.hasPersistedPreference('descriptions')
      ? prefs.descriptions === true
      : ui?.descriptionsDefault === true;
    // Footnote marks (format 1.17) show unless the work or the reader says otherwise.
    this.footnotesEnabled = this.playerState.hasPersistedPreference('footnotes') ? prefs.footnotes !== false : ui?.footnotesDefault !== false;
    this.applyAudioPreferences();
  }

  /**
   * Push the toggle states and stored volumes into the mixer. Mutes and
   * volumes are independent in the engine, so toggling never loses a level.
   *
   * Each toggle owns its own sound: Audio the music and ambient buses plus
   * the sound outside the buses (video, audio widgets); SFX, Voices and
   * Describe panels their buses. Audio does not mute the master — off, it
   * would silence voices and sound effects whose own toggles still show on.
   */
  private applyAudioPreferences(): void {
    if (this.stageActive) {
      this.applyStageAudio(this.stageContext.live);
      return;
    }
    this.applyStageCurtain(false);
    const prefs = this.playerState.getPreferences();
    // Music and ambience volumes are only ever changed by stage mode: back to neutral.
    this.audioEngine.setRoleVolume('music', 1);
    this.audioEngine.setRoleVolume('ambient', 1);
    this.audioEngine.setMasterVolume(prefs.masterVolume ?? 1);
    this.audioEngine.setRoleVolume('sfx', prefs.sfxVolume ?? 1);
    this.audioEngine.setMasterMuted(false);
    this.audioEngine.setRoleMuted('music', !this.audioEnabled);
    this.audioEngine.setRoleMuted('ambient', !this.audioEnabled);
    this.audioEngine.setMediaMuted(!this.audioEnabled);
    this.audioEngine.setRoleMuted('sfx', !this.sfxEnabled);
    this.audioEngine.setRoleMuted('voiceover', !this.voicesEnabled);
    this.audioEngine.setRoleMuted('description', !this.descriptionsEnabled);
    this.bubbleVoice.setEnabled(this.voicesEnabled);
    this.panelDescription.setEnabled(this.descriptionsEnabled);
  }

  /**
   * The mixer on stage (§8.1 of the concept): the reader's own toggles and
   * volumes do not apply — a reader's muted sound effects on the venue laptop
   * must not silence the show. Voices are off; spoken panel descriptions
   * only with *Inclusive reading*. Nothing is written to the preferences.
   */
  private applyStageAudio(live: StageLiveState): void {
    this.audioEngine.setMasterVolume(1);
    this.audioEngine.setMasterMuted(live.allMuted);
    // The reader's Audio toggle does not reach video sound on stage either.
    this.audioEngine.setMediaMuted(false);
    this.audioEngine.setRoleVolume('sfx', live.sfxVolume);
    this.audioEngine.setRoleMuted('sfx', false);
    this.audioEngine.setRoleVolume('music', live.musicVolume);
    this.audioEngine.setRoleVolume('ambient', live.musicVolume);
    this.audioEngine.setRoleMuted('music', live.musicMuted);
    this.audioEngine.setRoleMuted('ambient', live.musicMuted);
    this.audioEngine.setRoleMuted('voiceover', true);
    this.audioEngine.setRoleMuted('description', !live.descriptions);
    this.bubbleVoice.setEnabled(false);
    this.panelDescription.setEnabled(live.descriptions);
    this.applyStageCurtain(live.curtain || live.cover);
  }

  /**
   * The curtain (concept §9.2): music and ambience duck to 20 % over the
   * curtain's fade (their own duck source, so a widget or a spoken
   * description never lifts it), the sound effects that play stop. Lifted,
   * the music comes back over the same fade.
   */
  private applyStageCurtain(down: boolean): void {
    if (down === this.stageCurtainDucked) return;
    this.stageCurtainDucked = down;
    const factor = down ? STAGE_CURTAIN_DUCK : 1;
    this.audioEngine.setRoleDuck('music', factor, STAGE_SCREEN_FADE_MS, 'stage');
    this.audioEngine.setRoleDuck('ambient', factor, STAGE_SCREEN_FADE_MS, 'stage');
    if (down) this.panelAudio.stopRole('sfx', 200);
  }

  /**
   * Settings modal "Save" (Preferences tab). Toggle-backed preferences go
   * through the same setters as the toolbar; the rest are persisted for the
   * host/state to read (manga mode, reduced motion and high contrast have
   * no shell behaviour yet).
   */
  onPreferencesChange(prefs: Preferences): void {
    this.setSpeechEnabled(prefs.speech);
    this.setAudioEnabled(prefs.audio);
    this.setSfxEnabled(prefs.sfx);
    this.setVoicesEnabled(prefs.voices);
    if (typeof prefs.descriptions === 'boolean') {
      this.setDescriptionsEnabled(prefs.descriptions);
    }
    if (typeof prefs.footnotes === 'boolean') {
      this.setFootnotesEnabled(prefs.footnotes);
    }
    if (prefs.balloonSize && this.balloonSizeToggleOffered && prefs.balloonSize !== this.balloonSizeChosen) {
      this.setBalloonSize(prefs.balloonSize);
    }

    const seconds = Number(prefs.secondsPerPanel);
    if (Number.isFinite(seconds) && seconds > 0 && seconds !== this.secondsPerPanel) {
      this.onSecondsPerPanelChange(seconds);
    }
    if (prefs.autoplay !== this.autoplayWanted) {
      this.onToggleAutoplay();
    }

    this.playerState.updatePreferences({
      autoplay: prefs.autoplay,
      secondsPerPanel: this.secondsPerPanel,
      mangaMode: prefs.mangaMode,
      reducedMotion: prefs.reducedMotion,
      highContrast: prefs.highContrast,
    });
  }

  /** Autoplay is on, or comes on with the next view: scroll view has none (the reader scrolls). */
  private get autoplayWanted(): boolean {
    return this.viewMode === 'scroll' ? this.autoplayBeforeScroll : this.autoplayEnabled;
  }

  onToggleAutoplay(): void {
    if (this.viewMode === 'scroll') {
      this.autoplayBeforeScroll = !this.autoplayBeforeScroll;
      return;
    }
    this.autoplayEnabled = !this.autoplayEnabled;
    this.autoplayChange.emit(this.autoplayEnabled);

    if (this.autoplayEnabled) {
      this.startAutoplay();
    } else {
      this.stopAutoplay();
    }
  }

  onSecondsPerPanelChange(seconds: number): void {
    this.secondsPerPanel = seconds;
    // A speed the reader picks replaces the author's timing.
    this.autoplayTiming = 'manual';

    // Restart autoplay if active to apply new timing
    if (this.autoplayEnabled) {
      this.stopAutoplay();
      this.startAutoplay();
    }
  }

  /** Toolbar: back to the author's timing ('author') or the reader's speed ('manual'). */
  onAutoplayTimingChange(timing: 'author' | 'manual'): void {
    this.autoplayTiming = timing;
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
  }

  /**
   * Seconds shown next to the autoplay controls: the reader's speed, or with
   * the author's timing the current panel's (page's) authored dwell time.
   */
  get autoplaySecondsDisplay(): number {
    if (this.autoplayTiming === 'manual' || this.coverVisible) {
      return this.secondsPerPanel;
    }
    return Math.round(this.currentDwellMs() / 100) / 10;
  }

  onToggleThumbnails(): void {
    this.thumbnailsVisible = !this.thumbnailsVisible;
  }

  onOpenToc(): void {
    this.tocVisible = true;
  }

  onOpenSettings(): void {
    // Fresh snapshot of the current values for the modal's local copy.
    const values: Record<string, unknown> = {};
    for (const def of this.variableDefinitions) {
      values[def.id] = this.variableStore.get(def.id, def.scope, this.scopeIdFor(def));
    }
    this.settingsVariableValues = values;

    // Preferences tab: toggle-backed values from the shell, the rest from
    // the persisted state.
    const prefs = this.playerState.getPreferences();
    this.settingsPreferences = {
      balloonSize: this.balloonSizeChosen,
      speech: this.speechEnabled,
      audio: this.audioEnabled,
      sfx: this.sfxEnabled,
      voices: this.voicesEnabled,
      descriptions: this.descriptionsEnabled,
      footnotes: this.footnotesEnabled,
      autoplay: this.autoplayWanted,
      secondsPerPanel: this.secondsPerPanel,
      mangaMode: prefs.mangaMode,
      reducedMotion: prefs.reducedMotion,
      highContrast: prefs.highContrast,
    };
    this.settingsVisible = true;
  }

  /**
   * A settings-modal variable edit (emitted per changed key on save).
   * Routed through set(), so read-only definitions stay untouchable and
   * types are validated; conditional content re-resolves immediately.
   */
  onSettingsVariableChange(change: { key: string; value: unknown }): void {
    const def = this.variableDefinitions.find((d) => d.id === change.key);
    this.variableStore.set(
      change.key,
      change.value,
      def?.scope ?? 'session',
      def ? this.scopeIdFor(def) : undefined
    );
    this.refreshVariableContext();
    this.variableChange.emit({ key: change.key, value: change.value });
  }

  /** Scope id for chapter-/page-scoped variable definitions. */
  private scopeIdFor(def: VariableDefinition): string | undefined {
    if (def.scope === 'chapter') return this.currentChapter?.id;
    if (def.scope === 'page') return this.currentPage?.id;
    return undefined;
  }

  /**
   * Normalize the manifest's `variables` block into a definitions array.
   * The schema shape is { definitions: VariableDefinition[] }; a legacy
   * map keyed by variable id is tolerated as well.
   */
  private extractVariableDefinitions(): VariableDefinition[] {
    const variables = this.manifestService.getManifest()?.variables as
      | { definitions?: VariableDefinition[] }
      | Record<string, VariableDefinition>
      | undefined;
    if (!variables || typeof variables !== 'object') {
      return [];
    }
    const definitions = (variables as { definitions?: VariableDefinition[] }).definitions;
    if (Array.isArray(definitions)) {
      return definitions.filter((d) => !!d && typeof d.id === 'string');
    }
    // Legacy map form: { "<id>": definition }
    return Object.values(variables).filter(
      (d): d is VariableDefinition => !!d && typeof d === 'object' && typeof d.id === 'string'
    );
  }

  onOpenCharacters(): void {
    this.charactersVisible = true;
  }

  /**
   * Cycle the manual variant selection of the current panel:
   * automatic (conditions) → each variant in order → base panel →
   * back to automatic. The selection is a session-scoped shadow
   * override; navigation keeps it per panel.
   */
  onCycleAlternative(): void {
    const panelId = this.getCurrentPanelId();
    const variants = this.currentPanel?.variants;
    if (!panelId || !variants?.length) {
      return;
    }

    const current = this.variantOverrides.has(panelId)
      ? this.variantOverrides.get(panelId)
      : undefined;

    let next: string | null | undefined;
    if (current === undefined) {
      next = variants[0].id;
    } else if (current === null) {
      next = undefined; // base → back to automatic
    } else {
      const index = variants.findIndex((v) => v.id === current);
      next = index >= 0 && index < variants.length - 1 ? variants[index + 1].id : null;
    }

    if (next === undefined) {
      this.variantOverrides.delete(panelId);
    } else {
      this.variantOverrides.set(panelId, next);
    }
    this.refreshResolvedPanels();
  }

  /** Open the branch chooser with the paths currently open from this panel (or `panelId`). */
  onShowBranches(panelId?: string): void {
    // Scroll view: the choice is a card on the strip (P10), the reader is taken there.
    if (this.viewMode === 'scroll' && this.scrollController) {
      const items = this.scrollController.items();
      const from = Math.max(0, this.scrollController.current());
      const card = items.findIndex((item, i) => i >= from && item.kind === 'decision' && !item.chosen);
      if (card >= 0) this.scrollViewComponent?.scrollToIndex(card, this.motionReduced ? 'auto' : 'smooth');
      return;
    }
    this.branchChoices = this.computeBranchChoices(panelId);
    if (this.branchChoices.length === 0) {
      return;
    }
    this.branchChooserVisible = true;
    this.cdr.markForCheck();
  }

  onOpenExtras(): void {
    this.extrasVisible = true;
  }

  /** Toggle the reader's like for this work (persisted on the device). */
  onLike(): void {
    this.liked = !this.liked;
    const store = this.readSocialStore();
    const entry = store[this.workKey()] ?? {};
    entry.liked = this.liked;
    store[this.workKey()] = entry;
    this.writeSocialStore(store);

    this.trackingService.track('like', {
      workId: this.workKey(),
      liked: this.liked,
      panelId: this.getCurrentPanelId(),
      chapterId: this.currentChapter?.id,
    });
    this.likeChange.emit({ workId: this.workKey(), liked: this.liked });
    this.cdr.markForCheck();
  }

  /**
   * Toggle the bookmark on the current panel: set it here, or clear it when
   * this panel already is the bookmark. Resumed on the next load when the
   * host passes no initial position.
   */
  onBookmark(): void {
    const chapterId = this.currentChapter?.id;
    const panelId = this.getCurrentPanelId();
    if (!chapterId || !panelId) {
      return;
    }

    const store = this.readSocialStore();
    const entry = store[this.workKey()] ?? {};
    const isSamePanel = entry.bookmark?.chapterId === chapterId && entry.bookmark?.panelId === panelId;
    if (isSamePanel) {
      delete entry.bookmark;
      this.bookmarked = false;
    } else {
      entry.bookmark = { chapterId, panelId, savedAt: Date.now() };
      if (this.viewMode === 'scroll' && this.scrollController) {
        // Scroll view keeps the place inside the panel too.
        entry.bookmark.view = 'scroll';
        entry.bookmark.offset = this.scrollController.offsetAt(this.scrollViewComponent?.scrollTop ?? 0);
      }
      this.bookmarked = true;
    }
    store[this.workKey()] = entry;
    this.writeSocialStore(store);

    this.trackingService.track('bookmark', { workId: this.workKey(), chapterId, panelId, bookmarked: this.bookmarked });
    this.bookmarkChange.emit({ workId: this.workKey(), chapterId, panelId, bookmarked: this.bookmarked });
    this.cdr.markForCheck();
  }

  onShare(): void {
    this.shareLink = this.buildShareLink();
    this.shareVisible = true;
  }

  /** The reader copied or posted the link from the share dialog. */
  onShared(channel: string): void {
    this.trackingService.track('share', {
      workId: this.workKey(),
      channel,
      panelId: this.getCurrentPanelId(),
      chapterId: this.currentChapter?.id,
      url: this.shareLink,
    });
  }

  /** Link in the open share dialog. */
  shareLink = '';

  /**
   * What to share: the host's `shareUrl`, else the current address with the
   * reading position — the page in page view, the panel in panel view, the
   * work itself on the cover. `embed` is dropped: the link opens the full
   * reader.
   */
  private buildShareLink(): string {
    if (this.shareUrl) {
      return this.shareUrl;
    }
    const href = typeof window !== 'undefined' ? window.location?.href ?? '' : '';
    if (!/^https?:/i.test(href)) {
      return '';
    }
    return locationUrl(href, this.currentLocation, ['embed']);
  }

  /** The reading position: cover, page (with its id), panel or canvas. */
  get currentLocation(): PlayerLocation {
    const chapterId = this.currentChapter?.id;
    const panelId = this.getCurrentPanelId();
    if (this.coverVisible) {
      return { view: 'cover', chapterId, panelId };
    }
    if (this.viewMode === 'page') {
      return { view: 'page', chapterId, panelId, pageId: this.currentPage?.id };
    }
    return { view: this.viewMode, chapterId, panelId };
  }

  /** Last position reported through `locationChange`. */
  private lastLocationKey = '';

  /**
   * Report a changed reading position. Checked after every render: the
   * position changes in many places (navigation, view toggle, cover, page
   * format). Page view reports the page, not each panel the reader focuses.
   */
  ngAfterViewChecked(): void {
    if (this.loading || this.hasError) {
      return;
    }
    const location = this.currentLocation;
    // Keyed by chapter too: page ids repeat across chapters (the CMS counts
    // pg-B1, pg-B2, … per chapter), so a chapter crossing can keep the id.
    const key = location.view === 'page'
      ? `page|${location.chapterId ?? ''}|${location.pageId ?? ''}`
      : `${location.view}|${location.chapterId ?? ''}|${location.panelId ?? ''}`;
    if (key === this.lastLocationKey) {
      return;
    }
    this.lastLocationKey = key;
    // After the check: a host reacting to it never changes this render.
    queueMicrotask(() => this.locationChange.emit(location));
  }

  onOpenComments(): void {
    this.commentsVisible = true;
  }

  /**
   * Modal close handlers
   */
  onTocClose(): void {
    this.tocVisible = false;
  }

  onSettingsClose(): void {
    this.settingsVisible = false;
  }

  onCharactersClose(): void {
    this.charactersVisible = false;
  }

  onExtrasClose(): void {
    this.extrasVisible = false;
  }

  onShareClose(): void {
    this.shareVisible = false;
  }

  onCommentsClose(): void {
    this.commentsVisible = false;
  }

  onThumbnailsClose(): void {
    this.thumbnailsVisible = false;
  }

  /**
   * Handle ToC navigation
   */
  onTocNavigate(target: { chapterId: string; panelId?: string; cover?: boolean }): void {
    this.tocVisible = false;
    if (target.cover) {
      this.showCoverPage();
      return;
    }
    if (target.panelId) {
      this.navigateToPanel(target.chapterId, target.panelId);
    } else {
      this.navigateToChapter(target.chapterId);
    }
  }

  /**
   * Handle thumbnail navigation
   */
  onThumbnailNavigate(target: { chapterId: string; panelId: string; cover?: boolean }): void {
    if (target.cover) {
      this.showCoverPage();
      return;
    }
    // In page view the page showing the panel opens (see afterJump).
    void this.navigateToPanel(target.chapterId, target.panelId);
  }

  /**
   * Keyboard shortcut handler
   */
  @HostListener('window:keydown', ['$event'])
  handleKeyboard(event: KeyboardEvent): void {
    // On stage every key belongs to the StageController (clicker map).
    if (this.stageActive) {
      return;
    }
    // Don't handle if user is typing in an input
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement
    ) {
      return;
    }

    // The paywall and the age gate block the story: no shortcut may move
    // past them. Their own Escape handling applies (paywall: "Maybe later"
    // dismisses; age gate: dismiss keeps the reader where they were).
    if (this.paywallVisible || this.ageGateVisible) {
      return;
    }

    // The first-visit sheet is modal: Escape dismisses it, nothing else reaches the story.
    if (this.viewPromptVisible) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.onViewPromptDismiss();
      }
      return;
    }

    // While a dialog is open the story behind it must not react: Escape
    // closes the dialog (not the toolbar), every other shortcut is ignored.
    if (this.closableDialogOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeTopDialog();
      }
      return;
    }
    // A dialog that handled Escape itself has already closed by now; the
    // key press was meant for it, not for hiding the toolbar.
    if (event.key === 'Escape' && this.cameFromDialog(event)) {
      return;
    }
    // Keys pressed in a content widget's key-using parts (scroll box, audio
    // slider, form fields) belong to the widget; Enter / Space activate its
    // focused button or link. Other keys — the arrows after clicking Play —
    // still navigate the story.
    if (this.widgetOwnsKey(event)) {
      return;
    }

    // Scroll view: the strip scrolls natively (arrows, Page Up / Down, Space,
    // Home / End); J / K move to the next / previous panel.
    if (this.viewMode === 'scroll') {
      const key = event.key.toLowerCase();
      if (key === 'j' || key === 'k') {
        event.preventDefault();
        this.stepStrip(key === 'j' ? 1 : -1);
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        return;
      }
    }

    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        if (this.viewMode === 'page') {
          void this.navigateToNextPage();
        } else {
          this.navigateNext();
        }
        break;

      case 'ArrowLeft':
        event.preventDefault();
        if (this.viewMode === 'page') {
          void this.navigateToPreviousPage();
        } else {
          this.navigatePrevious();
        }
        break;

      case 't':
      case 'T':
        event.preventDefault();
        this.toggleToolbar();
        break;

      case 'o':
      case 'O':
        // Canvas overview: see the whole shape of the story.
        if (this.viewMode === 'canvas') {
          event.preventDefault();
          void this.canvasCamera.toggleOverview(!(this.motionReduced));
        }
        break;

      case '+':
      case '=':
        if (this.viewMode === 'canvas') {
          event.preventDefault();
          this.canvasZoomAtCenter(1.25);
        }
        break;

      case '-':
      case '_':
        if (this.viewMode === 'canvas') {
          event.preventDefault();
          this.canvasZoomAtCenter(0.8);
        }
        break;

      case 'Escape':
        event.preventDefault();
        if (this.closingOpen) {
          this.closeClosingPage();
        } else if (this.toolbarVisible) {
          this.toolbarVisible = false;
        }
        break;
    }
  }

  /** Dialogs the reader can dismiss with Escape (paywall/age gate excluded). */
  private closableDialogOpen(): boolean {
    return !!this.videoModal || this.actionModalVisible || this.branchChooserVisible || this.shareVisible
      || this.commentsVisible || this.extrasVisible || this.charactersVisible
      || this.languageModalVisible || this.settingsVisible || this.tocVisible
      || this.notesVisible || this.footnoteSheetOpen || this.soundCreditsOpen;
  }

  /** Close the most recently layered dialog (nested ones first). */
  private closeTopDialog(): void {
    if (this.soundCreditsRef) { this.closeSoundCredits(); return; }
    if (this.videoModal) { this.closeVideoModal(); return; }
    if (this.actionModalVisible) { this.actionModalVisible = false; return; }
    if (this.branchChooserVisible) { this.branchChooserVisible = false; return; }
    if (this.shareVisible) { this.shareVisible = false; return; }
    if (this.commentsVisible) { this.commentsVisible = false; return; }
    if (this.extrasVisible) { this.extrasVisible = false; return; }
    if (this.charactersVisible) { this.charactersVisible = false; return; }
    if (this.languageModalVisible) { this.languageModalVisible = false; return; }
    if (this.settingsVisible) { this.settingsVisible = false; return; }
    if (this.tocVisible) { this.tocVisible = false; return; }
    if (this.notesVisible) { this.notesVisible = false; return; }
    if (this.footnoteSheet) { this.closeFootnoteSheet(); }
  }

  private static readonly DIALOG_HOSTS = new Set([
    'PW-ACTION-MODAL', 'PW-BRANCH-CHOOSER', 'PW-CHARACTER-ROSTER', 'PW-COMMENTS-DRAWER',
    'PW-EXTRAS-VIEWER', 'PW-LANGUAGE-MODAL', 'PW-SETTINGS-MODAL', 'PW-SHARE-MODAL',
    'PW-TOC-OVERLAY', 'PW-AGE-GATE', 'PW-PAYWALL-OVERLAY', 'PW-CONTENT-WARNING-OVERLAY', 'PW-VIDEO-MODAL',
    'PW-FOOTNOTE-SHEET', 'PW-NOTES-OVERLAY', 'PW-SOUND-CREDITS', 'PW-VIEW-PROMPT',
  ]);

  private widgetOwnsKey(event: KeyboardEvent): boolean {
    const path = event.composedPath().filter((node): node is Element => node instanceof Element);
    const widgetAt = path.findIndex((el) => el.hasAttribute('data-pw-widget'));
    if (widgetAt < 0) return false;
    const inside = path.slice(0, widgetAt + 1);
    const usesKeys = inside.some(
      (el) =>
        el.hasAttribute('data-pw-owns-keys') ||
        el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
        (el as HTMLElement).isContentEditable
    );
    return usesKeys || event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar';
  }

  private cameFromDialog(event: KeyboardEvent): boolean {
    return event.composedPath().some(
      (node) => node instanceof Element && PlayerShellComponent.DIALOG_HOSTS.has(node.tagName)
    );
  }

  /**
   * Handle viewport click
   */
  onViewportClick(): void {
    // On stage a click is the presenter's "next" (StageController), never UI.
    if (this.stageActive) return;
    this.showToolbarTemporarily();
  }

  /** Keyboard zoom for canvas view (viewport-center anchored). */
  private canvasZoomAtCenter(factor: number): void {
    this.canvasCamera.zoomAtCenter(factor);
  }

  /**
   * Handle swipe gesture
   */
  onSwipe(direction: 'left' | 'right' | 'up' | 'down'): void {
    if (this.paywallVisible || this.ageGateVisible || this.stageActive) {
      return;
    }
    if (direction === 'left') {
      // Swipe left = navigate forward
      if (this.viewMode === 'page') {
        void this.navigateToNextPage();
      } else {
        this.navigateNext();
      }
    } else if (direction === 'right') {
      // Swipe right = navigate backward
      if (this.viewMode === 'page') {
        void this.navigateToPreviousPage();
      } else {
        this.navigatePrevious();
      }
    }
  }

  /**
   * Start autoplay.
   *
   * Video-aware (§4.5): in panel view, when the current panel contains
   * `on-view` video layers, the advance is driven by their media events
   * (one full pass each, signalled via `VideoControllerService.passComplete$`)
   * instead of a wall-clock timer — buffering or a user pause can never
   * desync the dwell time. A watchdog ({@link armVideoWatchdog}) covers the
   * case where the media event never arrives at all (corrupt/unreachable
   * source stalling forever). In page view, pages with visible `on-view`
   * videos advance when the sequencer queue completes (§4.3 step 6). All
   * other panels/pages keep the wall-clock `durationMs`/`secondsPerPanel`
   * timer.
   */
  private startAutoplay(): void {
    this.stopAutoplay(); // Clear any existing timer / pending media waits

    // Off screen (or a hidden tab): hold until the player is back.
    if (this.pauseAutoplayWhenHidden && !this.onScreen) {
      this.autoplaySuspended = true;
      return;
    }
    this.autoplaySuspended = false;

    if (this.coverVisible) {
      // The cover stays for the reader's seconds-per-panel, then the story starts.
      this.armAutoplayTimer(this.secondsPerPanel * 1000);
      return;
    }

    if (this.viewMode === 'panel') {
      const videoIds = this.onViewVideoLayerIds(this.effectivePanel ?? this.currentPanel, this.getCurrentPanelId());
      if (videoIds.length > 0) {
        // Media-event driven: wait for every on-view video's pass (the
        // longest pass wins). Progress display uses durationMs as estimate.
        this.pendingVideoPasses = new Set(videoIds);
        this.autoplayDuration = this.panelDwellMs(this.effectivePanel ?? this.currentPanel);
        this.autoplayProgress = 0;
        this.autoplayStartTime = Date.now();
        this.startAutoplayProgress();
        this.armVideoWatchdog();
        return;
      }
    } else if (this.viewMode === 'page' && this.pageHasOnViewVideos()) {
      // Page view with on-view videos: the sequencer's queueComplete event
      // advances the page — no wall-clock timer.
      return;
    }

    this.armAutoplayTimer(this.autoplayDwellMs());
  }

  /**
   * Author timing: the panel's durationMs from the CMS timeline (page view:
   * the sum over the page's panels); the reader's speed when chosen. Timed
   * content is never cut short, a spoken description comes on top.
   */
  private autoplayDwellMs(): number {
    let durationMs = this.currentDwellMs();

    // A panel animation (keyframes / camera move) is never cut short: the
    // panel stays at least until a non-looping animation has played. Page view
    // shows several panels at once and keeps the plain dwell time.
    if (this.viewMode !== 'page' && !this.motionReduced) {
      durationMs = Math.max(durationMs, panelAnimationPlayTime((this.effectivePanel ?? this.currentPanel)?.animations));
    }

    // Timed balloons (schema 1.10 showAtMs) are never cut short either: the
    // last line stays readable for BUBBLE_READ_MS. Reduced motion shows every
    // balloon at once, and with speech off there is nothing to wait for.
    if (this.viewMode !== 'page' && !this.motionReduced && this.shownSpeech) {
      const lastShowAt = lastBubbleShowAtMs(this.effectivePanel ?? this.currentPanel);
      if (lastShowAt > 0) {
        durationMs = Math.max(durationMs, lastShowAt + BUBBLE_READ_MS);
      }
    }

    // Timed sound effects (schema 1.18) neither: the last one is seen and
    // heard before the panel is left. The reader's speech toggle does not
    // hide sound effects, so it does not matter here.
    if (this.viewMode !== 'page' && !this.motionReduced) {
      const lastSfx = lastSfxShowAtMs(this.effectivePanel ?? this.currentPanel);
      if (lastSfx > 0) {
        durationMs = Math.max(durationMs, lastSfx + SFX_READ_MS);
      }
    }

    // A spoken description (format 1.19) comes first: the panel's own time
    // starts after it. One still speaking when the time is up holds the
    // advance (see armAutoplayTimer).
    durationMs += this.panelDescription.descriptionMs(this.effectivePanel ?? this.currentPanel);
    return durationMs;
  }

  /** Run the wall-clock autoplay step: show progress, advance after `durationMs`. */
  private armAutoplayTimer(durationMs: number): void {
    // Ensure we have a valid duration
    if (!durationMs || durationMs <= 0) {
      console.warn('Invalid autoplay duration, using default 5s');
      this.autoplayDuration = 5000;
    } else {
      this.autoplayDuration = durationMs;
    }

    // Reset and start progress tracking
    this.autoplayProgress = 0;
    this.autoplayStartTime = Date.now();
    this.startAutoplayProgress();

    this.autoplayTimer = setTimeout(() => {
      // A reader listening to an audio player / watching the video modal is
      // not interrupted: the advance waits until the widget stops.
      if (this.autoplayEnabled && this.widgetPlayback.isActive()) {
        this.autoplayTimer = undefined;
        this.autoplayHeldByWidget = true;
        return;
      }
      // A reader reading a footnote is not moved on either: autoplay waits
      // until the sheet closes (closeFootnoteSheet re-arms it).
      if (this.autoplayEnabled && this.footnoteSheetOpen) {
        this.autoplayTimer = undefined;
        this.autoplayHeldByFootnote = true;
        return;
      }
      // Nor is a panel description cut short: the advance waits for its end.
      if (this.autoplayEnabled && this.panelDescription.isSpeaking()) {
        this.autoplayTimer = undefined;
        this.autoplayHeldByDescription = this.getCurrentPanelId() ?? '';
        return;
      }
      // Continue autoplay if still enabled
      if (this.autoplayEnabled) {
        void this.autoplayAdvance().then(() => {
          // Re-arm for whatever is shown now (also when nothing moved, e.g.
          // a choice waits at a branch).
          if (this.autoplayEnabled && !this.autoplayTimer && this.pendingVideoPasses.size === 0) {
            this.startAutoplay();
          }
          this.cdr.markForCheck();
        });
      }
    }, this.autoplayDuration);
  }

  /** One autoplay step: leave the cover, turn the page (page view) or go to the next panel. */
  private async autoplayAdvance(): Promise<void> {
    this.autoplayTimer = undefined;
    if (this.coverVisible) {
      this.hideCover();
      return;
    }
    const panelBefore = this.currentPanel;
    const pageBefore = this.currentPage;
    if (this.viewMode === 'page') {
      await this.navigateToNextPage();
    } else {
      await this.navigateNext();
    }
    // The last panel / page of the work: autoplay is done.
    if (this.currentPanel === panelBefore && this.currentPage === pageBefore && this.atEndOfWork()) {
      this.autoplayEnabled = false;
      this.stopAutoplay();
      this.autoplayChange.emit(false);
    }
  }

  /** The reader is on the work's last panel (page view: its last page). */
  private atEndOfWork(): boolean {
    const chapter = this.currentChapter;
    const panelId = this.getCurrentPanelId();
    if (!chapter || !panelId || this.adjacentChapter(1)) {
      return false;
    }
    if (this.viewMode === 'page') {
      // Last page on the reader's path (later pages are off it).
      const pages = this.chapterPages(chapter).filter((page) => !this.isPageOffPath(page));
      return !!this.currentPage && pages[pages.length - 1]?.id === this.currentPage.id;
    }
    return isChapterEndPanel(chapter, panelId, this.orderFormat);
  }

  /** Dwell time of one panel: authored `durationMs`, or the reader's seconds per panel. */
  private panelDwellMs(panel: Panel | undefined): number {
    const fallback = this.secondsPerPanel * 1000;
    if (this.autoplayTiming === 'manual') {
      return fallback;
    }
    const authored = panel?.durationMs;
    return typeof authored === 'number' && authored > 0 ? authored : fallback;
  }

  /** The current page's panel ids in reading order (placement order without one). */
  private pageReadingOrderIds(): string[] {
    if (!this.currentPage) {
      return [];
    }
    const ids = this.currentPage.readingOrder?.length
      ? this.currentPage.readingOrder
      : (this.currentPage.layout?.placements ?? []).map((placement) => placement.panelId);
    // Placeholders (panels off the reader's path) take no reading time.
    return ids.filter((id) => !this.hiddenPanelIds.has(id));
  }

  /**
   * Start the page-view video sequence. Image panels between the videos hold
   * it for their dwell time (authored `durationMs`, else the reader's seconds
   * per panel), so the art gets read before the next video starts.
   */
  private startPageSequence(): void {
    const timeline = this.pageReadingOrderIds().map((panelId) => ({
      panelId,
      holdMs: this.panelDwellMs(this.resolvedPanels[panelId] ?? this.currentChapter?.panels[panelId]),
    }));
    this.videoSequencer.start(timeline);
  }

  /** Dwell time of what is on screen: the current panel, or every panel of the current page. */
  private currentDwellMs(): number {
    if (this.viewMode === 'page' && this.currentPage && this.currentChapter) {
      const ids = this.pageReadingOrderIds();
      const total = ids.reduce(
        (sum, id) => sum + this.panelDwellMs(this.resolvedPanels[id] ?? this.currentChapter?.panels[id]),
        0
      );
      return total > 0 ? total : this.secondsPerPanel * 1000;
    }
    return this.panelDwellMs(this.effectivePanel ?? this.currentPanel);
  }

  /**
   * Stop autoplay
   */
  private stopAutoplay(): void {
    if (this.autoplayTimer) {
      clearTimeout(this.autoplayTimer);
      this.autoplayTimer = undefined;
    }
    this.autoplayHeldByWidget = false;
    this.autoplayHeldByDescription = null;
    this.pendingVideoPasses.clear();
    this.clearVideoWatchdog();
    this.stopAutoplayProgress();
    this.autoplayProgress = 0;
  }

  /**
   * Arm the stall-fallback watchdog for the current panel-view video panel.
   * Bound = the panel's effective duration (`durationMs`, falling back to
   * `secondsPerPanel`) plus a grace margin — reusing
   * `VideoSequencerService`'s configurable stall-skip timeout (§7) rather
   * than a hardcoded number, so the page-view and panel-view fallbacks share
   * one knob. If it fires before every pending video reports its pass, the
   * stalled panel is force-advanced exactly like the sequencer's stall-skip.
   */
  private armVideoWatchdog(): void {
    this.clearVideoWatchdog();
    if (typeof setTimeout === 'undefined') {
      return;
    }
    this.videoWatchdogPanel = this.currentPanel;
    const graceMs = this.videoSequencer.getStallTimeout();
    const boundMs = Math.max(0, this.autoplayDuration) + graceMs;
    this.videoWatchdogTimer = setTimeout(() => this.onVideoWatchdogTimeout(), boundMs);
  }

  /** Cancel the video watchdog, if armed, without touching anything else. */
  private clearVideoWatchdog(): void {
    if (this.videoWatchdogTimer) {
      clearTimeout(this.videoWatchdogTimer);
      this.videoWatchdogTimer = undefined;
    }
    this.videoWatchdogPanel = undefined;
  }

  /**
   * The watchdog bound elapsed before every pending video reported a pass.
   * No-ops if autoplay stopped, the view mode changed, the panel navigated
   * away in the meantime (stale timer — belt-and-braces against a double
   * advance), or the media event already won the race. Otherwise: emit the
   * same `VIDEO_ENDED` / `stall-skip` tracking signal the page-view
   * sequencer's stall-skip uses (`VideoLayerComponent.emitStallSkip`) for
   * each still-pending video, then advance.
   */
  private onVideoWatchdogTimeout(): void {
    this.videoWatchdogTimer = undefined;
    if (
      !this.autoplayEnabled ||
      this.viewMode !== 'panel' ||
      this.currentPanel !== this.videoWatchdogPanel ||
      this.pendingVideoPasses.size === 0
    ) {
      return;
    }
    const panelId = this.getCurrentPanelId();
    for (const videoId of this.pendingVideoPasses) {
      this.trackVideoStallSkip(panelId, videoId);
    }
    this.pendingVideoPasses.clear();
    this.videoWatchdogPanel = undefined;
    void this.navigateNext().then(() => {
      if (this.autoplayEnabled) {
        this.startAutoplay();
      }
    });
  }

  /**
   * Emit a `VIDEO_ENDED` tracking event with a `stall-skip` reason for a
   * video the panel-view watchdog force-advanced past — the panel-view
   * counterpart of `VideoLayerComponent.emitStallSkip()` (page view).
   */
  private trackVideoStallSkip(panelId: string | undefined, videoId: string): void {
    const layer = (this.effectivePanel ?? this.currentPanel)?.layers?.find((l) => l.id === videoId);
    const assetId = typeof layer?.assetId === 'string' ? layer.assetId : undefined;
    const payload: VideoTrackingPayload = {
      panelId,
      assetId,
      trigger: 'view',
      reason: 'stall-skip',
    };
    this.trackingService.track(
      PlayerEvent.VIDEO_ENDED,
      payload as unknown as Record<string, unknown>
    );
  }

  /**
   * Runtime ids (see `videoInstanceId`) of the given panel's video layers whose
   * *effective* start mode is `on-view` (i.e. the ones that will actually
   * autoplay and produce media events). Mirrors
   * `VideoLayerComponent.effectiveStartMode()`: reduced motion degrades
   * `on-view` to `on-click`. `panelId` is the key the layer renderer gets for
   * this panel, so the ids match the video components' `passComplete` ids.
   */
  private onViewVideoLayerIds(panel: Panel | undefined, panelId?: string | null): string[] {
    if (!panel?.layers) {
      return [];
    }
    const ui = this.manifestService.getManifest()?.settings?.ui;
    const reduced = this.motionReduced;
    const ids: string[] = [];
    for (const layer of panel.layers) {
      if (layer.kind !== 'video') {
        continue;
      }
      const startMode = resolveStartMode(layer as Partial<VideoLayer>, ui);
      if (startMode === 'on-view' && !reduced) {
        ids.push(videoInstanceId(panelId, layer.id));
      }
    }
    return ids;
  }

  /** Whether the current page contains any panel with on-view video layers. */
  private pageHasOnViewVideos(): boolean {
    if (!this.currentPage || !this.currentChapter) {
      return false;
    }
    for (const placement of this.currentPage.layout?.placements ?? []) {
      const panel = this.currentChapter.panels[placement.panelId];
      if (this.onViewVideoLayerIds(panel).length > 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Start autoplay progress tracking
   */
  private startAutoplayProgress(): void {
    this.stopAutoplayProgress();

    this.autoplayProgressInterval = setInterval(() => {
      const elapsed = Date.now() - this.autoplayStartTime;
      const progress = Math.min(100, (elapsed / this.autoplayDuration) * 100);
      this.autoplayProgress = progress;
      this.cdr.markForCheck();
    }, 50); // Update every 50ms for smooth animation
  }

  /**
   * Stop autoplay progress tracking
   */
  private stopAutoplayProgress(): void {
    if (this.autoplayProgressInterval) {
      clearInterval(this.autoplayProgressInterval);
      this.autoplayProgressInterval = undefined;
    }
  }

  /**
   * The page (of the active format's page sequence) that shows a panel —
   * by default the current one. A panel the sequence leaves out lands on the
   * page closest before it in reading order.
   */
  private findPageContainingPanel(
    panelId: string | undefined = this.getCurrentPanelId(),
    chapter: Chapter | undefined = this.currentChapter
  ): Page | undefined {
    if (!chapter || !panelId) return undefined;

    const pages = this.chapterPages(chapter);
    const direct = pages.find((page) => page.layout?.placements?.some((p) => p.panelId === panelId));
    if (direct || pages.length === 0) {
      return direct;
    }

    const order = chapterReadingOrder(chapter, this.activePageFormat);
    // On no page of a chapter without edges: where the panel before it is.
    const placed = order.includes(panelId) ? panelId : previousInReadingOrder(chapter, panelId, this.activePageFormat);
    const target = placed ? order.indexOf(placed) : -1;
    let best: Page | undefined;
    let bestIndex = -1;
    for (const page of pages) {
      const first = Math.min(
        ...(page.layout?.placements ?? []).map((p) => order.indexOf(p.panelId)).filter((i) => i >= 0)
      );
      if (Number.isFinite(first) && first <= target && first > bestIndex) {
        best = page;
        bestIndex = first;
      }
    }
    return best ?? pages[0];
  }

  /**
   * Background color of the page the reader is on — the open page in page
   * view, the page holding the current panel in panel view — so the frame
   * switches color exactly when the first panel of the next page appears.
   */
  get pageBackground(): string {
    const settings = this.manifestService.getManifest()?.settings;
    const panelId = this.getCurrentPanelId();
    const key = [this.viewMode, this.currentPage, this.currentChapter, panelId, this.activePageFormat, settings];
    const cached = this.pageBackgroundCache;
    if (cached && cached.key.length === key.length && cached.key.every((value, i) => value === key[i])) {
      return cached.color;
    }
    const page = this.viewMode === 'page' ? this.currentPage : this.findPageContainingPanel(panelId);
    const color = resolvePageBackground(page, settings);
    this.pageBackgroundCache = { key, color };
    return color;
  }

  /**
   * Open the initial view: page view (default; `initialViewMode` overrides)
   * on `page` — or, when that page is not in the screen's page format, the
   * page showing the current panel. Canvas chapters and hosts that force a
   * view mode keep theirs. Behind the cover the page sequence waits until
   * the cover is left.
   */
  /** Which view the work opens in (format 1.20, concept §10.3). */
  private openingView(fallback: 'page' | 'panel', page?: Page): OpeningViewResult {
    const stageSteps = this.stageContext.settings?.steps;
    return scrollOpeningView({
      offered: this.scrollViewAvailable,
      fallback,
      named: this.initialViewMode ?? (this.viewModeOverride === 'scroll' ? 'scroll' : null),
      pageLink: !!page,
      excluded:
        !!stageSteps || this.stageActive || isPrintRender() ||
        this.viewModeOverride === 'panel' || this.viewModeOverride === 'canvas',
      remembered: this.rememberedReadingView(),
      startView: this.scrollOffer?.preset?.startView,
    });
  }

  private enterInitialView(fallback: 'page' | 'panel', page?: Page): void {
    // On stage the step mode decides: panel steps start in panel view.
    const stageSteps = this.stageContext.settings?.steps;
    const opening = this.openingView(fallback, page);
    // The sheet asks on phones and tablets only, not where a host switches scroll view on for a desktop (§10.1).
    this.viewPromptDue = opening.ask && this.viewPrompt && this.scrollDevice !== 'none' && viewPromptAllowed();
    const offset = this.resumeScrollOffset;
    this.resumeScrollOffset = undefined;
    // Without its chunk (offline, a failed fetch) the work opens as it would without scroll view.
    if (opening.view === 'scroll' && scrollKit()) {
      this.enterScrollView({ offset });
      return;
    }
    const named = this.initialViewMode === 'scroll' ? undefined : this.initialViewMode;
    const wanted = stageSteps ? (stageSteps === 'panels' ? 'panel' : 'page') : (named ?? fallback);
    if (wanted !== 'page' || this.viewModeOverride !== 'auto' || this.viewMode !== 'panel') {
      return;
    }
    const pages = this.chapterPages(this.currentChapter);
    const target = page && pages.includes(page) ? page : this.findPageContainingPanel();
    if (!target) {
      return;
    }
    this.currentPage = target;
    this.viewMode = 'page';
    if (!this.coverVisible) {
      this.startPageSequence();
      this.promptAgeGateForPage();
    }
  }

  /**
   * A page by its manifest id, in any chapter and format. CMS exports since
   * 2026-11 carry the chapter in the id (`ch2-pg-B1`, unique in the work);
   * older exports count per chapter (`pg-B1` in every chapter), so the
   * chapter named by the link, the start chapter and the chapter scope are
   * searched first. A link of the other generation still opens: `pg-B1`
   * matches `ch…-pg-B1` by its format part, `ch2-pg-B1` matches chapter 2's
   * `pg-B1`.
   */
  private findPageById(pageId: string): { chapter: Chapter; page: Page } | undefined {
    const chapters = this.manifestService.getManifest()?.chapters ?? [];
    const qualified = /^ch(\d+)-(pg-.+)$/.exec(pageId);
    const linkedIndex = qualified ? Number(qualified[1]) - 1 : -1;
    const rank = (chapter: Chapter, index: number): number =>
      index === linkedIndex ? 0 : chapter.id === this.initialChapterId ? 1 : chapter.id === this.scopedChapterId ? 2 : 3;
    const ranked = chapters
      .map((chapter, index) => ({ chapter, rank: rank(chapter, index) }))
      .sort((a, b) => a.rank - b.rank)
      .map((entry) => entry.chapter);
    const find = (matches: (id: string) => boolean): { chapter: Chapter; page: Page } | undefined => {
      for (const chapter of ranked) {
        const page = chapter.pages?.find((candidate) => matches(candidate.id));
        if (page) {
          return { chapter, page };
        }
      }
      return undefined;
    };
    const exact = find((id) => id === pageId);
    if (exact) {
      return exact;
    }
    const bare = qualified ? qualified[2] : pageId;
    if (!bare.startsWith('pg-')) {
      return undefined;
    }
    return find((id) => id === bare || id.endsWith(`-${bare}`));
  }

  /** The chapter that holds a panel. */
  private findChapterOfPanel(panelId: string): Chapter | undefined {
    return (this.manifestService.getManifest()?.chapters ?? []).find((chapter) => !!chapter.panels?.[panelId]);
  }

  /** First panel of a page in reading order (placement order without one). */
  private firstPanelOf(page: Page): string | undefined {
    return page.readingOrder?.[0] ?? page.layout?.placements?.[0]?.panelId;
  }

  /** The chapter's pages in the active page format (legacy pages without a format included). */
  chapterPages(chapter: Chapter | undefined): Page[] {
    return pagesForFormat(chapter?.pages, this.activePageFormat);
  }

  /**
   * Pick the page sequence for the current screen (or the host's
   * `pageFormat`). In page view a change of format re-opens the page that
   * shows the current panel in the new sequence.
   */
  private updatePageFormat(): void {
    const chapters = this.manifestService.getManifest()?.chapters ?? [];
    const formats = pageFormatsOf(chapters.flatMap((chapter) => chapter.pages ?? []));
    // The player's own box when it has one (an inline host has none), else the window.
    const element = this.host.nativeElement as HTMLElement;
    const win = typeof window !== 'undefined' ? window : undefined;
    const sized = element.clientWidth > 0 && element.clientHeight > 0;
    const width = sized ? element.clientWidth : win?.innerWidth || 0;
    const height = sized ? element.clientHeight : win?.innerHeight || 0;
    const next = pickPageFormat(
      formats,
      width,
      height,
      win?.devicePixelRatio || 1,
      this.pageFormat && this.pageFormat !== 'auto' ? this.pageFormat : null
    );
    if (next === this.activePageFormat) {
      return;
    }
    this.activePageFormat = next;
    // Canvas view is switched on per format: the new one may enter or leave it.
    const viewBefore = this.viewMode;
    this.updateCanvasAvailability();
    if (this.viewMode === 'canvas' && viewBefore !== 'canvas') {
      this.jumpCameraToCurrentPanel();
    }
    // The format decides the panel line timeline audio is placed on.
    this.syncPanelAudio();
    if (this.viewMode === 'page') {
      const page = this.findPageContainingPanel();
      if (page && page !== this.currentPage) {
        this.currentPage = page;
        this.onPageChanged();
      }
    }
    this.updatePreloadTargets();
    this.cdr.markForCheck();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updatePageFormat();
    this.updateScrollAvailability();
  }

  /**
   * After a jump to a panel (TOC, thumbnails, chapter change, next/previous):
   * the cover gives way, page view opens the page showing the panel, and the
   * look-ahead follows.
   */
  private afterJump(storeChanged = false): void {
    if (this.viewMode === 'scroll') {
      this.followInStrip(storeChanged);
    }
    if (this.coverVisible) {
      this.coverVisible = false;
      this.syncPanelAudio();
    }
    if (this.viewMode === 'page') {
      const page = this.findPageContainingPanel();
      if (page && page !== this.currentPage) {
        this.currentPage = page;
        this.onPageChanged();
      }
    }
    this.updatePreloadTargets();
  }

  /** The chapter lies inside the `chapterScope` (always true without a scope). */
  private inScope(chapterId: string | undefined): boolean {
    return !this.scopedChapterId || chapterId === this.scopedChapterId;
  }

  /** Cover entry of the ToC / thumbnail strip: none in a chapter embed without cover. */
  get coverEntryThumbUrl(): string {
    return this.scopedChapterId && !this.showCover ? '' : this.coverThumbUrl;
  }

  /** The current chapter's end was reached on this visit (`chapterComplete` fired). */
  get chapterCompleted(): boolean {
    return !!this.currentChapter && this.completedChapterId === this.currentChapter.id;
  }

  /** Autoplay is on and its timers run (not suspended off screen). */
  get autoplayRunning(): boolean {
    return this.autoplayEnabled && !this.autoplaySuspended;
  }

  /**
   * Report `chapterComplete` once per chapter visit: on an end panel of the
   * chapter (panel / canvas view) or its last page on the reader's path
   * (page view). Entering another chapter re-arms it.
   */
  private checkChapterComplete(): void {
    const chapter = this.currentChapter;
    if (!chapter) {
      return;
    }
    if (this.visitChapterId !== chapter.id) {
      this.visitChapterId = chapter.id;
      this.completedChapterId = undefined;
    }
    if (this.completedChapterId === chapter.id || this.coverVisible) {
      return;
    }
    let endPanelId: string | undefined;
    if (this.viewMode === 'page') {
      if (!this.currentPage) {
        return;
      }
      const pages = this.chapterPages(chapter).filter((page) => !this.isPageOffPath(page));
      if (pages[pages.length - 1]?.id !== this.currentPage.id) {
        return;
      }
      const ids = this.pageReadingOrderIds();
      endPanelId = ids[ids.length - 1] ?? this.getCurrentPanelId();
    } else {
      const panelId = this.getCurrentPanelId();
      if (!panelId || !isChapterEndPanel(chapter, panelId, this.orderFormat)) {
        return;
      }
      endPanelId = panelId;
    }
    if (!endPanelId) {
      return;
    }
    this.completedChapterId = chapter.id;
    const chapters = this.manifestService.getManifest()?.chapters ?? [];
    this.chapterComplete.emit({
      chapterId: chapter.id,
      panelId: endPanelId,
      isLastChapter: chapters[chapters.length - 1]?.id === chapter.id,
    });
  }

  /**
   * Watch whether the player is on screen (at least half of it, or half the
   * viewport for a player taller than that) and whether its tab is visible;
   * autoplay is suspended while it is not (`pauseAutoplayWhenHidden`).
   */
  private observeVisibility(): void {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onDocumentVisibilityChange);
    }
    const element = this.host.nativeElement as HTMLElement | undefined;
    if (typeof IntersectionObserver === 'undefined' || !element) {
      return;
    }
    this.visibilityObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) {
          return;
        }
        const box = entry.boundingClientRect;
        if (box.width === 0 || box.height === 0) {
          // Not laid out (yet): no basis to call it hidden.
          this.hostIntersecting = true;
        } else {
          const viewportHeight =
            entry.rootBounds?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 0);
          this.hostIntersecting =
            entry.isIntersecting &&
            (entry.intersectionRatio >= 0.5 ||
              (viewportHeight > 0 && entry.intersectionRect.height >= viewportHeight * 0.5));
        }
        this.updateOnScreen();
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    this.visibilityObserver.observe(element);
  }

  /** Recompute on-screen state; suspend or resume autoplay on a change. */
  private updateOnScreen(): void {
    const tabVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const onScreen = this.hostIntersecting && tabVisible;
    if (onScreen === this.onScreen) {
      return;
    }
    this.onScreen = onScreen;
    if (!this.pauseAutoplayWhenHidden || !this.autoplayEnabled) {
      return;
    }
    if (onScreen) {
      this.resumeAutoplay();
    } else {
      this.startAutoplay(); // suspends: clears the timers, keeps autoplay on
    }
    this.cdr.markForCheck();
  }

  /** Resume suspended autoplay: a held page turn first, else re-arm the dwell. */
  private resumeAutoplay(): void {
    if (!this.autoplaySuspended || !this.autoplayEnabled) {
      this.autoplaySuspended = false;
      return;
    }
    this.autoplaySuspended = false;
    if (this.pendingQueueAdvance) {
      this.pendingQueueAdvance = false;
      void this.navigateToNextPage().then(() => this.cdr.markForCheck());
      return;
    }
    this.startAutoplay();
  }

  /** The chapter before (-1) or after (+1) the current one. */
  private adjacentChapter(direction: 1 | -1): Chapter | undefined {
    if (this.scopedChapterId) {
      // A chapter embed has no neighbours: reading stops at its ends.
      return undefined;
    }
    const chapters = this.manifestService.getManifest()?.chapters ?? [];
    const index = chapters.findIndex((chapter) => chapter.id === this.currentChapter?.id);
    return index < 0 ? undefined : chapters[index + direction];
  }

  private isFirstChapter(chapter: Chapter): boolean {
    if (this.scopedChapterId) {
      return chapter.id === this.scopedChapterId;
    }
    return this.manifestService.getManifest()?.chapters?.[0]?.id === chapter.id;
  }

  /** The panel a page starts with: first in its reading order, else its first placement. */
  private firstPanelIdOf(page: Page): string | undefined {
    return page.readingOrder?.[0] ?? page.layout?.placements?.[0]?.panelId;
  }

  /** Show a page of the current chapter, its first panel becoming the current one. */
  private showPage(page: Page): void {
    this.currentPage = page;
    const firstPanelId = this.firstPanelIdOf(page);
    if (firstPanelId && this.currentChapter?.panels[firstPanelId]) {
      this.currentPanel = this.currentChapter.panels[firstPanelId];
      this.refreshResolvedPanels();
    }
    this.onPageChanged();
    this.updatePreloadTargets();
    this.cdr.markForCheck();
  }

  /**
   * Page view across a chapter boundary: the first (+1) or last (-1) page of
   * the adjacent chapter. The move goes through the panel gates like any
   * other; a blocked move stays put.
   */
  private async turnToAdjacentChapter(direction: 1 | -1): Promise<boolean> {
    const chapter = this.adjacentChapter(direction);
    const pages = this.chapterPages(chapter);
    if (!chapter || pages.length === 0) {
      return false;
    }
    const onPath = pages.filter((candidate) => !this.isPageOffPath(candidate));
    const page = direction > 0 ? onPath[0] : onPath[onPath.length - 1];
    if (!page) {
      return false;
    }
    const panelId = this.firstPanelIdOf(page);
    if (!panelId) {
      return false;
    }
    await this.navigateToPanel(chapter.id, panelId);
    if (this.currentChapter?.id !== chapter.id) {
      return false;
    }
    this.chapterChange.emit(chapter);
    // Pages are compared as objects, never by id: page ids repeat across
    // chapters (the CMS counts pg-B1, pg-B2, … per chapter), and an id check
    // kept the page left behind while the panels were already the new
    // chapter's — an empty page.
    if (this.currentPage !== page) {
      this.currentPage = page;
      this.onPageChanged();
    }
    return true;
  }

  /**
   * Navigate to next page (in page view mode); past the chapter's last page
   * to the next chapter. From the cover, the story starts.
   */
  async navigateToNextPage(): Promise<void> {
    if (this.coverVisible) {
      this.hideCover();
      return;
    }
    if (!this.currentChapter || !this.currentPage || this.closingOpen) return;

    const decision = this.pendingDecisionOnPage();
    if (decision) {
      this.onShowBranches(decision);
      return;
    }

    const pages = this.chapterPages(this.currentChapter);
    const currentIndex = pages.findIndex(p => p.id === this.currentPage!.id);

    const next = currentIndex >= 0 ? pages.slice(currentIndex + 1).find((page) => !this.isPageOffPath(page)) : undefined;
    if (next) {
      this.showPage(next);
      return;
    }
    if (!(await this.turnToAdjacentChapter(1)) && this.atEndOfWork()) {
      // After the work's last page comes its closing page (format 1.24).
      this.openClosingPage();
    }
  }

  /** Make the cover visible (thumbnail strip, TOC, back from the first panel/page). */
  showCoverPage(): void {
    if (!this.coverUrl || (this.scopedChapterId && !this.showCover) || this.stageActive) {
      return;
    }
    if (this.viewMode === 'scroll') {
      // The strip opens again with the cover item at the start of the work.
      const first = this.scopedChapterId
        ? this.manifestService.getChapter(this.scopedChapterId)
        : this.manifestService.getManifest()?.chapters?.[0];
      const panelId = chapterEntry(first, this.activePageFormat);
      if (first && panelId) this.startStrip(first.id, panelId, { cover: true });
      return;
    }
    this.coverVisible = true;
    this.videoSequencer.reset();
    this.syncPanelAudio();
    this.warmBehindCover();
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
    this.cdr.markForCheck();
  }

  /** Leave the cover: the story starts at the current (first) panel or page. */
  hideCover(): void {
    if (!this.coverVisible) {
      return;
    }
    this.coverVisible = false;
    this.syncPanelAudio();
    if (this.viewMode === 'page') {
      this.startPageSequence();
      this.promptAgeGateForPage();
    }
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
    this.cdr.markForCheck();
  }

  /**
   * While the cover is up the viewport is not mounted, so its look-ahead
   * cannot warm what comes first. Warm it here: the first panel (page view:
   * the current page's panels) at the rendition a freshly mounted panel
   * starts with (the catalog's primary variant, before layout knows its
   * width) — the story then appears without a load gap.
   */
  private warmBehindCover(): void {
    if (!this.coverVisible || !this.currentChapter) {
      return;
    }
    const ids =
      this.viewMode === 'page' && this.currentPage
        ? (this.currentPage.layout?.placements ?? []).map((placement) => placement.panelId)
        : [this.getCurrentPanelId()].filter((id): id is string => !!id);
    for (const panelId of ids) {
      const panel = this.resolvedPanels[panelId] ?? this.currentChapter.panels[panelId];
      for (const layer of panel?.layers ?? []) {
        if (layer.kind !== 'image' || typeof layer.assetId !== 'string') {
          continue;
        }
        const src = this.manifestService.getAsset(layer.assetId, this.locale)?.variants?.[0]?.src;
        if (src) {
          this.preloadService.add({ id: src, type: 'image', url: this.assetUrl.resolve(src, 'image'), priority: 'high', panelId });
        }
      }
    }
    this.warmSfxSounds(0);
  }

  /** Resolve the cover image from `meta.cover` / `extras.cover` through the asset catalog. */
  private resolveCover(manifest: PanelWaveManifest | null): void {
    const lookup = (assetId: string): CatalogLike | null =>
      this.manifestService.getAsset(assetId, this.locale) as CatalogLike | null;
    const win = typeof window !== 'undefined' ? window : undefined;
    const screenWidth = (win?.innerWidth || 1280) * (win?.devicePixelRatio || 1);
    this.coverUrl = this.assetUrl.resolve(coverImageSrc(manifest, lookup, screenWidth), 'image');
    this.coverThumbUrl = this.assetUrl.resolve(coverImageSrc(manifest, lookup, THUMBNAIL_WIDTH), 'image');
    // The browser picks the variant (and can match the reader page's preload).
    const variants = coverImageVariants(manifest, lookup);
    this.coverSrcset = variants.length > 1
      ? variants.map((v) => `${this.assetUrl.resolve(v.src, 'image')} ${v.w}w`).join(', ')
      : '';
    this.coverSizes = this.coverSrcset ? coverImageSizes(variants) : '';
  }

  /** The work's title in the current locale (cover alt text). */
  get workTitle(): string {
    return this.localizedText(this.loadedManifest?.meta?.title);
  }

  /**
   * Reading-order look-ahead for the viewport's preloader: the next panels
   * (panel view) or the next pages' panels (page view), crossing into the
   * next chapter, so autoplay and paging never wait for artwork.
   */
  private updatePreloadTargets(): void {
    const chapter = this.currentChapter;
    // Scroll view preloads by distance itself.
    if (!chapter || this.viewMode === 'canvas' || this.viewMode === 'scroll') {
      this.preloadTargets = [];
      return;
    }
    const ahead = Math.max(1, this.manifestService.getManifest()?.settings?.preload?.panelsAhead ?? 3);
    const targets: ViewportPreloadTarget[] = [];
    const panelOf = (ch: Chapter, id: string): Panel | undefined =>
      ch === this.currentChapter ? this.resolvedPanels[id] ?? ch.panels[id] : ch.panels[id];

    if (this.viewMode === 'page') {
      const pages: { chapter: Chapter; page: Page }[] = [];
      const own = this.chapterPages(chapter);
      const index = this.currentPage ? own.findIndex((page) => page.id === this.currentPage!.id) : -1;
      own.slice(index + 1, index + 3).forEach((page) => pages.push({ chapter, page }));
      const next = this.adjacentChapter(1);
      if (pages.length < 2 && next) {
        this.chapterPages(next).slice(0, 2 - pages.length).forEach((page) => pages.push({ chapter: next, page }));
      }
      for (const { chapter: ch, page } of pages) {
        for (const placement of page.layout?.placements ?? []) {
          const panel = panelOf(ch, placement.panelId);
          if (panel) targets.push({ panelId: placement.panelId, panel, widthFraction: placement.w });
        }
      }
    } else {
      const order = chapterReadingOrder(chapter, this.orderFormat);
      const currentId = this.getCurrentPanelId();
      const index = currentId ? order.indexOf(currentId) : -1;
      order.slice(index + 1, index + 1 + ahead).forEach((id) => {
        const panel = panelOf(chapter, id);
        if (panel) targets.push({ panelId: id, panel });
      });
      const next = this.adjacentChapter(1);
      if (targets.length < ahead && next) {
        chapterReadingOrder(next, this.orderFormat).slice(0, ahead - targets.length).forEach((id) => {
          const panel = next.panels[id];
          if (panel) targets.push({ panelId: id, panel });
        });
      }
    }
    this.preloadTargets = targets;
    this.warmSfxSounds(1);
  }

  /**
   * Look-ahead for the sounds of sound effects (format 1.18): fetch those of
   * the next two panels in reading order — `from` 0 includes the current one
   * (behind the cover its sounds have not started) — so a sound begins with
   * its lettering. Nothing for a work without sound effects, with
   * `settings.preload.strategy: "none"`, or for a panel the paywall locks.
   */
  private warmSfxSounds(from: 0 | 1): void {
    const chapter = this.currentChapter;
    const currentId = this.getCurrentPanelId();
    if (!chapter || !currentId || !this.manifestService.usesSfx() || this.manifestPreloadSettings?.strategy === 'none') {
      return;
    }
    const order = chapterReadingOrder(chapter, this.orderFormat);
    const index = order.indexOf(currentId);
    if (index < 0) {
      return;
    }
    const panels = order
      .slice(index + from, index + from + 2)
      .filter((id) => !this.paywallService.isPanelLocked(id))
      .map((id) => this.resolvedPanels[id] ?? chapter.panels[id]);
    this.panelAudio.warmPanels(panels, this.variableContext);
  }

  /**
   * Restart the page-view video sequence (and autoplay arming) after the
   * current page changed.
   */
  private onPageChanged(): void {
    if (this.viewMode === 'page') {
      this.startPageSequence();
      this.promptAgeGateForPage();
      if (!this.loading) {
        this.checkChapterComplete();
      }
    }
    if (this.autoplayEnabled) {
      this.startAutoplay();
    }
  }

  /**
   * Page view shows a whole page at once, so the per-panel navigation gate
   * never runs: panels the paywall locks render as placeholders. When some of
   * them only wait for the reader's age, ask once for the page (the highest
   * minimum age among them); confirming unlocks them in place.
   */
  private promptAgeGateForPage(): void {
    if (!this.currentPage) {
      return;
    }
    this.promptAgeGate((this.currentPage.layout?.placements ?? []).map((placement) => placement.panelId));
  }

  /**
   * Page view: the reader activated a locked panel's placeholder. Raise the
   * gate that unlocks it in place, without moving: the age gate when only
   * the age is missing, otherwise the paywall for that panel (the same gate
   * a panel move would raise). A panel that is not locked raises nothing.
   */
  onLockedPanelActivate(panelId: string): void {
    if (this.ageGateVisible || this.paywallVisible) {
      return;
    }
    const decision = this.paywallService.evaluate(panelId);
    if (!decision.locked) {
      return;
    }
    if (decision.reason === 'age_verification_required' && !this.entitlementAdapter) {
      this.promptAgeGate([panelId]);
      return;
    }
    const gate = this.paywallService.gateFor(panelId, this.locale);
    if (gate) {
      this.openPaywall(gate);
      this.cdr.markForCheck();
    }
  }

  /**
   * Ask once for the age the given panels wait for (the highest minimum
   * age among those locked only by their age), with no pending move:
   * confirming unlocks them in place.
   */
  private promptAgeGate(panelIds: string[]): void {
    if (this.entitlementAdapter || this.ageGateVisible) {
      return;
    }
    const ages = panelIds
      .filter(
        (panelId) =>
          this.paywallService.isPanelLocked(panelId) &&
          this.paywallService.evaluate(panelId).reason === 'age_verification_required'
      )
      .map((panelId) => this.paywallService.ruleFor(panelId)?.minimumAge ?? 18);
    if (ages.length === 0) {
      return;
    }
    this.ageGateMinimumAge = Math.max(...ages);
    this.pendingAgeGatedNavigation = null;
    this.ageGateVisible = true;
    this.cdr.markForCheck();
  }

  /**
   * Navigate to previous page (in page view mode); before the chapter's
   * first page to the previous chapter's last page, before the work's first
   * page to the cover.
   */
  async navigateToPreviousPage(): Promise<void> {
    if (this.coverVisible || !this.currentChapter || !this.currentPage) return;
    // Back from the closing page is the last page.
    if (this.closingOpen) {
      this.closeClosingPage();
      return;
    }

    const pages = this.chapterPages(this.currentChapter);
    const currentIndex = pages.findIndex(p => p.id === this.currentPage!.id);

    const previous = currentIndex > 0
      ? pages.slice(0, currentIndex).reverse().find((page) => !this.isPageOffPath(page))
      : undefined;
    if (previous) {
      this.showPage(previous);
      return;
    }
    if (this.isFirstChapter(this.currentChapter)) {
      this.showCoverPage();
      return;
    }
    await this.turnToAdjacentChapter(-1);
  }

  // ============================================================================
  // Character helpers
  // ============================================================================

  /**
   * Languages the work can be read in (the toolbar shows the language switch
   * when there are several): `meta.locales` plus the languages the content
   * is translated into. Computed once per manifest.
   */
  get availableLocales(): LocaleCode[] {
    const manifest = this.manifestService.getManifest() ?? null;
    if (this.localeCache?.manifest !== manifest) {
      this.localeCache = { manifest, locales: workLocales(manifest) };
    }
    return this.localeCache.locales;
  }

  private localeCache?: { manifest: PanelWaveManifest | null; locales: LocaleCode[] };

  /**
   * Get characters from manifest mapped to roster format
   */
  get characters(): RosterCharacter[] {
    const manifest = this.manifestService.getManifest();
    if (!manifest?.meta?.characters) {
      return [];
    }
    return this.mapCharacters(manifest.meta.characters);
  }

  /**
   * Map manifest characters to roster character format
   */
  private mapCharacters(characters: ManifestCharacter[]): RosterCharacter[] {
    return characters.map(char => ({
      id: char.id,
      name: char.name,
      avatar: char.images?.['portrait'],
      bio: char.description,
      voiceSample: undefined, // Could be added later if needed
      role: undefined, // Could be extracted from description or added to schema
    }));
  }

  // ── Paywall ───────────────────────────────────────────────────────────────

  /**
   * Load the manifest's paywall rules and the reader's entitlement snapshot.
   *
   * Precedence: an explicit `entitlementSnapshot` wins over
   * `entitlementEndpoint`, so a host that already knows what the reader owns
   * never pays for a round-trip.
   */
  private async configurePaywall(): Promise<void> {
    try {
      await this.loadEntitlementSnapshot();
    } finally {
      // A verification the reader already passed on this device tops up
      // whatever snapshot the host provided.
      this.restoreAgeVerification();
    }
  }

  private async loadEntitlementSnapshot(): Promise<void> {
    const manifest = this.manifestService.getManifest();
    this.paywallService.setManifest(manifest);
    // A host adapter wins over the manifest rules: renderers then lock only
    // x-locked stubs, not panels the rules would gate.
    this.paywallService.setEnforced(!this.entitlementAdapter);

    if (this.entitlementSnapshot) {
      this.paywallService.setSnapshot(this.entitlementSnapshot);
      return;
    }

    if (this.entitlementEndpoint && manifest) {
      this.httpEntitlement = new HttpEntitlementAdapter({
        endpoint: this.entitlementEndpoint,
        readerToken: this.readerToken,
      });
      this.httpEntitlement.setManifest(manifest);
      try {
        // resolveEntitlement() populates the cached snapshot as a side effect;
        // the work-level call is the cheapest way to prime it.
        await this.httpEntitlement.resolveEntitlement({ workId: manifest.meta?.id ?? '' });
        this.paywallService.setSnapshot(this.httpEntitlement.getSnapshot());
      } catch {
        // Leave the anonymous snapshot in place: on a backend failure the
        // reader sees the free preview and the gate, never the paid content.
      }
    }
  }

  /** Raise the paywall overlay for a gate. */
  private openPaywall(gate: PaywallGate): void {
    this.paywallGate = gate;
    this.paywallVisible = true;
    this.trackingService.track('paywall_view', this.paywallEventPayload(gate));
  }

  /**
   * Analytics payload shared by `paywall_view` and `paywall_action`: the
   * gated panel (the gate's panel, else where the reader stands), the rule
   * that raised the gate and why.
   */
  private paywallEventPayload(gate: PaywallGate): Record<string, unknown> {
    const panelId = gate.scope === 'panel' && gate.refId ? gate.refId : this.getCurrentPanelId();
    return {
      panelId,
      chapterId: gate.scope === 'chapter' && gate.refId ? gate.refId : this.currentChapter?.id,
      ruleId: gate.ruleId,
      scope: gate.scope,
      refId: gate.refId,
      lockReason: gate.lockReason,
      requireEntitlement: gate.requireEntitlement,
    };
  }

  /**
   * Track a reader's choice between branches — the branch chooser's edge or
   * a `goTo` hotspot — as a `decision` (schema tracking vocabulary; the flow
   * analytics aggregate `choiceId` per `panelId`).
   */
  private trackDecision(
    chapterId: string,
    fromPanelId: string,
    toPanelId: string,
    choice: { choiceId: string; choiceLabel: string; source: 'branch' | 'hotspot'; index?: number }
  ): void {
    this.trackingService.track('decision', {
      panelId: fromPanelId,
      chapterId,
      fromPanelId,
      toPanelId,
      ...choice,
    });
  }

  /** Dismiss the overlay without changing entitlement. */
  closePaywall(): void {
    this.paywallVisible = false;
    this.paywallGate = null;
  }

  /**
   * A reader acted on the overlay. Checkout belongs to the host — the player
   * never talks to a payment provider — so the action is emitted and the
   * overlay closes for anything other than a dismiss.
   */
  onPaywallAction(action: PaywallAction): void {
    const gate = this.paywallGate;
    const productId = action === 'purchase' || action === 'subscribe' ? this.paywallProductId : undefined;
    if (gate) {
      this.trackingService.track('paywallAction', { ...this.paywallEventPayload(gate), action, productId });
      this.paywallAction.emit({ action, gate, ...(productId ? { productId } : {}) });
    }
    this.paywallProductId = undefined;
    this.closePaywall();
  }

  /**
   * Re-check entitlements after the host reports a completed purchase, then
   * drop the overlay if the reader is now through the gate.
   */
  async refreshEntitlements(snapshot?: EntitlementSnapshot): Promise<void> {
    if (snapshot) {
      this.paywallService.setSnapshot(snapshot);
    } else if (this.httpEntitlement) {
      this.httpEntitlement.invalidate();
      const manifest = this.manifestService.getManifest();
      await this.httpEntitlement.resolveEntitlement({ workId: manifest?.meta?.id ?? '' });
      this.paywallService.setSnapshot(this.httpEntitlement.getSnapshot());
    }
    // What the host passed replaces the snapshot wholesale; an age check the
    // reader already passed on this device still counts.
    this.restoreAgeVerification();
    this.buildExtrasList(this.manifestService.getManifest() ?? null);

    const gatedPanelId = this.paywallGate?.refId ?? this.getCurrentPanelId();
    if (gatedPanelId && this.paywallService.canAccess(gatedPanelId)) {
      this.closePaywall();
    }
  }

  // ── Age gate ──────────────────────────────────────────────────────────────

  private static readonly AGE_VERIFIED_STORAGE_KEY = 'pw-age-verified';

  /** Raise the age gate for a panel and remember where the reader was going. */
  private openAgeGate(
    chapterId: string,
    panelId: string,
    transition?: Transition,
    cameraMove?: CameraMove,
    mutations?: Mutation[]
  ): void {
    this.ageGateMinimumAge = this.paywallService.ruleFor(panelId)?.minimumAge ?? 18;
    this.pendingAgeGatedNavigation = { chapterId, panelId, transition, cameraMove, mutations };
    this.ageGateVisible = true;
    this.cdr.markForCheck();
  }

  /** Dismissed without verifying: the reader stays where they were. */
  closeAgeGate(): void {
    this.ageGateVisible = false;
    this.pendingAgeGatedNavigation = null;
    this.cdr.markForCheck();
  }

  /**
   * The reader answered the gate. A pass is persisted on the device and
   * folded into the entitlement snapshot, then the interrupted navigation
   * resumes; a fail keeps the overlay (it shows its own message).
   */
  async onAgeGateVerify(result: AgeVerificationResult): Promise<void> {
    this.ageVerified.emit(result);
    if (!result.verified || result.age === undefined) {
      return;
    }

    this.persistAgeVerification(result.age);
    this.paywallService.setSnapshot({
      ...this.paywallService.getSnapshot(),
      ageVerified: true,
      age: result.age,
    });

    const pending = this.pendingAgeGatedNavigation;
    this.ageGateVisible = false;
    this.pendingAgeGatedNavigation = null;
    this.cdr.markForCheck();

    // Retry the move: navigateToPanel re-checks the gate, so a rule that
    // also needs a purchase / subscription now raises the paywall (with its
    // Buy / Subscribe options) instead of letting the reader through. A gate
    // raised over the panel the reader is already on (initial load) only
    // needs that re-check: the placeholder gives way on its own.
    if (pending && pending.chapterId === this.currentChapter?.id && pending.panelId === this.getCurrentPanelId()) {
      await this.raiseGateIfBlocked(pending.chapterId, pending.panelId);
      this.cdr.markForCheck();
    } else if (pending) {
      await this.navigateToPanel(
        pending.chapterId,
        pending.panelId,
        pending.transition,
        pending.cameraMove,
        pending.mutations
      );
    }
  }

  private persistAgeVerification(age: number): void {
    try {
      localStorage.setItem(
        PlayerShellComponent.AGE_VERIFIED_STORAGE_KEY,
        JSON.stringify({ age, verifiedAt: Date.now() })
      );
    } catch {
      // Storage unavailable (private mode, quota): the gate simply asks again next time.
    }
  }

  private restoreAgeVerification(): void {
    if (this.paywallService.getSnapshot().ageVerified) {
      return;
    }
    try {
      const raw = localStorage.getItem(PlayerShellComponent.AGE_VERIFIED_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const stored = JSON.parse(raw) as { age?: number };
      if (typeof stored.age !== 'number') {
        return;
      }
      this.paywallService.setSnapshot({
        ...this.paywallService.getSnapshot(),
        ageVerified: true,
        age: stored.age,
      });
    } catch {
      // Unreadable storage: treat as not verified.
    }
  }

  // ── Like / bookmark (device-local social state) ──────────────────────────

  private static readonly SOCIAL_STORAGE_KEY = 'pw-social';

  /** Key that identifies this work in device storage. */
  private workKey(): string {
    return this.manifestService.getManifest()?.meta?.id ?? this.manifestUrl ?? 'work';
  }

  private readSocialStore(): Record<string, SocialEntry> {
    try {
      const raw = localStorage.getItem(PlayerShellComponent.SOCIAL_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, SocialEntry>) : {};
    } catch {
      return {};
    }
  }

  private writeSocialStore(store: Record<string, SocialEntry>): void {
    try {
      localStorage.setItem(PlayerShellComponent.SOCIAL_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Storage unavailable: the toggle still works for this session.
    }
  }

  private readBookmark(): SocialEntry['bookmark'] | null {
    return this.readSocialStore()[this.workKey()]?.bookmark ?? null;
  }

  /** Load the like flag; the bookmark flag follows the current panel. */
  private restoreSocialState(): void {
    const entry = this.readSocialStore()[this.workKey()];
    this.liked = entry?.liked === true;
    this.syncBookmarkFlag();
  }

  /** `bookmarked` is true only while the reader is ON the bookmarked panel. */
  private syncBookmarkFlag(): void {
    const bookmark = this.readBookmark();
    this.bookmarked =
      !!bookmark &&
      bookmark.chapterId === this.currentChapter?.id &&
      bookmark.panelId === this.getCurrentPanelId();
  }

  // ── Branch choices ────────────────────────────────────────────────────────

  /**
   * At least two paths out of the current panel are open right now (edge
   * conditions evaluated exactly like the chooser does) — the toolbar shows
   * "Choices". A closed conditional edge does not count.
   */
  get hasBranchesAhead(): boolean {
    return this.openEdges().length > 1;
  }

  /** Outgoing edges of the current panel (or `fromPanelId`) whose conditions pass right now. */
  private openEdges(fromPanelId?: string): Edge[] {
    const chapter = this.currentChapter;
    const panelId = fromPanelId ?? this.getCurrentPanelId();
    if (!chapter || !panelId) {
      return [];
    }
    const outgoing = chapter.graph?.edges?.filter((edge) => edge.from === panelId) ?? [];
    if (!outgoing.some((edge) => edge.condition)) {
      // Nothing to evaluate: skip building a variable context on every check.
      return outgoing;
    }
    const context = this.variableStore.createContext(chapter.id);
    return outgoing.filter((edge) => !edge.condition || evaluateJsonLogic(edge.condition, context));
  }

  /**
   * The current panel is a decision: two or more open paths carry an authored
   * choice label. "Next" then asks the reader instead of following one of them.
   */
  private isDecisionAhead(panelId?: string): boolean {
    return this.isEdgeDecision(panelId) || this.stageHotspotChoices(panelId).length > 0;
  }

  private isEdgeDecision(panelId?: string): boolean {
    return this.openEdges(panelId).filter((edge) => !!this.localizedText(authoredEdgeLabel(edge))).length > 1;
  }

  /**
   * Stage mode: the hotspot choice of a panel (its visible `goTo` hotspots
   * leading to two or more panels). Hotspots are not shown on stage, so the
   * stage chooser offers them; off stage the overlay does. Empty off stage.
   */
  private stageHotspotChoices(panelId?: string): Hotspot[] {
    if (!this.stageActive) {
      return [];
    }
    const id = panelId ?? this.getCurrentPanelId();
    if (!id) {
      return [];
    }
    const panel = id === this.getCurrentPanelId() ? (this.effectivePanel ?? this.currentPanel) : this.manifestService.getPanel(id)?.panel;
    if (!panel?.hotspots?.length) {
      return [];
    }
    const context = this.variableStore.createContext(this.currentChapter?.id);
    return stageHotspotChoices(panel.hotspots, (hotspot) => !hotspot.visibleIf || evaluateJsonLogic(hotspot.visibleIf, context));
  }

  /** How many hotspots of the loaded work do not run in a live reading (the start screen names them). */
  stageSkippedInteractions(): number {
    return stageSkippedInteractions(this.manifestService.getManifest());
  }

  /**
   * Page view: a decision on the current page the reader has not taken yet
   * (the last one in reading order). Turning the page would only show the
   * placeholders of its branches, so "next" asks instead.
   */
  private pendingDecisionOnPage(): string | undefined {
    const page = this.currentPage;
    if (!page) {
      return undefined;
    }
    const ids = page.readingOrder?.length ? page.readingOrder : (page.layout?.placements ?? []).map((p) => p.panelId);
    return [...ids].reverse().find((id) => !this.madeChoices.has(id) && this.isDecisionAhead(id));
  }

  /** Open outgoing edges with reader-facing labels. */
  private computeBranchChoices(panelId?: string): BranchChoice[] {
    const chapter = this.currentChapter;
    if (!chapter) {
      return [];
    }
    const hotspots = this.isEdgeDecision(panelId) ? [] : this.stageHotspotChoices(panelId);
    const from = panelId ?? this.getCurrentPanelId();
    if (hotspots.length && from) {
      // Stage: a hotspot choice, offered in the chooser (the hotspots are hidden).
      return hotspots.map((hotspot, index) => {
        const to = (hotspot.action as HotspotGoToAction).to;
        const label = this.localizedText(hotspot.label) || this.localizedText(this.manifestService.getPanel(to)?.panel.title);
        return { edge: { from, to }, index, label, hotspot };
      });
    }
    return this.openEdges(panelId).map((edge, index) => ({ edge, index, label: this.branchLabel(edge, chapter) }));
  }

  private branchLabel(edge: Edge, chapter: Chapter): string {
    const fromEdge = this.localizedText(authoredEdgeLabel(edge));
    if (fromEdge) {
      return fromEdge;
    }
    // Neither: the chooser renders a translated "Option N".
    return this.localizedText(chapter.panels?.[edge.to]?.title);
  }

  private localizedText(value: LocalizedString | Record<string, string> | undefined): string {
    if (!value) {
      return '';
    }
    if (typeof value === 'string') {
      return value;
    }
    return value[this.locale] ?? value['en-US'] ?? Object.values(value)[0] ?? '';
  }

  /** Traverse the chosen edge (its transition / camera move / mutations apply). */
  async onBranchChosen(choice: BranchChoice): Promise<void> {
    this.branchChooserVisible = false;
    const chapter = this.currentChapter;
    if (!chapter) {
      return;
    }
    if (choice.hotspot) {
      await this.runHotspotChoice(chapter, choice);
      return;
    }
    const settings = this.manifestService.getManifest()?.settings;
    this.trackDecision(chapter.id, choice.edge.from, choice.edge.to, {
      choiceId: `${choice.edge.from}->${choice.edge.to}`,
      choiceLabel: choice.label,
      source: 'branch',
      index: choice.index,
    });
    // Like a hotspot choice: page view reveals the chosen path.
    this.madeChoices.set(choice.edge.from, choice.edge.to);
    this.refreshBranchVisibility();
    await this.navigateToPanel(
      chapter.id,
      choice.edge.to,
      choice.edge.transition ?? this.flowEngine.getDefaultTransition(settings),
      choice.edge.cameraMove ?? this.flowEngine.getDefaultCameraMove(settings),
      choice.edge.action
    );
  }

  /**
   * Stage: run a hotspot choice picked in the stage chooser, like a click on
   * the hotspot (its mutations apply, its transition plays), and wait for the
   * move so the stage reports the new position.
   */
  private async runHotspotChoice(chapter: Chapter, choice: BranchChoice): Promise<void> {
    const hotspot = choice.hotspot!;
    this.trackDecision(chapter.id, choice.edge.from, choice.edge.to, {
      choiceId: hotspot.id,
      choiceLabel: choice.label,
      source: 'hotspot',
      index: choice.index,
    });
    const effect = this.hotspotAction.execute(hotspot.action, { chapterId: chapter.id });
    this.refreshVariableContext();
    if (effect.kind !== 'navigate') {
      return;
    }
    this.madeChoices.set(choice.edge.from, effect.to);
    this.refreshBranchVisibility();
    await this.navigateToPanel(chapter.id, effect.to, effect.transition);
  }
}

/**
 * The authored choice label of an edge: `label`, else the label the CMS keeps
 * in its `{ op: 'meta', edgeType: { label } }` editor descriptor (schema
 * Edge.mutations). A plain string counts as an en-US label.
 */
export function authoredEdgeLabel(edge: Edge): Record<string, string> | undefined {
  if (edge.label && Object.keys(edge.label).length) {
    return edge.label;
  }
  for (const m of edge.mutations ?? []) {
    const label = m?.['op'] === 'meta' ? (m['edgeType'] as { label?: unknown } | undefined)?.label : undefined;
    if (typeof label === 'string' && label.trim()) {
      return { 'en-US': label };
    }
    if (label && typeof label === 'object' && Object.keys(label).length) {
      return label as Record<string, string>;
    }
  }
  return undefined;
}

/** Per-work like / bookmark record kept in device storage. */
interface SocialEntry {
  liked?: boolean;
  /** `view` / `offset`: a scroll-view bookmark and where the viewport's top was inside the panel (0–1). */
  bookmark?: { chapterId: string; panelId: string; savedAt: number; view?: 'scroll'; offset?: number };
}
