/**
 * Panel Type Definitions
 * Defines panel structure, layers, hotspots, speech bubbles, and variants
 */

import type { LocalizedString, Transition, AssetRef } from './manifest.types';
import type { SfxStyle, SfxStyleOverride } from '../utils/comic-sfx';
import type { DisplayPurpose, DisplayRole, DisplayStyle, DisplayStyleOverride } from '../utils/display-text';

export type { SfxStyle, SfxStyleOverride };
export type { DisplayPurpose, DisplayRole, DisplayStyle, DisplayStyleOverride };

/**
 * The line around a panel (schema 1.14.0 `PanelBorderStyle`): the work
 * default in `settings.typography.panel_border_style`, overridden per field by
 * `Panel.border`. Lengths are px of the page's output-format frame. Format
 * defaults: `#000000`, thickness 2, `solid`, radius 0.
 */
export interface PanelBorderSettings {
  /** CSS hex colour. */
  color?: string;
  /** Thickness 0–10 (0 = no border). */
  thickness?: number;
  style?: 'solid' | 'dashed' | 'dotted' | 'double' | 'rough' | 'wavy' | 'none';
  /** Corner radius 0–200. */
  radius?: number;
}

/**
 * A footnote or source reference of a panel (schema 1.17.0 `PanelFootnote`):
 * a note (`text`), a free-text source (`kind: 'source'` + `text`) or a listed
 * source (`sourceId` + optional `locator`, `text` as a remark). The mark sits
 * on the speech bubble `bubbleId` while it is shown, else at `anchor`, else in
 * the panel corner.
 */
/**
 * A panel's description for readers who cannot see it (schema `AccessibilityHints`
 * on `Panel.accessibility`). `alt` is the panel's accessible name: the image `alt`
 * of its main image and the label of its page-view tile, falling back to the
 * asset's alt text. `audioAssetId` (1.19.0+) names an audio item of role
 * `description` that speaks it, one source per locale: with the reader's
 * Describe-panels toggle on, entering the panel plays it before the panel's
 * clock starts (`PanelDescriptionService`).
 */
export interface PanelAccessibility {
  alt?: LocalizedString;
  audioAssetId?: string;
  labels?: Record<string, LocalizedString>;
}

export interface PanelFootnote {
  /** Unique within the panel. */
  id: string;
  /** Default `note`; a footnote with a `sourceId` is a source. */
  kind?: 'note' | 'source';
  /** Note / free-text citation / remark (scroll-text Markdown subset). */
  text?: LocalizedString;
  /** http(s) link. */
  url?: string;
  /** Id of an entry of the manifest's `sources`. */
  sourceId?: string;
  /** Place in the cited source ('p. 45'); only with `sourceId`. */
  locator?: LocalizedString;
  /** A speech bubble of the same panel. */
  bubbleId?: string;
  /** [x, y] normalized 0–1 in the panel box. */
  anchor?: [number, number];
  [key: `x-${string}`]: unknown;
}

/**
 * Panel definition with layers, interactions, and metadata
 */
export interface Panel {
  /**
   * Panel id (schema `Identifier`, optional and usually absent). Panels are
   * keyed by id in `chapter.panels`; read the id from that key (or from
   * `panelChange`'s `panelId`), not from here.
   */
  id?: string;

  /** Localized panel title (optional) */
  title?: LocalizedString;
  
  /** Localized panel description (optional) */
  description?: LocalizedString;
  
  /** Duration in milliseconds for autoplay (optional, defaults to player setting) */
  durationMs?: number;
  
  /** Format-specific view configurations (optional) */
  formatViews?: Record<string, FormatView>;
  
  /** Array of visual layers composing the panel */
  layers?: Layer[];
  
  /** Array of speech bubbles/dialogue (optional) */
  speechBubbles?: SpeechBubble[];
  
  /** Array of interactive hotspots (optional) */
  hotspots?: Hotspot[];

  /**
   * Audio tracks that play while this panel is current (schema `AudioTrack`).
   * Started by the shell on panel enter, stopped on leave; a looping track
   * referenced by consecutive panels keeps playing across them.
   */
  audio?: PanelAudioTrack[];

  /** Array of panel variants based on conditions (optional) */
  variants?: PanelVariant[];

  /**
   * Animation of the panel while it is shown (schema `PanelAnimations`):
   * layer keyframes (schema 1.6+) and/or a camera move.
   */
  animations?: PanelAnimations;

  /** Whether this panel can be shared socially (optional) */
  shareable?: boolean;
  
  /** Override for age rating (optional) */
  age_rating_override?: string;

  /**
   * This panel's border (schema 1.14.0 `Panel.border`): each field set here
   * overrides the work's `settings.typography.panel_border_style`.
   */
  border?: PanelBorderSettings;

  /**
   * Footnotes and source references (schema 1.17.0 `Panel.footnotes`), shown
   * as numbered marks the reader opens. Numbers run through the chapter in the
   * reading order of the page format shown (utils/footnote-marks.ts).
   */
  footnotes?: PanelFootnote[];

  /** The panel's description for readers who cannot see it, written and spoken (schema 1.19.0 adds `audioAssetId`). */
  accessibility?: PanelAccessibility;

  /** Content warnings that apply to this panel (optional) */
  contentWarnings?: string[];
  
  /** Asset IDs to preload before showing this panel (optional) */
  preloadHints?: string[];
  
  /** Memory budget hint in MB (optional) */
  memoryBudgetHint?: number;
  
  /** Plugin instances for this panel (optional) */
  plugins?: PluginInstance[];

  /**
   * Server-side paywall stub: public manifests strip the content of paid
   * panels and set this flag. The player renders a lock placeholder instead
   * of layers, bubbles and hotspots (see `isLockedPanel`).
   */
  'x-locked'?: boolean;

  /** Custom extension properties starting with x- (format 1.7+) */
  [key: `x-${string}`]: unknown;
}

/**
 * Manifest audio role (schema `AudioTrack.role`). `ui` plays on the SFX bus,
 * `none` (the schema default) on the music bus.
 */
export type PanelAudioRole = 'ambient' | 'music' | 'voiceover' | 'sfx' | 'ui' | 'none' | 'description';

/**
 * Panel-scoped audio track (schema `AudioTrack`, `panels.<id>.audio[]`).
 */
export interface PanelAudioTrack {
  /** Audio asset in the catalog */
  assetId: AssetRef;

  /** Bus the track plays on (optional, default: 'none') */
  role?: PanelAudioRole;

  /** Loop while the panel is current (optional, default: false) */
  loop?: boolean;

  /** Gain 0-2 (optional, default: 1) */
  gain?: number;

  /** Delay after panel enter before the track starts, in ms (optional) */
  startAtMs?: number;

  /** JSON Logic condition; the track only plays when it evaluates true (optional) */
  visibleIf?: JsonLogic;
}

/**
 * Layer property a keyframe animates (schema 1.6+).
 *
 * - `opacity`: 0-1, replaces the layer's opacity
 * - `transform.x` / `transform.y`: offset from the layer's resting position as a
 *   fraction of the panel's width / height (0.1 = 10 % right / down)
 * - `transform.scale`: scale factor around the layer's center (1 = unchanged)
 * - `transform.rotation`: degrees clockwise around the layer's center
 * - `blur`: blur radius in px at a panel width of 1024 px (scaled with the rendered panel)
 * - `brightness` / `contrast` / `saturate`: multiplier (1 = unchanged)
 */
export type AnimatableProperty =
  | 'opacity'
  | 'transform.x'
  | 'transform.y'
  | 'transform.scale'
  | 'transform.rotation'
  | 'blur'
  | 'brightness'
  | 'contrast'
  | 'saturate';

/** Easing names the schema allows on animations and keyframes. */
export type AnimationEasing = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';

/**
 * One keyframe of a layer animation (schema `AnimationKeyframe`, 1.6+).
 */
export interface AnimationKeyframe {
  /** Keyframe identifier (optional) */
  id?: string;

  /** Id of the animated layer (`Panel.layers[].id`) */
  layerId: string;

  /** Animated property */
  property: AnimatableProperty;

  /** Position on the animation's timeline in milliseconds */
  timeMs: number;

  /** Property value at this keyframe (units: see {@link AnimatableProperty}) */
  value: number;

  /** Easing from this keyframe to the next one of the same track (default `linear`) */
  easing?: AnimationEasing;
}

/**
 * Panel animation (schema `PanelAnimations`).
 */
export interface PanelAnimations {
  /** Human-friendly name (authoring aid) */
  name?: string;

  /** Camera move start (normalized rect of the panel) */
  startViewportRect?: NormalizedRect;

  /** Camera move end (normalized rect of the panel) */
  endViewportRect?: NormalizedRect;

  /** Total running time; when omitted, keyframes run until their last keyframe */
  durationMs?: number;

  /** Easing of the camera move */
  easing?: AnimationEasing;

  /** Restart from 0 when durationMs is reached (default false) */
  loop?: boolean;

  /**
   * Layer keyframes. Keyframes with the same layerId + property form a track;
   * values hold before the first / after the last keyframe and are interpolated
   * in between with the earlier keyframe's easing.
   */
  keyframes?: AnimationKeyframe[];
}

/**
 * Format-specific view configuration
 */
export interface FormatView {
  /** Minimal focus rectangle for small screens (normalized 0-1) (optional) */
  minimalFocusRect?: NormalizedRect;
  
  /** Whether page view is allowed in this format (optional) */
  allowPageView?: boolean;
  
  /** Whether panel view is allowed in this format (optional) */
  allowPanelView?: boolean;

  /**
   * Vertical scroll view (schema 1.20+): the gap above this panel as a share
   * of the strip width, 0–2; overrides the preset's `scrollGap`.
   */
  scrollGapBefore?: number;

  /** Format-specific layer overrides (optional) */
  layers?: Layer[];
}

/**
 * Visual layer in a panel
 */
export interface Layer {
  /** Layer type/kind */
  kind: LayerKind;
  
  /** Unique layer identifier */
  id: string;
  
  /** Asset ID for this layer (optional, depends on kind) */
  assetId?: AssetRef;
  
  /** Z-index for layer ordering (optional, default: 0) */
  z?: number;
  
  /** Opacity (0-1) (optional, default: 1.0) */
  opacity?: number;
  
  /** Transform applied to this layer (optional) */
  transform?: Transform;
  
  /** Parallax depth for parallax scrolling effects (optional, default: 0) */
  parallaxDepth?: number;
  
  /** Whether this layer can be dragged to reveal content behind (optional) */
  dragReveal?: boolean;
  
  /** Clipping rectangle (normalized 0-1) (optional) */
  clipRect?: NormalizedRect;
  
  /** Condition for layer visibility (optional) */
  visibleIf?: JsonLogic;
  
  /** Layer-specific properties based on kind */
  [key: string]: unknown;
}

/**
 * Image layer
 */
export interface ImageLayer extends Layer {
  kind: 'image';
  assetId: AssetRef;
}

/**
 * Video playback mode (schema 1.1+).
 * - `once`: play through and freeze on the last frame.
 * - `loop`: play from startAtMs to the end, seek back, repeat.
 * - `pingpong`: play forward, then backward, then forward, repeating.
 * - `loop-from`: play once from startAtMs to the end, then loop from loopFromMs to the end.
 */
export type VideoPlayMode = 'once' | 'loop' | 'pingpong' | 'loop-from';

/**
 * Video start trigger (schema 1.1+).
 * - `on-view`: starts when the panel becomes current / enters the viewport.
 * - `on-hover`: starts on mouseover (page view only; falls back to on-click otherwise).
 * - `on-click`: starts on click/tap and toggles play/pause thereafter.
 */
export type VideoStartMode = 'on-view' | 'on-hover' | 'on-click';

/**
 * Video layer
 */
export interface VideoLayer extends Layer {
  kind: 'video';
  assetId: AssetRef;

  /** Autoplay video (optional, legacy schema 1.0 — superseded by startMode) */
  autoplay?: boolean;

  /** Loop video (optional, legacy schema 1.0 — superseded by playMode) */
  loop?: boolean;

  /** Muted by default (optional) */
  muted?: boolean;

  /** Start time in milliseconds (optional) */
  startAtMs?: number;

  /** Playback mode (schema 1.1+, default 'once'). Takes precedence over legacy `loop`. */
  playMode?: VideoPlayMode;

  /**
   * Loop re-entry point in milliseconds (schema 1.1+), only used when playMode is 'loop-from'.
   * Absolute media time, independent of startAtMs. Constraint: startAtMs <= loopFromMs < durationMs.
   */
  loopFromMs?: number;

  /** Start trigger (schema 1.1+, default 'on-view'). Takes precedence over legacy `autoplay`. */
  startMode?: VideoStartMode;
}

/**
 * Text layer
 */
export interface TextLayer extends Layer {
  kind: 'text';

  /** Localized text content */
  text: LocalizedString;

  /**
   * Name of a reusable text style preset in settings.typography.textStyles (schema 1.3+).
   * Resolution: work typography defaults -> preset -> inline `style` (inline wins).
   */
  styleRef?: string;

  /** Text styling (inline; overrides the styleRef preset field-by-field) */
  style?: TextStyle;
}

/**
 * Sound effect (schema 1.18+): a word as display lettering with an optional
 * sound. The lettering is FITTED to the layer box (`x`, `y`, `width`,
 * `height`, turned by `rotation`) — there is no font size. Style cascade:
 * format default -> settings.typography.sfx_style ->
 * settings.typography.sfxStyles[styleRef] -> `style`.
 */
export interface SfxLayer extends Layer {
  kind: 'sfx';

  /** The word, per language; a language without an entry shows the default language. */
  text: LocalizedString;

  /** Key of a named style in settings.typography.sfxStyles; absent or unknown = the base style. */
  styleRef?: string;

  /** This sound effect's own changes, as a diff over the resolved style. */
  style?: SfxStyleOverride;

  /** `contain` (default): scaled evenly and centred; `stretch`: fills the box in both directions. */
  fit?: 'contain' | 'stretch';

  /** When it appears on the panel's clock, ms — the rules of SpeechBubble.showAtMs. */
  showAtMs?: number;

  /** The sound: an audio asset of the catalog. Without it the sound effect is silent lettering. */
  assetId?: AssetRef;

  /** Gain of the sound, 0–2 (default 1). */
  gain?: number;

  /** The sound starts at showAtMs + soundOffsetMs, never before 0. */
  soundOffsetMs?: number;

  /** Text for screen readers; without it the accessible name is the word. */
  alt?: LocalizedString;
}

/**
 * Text block (schema 1.22+): words set as strong typography — a chapter
 * heading, a quote, an intertitle, a dedication, The End. The words come by
 * role and are FITTED to the box: there is no font size. Style cascade:
 * format default -> settings.typography.display_style ->
 * settings.typography.displayStyles[styleRef] -> `style`.
 *
 * Without a box (`x`, `y`, `width` and `height` all absent) on a panel
 * without image or video layer, the panel is a TEXT PANEL: every view gives
 * it a box (`utils/text-panel.ts`) and the block is set for that box.
 */
export interface DisplayTextLayer extends Layer {
  kind: 'displayText';

  /** The words by role, per language. Placeholders such as `{chapter.number}` are resolved by the player. */
  texts: Partial<Record<DisplayRole, LocalizedString>>;

  /** What the panel is: drives the accessible markup and the scroll view's chapter divider. */
  purpose?: DisplayPurpose;

  /** Key of a design in settings.typography.displayStyles; absent or unknown = the base style. */
  styleRef?: string;

  /** This text block's own changes, as a diff over the resolved style. */
  style?: DisplayStyleOverride;

  /** Height in the vertical scroll view as a share of the strip width, 0.2–3 (default 1). Text panels only. */
  stripHeight?: number;

  /** The narrator's take: an audio item of the catalog with one source per language. */
  audioAssetId?: string;
}

/**
 * Audio layer (for ambient/background sounds)
 */
export interface AudioLayer extends Layer {
  kind: 'audio';
  assetId: AssetRef;
  
  /** Loop audio (optional) */
  loop?: boolean;
  
  /** Volume level (0-1) (optional, default: 1.0) */
  volume?: number;
}

/**
 * Plugin layer
 */
export interface PluginLayer extends Layer {
  kind: 'plugin';
  
  /** Plugin type identifier */
  pluginType: string;
  
  /** Plugin-specific payload asset ID (optional) */
  payloadAssetId?: AssetRef;
}

/**
 * Content widget layer kinds (schema 1.10+): reader-facing UI drawn by the
 * player with `ui.theme`, placed like any layer in the reference space.
 */
export type WidgetLayerKind = 'download' | 'audioPlayer' | 'videoPlayer' | 'scrollText' | 'iframe';

/** Every widget kind, for `kind` checks. */
export const WIDGET_LAYER_KINDS: readonly WidgetLayerKind[] = ['download', 'audioPlayer', 'videoPlayer', 'scrollText', 'iframe'];

/** Whether a layer is one of the content widget kinds (schema 1.10+). */
export function isWidgetLayer(layer: { kind?: unknown } | null | undefined): layer is WidgetLayer {
  return !!layer && (WIDGET_LAYER_KINDS as readonly unknown[]).includes(layer.kind);
}

/** Colour tokens of the reader-facing widgets (schema 1.10+ `ThemeColors`). */
export interface ThemeColors {
  surface?: string;
  onSurface?: string;
  surfaceMuted?: string;
  onSurfaceMuted?: string;
  accent?: string;
  onAccent?: string;
  border?: string;
  focus?: string;
  track?: string;
  progress?: string;
  waveform?: string;
  waveformProgress?: string;
  link?: string;
  /** `#rrggbbaa` allowed. */
  backdrop?: string;
}

/** Fields shared by the content widget layers (schema 1.10+ `WidgetLayerCommon`). */
export interface WidgetLayerBase extends Layer {
  kind: WidgetLayerKind;
  /** Box in the layer reference space (required for widgets). */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** Heading / accessible name. */
  title?: LocalizedString;
  /** `card` (default) or `plain`. */
  appearance?: 'card' | 'plain';
  /** Per-layer colour overrides. */
  themeOverrides?: ThemeColors;
  /** Print renders: `card` (default, a static card, QR code optional) or `hide`. */
  print?: 'card' | 'hide';
}

/** A downloadable file (schema 1.10+). */
export interface DownloadLayer extends WidgetLayerBase {
  kind: 'download';
  assetId: AssetRef;
  fileName?: LocalizedString;
  description?: LocalizedString;
  showIcon?: boolean;
  showSize?: boolean;
}

/** A visible audio player with waveform and seeking (schema 1.10+). */
export interface AudioPlayerLayer extends WidgetLayerBase {
  kind: 'audioPlayer';
  assetId: AssetRef;
  showWaveform?: boolean;
  showTime?: boolean;
  duckMusic?: boolean;
  startAtMs?: number;
  /**
   * Keep playing when the reader moves to another panel or page (default
   * false: playback stops when the reader leaves the panel).
   */
  keepPlaying?: boolean;
}

/** A video opening in a modal player (schema 1.10+). */
export interface VideoPlayerLayer extends WidgetLayerBase {
  kind: 'videoPlayer';
  assetId: AssetRef;
  trigger?: 'poster' | 'button';
  autoplayInModal?: boolean;
  showDuration?: boolean;
}

/** A box of longer text scrolling in its bounds (schema 1.10+). */
export interface ScrollTextLayer extends WidgetLayerBase {
  kind: 'scrollText';
  text: LocalizedString;
  format?: 'plain' | 'markdown';
  /**
   * `box` (default): the text scrolls inside the widget box at the widget text
   * size. `reading` (schema 1.16): a page of text — size from the page format,
   * ~70 characters per line, two columns in a landscape box (`---` starts the
   * second), otherwise one centred column (utils/reading-layout).
   */
  layout?: 'box' | 'reading';
  styleRef?: string;
  style?: TextStyle;
}

export type IframeAllow = 'fullscreen' | 'autoplay' | 'encrypted-media' | 'picture-in-picture' | 'clipboard-write';

/** An embedded external page (schema 1.10+). */
export interface IframeLayer extends WidgetLayerBase {
  kind: 'iframe';
  src: string;
  title: LocalizedString;
  allow?: IframeAllow[];
  sandbox?: 'default' | 'strict' | 'none';
  lazy?: boolean;
  showOpenLink?: boolean;
}

export type WidgetLayer = DownloadLayer | AudioPlayerLayer | VideoPlayerLayer | ScrollTextLayer | IframeLayer;

/**
 * Layer kind discriminator
 */
export type LayerKind = 'image' | 'video' | 'text' | 'audio' | 'plugin' | 'hotspot' | 'button' | 'svg' | 'shape' | 'group' | 'sfx' | 'displayText' | WidgetLayerKind;

/**
 * Text styling configuration
 */
export interface TextStyle {
  /** Font family (optional) */
  font?: string;
  
  /** Font size in points (optional) */
  sizePt?: number;
  
  /** Text color (hex) (optional) */
  color?: string;
  
  /** Stroke/outline color (hex) (optional) */
  strokeColor?: string;
  
  /** Stroke width in pixels (optional) */
  strokeWidth?: number;
  
  /** Text alignment (optional) */
  align?: 'left' | 'center' | 'right';
  
  /** Font weight (optional) */
  weight?: 'normal' | 'bold' | 'lighter' | 'bolder' | number;
}

/**
 * 2D transform
 */
export interface Transform {
  /** X translation (optional) */
  translateX?: number;
  
  /** Y translation (optional) */
  translateY?: number;
  
  /** Scale factor (optional) */
  scale?: number;
  
  /** Rotation in degrees (optional) */
  rotate?: number;
  
  /** Transform origin X (0-1) (optional, default: 0.5) */
  originX?: number;
  
  /** Transform origin Y (0-1) (optional, default: 0.5) */
  originY?: number;
}

/**
 * Speech bubble with dialogue
 */
export interface SpeechBubble {
  /** Unique bubble identifier */
  id: string;
  
  /** Character ID speaking (optional) */
  characterId?: string;
  
  /** Localized speech text */
  text: LocalizedString;
  
  /** Bounding box for bubble position and size (normalized 0-1 coordinates) */
  shape: BoundingBox;
  
  /** Tail pointing configuration (optional) */
  tail?: BubbleTail;
  
  /** Bubble styling (optional) */
  style?: BubbleStyle;

  /**
   * Name of a reusable balloon preset in settings.typography.balloonPresets (schema 1.3+).
   * Merge cascade: work balloon_config -> character balloonConfig -> preset -> inline balloonConfig.
   */
  styleRef?: string;

  /** Per-bubble balloon style overrides (merged onto the styleRef preset, character, or work-level defaults) */
  balloonConfig?: BalloonConfigOverride;
  
  /** Audio asset ID for voice-over (optional) */
  audioAssetId?: AssetRef;

  /** Condition for bubble visibility (optional) */
  visibleIf?: JsonLogic;

  /**
   * When the balloon appears, in ms on its panel's clock (schema 1.10+;
   * 0 or absent = with the panel). The clock starts when the panel is shown,
   * or — on a panel with a video layer — when that video starts playing, and
   * pauses with the video. See `BubbleClockDirective`.
   */
  showAtMs?: number;
}

/**
 * Axis-aligned bounding box using normalized coordinates (0-1).
 * Used for speech bubble positioning within a panel.
 */
export interface BoundingBox {
  /** Left edge (0 = left, 1 = right) */
  x: number;
  /** Top edge (0 = top, 1 = bottom) */
  y: number;
  /** Width (fraction of container) */
  w: number;
  /** Height (fraction of container) */
  h: number;
}

/**
 * Speech bubble tail configuration
 */
export interface BubbleTail {
  /** Anchor point [x, y] (normalized 0-1) */
  anchor: [number, number];
  
  /** Target character ID or manual point (optional) */
  target?: string | [number, number];
}

/**
 * Speech bubble styling
 */
export interface BubbleStyle {
  /** Font family (optional) */
  font?: string;
  
  /** Font size in points (optional) */
  sizePt?: number;
  
  /** Bubble fill color (hex) (optional) */
  bubbleColor?: string;
  
  /** Text color (hex) (optional) */
  textColor?: string;
  
  /** Stroke/border color (hex) (optional) */
  strokeColor?: string;
  
  /** Stroke width in pixels (optional) */
  strokeWidth?: number;
}

/**
 * Balloon type discriminator
 */
export type BalloonType =
  | 'normal'
  | 'rectangle'
  | 'narrator'
  | 'cutTop'
  | 'cutTopRight'
  | 'cutTopLeft'
  | 'thought'
  | 'shout'
  | 'whisper'
  | 'connector';

/** Tail curve direction */
export type TailCurve = 'straight' | 'left' | 'right';

/** Tail configuration */
export interface TailConfig {
  enabled: boolean;
  /** 0-359 degrees (0=top, 90=right, 180=bottom, 270=left) */
  position: number;
  /** Length in pixels */
  length: number;
  curve: TailCurve;
  /** 0-1 curve intensity */
  curveAmount: number;
}

/** Border hiding configuration */
export interface HideBorderConfig {
  enabled: boolean;
  /** 0-359 degrees */
  angle: number;
  /** 10-180 degrees width */
  arc: number;
}

/**
 * Complete balloon configuration.
 * Used at work level (defaults), character level (overrides), and bubble level.
 */
export interface BalloonConfig {
  balloonType: BalloonType;
  /** 0-1 (0=rectangle, 1=ellipse) */
  cornerRadius: number;
  /** Authored width in px — the floor; with textFit 'grow' the body grows for longer text */
  maxWidth: number;
  /** Authored height in px — the floor; with textFit 'grow' the body grows for longer text */
  maxHeight: number;
  /** grow (default): the balloon grows when the text needs more room; fixed: keeps the authored size (schema 1.8.0) */
  textFit?: 'grow' | 'fixed';
  /** CSS font-family */
  fontFamily: string;
  /** Pixels */
  fontSize: number;
  /** 0-8; 0 draws no line */
  strokeWidth: number;
  /** Hex color */
  strokeColor: string;
  /** Hex color */
  fillColor: string;
  /** Hex color of the lettering (default #000000; schema 1.7.0) */
  textColor?: string;
  /** How the outline is inked (default solid; schema 1.17.0). A whisper breaks any line into dashes. */
  strokeStyle?: BalloonStrokeStyle;
  /** Soft edge in px, 0-40: the fill fades into the artwork across this band (default 0; schema 1.17.0) */
  fillFade?: number;
  /** Fill opacity 0-1; line and lettering stay opaque (default 1; schema 1.17.0) */
  fillOpacity?: number;
  tail: TailConfig;
  hideBorder: HideBorderConfig;
}

/** Line style of a balloon (schema 1.17.0 `strokeStyle`), independent of the balloon type. */
export type BalloonStrokeStyle = 'solid' | 'dashed' | 'dotted' | 'brush' | 'rough' | 'none';

/**
 * Partial balloon config for character-level and bubble-level overrides.
 */
export type BalloonConfigOverride = Partial<BalloonConfig> & {
  tail?: Partial<TailConfig>;
  hideBorder?: Partial<HideBorderConfig>;
};

/**
 * Interactive hotspot
 */
export interface Hotspot {
  /** Unique hotspot identifier */
  id: string;

  /** Hotspot shape definition */
  shape: HotspotShape;

  /** Localized label */
  label: LocalizedString;

  /** Localized accessibility label (optional, overrides label for screen readers) */
  ariaLabel?: LocalizedString;

  /**
   * How readers see it (schema 1.7.0): `area` = invisible click area, `button` = the
   * label shown as a button, `auto` (default) = button when the panel's goTo hotspots
   * lead to two or more panels (a choice), else area.
   */
  display?: 'auto' | 'button' | 'area';

  /** Action to perform when activated */
  action: HotspotAction;

  /** Condition for hotspot visibility (optional) */
  visibleIf?: JsonLogic;
}

/**
 * Hotspot shape
 */
export type HotspotShape =
  | HotspotRect
  | HotspotCircle
  | HotspotPolygon;

/**
 * Rectangular hotspot
 */
export interface HotspotRect {
  type: 'rect';
  
  /** X position (normalized 0-1) */
  x: number;
  
  /** Y position (normalized 0-1) */
  y: number;
  
  /** Width (normalized 0-1) */
  w: number;
  
  /** Height (normalized 0-1) */
  h: number;
}

/**
 * Circular hotspot
 */
export interface HotspotCircle {
  type: 'circle';
  
  /** Center X (normalized 0-1) */
  cx: number;
  
  /** Center Y (normalized 0-1) */
  cy: number;
  
  /** Radius (normalized 0-1) */
  r: number;
}

/**
 * Polygonal hotspot
 */
export interface HotspotPolygon {
  type: 'polygon';
  
  /** Array of points [x, y] (normalized 0-1) */
  points: [number, number][];
}

/**
 * Hotspot action (discriminated union matching the schema's HotspotAction oneOf)
 */
export type HotspotAction =
  | HotspotGoToAction
  | HotspotSetVariablesAction
  | HotspotOpenExtrasAction
  | HotspotOpenModalAction
  | HotspotPluginEventAction;

/**
 * Navigate to another panel, optionally applying mutations and a transition
 */
export interface HotspotGoToAction {
  type: 'goTo';

  /** Target panel ID: any panel of the work, including one in another chapter */
  to: string;

  /** Variable mutations applied before navigating (optional) */
  mutations?: Mutation[];

  /** Transition to use (optional) */
  transition?: Transition;
}

/**
 * Apply variable mutations without navigating
 */
export interface HotspotSetVariablesAction {
  type: 'setVariables';

  /** Variable mutations to apply */
  mutations: Mutation[];
}

/**
 * Open the extras viewer at a specific item
 */
export interface HotspotOpenExtrasAction {
  type: 'openExtras';

  /** Extras item ID to open */
  extrasId: string;
}

/**
 * Open a simple modal with localized title and content
 */
export interface HotspotOpenModalAction {
  type: 'openModal';

  /** Localized modal title */
  title: LocalizedString;

  /** Localized modal body text */
  content: LocalizedString;
}

/**
 * Dispatch an event to a plugin
 */
export interface HotspotPluginEventAction {
  type: 'pluginEvent';

  /** Target plugin ID */
  pluginId: string;

  /** Event name */
  event: string;

  /** Event payload (optional) */
  payload?: unknown;
}

/**
 * The subset of Panel a variant may override (schema `PanelPartial`).
 * Variants do not recurse, so `variants` itself is excluded; every
 * present property REPLACES the base panel's value wholesale.
 */
export type PanelPartial = Partial<Omit<Panel, 'variants'>>;

/**
 * Panel variant based on conditions. Variants are evaluated in
 * manifest order; the first whose `when` matches the variable context
 * applies.
 */
export interface PanelVariant {
  /** Unique variant identifier */
  id: string;

  /** Condition for this variant to apply */
  when: JsonLogic;

  /** Property overrides for this variant */
  overrides: PanelPartial;
}

/**
 * Plugin instance configuration
 */
export interface PluginInstance {
  /** Plugin type identifier */
  pluginType: string;
  
  /** Plugin instance ID */
  instanceId: string;
  
  /** Plugin-specific configuration (optional) */
  config?: Record<string, unknown>;
  
  /** Payload asset ID (optional) */
  payloadAssetId?: AssetRef;
}

/**
 * Normalized rectangle (coordinates 0-1)
 */
export interface NormalizedRect {
  /** X position (0-1) */
  x: number;
  
  /** Y position (0-1) */
  y: number;
  
  /** Width (0-1) */
  w: number;
  
  /** Height (0-1) */
  h: number;
}

/**
 * Normalized point (coordinates 0-1)
 */
export type NormalizedPoint = [number, number];

/**
 * JSON Logic expression (generic)
 */
export type JsonLogic = boolean | number | string | null | JsonLogicExpression | JsonLogicExpression[];

/**
 * JSON Logic expression object
 */
export type JsonLogicExpression = Record<string, unknown>;

/**
 * Variable mutation
 */
export interface Mutation {
  /** Mutation operation */
  op: 'set' | 'increment' | 'decrement' | 'toggle' | 'append' | 'remove';
  
  /** Variable identifier */
  var: string;
  
  /** Value for the operation (optional, depends on op) */
  value?: unknown;
}
