/**
 * PanelWave Manifest Type Definitions
 * Based on schema version 1.0
 */

// Import types from other modules
import type {
  Panel,
  PanelBorderSettings,
  BalloonConfig,
  BalloonConfigOverride,
  TextStyle,
  VideoPlayMode,
  VideoStartMode,
} from './panel.types';
import type { SfxStyle, SfxStyleOverride } from '../utils/comic-sfx';
import type { DisplayStyle, DisplayStyleOverride } from '../utils/display-text';
import type { Graph } from './graph.types';
import type { Assets } from './asset.types';
import type { Variables } from './variable.types';
import type { CanvasLayout, CameraMove } from './canvas.types';

/**
 * Root manifest structure for a PanelWave graphic novel
 */
export interface PanelWaveManifest {
  /** PanelWave header with version and schema information */
  panelwave: PanelwaveHeader;
  
  /** Metadata about the work */
  meta: Meta;
  
  /** Asset catalog and base URLs (optional) */
  assets?: Assets;
  
  /** Variable definitions for state management (optional) */
  variables?: Variables;
  
  /** Global settings for UI and behavior (optional) */
  settings?: Settings;
  
  /** Array of chapters containing panels and flow graphs */
  chapters: Chapter[];
  
  /** Extra content like covers, character sheets, bonus art (optional) */
  extras?: Extras;
  
  /** Paywall and entitlement rules (optional) */
  paywall?: Paywall;
  
  /** Analytics and tracking configuration (optional) */
  tracking?: Tracking;
  
  /** UI customization settings (optional) */
  ui?: UISettings;

  /** Where the work lives and how channels may present it (schema 1.15.0, optional; not rendered yet) */
  distribution?: Distribution;

  /** The work's source list, cited from `Panel.footnotes` (schema 1.17.0, optional) */
  sources?: ManifestSource[];

  /** The page from the creator after the last panel (schema 1.24.0, optional) */
  closing?: Closing;

  /** Custom extension properties starting with x- */
  [key: `x-${string}`]: unknown;
}

/**
 * One entry of the work's source list (schema 1.17.0 `Source`).
 */
export interface ManifestSource {
  id: string;
  /** Short form, e.g. 'Author 2024' (not localized). */
  name?: string;
  /** Full citation per language (scroll-text Markdown subset). */
  citation: LocalizedString;
  /** http(s) link. */
  url?: string;
  [key: `x-${string}`]: unknown;
}

/**
 * PanelWave header with version information
 */
export interface PanelwaveHeader {
  /** Semantic version (e.g., "1.0.0") */
  version: string;
  
  /** URL to the JSON schema for this version */
  schema: string;
  
  /** Optional generator information */
  generator?: string;
}

/**
 * Metadata about the graphic novel work
 */
export interface Meta {
  /** Unique identifier for this work */
  id: string;
  
  /** Localized title */
  title: LocalizedString;
  
  /** Localized description (optional) */
  description?: LocalizedString;
  
  /** Array of creators with roles (optional) */
  creators?: Creator[];
  
  /** Publisher name (optional) */
  publisher?: string;
  
  /** Series name (optional) */
  series?: string;
  
  /** Issue designation (optional) */
  issue?: string;
  
  /** Release date in ISO format (YYYY-MM-DD) (optional) */
  release_date?: string;
  
  /** Age rating (e.g., "13+", "16+") (optional) */
  age_rating?: string;
  
  /** Array of tags for categorization (optional) */
  tags?: string[];
  
  /** List of supported locale codes */
  locales: LocaleCode[];
  
  /** Default locale for fallback */
  default_locale: LocaleCode;
  
  /** Cover image asset ID or URL (optional) */
  cover?: string;
  
  /** Character definitions (optional) */
  characters?: Character[];
  
  /** Content warning definitions (optional) */
  content_warnings?: ContentWarning[];

  /** Voices from a voice library the work's audio uses, with their owners (schema 1.19; listed in the sound credits) */
  voice_credits?: VoiceCredit[];

  // --- Distribution metadata (schema 1.15.0, all optional; carried, not rendered yet) ---
  /** Subtitle */
  subtitle?: LocalizedString;
  /** Short synopsis; `description` stays the long text */
  synopsis?: LocalizedString;
  format?: 'comic' | 'manga' | 'manhwa' | 'manhua' | 'webtoon' | 'graphic_novel' | 'comic_strip' | 'bande_dessinee' | 'fumetti' | 'other';
  publication_type?: 'serialized' | 'one_shot' | 'anthology' | 'web_original' | 'print_original';
  release_kind?: 'issue' | 'chapter' | 'episode' | 'volume' | 'graphic_novel' | 'collected_edition' | 'one_shot' | 'special' | 'anthology' | 'other';
  /** Genre codes (PanelWave vocabulary), at most 5 */
  genres?: { code: string; primary?: boolean }[];
  /** Keywords per locale, at most 7 each */
  keywords?: Record<LocaleCode, string[]>;
  /** Age rating; `age_rating` carries the same code */
  rating?: { code: 'E' | 'T' | 'M' | 'A'; min_age?: number; regional?: { region: string; system: string; rating: string }[]; warnings?: string[] };
  /** The series this work belongs to; `series` stays */
  series_info?: { id: string; title: LocalizedString; number?: number; display?: string; volume?: string; url?: string };
  identifiers?: { system: string; value: string; edition?: string }[];
  publisher_info?: { name?: string; imprint?: string; url?: string; country?: string };
  license_info?: { code: string; url?: string };
  original_language?: LocaleCode;
  translation?: { is_translation?: boolean; translators?: string[] };
  /** Per craft area: none | assisted | generated_edited | generated; `statement` is the optional public line */
  ai_disclosure?: { declared: boolean; areas?: Record<string, 'none' | 'assisted' | 'generated_edited' | 'generated'>; tools?: string; statement?: LocalizedString; declared_at?: string };
  /** Computed when a release is frozen */
  facts?: { chapter_count?: number; panel_count?: number; page_count?: number; reading_minutes?: number; features?: string[]; content_hash?: string };
}

/**
 * Top-level `distribution` (schema 1.15.0): canonical address, the author's
 * terms, checkout, editions. Players carry it; use comes with embed protocol 4.
 */
export interface Distribution {
  canonical?: string;
  listing?: { id: string; channel: string };
  terms?: {
    listing?: 'listed_channels' | 'open';
    embedding?: 'anywhere' | 'listed_channels';
    purchase?: { checkout?: string; min_price?: number; max_channel_fee_bps?: number };
    preview?: 'as_paywall';
    attribution?: string;
    contact?: string;
  };
  checkout?: { provider?: string; url?: string };
  unlock?: { url?: string };
  editions?: { locale: LocaleCode; url: string }[];
  integrity?: { algorithm?: 'sha256'; manifest?: string; signature?: string; keyId?: string };
  [key: `x-${string}`]: unknown;
}

/** Share buttons of the closing page: the share dialog's set. `native` = the device's share sheet. */
export type ClosingShareTarget = 'twitter' | 'facebook' | 'reddit' | 'email' | 'copy' | 'qr' | 'native';

/** Something a supporter gets (schema 1.24.0 `ClosingPerk`). */
export interface ClosingPerk {
  text: LocalizedString;
  state?: 'available' | 'in_production';
  expected?: LocalizedString;
  productId?: string;
  [key: `x-${string}`]: unknown;
}

/** One support step: what a supporter gets from an amount on (`from` 0 = any amount). */
export interface ClosingTier {
  from: number;
  title?: LocalizedString;
  /** Link mode: a payment page of its own for this step. */
  url?: string;
  perks?: ClosingPerk[];
  [key: `x-${string}`]: unknown;
}

/** The support section (schema 1.24.0 `ClosingSupport`). Amounts in major units of `currency`. */
export interface ClosingSupport {
  mode?: 'link' | 'checkout';
  url?: string;
  headline?: LocalizedString;
  body?: LocalizedString;
  button?: LocalizedString;
  note?: LocalizedString;
  currency?: string;
  amounts?: number[];
  suggested?: number;
  min?: number;
  max?: number;
  tiers?: ClosingTier[];
  [key: `x-${string}`]: unknown;
}

export interface ClosingShare {
  headline?: LocalizedString;
  text?: LocalizedString;
  targets?: ClosingShareTarget[];
  [key: `x-${string}`]: unknown;
}

export interface ClosingNewsletter {
  mode?: 'link' | 'form';
  url?: string;
  headline?: LocalizedString;
  body?: LocalizedString;
  button?: LocalizedString;
  consent?: LocalizedString;
  privacyUrl?: string;
  [key: `x-${string}`]: unknown;
}

export interface ClosingFeedback {
  mode?: 'link' | 'form';
  /** https or mailto. */
  url?: string;
  headline?: LocalizedString;
  body?: LocalizedString;
  button?: LocalizedString;
  rating?: 'none' | 'stars';
  [key: `x-${string}`]: unknown;
}

export interface ClosingLink {
  label: LocalizedString;
  url: string;
  [key: `x-${string}`]: unknown;
}

export interface ClosingMadeWith {
  /** Default true. */
  show?: boolean;
  text?: LocalizedString;
  [key: `x-${string}`]: unknown;
}

/**
 * Top-level `closing` (schema 1.24.0): a page from the creator after the last
 * panel. Not a panel: no graph node, page or page number. Sections in a fixed
 * order: message → support → share → newsletter → feedback → links → madeWith.
 */
export interface Closing {
  headline?: LocalizedString;
  body?: LocalizedString;
  support?: ClosingSupport;
  share?: ClosingShare;
  newsletter?: ClosingNewsletter;
  feedback?: ClosingFeedback;
  links?: ClosingLink[];
  madeWith?: ClosingMadeWith;
  [key: `x-${string}`]: unknown;
}

/**
 * Creator with role information
 */
export interface Creator {
  /** Role (e.g., "writer", "artist", "colorist") */
  role: string;
  
  /** Creator's name */
  name: string;
  
  /** URL to creator's website or profile (optional) */
  url?: string;

  /** Craft role code (schema 1.15.0); `role` stays the display text */
  role_code?: string;
}

/**
 * Character definition
 */
export interface Character {
  /** Unique character identifier */
  id: string;
  
  /** Localized character name */
  name: LocalizedString;
  
  /** Localized character description (optional) */
  description?: LocalizedString;
  
  /** Character images by type (e.g., "portrait", "full-body") (optional) */
  images?: Record<string, string>;
  
  /** Voice synthesis configuration (optional) */
  voice?: {
    /** Voice provider (e.g., "elevenlabs", "custom") */
    provider: 'elevenlabs' | 'custom';
    
    /** Provider-specific voice ID */
    voiceId: string;
  };
  
  /** Per-character balloon style overrides (merged onto work-level defaults) */
  balloonConfig?: BalloonConfigOverride;
}

/**
 * Content warning definition
 */
/** A voice from a voice library, credited with the person who shared it (`meta.voice_credits`, schema 1.19). */
export interface VoiceCredit {
  /** The voice's name in the library */
  name: string;
  /** Who shared the voice, as the library names them, e.g. a social handle */
  owner?: string;
  /** The owner's public page */
  url?: string;
  /** The library, e.g. "ElevenLabs Voice Library" */
  library?: string;
  /** The languages whose audio uses the voice; absent = all */
  locales?: LocaleCode[];
}

export interface ContentWarning {
  /** Unique warning identifier */
  id: string;
  
  /** Localized warning label */
  label: LocalizedString;
  
  /** Whether to blur content by default (optional, default: false) */
  defaultBlur?: boolean;
}

/**
 * Sequence audio track that spans multiple panels
 */
export interface SequenceAudioTrack {
  /** Unique identifier for this audio track */
  id: string;
  
  /** Human-readable identifier */
  friendlyId: string;
  
  /** Display name for the track (optional) */
  name?: string;
  
  /** Reference to audio asset */
  assetId: string;
  
  /** Role/category of the audio track */
  role: 'ambient' | 'music' | 'voiceover' | 'sfx';
  
  /** Optional format filter (null = applies to all formats) */
  format?: 'tablet-portrait' | 'mobile-portrait' | 'bigscreen-landscape' | null;
  
  /** Start time in milliseconds relative to chapter/sequence start */
  startTime: number;
  
  /** Duration in milliseconds */
  duration: number;
  
  /** Volume/gain level (0.0 = silent, 1.0 = normal, 2.0 = double) */
  volume?: number;
  
  /** Whether the track should loop */
  loop?: boolean;
  
  /** Fade-in duration in milliseconds */
  fadeIn?: number;
  
  /** Fade-out duration in milliseconds */
  fadeOut?: number;
  
  /** Playback speed multiplier */
  playbackRate?: number;
  
  /** Whether the track is muted */
  muted?: boolean;
  
  /** Optional explicit panel range start */
  startPanelId?: string;
  
  /** Optional explicit panel range end (span 'work': may be in a later chapter) */
  endPanelId?: string;

  /**
   * How long the track lasts, as authored (format 1.8.0, additive; default
   * 'custom'): 'page' / 'chapter' = that panel range, 'work' = keeps playing
   * across chapter boundaries until endPanelId (else the last panel).
   */
  span?: 'custom' | 'page' | 'chapter' | 'work';
}

/**
 * Chapter containing panels and navigation graph
 */
export interface Chapter {
  /** Unique chapter identifier */
  id: string;

  /**
   * CMS database chapter UUID (schema: optional, not needed for playback).
   * Stable across chapter reordering, so chapter embeds may address a
   * chapter by it (`chapterScope`).
   */
  chapterId?: string;
  
  /** Localized chapter title (optional) */
  title?: LocalizedString;

  /**
   * Whether the chapter counts in the chapter numbering (schema 1.22+;
   * default true). false for a prologue or an interlude: text blocks'
   * `{chapter.number}` skips it, and a role naming the number is left out.
   */
  numbered?: boolean;
  
  /** Page layouts for multi-panel views (optional) */
  pages?: Page[];
  
  /** Dictionary of panels by ID */
  panels: Record<string, Panel>;
  
  /** Navigation graph defining flow between panels */
  graph: Graph;

  /** Sequence audio tracks that span multiple panels (optional) */
  sequenceAudioTracks?: SequenceAudioTrack[];

  /**
   * Infinite-canvas layout placing this chapter's panels on one continuous
   * world-space plane (schema 1.4+). Chapters without it render in
   * panel/page view as before.
   */
  canvas?: CanvasLayout;
}

/**
 * Page layout for displaying multiple panels
 */
export interface Page {
  /** Unique page identifier */
  id: string;

  /** Localized page title (optional) */
  title?: LocalizedString;

  /** Layout configuration */
  layout: PageLayout;

  /** Reading order of panels on this page */
  readingOrder: string[];

  /**
   * Reading arrows (schema 1.23.0): each leads from a panel to the one that
   * follows it in `readingOrder`. Drawn where a whole page is shown.
   */
  readingArrows?: ReadingArrow[];

  /** Transition effects for entering and leaving this page (optional) */
  transitions?: {
    /** Transition effect when entering this page */
    in?: Transition;

    /** Transition effect when leaving this page */
    out?: Transition;
  };

  /** Visual properties of the page (optional) */
  visual?: PageVisual;
}

/**
 * An arrow from a panel to the next one of the page (schema 1.23.0
 * `ReadingArrow`). Where it points follows from the page's `readingOrder`.
 */
export interface ReadingArrow {
  /** The panel the arrow leaves. */
  from: string;
  /** Moved from its automatic place, as fractions of the page width and height (−1…1). */
  offset?: [number, number];
  /** Direction in degrees clockwise from "to the right"; absent = towards the next panel. */
  angle?: number;
  /** Factor on the work's arrow size, 0.5–3. */
  scale?: number;
}

/**
 * The look of a work's reading arrows (schema 1.23.0 `ReadingArrowStyle`).
 * Format defaults: `arrow`, `clean`, size 3.5, `#ffffff` with a `#000000`
 * outline of 2.
 */
export interface ReadingArrowStyle {
  shape?: 'arrow' | 'chevron' | 'triangle';
  line?: 'clean' | 'hand-drawn';
  /** Length as a percentage of the page's shorter side, 1–10. */
  size?: number;
  /** CSS hex colours. */
  color?: string;
  outlineColor?: string;
  /** Px of the page's output-format frame, 0–10. */
  outlineWidth?: number;
}

/**
 * Visual properties of a page (schema Page.visual)
 */
export interface PageVisual {
  /**
   * Page background color (CSS hex) — the space between and around the
   * panels. Falls back to settings.typography.default_page_bg_color.
   */
  background_color?: string;

  /** Background image asset ID or URI */
  background_image?: string;

  /** Background texture asset ID or URI */
  background_texture?: string;

  /** Page margins in pixels */
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
}

/**
 * Page layout configuration
 */
export interface PageLayout {
  /** Target output format */
  format: OutputFormat;
  
  /** Reference canvas size for CMS editor UI only (optional) */
  canvasSize?: {
    /** Canvas width in pixels */
    width: number;
    
    /** Canvas height in pixels */
    height: number;
  };
  
  /** Optional grid visual helper for CMS editor */
  gridHelper?: {
    /** Number of columns */
    cols: number;
    
    /** Number of rows */
    rows: number;
    
    /** Show grid in editor */
    visible: boolean;
    
    /** Enable snap-to-grid */
    snapEnabled: boolean;
    
    /** Snap threshold in normalized units (0.01 = 1%) */
    snapDistance: number;
  };
  
  /** Panel placements with absolute positioning */
  placements: PanelPlacement[];
}

/**
 * Panel placement with flexible absolute positioning. `x`/`y`/`w`/`h` is the
 * panel's IMAGE BOX (the artwork's aspect ratio, normalized to the page); the
 * optional `vx`/`vy`/`vw`/`vh` quartet is the FRAME the page shows (schema
 * 1.13): `(x + vx·w, y + vy·h, vw·w, vh·h)`. The frame must lie on the page,
 * the box may not — that is how an author enlarges and moves the artwork
 * behind a fixed frame. See utils/placement-frame.
 */
export interface PanelPlacement {
  /** Panel ID to place */
  panelId: string;

  /** Left edge of the image box (normalized to the page width; −9 … 1 since 1.13) */
  x: number;

  /** Top edge of the image box (normalized to the page height; −9 … 1 since 1.13) */
  y: number;

  /** Width of the image box (1 = the page width; up to 10 since 1.13) */
  w: number;

  /** Height of the image box (1 = the page height; up to 10 since 1.13) */
  h: number;
  
  /** Z-index for overlapping panels (higher = on top) */
  z?: number;
  
  /** Rotation in degrees (clockwise, -180 to 180) */
  r?: number;
  
  /** Transform origin point for rotation */
  origin?: {
    /** X origin (0 = left, 0.5 = center, 1 = right) */
    x: number;
    
    /** Y origin (0 = top, 0.5 = center, 1 = bottom) */
    y: number;
  };
  
  /** Frame: left edge of the visible window as a fraction of the box (`vx + vw ≤ 1`). Omitted = whole box. */
  vx?: number;

  /** Frame: top edge of the visible window as a fraction of the box (`vy + vh ≤ 1`). */
  vy?: number;

  /** Frame width as a fraction of the box (zooming the artwork lowers it and raises `w`). */
  vw?: number;

  /** Frame height as a fraction of the box. */
  vh?: number;
}

/**
 * Settings for global UI and preloading behavior
 */
export interface Settings {
  /** Typography and global styling defaults */
  typography?: {
    /** Default font family */
    default_font?: string;
    /** Default font size in points */
    default_font_size?: number;
    /** Default page background color */
    default_page_bg_color?: string;
    /** Default balloon styling for all speech bubbles in this work */
    balloon_config?: BalloonConfig;
    /**
     * The work's panel border (schema 1.14.0): drawn around every panel unless
     * `Panel.border` overrides a field. Absent = the format default
     * (#000000, 2, solid, radius 0).
     */
    panel_border_style?: PanelBorderSettings;
    /** The look of the work's reading arrows (schema 1.23.0). */
    reading_arrow_style?: ReadingArrowStyle;
    /**
     * Named reusable text style presets (schema 1.3+).
     * Referenced by TextLayer.styleRef; inline `style` fields win over the preset.
     */
    textStyles?: Record<string, TextStyle>;
    /**
     * Named reusable balloon style presets (schema 1.3+).
     * Referenced by SpeechBubble.styleRef; merged as
     * work balloon_config -> character balloonConfig -> preset -> inline balloonConfig.
     */
    balloonPresets?: Record<string, BalloonConfigOverride>;
    /** The work's base style for sound effects (schema 1.18+): what all of them share. */
    sfx_style?: SfxStyle;
    /**
     * The work's named sound-effect styles (schema 1.18+), referenced by
     * SfxLayer.styleRef: format default -> sfx_style -> sfxStyles[styleRef] -> the layer's style.
     */
    sfxStyles?: Record<string, SfxStyleOverride>;
    /** The work's base style for text blocks (schema 1.22+). */
    display_style?: DisplayStyle;
    /**
     * The work's text panel sheet (schema 1.22+): named designs referenced by
     * DisplayTextLayer.styleRef: format default -> display_style ->
     * displayStyles[styleRef] -> the layer's style.
     */
    displayStyles?: Record<string, DisplayStyleOverride>;
  };
  
  /** UI defaults (optional) */
  ui?: UIDefaults;
  
  /** Preloading strategy (optional) */
  preload?: PreloadSettings;
  
  /** Output format presets (optional) */
  outputPresets?: Record<string, OutputPreset>;
}

/**
 * UI default settings
 */
export interface UIDefaults {
  /** Enable manga reading mode (right-to-left) (optional, default: false) */
  mangaMode?: boolean;
  
  /** Enable autoplay by default (optional, default: false) */
  autoplayDefault?: boolean;
  
  /** Seconds per panel in autoplay mode (optional) */
  secondsPerPanel?: number;
  
  /** Show speech bubbles by default (optional, default: true) */
  speechDefault?: boolean;
  
  /** Enable audio by default (optional, default: true) */
  audioDefault?: boolean;
  
  /** Enable SFX by default (optional, default: true) */
  sfxDefault?: boolean;

  /**
   * Spoken lines on by default (optional, default: false; schema 1.12+): seeds
   * the reader's Voices toggle — speech-bubble audio and voiceover tracks.
   */
  voicesDefault?: boolean;

  /**
   * Footnote marks shown by default (optional, default: true; schema 1.17+):
   * seeds the reader's Footnotes toggle.
   */
  footnotesDefault?: boolean;

  /**
   * Spoken panel descriptions on by default (optional, default: false; schema
   * 1.19+): seeds the reader's Describe-panels toggle, an audio-described edition.
   */
  descriptionsDefault?: boolean;

  /**
   * Balloon size a reader starts with in panel view (optional, default
   * 'normal'; schema 1.20+), for low-vision readers: `large` keeps lettering at
   * least 18 CSS px on screen, `extra-large` at least 26 px. Only in panel view
   * on screens that are not phones.
   */
  balloonSizeDefault?: 'normal' | 'large' | 'extra-large';

  /**
   * Offer the reader's Balloon size switch on tablets and larger (optional,
   * default true; schema 1.20+). False: no switch, `balloonSizeDefault`
   * applies and the reader's stored choice is not used in this work.
   */
  showBalloonSizeToggle?: boolean;

  /** Enable scrolling mode by default (optional, default: true) */
  scrollingDefault?: boolean;

  /** Work-level default VideoLayer playback mode (schema 1.1+, default 'once') */
  videoPlayModeDefault?: VideoPlayMode;

  /** Work-level default VideoLayer start trigger (schema 1.1+, default 'on-view') */
  videoStartModeDefault?: VideoStartMode;

  /** Work-level default for VideoLayer muted state (schema 1.1+, default true) */
  videoMutedDefault?: boolean;
}

/**
 * Preload configuration
 */
export interface PreloadSettings {
  /** Preload strategy */
  strategy?: 'none' | 'lookahead' | 'aggressive';
  
  /** Number of panels to preload ahead (optional, default: 2) */
  panelsAhead?: number;
  
  /** Maximum concurrent preload requests (optional, default: 4) */
  maxConcurrent?: number;
}

/**
 * Output format preset configuration
 */
export interface OutputPreset {
  /** Allow panel view mode */
  panelView?: boolean;

  /** Allow page view mode */
  pageView?: boolean;

  /**
   * Enable infinite-canvas view for this format (schema 1.4+, default false).
   * Canvas view renders only when this is true AND the chapter has a canvas;
   * otherwise the player falls back to panel view.
   */
  canvasView?: boolean;

  /** Default transition for this format (optional) */
  defaultTransition?: Transition;

  /** Default camera move for edges without an explicit cameraMove (schema 1.4+). */
  defaultCameraMove?: CameraMove;

  /**
   * Offer vertical scroll view (schema 1.20+, default false). Read from the
   * preset of the screen's home format (`mobile-portrait` on phones,
   * `tablet-portrait` on tablets), whatever page sequence is active.
   */
  scrollView?: boolean;

  /** Vertical scroll view (schema 1.20+): gap between panels as a share of the strip width, 0–0.5 (default 0.05). */
  scrollGap?: number;

  /** Vertical scroll view (schema 1.20+): the view a new reader starts in (default `ask`). */
  startView?: 'ask' | 'page' | 'scroll';
}

/**
 * Extras collection (covers, bonus content, etc.)
 */
export interface Extras {
  /** Cover image(s) (optional) */
  cover?: ExtraItem;
  
  /** Alternative cover(s): one block, or several (array form, schema 1.6+) */
  alt_cover?: ExtraItem | ExtraItem[];
  
  /** Character sheets (optional) */
  character_sheets?: ExtraItem[];
  
  /** Author information (optional) */
  author_info?: ExtraItem;
  
  /** Author interviews (optional) */
  author_interviews?: ExtraItem[];
  
  /** Bonus artwork (optional) */
  bonus_art?: ExtraItem[];
  
  /** Fan art (optional) */
  fan_art?: ExtraItem[];
  
  /** Behind-the-scenes content (optional) */
  behind_the_scenes?: ExtraItem[];
  
  /** Custom extras */
  [key: string]: ExtraItem | ExtraItem[] | undefined;
}

/**
 * Extra content item
 */
export interface ExtraItem {
  /** Unique identifier */
  id: string;
  
  /** Localized title (optional) */
  title?: LocalizedString;
  
  /** Images for this extra (optional) */
  images?: ExtraImage[];
  
  /** Localized text content (optional) */
  text?: LocalizedString;
  
  /** Whether this extra can be shared (optional) */
  shareable?: boolean;
  
  /** Whether this extra is behind a paywall (optional) */
  gated?: boolean;

  /** Character sheets: the character shown (first of characterIds for ensemble sheets) */
  characterId?: string;

  /** Character sheets: all characters shown on an ensemble sheet (schema 1.6+) */
  characterIds?: string[];

  /** Custom extension properties starting with x- (format 1.7+) */
  [key: `x-${string}`]: unknown;
}

/**
 * Image in an extra item
 */
export interface ExtraImage {
  /** Asset ID */
  assetId: string;
  
  /** Localized caption (optional) */
  caption?: LocalizedString;
}

/**
 * Paywall and entitlement configuration
 */
export interface Paywall {
  /** Array of paywall rules */
  rules?: PaywallRule[];

  /**
   * Display info for the products / subscription tiers the rules reference by
   * id (format 1.6) — labels, descriptions and prices of the Buy / Subscribe
   * options (optional)
   */
  products?: PaywallProduct[];
}

/**
 * One product or subscription tier from the host's catalogue (format 1.6).
 * Informational: the rules decide what unlocks what.
 */
export interface PaywallProduct {
  /** Id referenced by requiredProductIds / requireEntitlement / subscriptionTiers */
  id: string;

  /** Localized product name (optional) */
  name?: LocalizedString;

  /** Localized product description (optional) */
  description?: LocalizedString;

  /** Display price (optional) */
  price?: {
    amount: number;
    currency: string;
  };

  /** One-time purchase or subscription tier (optional, informational) */
  type?: 'purchase' | 'subscription';
}

/**
 * Paywall rule
 */
export interface PaywallRule {
  /** Rule identifier (CMS-exported rules always carry one) */
  id?: string;

  /** Scope of the rule */
  scope: 'work' | 'chapter' | 'panel' | 'extras';

  /** Reference ID (chapter ID or panel ID) (optional) */
  refId?: string;

  /** Required entitlement type (original format; free-form in the schema) */
  requireEntitlement?: string;

  /** Number of preview panels allowed (original format) (optional) */
  previewPanels?: number;

  /** Minimum age for an age gate (original format) (optional) */
  ageGate?: number;

  /** Human-friendly rule name (CMS) (optional) */
  name?: string;

  /** Rule description (CMS) (optional) */
  description?: string;

  /** CMS entitlement kind: free | subscription | purchase | age_gate (optional) */
  entitlementType?: string;

  /** Tiers that satisfy a subscription rule; empty/absent = any tier (optional) */
  subscriptionTiers?: string[];

  /** Products that unlock a purchase rule, any one suffices (format 1.6); absent = requireEntitlement key / any purchase (optional) */
  requiredProductIds?: string[];

  /** Embedded price for display in the paywall overlay (CMS) (optional) */
  price?: {
    amount: number;
    currency: string;
  };

  /** Minimum age for an age_gate rule (CMS) (optional) */
  minimumAge?: number;

  /** Free-preview length in panels, in reading order (CMS) (optional) */
  previewPanelCount?: number;

  /** Panels gated by a panel-scoped rule (CMS) (optional) */
  targetPanelIds?: string[];
}

/**
 * Tracking and analytics configuration
 */
export interface Tracking {
  /** Whether tracking is enabled */
  enabled?: boolean;
  
  /** Consent configuration (optional) */
  consent?: {
    /** Whether consent is required before tracking */
    required: boolean;
    
    /** Default opt-in state */
    defaultOptIn: boolean;
  };
  
  /** Whitelist of allowed event types (optional) */
  eventWhitelist?: string[];
  
  /** Analytics endpoint URL (optional) */
  endpoint?: string;
}

/**
 * Work-wide look of the reader-facing widgets (schema 1.10+ `ui.theme`).
 */
export interface UITheme {
  /** Built-in default palette (default `dark`); `auto` follows prefers-color-scheme. */
  mode?: 'light' | 'dark' | 'auto';
  colors?: import('./panel.types').ThemeColors;
  fonts?: {
    ui?: { family: string; fallback?: string };
    body?: { family: string; fallback?: string };
  };
  shape?: {
    /** CSS px 0–32 (default 12) */
    radius?: number;
    /** CSS px 0–4 (default 1) */
    borderWidth?: number;
    shadow?: 'none' | 'soft' | 'hard';
  };
  density?: 'regular' | 'compact';
}

/**
 * UI customization settings
 */
export interface UISettings {
  /** Widget theme (schema 1.10+) */
  theme?: UITheme;

  /** Branding configuration (optional) */
  branding?: {
    /** Primary brand color (hex) */
    primaryColor?: string;
    
    /** Accent color (hex) */
    accentColor?: string;
    
    /** Brand logo asset ID or URL */
    logo?: string;
  };
  
  /** Control visibility configuration (optional) */
  controls?: {
    /** Show language toggle */
    showLanguageToggle?: boolean;
    
    /** Show autoplay toggle */
    showAutoplayToggle?: boolean;
    
    /** Show SFX toggle */
    showSfxToggle?: boolean;

    /** Show speech-bubble toggle */
    showSpeechToggle?: boolean;

    /** Show the Voices toggle (schema 1.12+) */
    showVoicesToggle?: boolean;

    /** Show the Footnotes toggle (schema 1.17+; only for works with footnotes) */
    showFootnotesToggle?: boolean;

    /** Show the Describe-panels toggle (schema 1.19+, default false: set when panels have spoken descriptions) */
    showDescriptionsToggle?: boolean;
  };
}

/**
 * Localized string dictionary
 */
export type LocalizedString = Record<LocaleCode, string>;

/**
 * Locale code (BCP-47 format)
 */
export type LocaleCode = string;

/**
 * Output format identifier
 */
export type OutputFormat =
  | 'flex-landscape'
  | 'mobile-portrait'
  | 'bigscreen-landscape'
  | 'a4-portrait'
  | 'a4-landscape'
  | 'us-portrait'
  | 'us-landscape'
  | 'video-16-9';

/**
 * Transition effect between panels
 */
export interface Transition {
  /** Transition type */
  type?: 'none' | 'cut' | 'fade' | 'slide' | 'zoom' | 'push' | 'cover';
  
  /** Direction for directional transitions (optional) */
  dir?: 'left' | 'right' | 'up' | 'down';
  
  /** Duration in milliseconds (optional) */
  durationMs?: number;
  
  /** Easing function (optional) */
  easing?: 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';
}

/**
 * Panel reference type
 */
export type PanelRef = string;

/**
 * Asset reference type
 */
export type AssetRef = string;
