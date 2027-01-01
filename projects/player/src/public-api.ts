/*
 * Public API Surface of player
 */

// Type definitions
export * from './lib/types';

// Services (export only the service classes, not re-exporting types)
export { PlayerStateService } from './lib/services/player-state.service';
export { ManifestService } from './lib/services/manifest.service';
export { AssetUrlService } from './lib/services/asset-url.service';
export { FontLoaderService, PRINT_FONT_WAIT_MS } from './lib/services/font-loader.service';
export { VariableStoreService } from './lib/services/variable-store.service';
export { FlowEngineService } from './lib/services/flow-engine.service';
export { ImageCacheService } from './lib/services/image-cache.service';
export { AudioEngineService, type AudioTrack, type AudioRole, type PlaybackState } from './lib/services/audio-engine.service';
export { SequenceAudioService, SEQUENCE_AUDIO_LEAVE_FADE_MS, type SequenceSyncOptions } from './lib/services/sequence-audio.service';
export {
  buildWorkTimeline,
  resolveTrackRanges,
  cuesForPanel,
  liveCue,
  LIVE_MAX_START_DELAY_MS,
  LIVE_LEAVE_FADE_MS,
  LIVE_ENTER_FADE_MS,
  type WorkTimeline,
  type TimelineEntry,
  type TrackRange,
  type PanelCue,
  type LivePanelCue,
  type LiveCueOptions,
} from './lib/utils/sequence-audio-timeline';
export {
  PanelAudioService,
  busForRole,
  PANEL_AUDIO_LEAVE_FADE_MS,
  PANEL_AUDIO_STAGE_LEAVE_FADE_MS,
  type ResolvedPanelAudio,
  type PanelAudioSyncOptions,
} from './lib/services/panel-audio.service';
export { BubbleVoiceService, BUBBLE_VOICE_STOP_FADE_MS } from './lib/services/bubble-voice.service';
export { bubbleAudioAssetId, hasVoicedBubbles, voiceCuesFor, type VoiceCue, type VoicedPanel } from './lib/utils/bubble-voice-utils';
export { PanelDescriptionService } from './lib/services/panel-description.service';
export { panelDescriptionAssetId, panelDescriptionText, layerAltText, type DescribablePanel } from './lib/utils/panel-description-utils';
export { VideoControllerService, type VideoState, type VideoEvent, type VideoStatus } from './lib/services/video-controller.service';
export { UserGestureService } from './lib/services/user-gesture.service';
export { VisibilityService, VISIBILITY_THRESHOLD, type VisibilityChange } from './lib/services/visibility.service';
export {
  VideoSequencerService,
  DEFAULT_STALL_TIMEOUT_MS,
  type SequencedVideo,
  type SequencedVideoInfo,
} from './lib/services/video-sequencer.service';
export { PreloadService, type PreloadItem, type PreloadPriority } from './lib/services/preload.service';
export { TrackingService, type TrackingEvent } from './lib/services/tracking.service';
export { EntitlementService } from './lib/services/entitlement.service';
export { PaywallService } from './lib/services/paywall.service';

// Paywall evaluation (manifest `paywall.rules` -> access decisions).
export {
  ANONYMOUS_READER,
  evaluatePanelAccess,
  evaluateWorkAccess,
  chapterOrderFromManifest,
  findWorkGateRule,
  fromManifestRule,
  isExtraLocked,
  readingOrderFromManifest,
  rulesFromManifest,
  satisfiesRule,
  toEntitlementStatus,
  type AccessDecision,
  type EntitlementSnapshot,
  type EvaluatorEntitlementType,
  type EvaluatorRule,
  type EvaluatorScope,
  type LockReason,
  type PanelRef,
} from './lib/entitlement/paywall-evaluator';
export {
  HttpEntitlementAdapter,
  type EntitlementSnapshotResponse,
  type HttpEntitlementAdapterConfig,
} from './lib/entitlement/http-entitlement.adapter';
export { PluginHostService } from './lib/services/plugin-host.service';
export { ExportService } from './lib/services/export.service';
export { TranslationService } from './lib/services/translation.service';

// Embed bridge (postMessage protocol for iframe embeds: CMS preview, chapter embeds)
export * from './lib/embed';

// Legacy
export * from './lib/player.service';

// Utilities
export { isLockedPanel } from './lib/utils/panel-lock';
export {
  DEFAULT_BALLOON_CONFIG,
  mergeBalloonConfig,
  balloonConfigToRenderOptions,
  balloonConfigToTailOptions,
  ComicBalloon,
  createBalloon,
  type BalloonOptions,
  type TailOptions,
  type BalloonRenderResult,
  DEFAULT_VIDEO_PLAY_MODE,
  DEFAULT_VIDEO_START_MODE,
  DEFAULT_VIDEO_MUTED,
  resolvePlayMode,
  resolveStartMode,
  resolveMuted,
  resolveVideoConfig,
  type EffectiveVideoConfig,
  selectVariant,
  applyVariantOverrides,
  resolvePanelVariant,
  resolvePanels,
  type ResolvedPanel,
  type VariantContext,
  screenClassFor,
  pageFormatOf,
  pageFormatsOf,
  rankPageFormats,
  pickPageFormat,
  pagesForFormat,
  pageAspectRatio,
  type ScreenClass,
  THUMBNAIL_WIDTH,
  panelThumbnailSrc,
  coverImageSrc,
  localizeImageVariants,
  localizeVariants,
  DEFAULT_PAGE_BACKGROUND,
  resolvePageBackground,
  LOCATION_PARAMS,
  parseLocationSearch,
  parseLinkedView,
  locationUrl,
  type LinkedView,
  type PlayerLocation,
  type PlayerView,
} from './lib/utils';
export { parseScrollViewHostMode, type ScrollViewHostMode } from './lib/utils/scroll-device';
export {
  parseBalloonSizeHostMode,
  BALLOON_SIZES,
  BALLOON_SIZE_MIN_LETTERING_PX,
  type BalloonSize,
  type BalloonSizeHostMode,
} from './lib/utils/balloon-size';

// Components
export { PwIconComponent } from './lib/components/icon/pw-icon.component';
export { PlayerShellComponent } from './lib/components/player-shell/player-shell.component';
export {
  CanvasStageComponent,
  CANVAS_PANEL_BUDGET,
  type StagePlacement,
} from './lib/components/canvas-stage/canvas-stage.component';
export {
  CanvasCameraService,
  type CameraState,
} from './lib/services/canvas-camera.service';
export {
  SpeechBubblesComponent,
  BUBBLE_PENDING_CLASS,
  BUBBLE_REVEAL_MS,
} from './lib/components/overlays/speech-bubbles/speech-bubbles.component';
// Timed speech balloons (schema 1.10 SpeechBubble.showAtMs)
export { BubbleClockDirective } from './lib/directives/bubble-clock.directive';
export { BubbleClock, type BubbleClockState } from './lib/utils/bubble-clock';
export {
  bubbleShowAtMs,
  hasTimedBubbles,
  lastBubbleShowAtMs,
  panelVideoLayerIds,
  BUBBLE_READ_MS,
  MAX_BUBBLE_SHOW_AT_MS,
} from './lib/utils/bubble-timing-utils';
export { observePanelShown, isPanelShown, START_VISIBLE_RATIO } from './lib/utils/panel-visibility';
// Sound effects (schema 1.18 sfx layers). The layer's host element is here;
// the lettering engine and what draws it are a chunk of their own that only
// works with sound effects download. Hosts that draw sound effects themselves
// get the engine with `loadSfxEngine()`.
export { SfxLayerComponent, SFX_HIDDEN_CLASS, SFX_ENTER_CLASS } from './lib/components/layers/sfx-layer/sfx-layer.component';
export { loadSfxEngine, type SfxEngine } from './lib/utils/sfx-loader';
export type {
  ResolvedSfxStyle,
  SfxStyleName,
  SfxEnter,
  SfxFit,
  SfxMeasure,
  SfxTextMetrics,
  SfxLayoutInput,
  SfxPaint,
  SfxPaintGroup,
  SfxPaintOp,
  SfxGlyph,
} from './lib/utils/comic-sfx';
// Text blocks (format 1.22 `displayText` layers): chapter headings, quotes,
// intertitles. The layer's host element and the helpers that read text
// panels are here; the engine and what draws it are a chunk of their own that
// only works with text blocks download.
export {
  DisplayTextLayerComponent,
  DISPLAY_TEXT_WAITING_CLASS,
} from './lib/components/layers/display-text-layer/display-text-layer.component';
export {
  isDisplayTextLayer,
  displayTextLayersOf,
  hasDisplayText,
  hasLayerBox,
  textPanelLayer,
  textPanelLayerOf,
  isTextPanel,
  textPanelStripHeight,
  isChapterHeadingPanel,
  displayRoleText,
  displayTextsFor,
  chapterNumberOf,
  displayPlaceholderValues,
  resolveSpokenPlaceholders,
  textBlockLines,
  textPanelTileColors,
  textPanelTile,
  TEXT_PANEL_STRIP_HEIGHT_MIN,
  TEXT_PANEL_STRIP_HEIGHT_MAX,
  TEXT_PANEL_DEFAULT_GROUND,
  TEXT_PANEL_DEFAULT_INK,
  type TextPanelTile,
} from './lib/utils/text-panel';
export type {
  DisplayAlign,
  DisplayVAlign,
  DisplayEnter,
  DisplayPlaceholderValues,
  DisplayTexts,
  DisplayBlock,
  ResolvedDisplayStyle,
  ResolvedDisplayRoleStyle,
} from './lib/utils/display-text';
export type { PanelEntranceState } from './lib/directives/panel-animation.directive';
// The marks of balloon text (format 1.21: `**bold**`, `*italic*`). Exported
// because the text block chunk and the stage chunk share them with the main
// bundle: a chunk can import only what the entry point exports.
export {
  parseBalloonText,
  stripBalloonMarkup,
  emphasisFace,
  balloonFontSpec,
  type BalloonRun,
  type BalloonFace,
} from './lib/utils/balloon-markup';
// Seeded noise of the lettering engines (balloons, panel borders, sound
// effects, reading arrows). Exported because the sound-effect and reading
// arrow chunks share it with the main bundle: a chunk can import only what
// the entry point exports.
export { periodicNoise, seedHash, seededRandom } from './lib/utils/seeded-noise';
export {
  isSfxLayer,
  sfxLayersOf,
  sfxShowAtMs,
  hasTimedSfx,
  lastSfxShowAtMs,
  sfxSoundStartMs,
  sfxText,
  SFX_READ_MS,
  SFX_LATE_SOUND_MS,
  SFX_FONT_WAIT_MS,
} from './lib/utils/sfx-utils';
// Sound credits (schema 1.18 `attribution` on audio catalog items). The
// "Sound credits" sheet and its list are a chunk of their own that only a
// reader who opens them downloads; `loadSoundCredits()` gives both to hosts
// that print the credits themselves. (The sheet's class is reached through
// that kit only: a class exported here by name, even as a type, is listed by
// the typings as a value — one the main bundle does not have.)
export { isCreditedSound, manifestHasSoundCredits, loadSoundCredits, type SoundCreditsKit } from './lib/utils/sound-credits';
export type { SoundCredit } from './lib/components/modals/sound-credits/sound-credits-sheet';
export { HotspotsOverlayComponent } from './lib/components/overlays/hotspots-overlay/hotspots-overlay.component';
export { ActionModalComponent } from './lib/components/modals/action-modal/action-modal.component';
export { BranchChooserComponent, type BranchChoice } from './lib/components/modals/branch-chooser/branch-chooser.component';
export { HotspotActionService, type HotspotUiEffect } from './lib/services/hotspot-action.service';
export { PaywallOverlayComponent, type PaywallAction } from './lib/components/overlays/paywall-overlay/paywall-overlay.component';
export { AgeGateComponent, type AgeVerificationResult } from './lib/components/overlays/age-gate/age-gate.component';
export { PluginSandboxComponent } from './lib/components/plugin-sandbox/plugin-sandbox.component';
export { VideoLayerComponent, type LayerViewMode } from './lib/components/layers/video-layer/video-layer.component';

// Content widget layers + theme (schema 1.10+)
export {
  ThemeService,
  resolveTheme,
  themeCssVariables,
  themeOverrideVars,
  contrastRatio,
  readableOn,
  DEFAULT_THEME_COLORS,
  type PwResolvedTheme,
  type PwThemeOverride,
  type ThemeMode,
} from './lib/services/theme.service';
export {
  WidgetPlaybackService,
  type WidgetEvent,
  type WidgetEventType,
  type WidgetPlaybackHandle,
  type VideoModalRequest,
} from './lib/services/widget-playback.service';
export { DownloadLayerComponent } from './lib/components/layers/widgets/download-layer/download-layer.component';
export {
  AudioPlayerLayerComponent,
  AUDIO_PLAYER_DUCK,
  resamplePeaks,
} from './lib/components/layers/widgets/audio-player-layer/audio-player-layer.component';
export { VideoPlayerLayerComponent } from './lib/components/layers/widgets/video-player-layer/video-player-layer.component';
export { ScrollTextLayerComponent } from './lib/components/layers/widgets/scroll-text-layer/scroll-text-layer.component';
export { IframeLayerComponent } from './lib/components/layers/widgets/iframe-layer/iframe-layer.component';
export { VideoModalComponent } from './lib/components/modals/video-modal/video-modal.component';
export { PrintQrComponent } from './lib/components/layers/widgets/print-qr/print-qr.component';
export { PrintContextService, type PrintOptions, type PrintWidgetMode, type PrintFootnoteMode } from './lib/services/print-context.service';
// Stage mode (live readings). `pw-stage` is small: the show around the
// shell and what only it needs (controller, preloader, keep-awake, sound test,
// start screen, end card) are a chunk of their own that `pw-stage` loads when
// it is rendered; `loadStage()` gives those parts to hosts with stage chrome
// of their own. (Their classes are reached through that kit only: a class
// exported here by name, even as a type, is listed by the typings as a value
// — one the main bundle does not have.)
export { StageComponent } from './lib/components/stage/stage.component';
export { loadStage, type StageKit } from './lib/utils/stage-loader';
export type { StageStepEvent } from './lib/components/stage/stage-show.component';
export type { StageStartOption, StageStartCheck } from './lib/components/stage/stage-start.component';
export type { StageHost, StageEvent } from './lib/services/stage-controller.service';
export type { StagePreloadProgress, StagePreloadCount, StagePreloadFonts } from './lib/services/stage-preloader.service';
// Two windows (presenter console + stage window): the protocol's types; its
// parts come with `loadStage()`.
export type { StageWindowPlacement } from './lib/services/stage-link.service';
export type {
  StageCommand,
  StageLinkMessage,
  StageLinkRole,
  StageLinkState,
  StageLinkStatus,
  StageLinkProgress,
  StageAudioState,
  StagePhase,
} from './lib/utils/stage-link';
export type { StageScriptLine, StageManner } from './lib/utils/stage-script';
// Helpers the stage chunk shares with the rest of the player.
export { uiText } from './lib/utils/ui-text';
export { resolveLocalizedString } from './lib/utils/locale-utils';
export { resolveAudioAsset, type ResolvedAudioAsset, type AudioAssetResult } from './lib/utils/audio-asset-utils';
export {
  StageContextService,
  provideStageContext,
  STAGE_VOLUME_STEP,
  type StageToggle,
  type StageCueState,
  type StageCueEntry,
} from './lib/services/stage-context.service';
export {
  DEFAULT_STAGE_TRANSITION,
  STAGE_SCREEN_FADE_MS,
  STAGE_CURTAIN_DUCK,
  STAGE_END_MUSIC_FADE_MS,
  parseStageOptions,
  normalizeStageOptions,
  stageTransitionFor,
} from './lib/utils/stage-options';
export {
  buildStageSteps,
  resolveStageRef,
  reachedRangeEnd,
  stageStepIndex,
  stageRangeSteps,
  pageReadingOrder,
  stageSfxCues,
  type StageStep,
  type ResolvedStageRef,
} from './lib/utils/stage-steps';
export {
  stageSoundTestSource,
  type StageSoundTestSource,
  type StageSoundTestOptions,
} from './lib/utils/stage-sound-test';
export type { StageMemory, StageChoices, StageTransitionChoice } from './lib/utils/stage-memory';
export { stageRangeReport, type StageRangeReport, type StageLockReason } from './lib/utils/stage-report';
export {
  stagePreloadPlan,
  type StagePreloadItem,
  type StagePreloadPlan,
  type StagePreloadSources,
} from './lib/utils/stage-preload';
export { HeldAssetsService } from './lib/services/held-assets.service';
export { stageHotspotChoices, stageSkippedInteractions } from './lib/utils/stage-interactions';
// Panel footnotes (format 1.17)
export {
  footnoteStartNumbers,
  footnotePanelOrder,
  resolveFootnotes,
  collectChapterNotes,
  manifestHasFootnotes,
  footnoteCitationLine,
  footnotePlainText,
  type ResolvedFootnote,
  type FootnotePlace,
  type PanelNotes,
} from './lib/utils/footnote-marks';
export { FootnoteMarksComponent } from './lib/components/overlays/footnote-marks/footnote-marks.component';
export { FootnoteSheetComponent } from './lib/components/modals/footnote-sheet/footnote-sheet.component';
export { NotesOverlayComponent } from './lib/components/modals/notes-overlay/notes-overlay.component';
export { FootnoteService, type NotesOverview, type NotesOverviewChapter, type OverviewSource } from './lib/services/footnote.service';
export { qrModules, type QrModules } from './lib/utils/qr';
export { renderSafeMarkdown, renderPlainText, escapeHtml } from './lib/utils/safe-markdown';
// Closing page (format 1.24): the page is a lazy chunk the shell renders
// (`@defer`); hosts get whether a work has one and the types of
// `closingHost` / `closingAction` / `closingResult()`.
export {
  closingHasContent,
  manifestClosing,
  type ClosingHost,
  type ClosingActionEvent,
  type ClosingActionKind,
  type ClosingResult,
} from './lib/utils/closing-page';
// Share buttons and service addresses: the share dialog's and the closing page's.
export {
  SHARE_PLATFORMS,
  shareServiceUrl,
  sharePopupFeatures,
  openShareService,
  nativeShareAvailable,
  type SharePlatform,
  type ShareService,
} from './lib/utils/share-targets';
export {
  isLayerVisible,
  fileTypeInfo,
  formatBytes,
  formatMediaTime,
  checkIframeUrl,
  iframeSandboxValue,
  iframeAllowValue,
  type FileTypeInfo,
  type FileTypeKind,
  type IframeUrlVerdict,
} from './lib/utils/widget-utils';
export * from './lib/player.component';

// ---------------------------------------------------------------------------
// Internal: shared with the lazy vertical-scroll-view chunk (format 1.20).
// The bundler can import across chunks only what the entry exports; these
// ɵ-prefixed names are not part of the public API and may change in any
// release.
// ---------------------------------------------------------------------------
export {
  quantizeTargetWidth as ɵquantizeTargetWidth,
  selectImageVariantForWidth as ɵselectImageVariantForWidth,
} from './lib/utils/image-variant-utils';
export { resolvePanelBorder as ɵresolvePanelBorder } from './lib/utils/panel-border';
export {
  footnoteInsetPx as ɵfootnoteInsetPx,
  layerAltTextFor as ɵlayerAltTextFor,
  pickLocalizedText as ɵpickLocalizedText,
} from './lib/utils/panel-body-utils';
export { mainImageLayerId as ɵmainImageLayerId } from './lib/utils/panel-description-utils';
export { FootnoteViewCache as ɵFootnoteViewCache } from './lib/utils/footnote-view';
export { footnoteMarkSize as ɵfootnoteMarkSize } from './lib/utils/footnote-marks';
export { footnoteText as ɵfootnoteText } from './lib/components/overlays/footnote-marks/footnote-marks.component';
export { LayerRendererComponent as ɵLayerRendererComponent } from './lib/components/layer-renderer/layer-renderer.component';
export { PanelBorderComponent as ɵPanelBorderComponent } from './lib/components/panel-border/panel-border.component';
export { LockedPanelComponent as ɵLockedPanelComponent } from './lib/components/locked-panel/locked-panel.component';
export { PanelAnimationDirective as ɵPanelAnimationDirective } from './lib/directives/panel-animation.directive';
export { artworkLetteringScale as ɵartworkLetteringScale } from './lib/utils/balloon-config';
export { knownArtworkAspect as ɵknownArtworkAspect } from './lib/utils/layer-reference';
export { chapterEntry as ɵchapterEntry, isChapterEndPanel as ɵisChapterEndPanel } from './lib/utils/reading-order';
