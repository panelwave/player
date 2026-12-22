/**
 * Viewport Component
 * Main rendering container for panels with pan/zoom support
 */

import {
  AfterViewInit,
  Component,
  Input,
  Output,
  EventEmitter,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  HostListener,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  inject,
} from '@angular/core';

import { LayerRendererComponent } from '../layer-renderer/layer-renderer.component';
import { PanelAnimationDirective } from '../../directives/panel-animation.directive';
import { BubbleClockDirective } from '../../directives/bubble-clock.directive';
import {
  NO_FOCUS_TRANSFORM,
  focusTransform,
  pickFocusRect,
  type PanelFocusTransform,
} from '../../utils/focus-rect-utils';
import { SpeechBubblesComponent } from '../overlays/speech-bubbles/speech-bubbles.component';
import { HotspotsOverlayComponent } from '../overlays/hotspots-overlay/hotspots-overlay.component';
import { PwIconComponent } from '../icon/pw-icon.component';
import { LockedPanelComponent } from '../locked-panel/locked-panel.component';
import { isLockedPanel } from '../../utils/panel-lock';
import { PaywallService } from '../../services/paywall.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Panel, PanelAnimations, ViewMode, LocaleCode, Page, PanelPlacement, Layer, BalloonConfig, Character, Graph, PreloadSettings, Transition, Hotspot, VariableContext, NormalizedRect } from '../../types';
import { StageContextService } from '../../services/stage-context.service';
import { stageTransitionFor } from '../../utils/stage-options';
import { stageDriftApplies, stageDriftFocusRect, stageDriftFor, withStageDrift } from '../../utils/stage-drift';
import { ManifestService } from '../../services/manifest.service';
import { AssetUrlService } from '../../services/asset-url.service';
import { PreloadService } from '../../services/preload.service';
import { quantizeTargetWidth, selectImageVariantForWidth } from '../../utils/image-variant-utils';
import { warmSfxFonts } from '../../utils/sfx-loader';
import { pageAspectRatio } from '../../utils/page-format-utils';
import { resolvePageBackground } from '../../utils/page-background';
import { panelArtworkAspect } from '../../utils/layer-reference';
import { isTextPanel } from '../../utils/text-panel';
import { framesBounds, placementBoxStyle, placementCrop, placementFrame, type BoxStyle, type FrameRect } from '../../utils/placement-frame';
import { artworkLetteringScale, pageLetteringScale, pageMinLetteringPx as minLetteringFor } from '../../utils/balloon-config';
import { PanelBorderComponent } from '../panel-border/panel-border.component';
import { ReadingArrowsComponent } from '../overlays/reading-arrows/reading-arrows.component';
import { READING_ARROW_MIN_SCREEN_PX } from '../../utils/reading-arrows-loader';
import { isPrintRender } from '../../utils/widget-utils';
import { readingTextFramePx } from '../../utils/reading-layout';
import {
  formatFramePx,
  pageScaleOnScreen,
  resolvePanelBorder,
  type ResolvedPanelBorder,
} from '../../utils/panel-border';
import { TranslateService } from '@ngx-translate/core';
import { FootnoteMarksComponent, footnoteText } from '../overlays/footnote-marks/footnote-marks.component';
import { footnoteMarkSize, type ResolvedFootnote } from '../../utils/footnote-marks';
import { FootnoteViewCache, type PanelFootnoteView } from '../../utils/footnote-view';
import { panelDescriptionText } from '../../utils/panel-description-utils';
import { footnoteInsetPx, layerAltTextFor } from '../../utils/panel-body-utils';

/**
 * Performance metrics interface
 */
export interface PerformanceMetrics {
  renderTime: number;
  panelCount: number;
  visiblePanelCount: number;
  culledPanelCount: number;
  memoryUsage?: number;
  transformCalculationTime: number;
}

/**
 * Debounce before re-resolving image variants after a zoom or resize change
 * (mirrors the canvas stage's camera-settle debounce) — never per frame.
 */
const VARIANT_SETTLE_MS = 180;

/** Below this host width (phones) page view fits the page's panels, not the whole page, to the screen. */
export const COMPACT_PAGE_WIDTH = 768;

/** A panel the viewport should warm ahead of time (see `preloadTargets`). */
export interface ViewportPreloadTarget {
  panelId: string;
  panel: Panel;
  /** Share of the panel container (panel view) or page canvas (page view) width it renders at; default 1. */
  widthFraction?: number;
}

/**
 * Viewport Component
 * Renders a panel with pan/zoom/transform capabilities
 */
@Component({
    selector: 'pw-viewport',
    imports: [LayerRendererComponent, SpeechBubblesComponent, HotspotsOverlayComponent, PwIconComponent, PanelAnimationDirective, BubbleClockDirective, LockedPanelComponent, PanelBorderComponent, FootnoteMarksComponent, ReadingArrowsComponent],
    templateUrl: './viewport.component.html',
    styleUrls: ['./viewport.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
      // Panel view: the current page's reading text size (schema 1.16), see readingFrameOf.
      '[attr.data-pw-reading-px]': 'readingFrameOf(page)?.px ?? null',
      '[attr.data-pw-frame-w]': 'readingFrameOf(page)?.width ?? null',
      '[attr.data-pw-frame-h]': 'readingFrameOf(page)?.height ?? null',
    },
})
export class ViewportComponent implements OnChanges, AfterViewInit, OnDestroy {
  private manifestService = inject(ManifestService);
  private assetUrlService = inject(AssetUrlService);
  private preloadService = inject(PreloadService);
  private elementRef = inject(ElementRef<HTMLElement>);
  private cdr = inject(ChangeDetectorRef);
  private paywall = inject(PaywallService);
  /** Stage mode (live readings): the shell's stage context, when one is provided. */
  private readonly stage = inject(StageContextService, { optional: true });
  /** A lock can flip without an input change (age confirmed, purchase): repaint. */
  private paywallChanges = this.paywall.changes$
    .pipe(takeUntilDestroyed())
    .subscribe(() => this.cdr.markForCheck());

  /**
   * Panel to render (panel view)
   */
  @Input() panel: Panel | null = null;

  /**
   * Page to render (page view)
   */
  @Input() page: Page | null = null;

  /**
   * Background color of the page the current panel belongs to — the frame
   * around the panel in panel view and around the page in page view. The
   * host resolves it per panel (the page input is not tracked in panel
   * view); null resolves from `page`.
   */
  @Input() pageBackground: string | null = null;

  /**
   * Panels map for page view lookup
   */
  @Input() panels: Record<string, Panel> = {};

  /**
   * Page view: panels shown as grey placeholders — off the reader's chosen
   * path, or behind a choice not made yet (see utils/branch-visibility).
   */
  @Input() hiddenPanelIds: ReadonlySet<string> = new Set();

  /** Page view: the hidden panels the reader decided against (the others wait behind a choice still open). */
  @Input() unchosenPanelIds: ReadonlySet<string> = new Set();

  /**
   * Panels the reader is about to see (the host's reading-order look-ahead:
   * the next panels, or the next page's panels in page view — possibly in
   * the next chapter). Their artwork is warmed at the width each will render
   * at: `widthFraction` of the panel container (panel view) or of the page
   * canvas (page view).
   */
  @Input() preloadTargets: readonly ViewportPreloadTarget[] = [];

  /**
   * View mode (panel or page)
   */
  @Input() viewMode: ViewMode = 'panel';

  /**
   * Id of the current panel (panel view). Passed to the layer renderer so
   * video layers carry their panel id for tracking / sequencing.
   */
  @Input() currentPanelId: string | null = null;

  /**
   * Current locale for localized content
   */
  @Input() locale: LocaleCode = 'en-US';

  /**
   * Variable context for hotspot visibleIf evaluation
   */
  @Input() variableContext: VariableContext | null = null;

  /**
   * The reader's choices so far: choice panel id → the panel the choice led
   * to. Marks the goTo hotspot taken on a panel as selected.
   */
  @Input() chosenPaths: ReadonlyMap<string, string> = new Map();

  /** The panel the reader's choice on `panelId` led to, if any. */
  chosenTargetOf(panelId: string | null | undefined): string | null {
    return (panelId && this.chosenPaths.get(panelId)) || null;
  }

  /**
   * Pan X offset (pixels)
   */
  @Input() panX = 0;

  /**
   * Pan Y offset (pixels)
   */
  @Input() panY = 0;

  /**
   * Zoom level (1.0 = 100%)
   */
  @Input() zoom = 1;

  /**
   * Enable reduced motion
   */
  @Input() reducedMotion = false;

  /**
   * Transition to play when the panel changes (manifest edge transition,
   * already resolved against settings.outputPresets defaultTransition by
   * the flow engine). Null/`none`/`cut` swap instantly.
   */
  @Input() transition: Transition | null = null;

  /**
   * Enable interactive mode (hotspots, etc.)
   */
  @Input() interactive = true;

  /**
   * Show overflow arrows
   */
  @Input() showOverflowArrows = true;

  /**
   * Previous / next arrows in the hover zones at the edges. Off on stage
   * (live readings): the presenter's clicker and the stage controller move on.
   */
  @Input() navArrows = true;

  /**
   * Colour around the picture that wins over the page colour (stage mode's
   * black surround). Null = the page colour.
   */
  @Input() surround: string | null = null;

  /**
   * Enable viewport culling (hide off-screen panels)
   */
  @Input() enableViewportCulling = false;

  /**
   * Enable lazy loading for images
   */
  @Input() enableLazyLoading = true;

  /**
   * Work-level balloon config defaults (from settings.typography.balloon_config)
   */
  @Input() workBalloonConfig: BalloonConfig | null = null;

  /**
   * Characters array for resolving character-level balloon overrides
   */
  @Input() characters: Character[] = [];

  /**
   * Global speech toggle. Every speech bubble is implicitly subject to it
   * (schema 1.3+); when false, no bubbles are rendered regardless of their
   * story-logic visibleIf.
   */
  @Input() speechEnabled = true;

  /**
   * The chapter's graph (panel view warms the current panel's out-edge
   * targets); null disables out-edge preloading.
   */
  @Input() graph: Graph | null = null;

  /**
   * Manifest preload settings (settings.preload); null = defaults.
   */
  @Input() preload: PreloadSettings | null = null;

  /**
   * Viewport clicked
   */
  @Output() viewportClick = new EventEmitter<{ x: number; y: number }>();

  /**
   * Performance metrics event
   */
  @Output() performanceMetrics = new EventEmitter<PerformanceMetrics>();

  /**
   * Pan/zoom changed
   */
  @Output() transformChange = new EventEmitter<{ panX: number; panY: number; zoom: number }>();

  /**
   * Layer clicked
   */
  @Output() layerClick = new EventEmitter<{ layerId: string; x: number; y: number }>();

  /**
   * Swipe gesture detected
   */
  @Output() swipe = new EventEmitter<'left' | 'right' | 'up' | 'down'>();

  /**
   * Navigate to previous panel
   */
  @Output() navigatePrevious = new EventEmitter<void>();

  /**
   * Navigate to next panel
   */
  @Output() navigateNext = new EventEmitter<void>();

  /**
   * Double-click: the panel under the pointer in page view (null on empty
   * space), the current panel in panel view. The host opens the panel large
   * from page view and returns to the page from panel view.
   */
  @Output() panelDoubleClick = new EventEmitter<string | null>();

  /**
   * Panel focus changed
   */
  @Output() panelFocus = new EventEmitter<string | null>();

  /**
   * Hotspot activated (click or keyboard); x/y normalized, panel-relative
   */
  @Output() hotspotActivate = new EventEmitter<{
    hotspot: Hotspot;
    x: number;
    y: number;
    panelId: string | null;
  }>();

  /**
   * Click on panel content that hit no hotspot (dead click); x/y normalized
   */
  @Output() deadClick = new EventEmitter<{ x: number; y: number; panelId: string | null }>();

  /**
   * Page view: the reader activated a locked panel's placeholder (click,
   * Enter, Space). Emits the panel id so the host can raise its gate.
   */
  @Output() lockedPanelActivate = new EventEmitter<string>();

  /**
   * Footnotes of the current chapter (format 1.17), resolved and numbered by
   * the shell for the page format shown: panel id → its footnotes. Null or
   * empty: no marks.
   */
  @Input() footnotes: ReadonlyMap<string, readonly ResolvedFootnote[]> | null = null;

  /** The reader's footnote toggle: draw the marks. */
  @Input() footnotesEnabled = false;

  /** The footnote whose sheet is open (its mark shows as expanded). */
  @Input() activeFootnoteId: string | null = null;

  /** Right-to-left work (manga mode): corner and balloon marks sit on the left. */
  @Input() rtl = false;

  /**
   * Panel view's balloon lettering floor (CSS px; format 1.20 balloon size):
   * 9 = the renderer's own floor (Normal); the shell passes 18 / 26 for Large /
   * Extra large on tablets and larger. Page view keeps its own floor.
   */
  @Input() panelMinLetteringPx = 9;

  /** A footnote mark was activated (click / tap / Enter / Space). */
  @Output() footnoteActivate = new EventEmitter<{ panelId: string; footnoteId: string }>();

  private readonly translate = inject(TranslateService, { optional: true });
  private readonly footnoteViews = new FootnoteViewCache();

  // Focus state for navigation
  focusedPanelId: string | null = null;
  focusedPanelIndex = -1;

  // Performance tracking
  private performanceStartTime = 0;
  private renderCount = 0;
  private visiblePanels = new Set<string>();

  // Internal state - Mouse
  isDragging = false;
  dragStartX = 0;
  dragStartY = 0;
  lastPanX = 0;
  lastPanY = 0;

  // Navigation arrows state
  showLeftArrow = false;
  showRightArrow = false;
  private hoverZonePercent = 0.15; // 15% on each side

  // Internal state - Touch
  isTouching = false;
  touchStartX = 0;
  touchStartY = 0;
  lastTouchPanX = 0;
  lastTouchPanY = 0;
  
  // Pinch zoom state
  isPinching = false;
  initialPinchDistance = 0;
  lastPinchZoom = 1;

  // Swipe detection
  swipeStartX = 0;
  swipeStartY = 0;
  swipeStartTime = 0;
  minSwipeDistance = 50; // pixels
  maxSwipeTime = 300; // milliseconds
  minSwipeVelocity = 0.3; // pixels per millisecond

  // Double tap (touch). Touch browsers — iPadOS Safari above all — don't
  // reliably turn a double tap into `dblclick`, so taps are recognized here.
  private tapCandidate = false;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private lastTouchDoubleTapAt = 0;
  readonly tapMaxMovement = 10; // px a finger may drift during a tap
  readonly tapMaxDuration = 400; // ms finger down
  readonly doubleTapMaxDelay = 350; // ms between the two taps
  readonly doubleTapMaxDistance = 40; // px between the two taps

  // Overflow detection
  hasOverflowLeft = false;
  hasOverflowRight = false;
  hasOverflowTop = false;
  hasOverflowBottom = false;

  // Panel-change transition state (panel view). While a transition runs the
  // outgoing panel stays rendered in a `.t-frame-leave` overlay and both
  // frames carry CSS keyframe animation classes.
  leavingPanel: Panel | null = null;
  leavingPanelId = '';
  /**
   * The outgoing panel's own box and border box: it keeps the size it was
   * shown at while it fades or slides out, centred where it was, instead of
   * taking the next panel's box (a visible resize mid-crossfade).
   */
  leavingBox: { width: number; height: number } | null = null;
  leavingBorderBox: { width: number; height: number } = { width: 0, height: 0 };
  enterAnimationClass = '';
  leaveAnimationClass = '';
  transitionDuration = '400ms';
  transitionEasing = 'ease';
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Stage mode: the animation the outgoing panel shows (its drift included)
   * and the time it holds — where its move was when the presenter clicked on,
   * not its end. Off stage: the panel's own animation, held at its end.
   */
  leavingAnimations: PanelAnimations | null | undefined = null;
  leavingHoldMs: number | null = null;
  /** When the current panel was shown (performance clock). */
  private panelShownAt = 0;
  /** Stage: the current panel's animation with the drift merged in (a new object would restart it). */
  private stageAnimationsMemo: { panel: Panel; key: string; value: PanelAnimations | undefined } | null = null;

  /** Stage: after a page / panel view switch the new view fades in from the surround. */
  viewEntering = false;
  viewEnterDuration = '600ms';
  viewEnterEasing = 'ease-in-out';
  private viewEnterTimer: ReturnType<typeof setTimeout> | null = null;

  // Page-change transition state (page view). Driven by the pages' own
  // declared `transitions.in` / `transitions.out` (schema Page.transitions):
  // the outgoing page plays its `out` effect in `.pt-frame-leave` while the
  // incoming page plays its `in` effect.
  leavingPage: Page | null = null;
  leavingPagePanels: Record<string, Panel> = {};
  pageEnterClass = '';
  pageLeaveClass = '';
  pageEnterDuration = '400ms';
  pageEnterEasing = 'ease';
  pageLeaveDuration = '400ms';
  pageLeaveEasing = 'ease';
  /** Leave frame stacks above the entering page (out-effect without in-effect). */
  pageLeaveAbove = false;
  private pageTransitionTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Required display width per mounted panel (physical px, quantized) for
   * image variant selection. Upgrade-only while mounted so an already-loaded
   * high-res variant is never swapped back to a smaller rung (no refetch
   * thrash on zoom-out); entries are dropped when their panel unmounts.
   */
  private readonly variantWidths = new Map<string, number>();
  private variantSettleTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Panel-view placement derived from the panel's focus rect
   * (formatViews[...].minimalFocusRect): on a screen smaller than the panel
   * the crop is centered on that rect instead of the panel's middle.
   */
  private focus: PanelFocusTransform = NO_FOCUS_TRANSFORM;
  private focusFrame: number | null = null;

  /**
   * Panel-view box: the largest box of the panel's artwork aspect that fits
   * the viewport, so the panel fills the screen and speech bubbles (normalised
   * to the panel) land on the artwork. Null before the first measurement
   * (the stylesheet's default box applies).
   */
  panelBox: { width: number; height: number } | null = null;

  /** Viewport size (CSS px) at the last panel-view measurement; scales the panel-view border. */
  viewportSize: { width: number; height: number } | null = null;

  /** The panel `panelBox` was measured for: the box it is shown at. */
  private panelBoxPanel: Panel | null = null;

  /**
   * Watches the viewport container: its size can change without a window
   * resize (a host's layout, a stage show going full-window), and the panel
   * box must follow it.
   */
  private containerObserver: ResizeObserver | null = null;

  /**
   * Aspect ratio (w / h) of the current panel's artwork: its background
   * image's largest variant, else the first image or video asset with known
   * dimensions, else 16:9 — the same reference the CMS editor sizes its
   * panel-view content rect from. A text panel (format 1.22) has the aspect
   * of the box it is shown in.
   */
  get panelAspect(): number {
    return panelArtworkAspect(this.panel?.layers ?? [], (id) => this.manifestService.getAsset(id), this.boxAspectOf(this.panelBox));
  }

  /** Aspect (w / h) of a measured box, or null. */
  boxAspectOf(box: { width: number; height: number } | null | undefined): number | null {
    return box && box.width > 0 && box.height > 0 ? box.width / box.height : null;
  }

  /**
   * Aspect (w / h) of a page-view placement's box on its page, in frame px:
   * the frame a text panel (format 1.22) is set for; any other panel's image
   * box, which is larger than its frame when the frame shows a part of it.
   */
  placementAspect(placement: PanelPlacement, page: Page | null | undefined): number | null {
    const frame = this.isTextPanelPlacement(placement) ? placementFrame(placement) : placement;
    const size = formatFramePx(page?.layout?.format, page?.layout?.canvasSize, pageAspectRatio(page ?? null));
    const width = frame.w * size.width;
    const height = frame.h * size.height;
    return width > 0 && height > 0 ? width / height : null;
  }

  /** Whether the panel of a page-view placement is a text panel: it fills its frame, whatever the crop says. */
  private isTextPanelPlacement(placement: PanelPlacement): boolean {
    return isTextPanel(this.panels?.[placement.panelId] ?? this.leavingPagePanels[placement.panelId]);
  }

  /** Largest box of `aspect` inside a viewport (0 when the viewport is unmeasured). */
  static fitBox(viewportWidth: number, viewportHeight: number, aspect: number): { width: number; height: number } | null {
    if (!(viewportWidth > 0) || !(viewportHeight > 0) || !(aspect > 0)) return null;
    const width = Math.min(viewportWidth, viewportHeight * aspect);
    return { width: Math.round(width), height: Math.round(width / aspect) };
  }

  /**
   * The panel-view box of `panel` in `viewport`, and the focus rect it was
   * sized for (compact hosts only; null elsewhere).
   */
  private panelBoxOn(panel: Panel, viewport: HTMLElement): { box: { width: number; height: number } | null; rect: NormalizedRect | null } {
    // A text panel (format 1.22) has no artwork aspect: it takes the viewport, and no focus rect applies.
    if (isTextPanel(panel)) {
      return { box: ViewportComponent.fitBox(viewport.clientWidth, viewport.clientHeight, viewport.clientWidth / Math.max(1, viewport.clientHeight)), rect: null };
    }
    const aspect = panelArtworkAspect(panel.layers ?? [], (id) => this.manifestService.getAsset(id));
    const rect = panel.formatViews && this.isCompactHost()
      ? pickFocusRect(panel.formatViews, viewport.clientWidth, viewport.clientHeight)
      : null;
    const box = rect && rect.w > 0 && rect.h > 0
      ? ViewportComponent.fitBox(viewport.clientWidth / rect.w, viewport.clientHeight / rect.h, aspect)
      : ViewportComponent.fitBox(viewport.clientWidth, viewport.clientHeight, aspect);
    return { box, rect };
  }

  /**
   * A phone-width host (narrower than COMPACT_PAGE_WIDTH): page view fits the
   * page's frames instead of the whole page (see pageFit), and panel view
   * centres its crop on the focus rect. Frames themselves apply everywhere
   * (schema 1.13; player 1.5–2.0 cropped on phones only).
   */
  isCompactHost(): boolean {
    const width = (this.elementRef.nativeElement as HTMLElement).getBoundingClientRect().width;
    return width > 0 && width < COMPACT_PAGE_WIDTH;
  }

  /** Recompute the focus placement once the current panel is laid out. */
  private scheduleFocusUpdate(): void {
    if (typeof requestAnimationFrame === 'undefined') {
      this.updateFocusTransform();
      return;
    }
    if (this.focusFrame !== null) cancelAnimationFrame(this.focusFrame);
    this.focusFrame = requestAnimationFrame(() => {
      this.focusFrame = null;
      this.updateFocusTransform();
    });
  }

  /** Measure viewport + panel box and place the panel on its focus rect. */
  updateFocusTransform(): void {
    let next = NO_FOCUS_TRANSFORM;
    let changed = false;
    if (this.viewMode === 'panel' && this.panel) {
      const host = this.elementRef.nativeElement as HTMLElement;
      const viewport = host.querySelector<HTMLElement>('.viewport-container') ?? host;
      // The panel fills the viewport at its artwork's aspect. On a compact
      // screen (phone) with a focus rect, the panel is enlarged so that the
      // rect fills the screen instead — a larger image part on a small
      // screen — and the crop is centred on the rect below.
      const { box, rect } = this.panelBoxOn(this.panel, viewport);
      if (box) this.panelBoxPanel = this.panel;
      if (box && (box.width !== this.panelBox?.width || box.height !== this.panelBox?.height)) {
        this.panelBox = box;
        changed = true;
      }
      const vw = viewport.clientWidth;
      const vh = viewport.clientHeight;
      if (vw > 0 && vh > 0 && (vw !== this.viewportSize?.width || vh !== this.viewportSize?.height)) {
        this.viewportSize = { width: vw, height: vh };
        changed = true;
      }
      if (rect && box) {
        next = focusTransform(box.width, box.height, viewport.clientWidth, viewport.clientHeight, rect);
      }
    }
    if (next.offsetX !== this.focus.offsetX || next.offsetY !== this.focus.offsetY || next.scale !== this.focus.scale) {
      this.focus = next;
      changed = true;
    }
    if (changed) {
      this.cdr.markForCheck();
      // Bubble/hotspot overlays read the container size through input
      // bindings; the resized box needs one more pass to reach them.
      if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => this.cdr.markForCheck());
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['panel'] || changes['viewMode']) {
      this.scheduleFocusUpdate();
    }
    if (changes['viewMode'] && !changes['viewMode'].firstChange && this.stage?.active && !this.reducedMotion) {
      this.beginViewEnter();
    }
    if (changes['panel']) {
      // Reset pan/zoom when panel changes
      if (changes['panel'].currentValue !== changes['panel'].previousValue) {
        this.resetTransform();

        const previousPanel = changes['panel'].previousValue as Panel | null;
        const animations = this.getTransitionAnimationClasses(this.effectiveTransition);
        this.holdLeavingAnimation(previousPanel);
        if (previousPanel && animations && this.viewMode === 'panel' && !this.reducedMotion) {
          this.beginPanelTransition(
            previousPanel,
            (changes['currentPanelId']?.previousValue as string | null) ?? this.leavingPanelId,
            animations,
            changes['page'] ? (changes['page'].previousValue as Page | null) : this.page
          );
        } else {
          this.endPanelTransition();
        }
      }
    }

    if (changes['page']) {
      const previousPage = changes['page'].previousValue as Page | null;
      const nextPage = changes['page'].currentValue as Page | null;
      if (
        previousPage &&
        nextPage &&
        previousPage.id !== nextPage.id &&
        this.viewMode === 'page' &&
        !this.reducedMotion
      ) {
        this.beginPageTransition(
          previousPage,
          nextPage,
          (changes['panels']?.previousValue as Record<string, Panel> | undefined) ?? this.panels
        );
      } else {
        this.endPageTransition();
      }
    }

    // Responsive image variants: recompute per-panel target widths when the
    // mounted content changes; zoom-only changes go through the settle
    // debounce so continuous pinch/wheel zoom never re-resolves per frame.
    const panelChanged =
      changes['panel'] && changes['panel'].currentValue !== changes['panel'].previousValue;
    const pageChanged =
      changes['page'] && changes['page'].currentValue !== changes['page'].previousValue;
    if (panelChanged || pageChanged || changes['viewMode']) {
      this.pruneVariantWidths();
      this.updateVariantWidths();
      this.preloadOutEdgeTargets();
      this.scheduleVariantSettle();
    } else if (changes['zoom']) {
      this.scheduleVariantSettle();
    } else if (changes['preloadTargets']) {
      this.preloadOutEdgeTargets();
    }
  }

  ngAfterViewInit(): void {
    const container = (this.elementRef.nativeElement as HTMLElement).querySelector<HTMLElement>('.viewport-container');
    if (!container || typeof ResizeObserver === 'undefined') return;
    this.containerObserver = new ResizeObserver(() => {
      // Nothing to do when the panel box was measured at this size already.
      const measured = this.viewportSize;
      if (measured && container.clientWidth === measured.width && container.clientHeight === measured.height) return;
      this.onWindowResize();
    });
    this.containerObserver.observe(container);
  }

  ngOnDestroy(): void {
    this.containerObserver?.disconnect();
    this.containerObserver = null;
    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    this.endViewEnter();
    if (this.pageTransitionTimer !== null) {
      clearTimeout(this.pageTransitionTimer);
      this.pageTransitionTimer = null;
    }
    if (this.variantSettleTimer !== null) {
      clearTimeout(this.variantSettleTimer);
      this.variantSettleTimer = null;
    }
    if (this.focusFrame !== null) {
      cancelAnimationFrame(this.focusFrame);
      this.focusFrame = null;
    }
  }

  /**
   * Re-resolve variants after the viewport size changed (debounced like the
   * canvas stage's camera settle), and re-place the panel on its focus rect.
   * Also called when the viewport container alone changes size.
   */
  @HostListener('window:resize')
  onWindowResize(): void {
    this.scheduleVariantSettle();
    this.scheduleFocusUpdate();
  }

  // --------------------------------------------------------------------------
  // Responsive image variants (spec §3.4 — page/panel view)
  // --------------------------------------------------------------------------

  /** Variant-selection width for a mounted panel (0 = legacy first variant). */
  targetWidthFor(panelId: string | null | undefined): number {
    if (!panelId) {
      return 0;
    }
    return this.variantWidths.get(panelId) ?? 0;
  }

  /** Arm (or re-arm) the debounced variant/preload pass. */
  private scheduleVariantSettle(): void {
    if (this.variantSettleTimer !== null) {
      clearTimeout(this.variantSettleTimer);
    }
    this.variantSettleTimer = setTimeout(() => {
      this.variantSettleTimer = null;
      this.onVariantSettled();
    }, VARIANT_SETTLE_MS);
  }

  /** Zoom/resize settled: re-resolve image variants and warm out-edges. */
  private onVariantSettled(): void {
    this.updateVariantWidths();
    this.preloadOutEdgeTargets();
    this.cdr.markForCheck();
  }

  /**
   * Required display width per mounted panel (physical px, quantized).
   * Panel view: container CSS width × zoom × devicePixelRatio.
   * Page view: placement fraction of the page canvas × devicePixelRatio
   * (no per-panel zoom in page view). Upgrade-only while mounted.
   */
  private updateVariantWidths(): void {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (this.viewMode === 'panel') {
      if (!this.currentPanelId) {
        return;
      }
      const cssWidth = this.getContainerWidth();
      if (cssWidth > 0) {
        this.bumpVariantWidth(this.currentPanelId, quantizeTargetWidth(cssWidth * this.zoom * dpr));
      }
      return;
    }
    if (this.viewMode === 'page' && this.page) {
      for (const placement of this.page.layout?.placements ?? []) {
        const cssWidth = this.getPagePanelWidth(placement);
        if (cssWidth > 0) {
          this.bumpVariantWidth(placement.panelId, quantizeTargetWidth(cssWidth * dpr));
        }
      }
    }
  }

  /** Upgrade-only write: a mounted panel's width never decreases. */
  private bumpVariantWidth(panelId: string, needed: number): void {
    const current = this.variantWidths.get(panelId) ?? 0;
    if (needed > current) {
      this.variantWidths.set(panelId, needed);
    }
  }

  /**
   * Drop widths of panels that are no longer mounted so a revisit starts
   * fresh (the upgrade-only rule applies per mount, not per session).
   */
  private pruneVariantWidths(): void {
    const mounted = new Set<string>();
    if (this.viewMode === 'panel') {
      if (this.currentPanelId) {
        mounted.add(this.currentPanelId);
      }
      if (this.leavingPanelId) {
        mounted.add(this.leavingPanelId);
      }
    } else if (this.viewMode === 'page') {
      for (const placement of this.page?.layout?.placements ?? []) {
        mounted.add(placement.panelId);
      }
      for (const placement of this.leavingPage?.layout?.placements ?? []) {
        mounted.add(placement.panelId);
      }
    }
    for (const panelId of [...this.variantWidths.keys()]) {
      if (!mounted.has(panelId)) {
        this.variantWidths.delete(panelId);
      }
    }
  }

  /**
   * Warm the artwork the reader sees next: the current panel's out-edge
   * targets (panel view) plus the host's `preloadTargets` look-ahead (both
   * views), at the variant width each panel will render at, so the next
   * panel or page paints the moment it mounts. Honors settings.preload:
   * strategy `none` disables, panelsAhead caps the edge count, maxConcurrent
   * is passed through to the preload service.
   */
  private preloadOutEdgeTargets(): void {
    if (this.preload?.strategy === 'none' || (this.viewMode !== 'panel' && this.viewMode !== 'page')) {
      return;
    }
    if (this.preload?.maxConcurrent) {
      this.preloadService.setMaxConcurrent(this.preload.maxConcurrent);
    }
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targets: { panelId: string; panel: Panel; width: number }[] = [];

    if (this.viewMode === 'panel') {
      const currentId = this.currentPanelId;
      const containerWidth = this.getContainerWidth();
      const panelWidth = containerWidth > 0 ? quantizeTargetWidth(containerWidth * dpr) : this.targetWidthFor(currentId);
      if (currentId) {
        const panelsAhead = this.preload?.panelsAhead ?? 2;
        (this.graph?.edges ?? [])
          .filter((edge) => edge.from === currentId)
          .slice(0, Math.max(panelsAhead, 1))
          .forEach((edge) => {
            const panel = this.panels[edge.to];
            if (panel) targets.push({ panelId: edge.to, panel, width: panelWidth });
          });
      }
      for (const target of this.preloadTargets) {
        const width = containerWidth > 0
          ? quantizeTargetWidth(containerWidth * (target.widthFraction ?? 1) * dpr)
          : panelWidth;
        targets.push({ panelId: target.panelId, panel: target.panel, width });
      }
    } else {
      const canvas = this.elementRef.nativeElement.querySelector('.page-canvas') as HTMLElement | null;
      const canvasWidth = canvas?.clientWidth ?? 0;
      for (const target of this.preloadTargets) {
        const width = canvasWidth > 0 ? quantizeTargetWidth(canvasWidth * (target.widthFraction ?? 1) * dpr) : 0;
        targets.push({ panelId: target.panelId, panel: target.panel, width });
      }
    }

    targets.forEach((target, index) => {
      for (const layer of target.panel.layers ?? []) {
        if (layer.kind !== 'image' || typeof layer.assetId !== 'string') {
          continue;
        }
        const asset = this.manifestService.getAsset(layer.assetId, this.locale);
        const variant = selectImageVariantForWidth(asset?.variants as never, target.width);
        if (variant?.src) {
          this.preloadService.add({
            id: variant.src,
            type: 'image',
            url: this.assetUrlService.resolve(variant.src, 'image'),
            priority: index < 2 ? 'high' : index < 6 ? 'medium' : 'low',
            panelId: target.panelId,
          });
        }
      }
    });
    // The faces their sound effects are lettered in (format 1.18), so an
    // entrance does not wait for a font. Like gated artwork, not for a panel
    // the paywall locks.
    warmSfxFonts(
      targets.filter((target) => !this.paywall.isPanelLocked(target.panelId)).map((target) => target.panel),
      this.manifestService.getManifest(),
      this.locale
    );
  }

  /**
   * Map a manifest Transition onto the enter/leave CSS animation classes.
   * Returns null when nothing should animate (`none`, `cut`, or no type).
   *
   * `dir` is the direction of motion (schema semantics): `left` means the
   * content moves leftward, i.e. the new panel enters from the right.
   * Mapping: `fade`/`zoom` enter over the static old panel; `slide`/`push`
   * move both panels; `cover` slides the new panel over the static old one.
   */
  getTransitionAnimationClasses(
    transition: Transition | null | undefined
  ): { enter: string; leave: string } | null {
    const type = transition?.type;
    if (!type || type === 'none' || type === 'cut') {
      return null;
    }

    const dir = transition?.dir ?? 'left';
    const from: Record<string, string> = {
      left: 't-from-right',
      right: 't-from-left',
      up: 't-from-bottom',
      down: 't-from-top',
    };
    const to: Record<string, string> = {
      left: 't-to-left',
      right: 't-to-right',
      up: 't-to-top',
      down: 't-to-bottom',
    };

    switch (type) {
      case 'fade':
        return { enter: 't-fade-in', leave: '' };
      case 'zoom':
        return { enter: 't-zoom-in', leave: '' };
      case 'cover':
        return { enter: from[dir], leave: '' };
      case 'slide':
      case 'push':
        return { enter: from[dir], leave: to[dir] };
      default:
        return null;
    }
  }

  /** A panel or page transition is playing (its leave frame is still up), or a new view fades in (stage). */
  get transitioning(): boolean {
    return this.leavingPanel !== null || this.leavingPage !== null || this.viewEntering;
  }

  /**
   * The transition a panel change plays: the authored one (edge, else the
   * format default), or — on stage — the stage's choice (§7.3: the stage
   * transition where none is authored, *Calm* fades instead of moving, *None*
   * cuts).
   */
  get effectiveTransition(): Transition | null {
    const settings = this.stage?.active ? this.stage.settings : null;
    return settings ? stageTransitionFor(this.transition, settings) : this.transition;
  }

  /**
   * The current panel's animation in panel view. On stage a panel without a
   * camera move of its own drifts (stage-drift.ts); the merged object is
   * memoised — the directive restarts on every new one.
   */
  get panelAnimations(): PanelAnimations | undefined {
    const panel = this.panel;
    const authored = panel?.animations;
    const settings = this.stage?.active ? this.stage.settings : null;
    if (!panel || !settings?.drift || this.viewMode !== 'panel') return authored;
    const small = this.isSmallOnStage();
    const key = `${this.currentPanelId ?? ''}|${settings.motion}|${small}`;
    const memo = this.stageAnimationsMemo;
    if (memo && memo.panel === panel && memo.key === key) return memo.value;
    const drift =
      !small && stageDriftApplies(panel)
        ? stageDriftFor(this.currentPanelId ?? '', stageDriftFocusRect(panel), settings.motion)
        : null;
    const value = drift ? withStageDrift(authored, drift) : authored;
    this.stageAnimationsMemo = { panel, key, value };
    return value;
  }

  /** The panel box is smaller than half the stage in both dimensions (no drift: too little to see). */
  private isSmallOnStage(): boolean {
    const box = this.panelBox;
    const size = this.viewportSize;
    return !!box && !!size && box.width < size.width / 2 && box.height < size.height / 2;
  }

  /** Remember what the outgoing panel showed, before the new one replaces it. */
  private holdLeavingAnimation(previousPanel: Panel | null): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.stage?.active && previousPanel) {
      const memo = this.stageAnimationsMemo;
      this.leavingAnimations = memo?.panel === previousPanel ? memo.value : previousPanel.animations;
      this.leavingHoldMs = Math.max(0, now - this.panelShownAt);
    } else {
      this.leavingAnimations = previousPanel?.animations;
      this.leavingHoldMs = null;
    }
    this.panelShownAt = now;
  }

  /** Stage: fade the new view in after a page / panel switch (the stage transition's length). */
  private beginViewEnter(): void {
    const settings = this.stage?.settings;
    if (!settings) return;
    const transition = stageTransitionFor(null, settings);
    if (transition.type === 'cut' || transition.type === 'none') return;
    const durationMs = transition.durationMs ?? 600;
    this.endViewEnter();
    this.viewEntering = true;
    this.viewEnterDuration = `${durationMs}ms`;
    this.viewEnterEasing = transition.easing ?? 'ease-in-out';
    this.viewEnterTimer = setTimeout(() => {
      this.endViewEnter();
      this.cdr.markForCheck();
    }, durationMs);
  }

  private endViewEnter(): void {
    if (this.viewEnterTimer !== null) {
      clearTimeout(this.viewEnterTimer);
      this.viewEnterTimer = null;
    }
    this.viewEntering = false;
  }

  /**
   * Finish a running panel / page transition at once: the incoming panel or
   * page stands, the outgoing one is gone. Stage mode's click discipline — a
   * click during a transition completes it instead of skipping a panel.
   * Returns whether one was running.
   */
  finishTransitionNow(): boolean {
    if (!this.transitioning) return false;
    this.endPanelTransition();
    this.endPageTransition();
    this.endViewEnter();
    this.cdr.markForCheck();
    return true;
  }

  /**
   * Start rendering the outgoing panel in the leave frame and arm the
   * cleanup timer for the transition duration.
   */
  private beginPanelTransition(
    previousPanel: Panel,
    previousPanelId: string,
    animations: { enter: string; leave: string },
    previousPage: Page | null | undefined
  ): void {
    this.leavingPanel = previousPanel;
    this.leavingPanelId = previousPanelId;
    // The box the outgoing panel is shown at. After two quick steps the
    // measured box may still be an earlier panel's: then its box on this
    // viewport; unmeasured, the last measured box.
    const host = this.elementRef.nativeElement as HTMLElement;
    const viewport = host.querySelector<HTMLElement>('.viewport-container') ?? host;
    this.leavingBox = this.panelBoxPanel === previousPanel && this.panelBox
      ? this.panelBox
      : this.panelBoxOn(previousPanel, viewport).box ?? this.panelBox;
    this.leavingBorderBox = this.borderBoxFor(this.leavingBox, previousPage);
    this.enterAnimationClass = animations.enter;
    this.leaveAnimationClass = animations.leave;

    const transition = this.effectiveTransition;
    const durationMs = transition?.durationMs ?? 400;
    this.transitionDuration = `${durationMs}ms`;
    this.transitionEasing = transition?.easing ?? 'ease';

    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
    }
    this.transitionTimer = setTimeout(() => {
      this.endPanelTransition();
      this.cdr.markForCheck();
    }, durationMs);
  }

  /**
   * Drop the leave frame and animation classes (transition finished,
   * interrupted, or not applicable).
   */
  private endPanelTransition(): void {
    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    this.leavingPanel = null;
    this.leavingPanelId = '';
    this.leavingBox = null;
    this.leavingBorderBox = { width: 0, height: 0 };
    this.leavingAnimations = null;
    this.leavingHoldMs = null;
    this.enterAnimationClass = '';
    this.leaveAnimationClass = '';
  }

  /**
   * Map a page `out` transition onto its leave-frame CSS animation class.
   * Mirrors getTransitionAnimationClasses(): `dir` is the direction of
   * motion, so an out-slide to the left plays `t-to-left`. Returns '' when
   * nothing should animate (`none`, `cut`, or no type).
   */
  getPageOutAnimationClass(transition: Transition | null | undefined): string {
    const type = transition?.type;
    if (!type || type === 'none' || type === 'cut') {
      return '';
    }

    const dir = transition?.dir ?? 'left';
    const to: Record<string, string> = {
      left: 't-to-left',
      right: 't-to-right',
      up: 't-to-top',
      down: 't-to-bottom',
    };

    switch (type) {
      case 'fade':
        return 't-fade-out';
      case 'zoom':
        return 't-zoom-out';
      case 'slide':
      case 'push':
      case 'cover':
        return to[dir];
      default:
        return '';
    }
  }

  /**
   * Start a page change animation: the outgoing page keeps rendering in the
   * `.pt-frame-leave` overlay with its own `transitions.out` effect while
   * the incoming page plays its `transitions.in` effect. Without declared
   * page transitions the swap stays instant.
   */
  private beginPageTransition(
    previousPage: Page,
    nextPage: Page,
    previousPanels: Record<string, Panel>
  ): void {
    let inTransition = nextPage.transitions?.in;
    let outTransition = previousPage.transitions?.out;
    const stageSettings = this.stage?.active ? this.stage.settings : null;
    if (stageSettings) {
      // Stage (§7.3): the pages' own transitions when declared (Calm / None
      // applied), else the stage transition as the incoming page's effect.
      const declared = !!(inTransition || outTransition);
      inTransition = declared
        ? inTransition && stageTransitionFor(inTransition, stageSettings)
        : stageTransitionFor(null, stageSettings);
      outTransition = outTransition && stageTransitionFor(outTransition, stageSettings);
    }

    const enterClass = inTransition
      ? (this.getTransitionAnimationClasses(inTransition)?.enter ?? '')
      : '';
    const leaveClass = this.getPageOutAnimationClass(outTransition);

    if (!enterClass && !leaveClass) {
      this.endPageTransition();
      return;
    }

    this.leavingPage = previousPage;
    this.leavingPagePanels = previousPanels;
    this.pageEnterClass = enterClass;
    this.pageLeaveClass = leaveClass;
    // An out-effect without an in-effect must play above the (static) new
    // page - e.g. the old page slides away and reveals the new one.
    this.pageLeaveAbove = !!leaveClass && !enterClass;

    const enterDurationMs = enterClass ? (inTransition?.durationMs ?? 400) : 0;
    const leaveDurationMs = leaveClass ? (outTransition?.durationMs ?? 400) : 0;
    this.pageEnterDuration = `${enterDurationMs}ms`;
    this.pageEnterEasing = inTransition?.easing ?? 'ease';
    this.pageLeaveDuration = `${leaveDurationMs}ms`;
    this.pageLeaveEasing = outTransition?.easing ?? 'ease';

    if (this.pageTransitionTimer !== null) {
      clearTimeout(this.pageTransitionTimer);
    }
    this.pageTransitionTimer = setTimeout(() => {
      this.endPageTransition();
      this.cdr.markForCheck();
    }, Math.max(enterDurationMs, leaveDurationMs));
  }

  /**
   * Drop the page leave frame and animation classes (page transition
   * finished, interrupted, or not applicable).
   */
  private endPageTransition(): void {
    if (this.pageTransitionTimer !== null) {
      clearTimeout(this.pageTransitionTimer);
      this.pageTransitionTimer = null;
    }
    this.leavingPage = null;
    this.leavingPagePanels = {};
    this.pageEnterClass = '';
    this.pageLeaveClass = '';
    this.pageLeaveAbove = false;
  }

  /**
   * Sorted placements of the leaving page (ascending z), resolved against
   * the panels snapshot taken when the transition started.
   */
  getLeavingPagePlacements(): PanelPlacement[] {
    const placements = this.leavingPage?.layout?.placements ?? [];
    return [...placements].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  }

  /**
   * Show the locked placeholder instead of the panel's content: a server
   * stub (`"x-locked": true`), or a panel the paywall rules lock for the
   * reader's current snapshot (age gate not yet answered, not purchased).
   */
  /** Page view: this panel is a placeholder (not on the reader's path). */
  isBranchHidden(panelId: string): boolean {
    return this.hiddenPanelIds.has(panelId);
  }

  isLocked(panel: Panel | null | undefined, panelId?: string | null): boolean {
    return isLockedPanel(panel) || (!!panelId && this.paywall.isPanelLocked(panelId));
  }

  /**
   * Panel lookup for the leaving page's placements.
   */
  getLeavingPanel(panelId: string): Panel | undefined {
    return this.leavingPagePanels[panelId];
  }

  /**
   * Get transform style for viewport
   */
  getTransformStyle(): string {
    // The focus placement is where the panel rests (not motion), so it
    // applies in reduced-motion mode too.
    const { offsetX, offsetY, scale } = this.focus;
    if (this.reducedMotion) {
      // No pan/zoom in reduced motion mode
      return offsetX === 0 && offsetY === 0 && scale === 1
        ? 'translate(-50%, -50%) scale(1)'
        : `translate(-50%, -50%) translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
    }

    // First translate centers the panel (-50%, -50%)
    // Then apply pan offsets (plus the focus placement) and zoom
    return `translate(-50%, -50%) translate(${this.panX + offsetX}px, ${this.panY + offsetY}px) scale(${this.zoom * scale})`;
  }

  /**
   * Get CSS class for view mode
   */
  getViewModeClass(): string {
    return `viewport-${this.viewMode}`;
  }

  /** Background color of a page (page canvas), resolved against the work default. */
  pageBackgroundOf(page: Page | null | undefined): string {
    return resolvePageBackground(page, this.manifestService.getManifest()?.settings);
  }

  /**
   * Schema 1.16 reading layout: the page's body text size in px of its format
   * frame, and the frame size. Set as data attributes on the page canvas
   * (page view) and the host (panel view); a reading-layout scroll text scales
   * the size by the canvas width / the screen itself on every measure.
   */
  readingFrameOf(page: Page | null | undefined): { px: number; width: number; height: number } | null {
    if (!page?.layout) return null;
    const cached = this.readingFrameCache;
    if (cached?.page === page) return cached.value;
    const frame = formatFramePx(page.layout.format, page.layout.canvasSize, pageAspectRatio(page));
    const value = frame.width > 0 && frame.height > 0
      ? { px: readingTextFramePx(page.layout.format, frame), width: frame.width, height: frame.height }
      : null;
    this.readingFrameCache = { page, value };
    return value;
  }
  private readingFrameCache: { page: Page; value: { px: number; width: number; height: number } | null } | null = null;

  /** Page view's balloon lettering floor (CSS px) for a page: lower on paper formats (DIN A4, US Letter). */
  pageMinLetteringPx(page: Page | null | undefined): number {
    return minLetteringFor(page?.layout?.format);
  }

  /** Background of the whole viewport: the current panel's page color. */
  getViewportBackground(): string {
    return this.surround ?? this.pageBackground ?? this.pageBackgroundOf(this.page);
  }

  /**
   * Panel-view base lettering scale: proportional to the panel box (the
   * artwork as shown), like the CMS editor's panel view — balloons keep their
   * size and place on the artwork when the window narrows or on a phone,
   * instead of staying screen-height sized and covering the panel.
   * pw-speech-bubbles raises small results to its legibility floor with the
   * tail tip kept on the speaker (anchorTailTip).
   */
  getPanelReadingScale(): number {
    return artworkLetteringScale(this.getContainerWidth(), this.getContainerHeight());
  }

  /**
   * Page-view lettering scale: the player viewport height relative to the DIN
   * A4 authoring frame (1123 px), capped by the page height — pages letter
   * somewhat larger than panel view, like the editor's page view.
   */
  getReadingScale(): number {
    const host = this.elementRef.nativeElement as HTMLElement;
    // The host is an inline custom element: clientHeight is always 0, the box is not.
    const h = host.getBoundingClientRect().height;
    const screen = h > 0 ? h / 1123 : 1;
    if (this.viewMode === 'page') {
      // The editor letters each page format at page height / 1123 (the panel
      // shown full-frame); a page smaller than the screen (a letterboxed
      // phone page) letters smaller instead of covering the panel.
      const canvas = host.querySelector('.pt-frame .page-canvas') as HTMLElement | null;
      const pageHeight = canvas?.clientHeight ?? 0;
      if (pageHeight > 0) {
        return Math.min(screen, pageHeight / 1123);
      }
    }
    return screen;
  }

  /**
   * Base lettering scale of a page-view panel: the page's UNIFORM lettering
   * scale (every panel of the page the same — font size 15 is one size in a
   * page-high panel and in a small one, as in print): panel view's artwork
   * scale of a full-width landscape panel of the page (pageLetteringScale of
   * the page canvas width, never above the screen scale), as the editor's
   * page view letters it. pw-speech-bubbles raises it to the MIN_LETTERING_PX
   * floor with the tail tip kept, and shrinks a balloon back towards its
   * panel-view size when it would not fit its panel.
   */
  getPageReadingScale(_placement: PanelPlacement): number {
    const host = this.elementRef.nativeElement as HTMLElement;
    const h = host.getBoundingClientRect().height;
    const screen = h > 0 ? h / 1123 : Number.POSITIVE_INFINITY;
    const canvas = host.querySelector('.pt-frame .page-canvas') as HTMLElement | null;
    return Math.min(screen, pageLetteringScale(canvas?.clientWidth ?? 0));
  }

  /**
   * Get the container width in pixels (panel view).
   * Used by pw-speech-bubbles to convert normalized coordinates to pixels.
   */
  getContainerWidth(): number {
    const container = this.currentPanelContainer();
    return container ? container.clientWidth : 0;
  }

  /**
   * Get the container height in pixels (panel view).
   */
  getContainerHeight(): number {
    const container = this.currentPanelContainer();
    return container ? container.clientHeight : 0;
  }

  /**
   * The current panel's container: during a transition the outgoing panel's
   * comes first in the DOM, with a box of its own.
   */
  private currentPanelContainer(): HTMLElement | null {
    const host = this.elementRef.nativeElement as HTMLElement;
    return host.querySelector<HTMLElement>('.t-frame .panel-container') ?? host.querySelector<HTMLElement>('.panel-container');
  }

  /** Lettering scale of the outgoing panel: from its own box (see getPanelReadingScale). */
  getLeavingReadingScale(): number {
    const box = this.leavingBox;
    return box ? artworkLetteringScale(box.width, box.height) : this.getPanelReadingScale();
  }

  /** Width / height of the current page's frame (its output format). */
  get pageAspect(): number {
    return pageAspectRatio(this.page);
  }

  /**
   * Part of the page page view shows (normalized to the page). On phones
   * (host narrower than COMPACT_PAGE_WIDTH) it is the bounding box of the
   * page's panel FRAMES (schema 1.13 — the hidden part of a framed panel's
   * image box takes no screen space): the page margins and the letterbox
   * around the page's own aspect give way, so the panels run edge to edge —
   * fitted, never cropped. Elsewhere the whole page, as designed.
   */
  get pageFit(): FrameRect {
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    const width = (this.elementRef.nativeElement as HTMLElement).getBoundingClientRect().width;
    const placements = this.page?.layout?.placements ?? [];
    if (!width || width >= COMPACT_PAGE_WIDTH || !placements.length) {
      return whole;
    }
    const bounds = framesBounds(placements);
    return bounds && bounds.w > 0.01 && bounds.h > 0.01 ? bounds : whole;
  }

  /** Aspect of the box page view fits to the screen (the page, or its panels on phones). */
  get stageAspect(): number {
    const fit = this.pageFit;
    return (this.pageAspect * fit.w) / fit.h;
  }

  /**
   * Rendered width in pixels of a page-view panel's IMAGE BOX (`w` of the
   * page canvas) — the container the panel's layers, bubbles and hotspots are
   * normalized to, and the width its image variant is chosen for. A framed
   * placement's frame is smaller (see frameOf).
   */
  getPagePanelWidth(placement: PanelPlacement): number {
    const pageCanvas = this.elementRef.nativeElement.querySelector('.page-canvas');
    if (!pageCanvas) return 0;
    return placement.w * pageCanvas.clientWidth;
  }

  /**
   * Rendered height in pixels of a page-view panel's image box (see getPagePanelWidth).
   */
  getPagePanelHeight(placement: PanelPlacement): number {
    const pageCanvas = this.elementRef.nativeElement.querySelector('.page-canvas');
    if (!pageCanvas) return 0;
    return placement.h * pageCanvas.clientHeight;
  }

  /**
   * Re-emit a hotspot activation with the owning panel id attached
   */
  onHotspotActivate(evt: { hotspot: Hotspot; x: number; y: number }, panelId: string | null): void {
    this.hotspotActivate.emit({ ...evt, panelId });
  }

  /**
   * Dead-click capture: clicks on panel content that hit no hotspot
   * (hotspot hits stop propagation in the overlay and never reach this).
   * Does NOT stop propagation itself — tap-to-advance keeps working.
   */
  onPanelContainerClick(event: MouseEvent, panelId: string | null): void {
    if (!this.interactive) return;
    const el = event.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    this.deadClick.emit({
      x: Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)),
      panelId,
    });
  }

  /**
   * Handle viewport click
   */
  onViewportClick(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    this.viewportClick.emit({ x, y });
  }

  /**
   * Handle keyboard activation
   */
  onKeyboardActivate(event: Event): void {
    event.preventDefault();
    // Emit click at center of viewport
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = rect.width / 2;
    const y = rect.height / 2;

    this.viewportClick.emit({ x, y });
  }

  /**
   * Handle mouse down for pan
   */
  @HostListener('mousedown', ['$event'])
  onMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return; // Left button only

    this.isDragging = true;
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.lastPanX = this.panX;
    this.lastPanY = this.panY;

    // Track for swipe detection
    this.swipeStartX = event.clientX;
    this.swipeStartY = event.clientY;
    this.swipeStartTime = Date.now();

    event.preventDefault();
  }

  /**
   * Handle mouse move for pan
   */
  @HostListener('document:mousemove', ['$event'])
  onMouseMove(event: MouseEvent): void {
    if (!this.isDragging) return;

    const deltaX = event.clientX - this.dragStartX;
    const deltaY = event.clientY - this.dragStartY;

    const newPanX = this.lastPanX + deltaX;
    const newPanY = this.lastPanY + deltaY;

    this.transformChange.emit({
      panX: newPanX,
      panY: newPanY,
      zoom: this.zoom,
    });
  }

  /**
   * Handle mouse up for pan
   */
  @HostListener('document:mouseup', ['$event'])
  onMouseUp(event: MouseEvent): void {
    // Detect swipe before resetting drag state
    if (this.isDragging) {
      this.detectSwipe(event.clientX, event.clientY);
    }
    
    this.isDragging = false;
  }

  /**
   * Handle mouse wheel for zoom
   */
  @HostListener('wheel', ['$event'])
  onWheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) return; // Zoom only with Ctrl/Cmd

    event.preventDefault();

    const delta = -event.deltaY;
    const zoomFactor = 0.001;
    const newZoom = Math.max(0.1, Math.min(5, this.zoom + delta * zoomFactor));

    this.transformChange.emit({
      panX: this.panX,
      panY: this.panY,
      zoom: newZoom,
    });
  }

  /**
   * Handle touch start
   */
  @HostListener('touchstart', ['$event'])
  onTouchStart(event: TouchEvent): void {
    if (event.touches.length === 1) {
      // Single touch - pan
      this.isTouching = true;
      this.isPinching = false;
      this.tapCandidate = true;

      const touch = event.touches[0];
      this.touchStartX = touch.clientX;
      this.touchStartY = touch.clientY;
      this.lastTouchPanX = this.panX;
      this.lastTouchPanY = this.panY;
      
      // Track for swipe detection
      this.swipeStartX = touch.clientX;
      this.swipeStartY = touch.clientY;
      this.swipeStartTime = Date.now();
    } else if (event.touches.length === 2) {
      // Two touches - pinch zoom
      this.isTouching = false;
      this.isPinching = true;
      this.tapCandidate = false;

      this.initialPinchDistance = this.getPinchDistance(event.touches);
      this.lastPinchZoom = this.zoom;
    }
  }

  /**
   * Handle touch move
   */
  @HostListener('touchmove', ['$event'])
  onTouchMove(event: TouchEvent): void {
    if (this.isTouching && event.touches.length === 1) {
      // Pan with single touch
      event.preventDefault();
      
      const touch = event.touches[0];
      const deltaX = touch.clientX - this.touchStartX;
      const deltaY = touch.clientY - this.touchStartY;

      const newPanX = this.lastTouchPanX + deltaX;
      const newPanY = this.lastTouchPanY + deltaY;

      this.transformChange.emit({
        panX: newPanX,
        panY: newPanY,
        zoom: this.zoom,
      });
    } else if (this.isPinching && event.touches.length === 2) {
      // Pinch zoom with two touches
      event.preventDefault();
      
      const currentDistance = this.getPinchDistance(event.touches);
      const scale = currentDistance / this.initialPinchDistance;
      const newZoom = Math.max(0.1, Math.min(5, this.lastPinchZoom * scale));

      this.transformChange.emit({
        panX: this.panX,
        panY: this.panY,
        zoom: newZoom,
      });
    }
  }

  /**
   * Handle touch end
   */
  @HostListener('touchend', ['$event'])
  @HostListener('touchcancel', ['$event'])
  onTouchEnd(event: TouchEvent): void {
    // Detect swipe before resetting touch state
    if (event.changedTouches.length > 0 && this.isTouching) {
      const touch = event.changedTouches[0];
      this.detectSwipe(touch.clientX, touch.clientY);
    }

    if (event.type === 'touchend' && event.touches.length === 0 && this.tapCandidate
        && event.changedTouches.length === 1) {
      this.detectDoubleTap(event, event.changedTouches[0]);
    }
    if (event.touches.length === 0) {
      this.tapCandidate = false;
      this.isTouching = false;
      this.isPinching = false;
    } else if (event.touches.length === 1 && this.isPinching) {
      // Switched from pinch to pan
      this.isPinching = false;
      this.isTouching = true;
      
      const touch = event.touches[0];
      this.touchStartX = touch.clientX;
      this.touchStartY = touch.clientY;
      this.lastTouchPanX = this.panX;
      this.lastTouchPanY = this.panY;
      
      // Reset swipe tracking
      this.swipeStartX = touch.clientX;
      this.swipeStartY = touch.clientY;
      this.swipeStartTime = Date.now();
    }
  }

  /**
   * Calculate distance between two touch points
   */
  private getPinchDistance(touches: TouchList): number {
    const touch1 = touches[0];
    const touch2 = touches[1];
    
    const dx = touch2.clientX - touch1.clientX;
    const dy = touch2.clientY - touch1.clientY;
    
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Reset transform to default
   */
  resetTransform(): void {
    this.transformChange.emit({
      panX: 0,
      panY: 0,
      zoom: 1,
    });
  }

  /**
   * Fit panel to viewport
   */
  fitToViewport(): void {
    if (!this.panel) return;

    // Calculate zoom to fit
    // This would need viewport dimensions - simplified for now
    this.transformChange.emit({
      panX: 0,
      panY: 0,
      zoom: 1,
    });
  }

  /**
   * Get panel dimensions
   */
  getPanelDimensions(): { width: number; height: number } {
    if (!this.panel) {
      return { width: 0, height: 0 };
    }

    // Calculate from layers - simplified
    return { width: 800, height: 600 };
  }

  /**
   * Detect overflow in all directions
   */
  detectOverflow(): void {
    if (!this.panel) {
      this.hasOverflowLeft = false;
      this.hasOverflowRight = false;
      this.hasOverflowTop = false;
      this.hasOverflowBottom = false;
      return;
    }

    const panelDim = this.getPanelDimensions();
    const viewportWidth = 800; // Would get from actual viewport element
    const viewportHeight = 600;

    // Check if content can scroll in each direction
    this.hasOverflowLeft = this.panX < 0;
    this.hasOverflowRight = this.panX + panelDim.width * this.zoom > viewportWidth;
    this.hasOverflowTop = this.panY < 0;
    this.hasOverflowBottom = this.panY + panelDim.height * this.zoom > viewportHeight;
  }

  /**
   * Navigate left (show more content on the right)
   */
  navigateLeft(): void {
    const step = 200;
    this.transformChange.emit({
      panX: this.panX + step,
      panY: this.panY,
      zoom: this.zoom,
    });
  }

  /**
   * Navigate right (show more content on the left)
   */
  navigateRight(): void {
    const step = 200;
    this.transformChange.emit({
      panX: this.panX - step,
      panY: this.panY,
      zoom: this.zoom,
    });
  }

  /**
   * Navigate up (show more content below)
   */
  navigateUp(): void {
    const step = 200;
    this.transformChange.emit({
      panX: this.panX,
      panY: this.panY + step,
      zoom: this.zoom,
    });
  }

  /**
   * Navigate down (show more content above)
   */
  navigateDown(): void {
    const step = 200;
    this.transformChange.emit({
      panX: this.panX,
      panY: this.panY - step,
      zoom: this.zoom,
    });
  }

  /**
   * Index of a panel in the current page's reading order, or -1 when absent.
   * Used to order the page-view video sequencer.
   */
  readingOrderIndexOf(panelId: string): number {
    return this.page?.readingOrder ? this.page.readingOrder.indexOf(panelId) : -1;
  }

  /**
   * Page view: where a panel's spoken lines queue (`pwBubbleClockOrder`).
   * The DOM follows z-order, not reading order, so the voices are told the
   * page's `readingOrder` position; panels missing from it come after, in
   * layout order.
   */
  voiceOrderOf(panelId: string): number {
    const index = this.readingOrderIndexOf(panelId);
    if (index >= 0) return index;
    const placements = this.page?.layout?.placements ?? [];
    return (this.page?.readingOrder?.length ?? 0) + Math.max(0, placements.findIndex((p) => p.panelId === panelId));
  }

  /**
   * Get panels sorted by z-index (lowest to highest for rendering order)
   */
  getSortedPanels(): PanelPlacement[] {
    if (!this.page?.layout.placements) return [];
    
    return [...this.page.layout.placements].sort((a, b) => {
      const zA = a.z ?? 0;
      const zB = b.z ?? 0;
      return zA - zB;
    });
  }

  /**
   * Convert normalized value (0-1) to percentage
   */
  toPercent(value: number): number {
    return value * 100;
  }

  /**
   * Get CSS transform for panel (rotation)
   */
  getPanelTransform(placement: PanelPlacement): string {
    if (!placement.r || placement.r === 0) {
      return 'none';
    }
    return `rotate(${placement.r}deg)`;
  }

  /**
   * Get transform origin CSS for panel
   */
  getTransformOrigin(placement: PanelPlacement): string {
    if (!placement.origin) {
      return 'center center'; // Default
    }
    
    const x = placement.origin.x * 100;
    const y = placement.origin.y * 100;
    return `${x}% ${y}%`;
  }

  /**
   * The frame of a page-view placement (schema 1.13): the window of the
   * panel's image box the page shows — `.panel-container` is positioned and
   * sized by it (border, hit area, focus ring). An unframed placement's frame
   * is its box. Normalized to the page.
   */
  frameOf(placement: PanelPlacement): FrameRect {
    return placementFrame(placement);
  }

  /**
   * The frame as fractions of the placement's image box (`vx`/`vy`/`vw`/`vh`,
   * whole box when unframed): the part of the box readers see. Page-view
   * balloons stay inside it, so a frame never cuts one off.
   */
  cropOf(placement: PanelPlacement): { vx: number; vy: number; vw: number; vh: number } {
    if (this.isTextPanelPlacement(placement)) return { vx: 0, vy: 0, vw: 1, vh: 1 };
    return placementCrop(placement);
  }

  /**
   * The border a panel shows (format 1.14.0): its own `border` over the
   * work's `settings.typography.panel_border_style` over the format default.
   */
  panelBorderOf(panel: Panel | null | undefined): ResolvedPanelBorder {
    return resolvePanelBorder(this.manifestService.getManifest()?.settings?.typography?.panel_border_style, panel?.border);
  }

  /** Page-view border of a placement (current page, or the leaving page's panels). */
  placementBorderOf(placement: PanelPlacement, leaving = false): ResolvedPanelBorder {
    const panel = leaving ? this.getLeavingPanel(placement.panelId) : this.panels?.[placement.panelId];
    return this.panelBorderOf(panel);
  }

  /** The look of the work's reading arrows as stored (format 1.23.0). */
  get arrowStyle(): unknown {
    return this.manifestService.getManifest()?.settings?.typography?.reading_arrow_style;
  }

  /**
   * The shortest a reading arrow of `page` may be, in frame px: 14 CSS px on
   * this screen (a big-screen page on a phone would shrink it to a speck).
   * Print keeps the authored size. The page box is the one the stylesheet
   * fits: the stage aspect inside the screen, scaled up by the shown part.
   */
  arrowMinLength(page: Page | null | undefined): number {
    if (!page?.readingArrows?.length || isPrintRender()) return 0;
    const host = (this.elementRef.nativeElement as HTMLElement).getBoundingClientRect();
    const frame = formatFramePx(page.layout?.format, page.layout?.canvasSize, pageAspectRatio(page));
    const canvasWidth = Math.min(host.width, host.height * this.stageAspect) / this.pageFit.w;
    return canvasWidth > 0 ? Math.round((READING_ARROW_MIN_SCREEN_PX * frame.width * 10) / canvasWidth) / 10 : 0;
  }

  /**
   * A page-view frame in frame px (the page's output-format frame, e.g. A4
   * portrait 794 × 1123): the size `pw-panel-border` draws its line in, so
   * the line scales with the page like the artwork does.
   */
  borderFrameOf(placement: PanelPlacement, page: Page | null | undefined): { width: number; height: number } {
    const frame = placementFrame(placement);
    const size = formatFramePx(page?.layout?.format, page?.layout?.canvasSize, pageAspectRatio(page ?? null));
    return { width: frame.w * size.width, height: frame.h * size.height };
  }

  /**
   * The panel-view box in frame px: the box divided by the scale the
   * current page would have on this screen, so the line weighs the same in
   * panel view as in page view on one screen.
   */
  get panelBorderBox(): { width: number; height: number } {
    return this.borderBoxFor(this.panelBox, this.page);
  }

  /** A panel-view box in frame px of `page` (see panelBorderBox). */
  private borderBoxFor(box: { width: number; height: number } | null, page: Page | null | undefined): { width: number; height: number } {
    if (!box) return { width: 0, height: 0 };
    const frame = formatFramePx(page?.layout?.format, page?.layout?.canvasSize, pageAspectRatio(page ?? null));
    const viewport = this.viewportSize;
    const scale = viewport ? pageScaleOnScreen(frame, viewport.width, viewport.height) : 1;
    return { width: box.width / scale, height: box.height / scale };
  }

  /**
   * Inline size and offset of `.panel-content` (the image box) inside its
   * frame element, in percent of the frame: `1 / vw` wide, shifted left by
   * `vx / vw`. The frame's `overflow: hidden` clips the rest. For an unframed
   * placement this is 0 / 0 / 100 % / 100 %.
   */
  panelBoxStyle(placement: PanelPlacement): BoxStyle {
    // A text panel (format 1.22) is set for its frame: the crop has no meaning there.
    if (this.isTextPanelPlacement(placement)) return { left: '0%', top: '0%', width: '100%', height: '100%' };
    return placementBoxStyle(placement);
  }

  /**
   * The footnote marks of a panel as drawn here (format 1.17): marks on a
   * shown balloon (pw-speech-bubbles) and the rest (pw-footnote-marks). Null
   * when the toggle is off or the panel has none. Memoized per panel.
   */
  footnotesOf(panelId: string | null | undefined, panel: Panel | null | undefined): PanelFootnoteView | null {
    if (!this.footnotesEnabled || !panelId || !this.footnotes) return null;
    const notes = this.footnotes.get(panelId);
    if (!notes?.length) return null;
    const lang = this.translate?.currentLang ?? '';
    return this.footnoteViews.get(panelId, notes, panel, this.speechEnabled, lang, (note) =>
      footnoteText(this.translate, note.kind === 'source' ? 'mark_source' : 'mark_note', { n: note.number }));
  }

  /**
   * Mark height in CSS px: 2.2 % of the shorter side of the page as shown
   * (page view: the page canvas; panel view: the screen the page would fill),
   * clamped to 16–26 px.
   */
  footnoteMarkPx(): number {
    if (this.viewMode === 'page') {
      const canvas = this.elementRef.nativeElement.querySelector('.pt-frame .page-canvas') as HTMLElement | null;
      if (canvas && canvas.clientWidth > 0) {
        return footnoteMarkSize(Math.min(canvas.clientWidth, canvas.clientHeight || canvas.clientWidth));
      }
    }
    const viewport = this.viewportSize;
    return footnoteMarkSize(viewport ? Math.min(viewport.width, viewport.height) : 0);
  }

  /** Corner mark distance from the frame edge, CSS px: the panel's border line + 6 px. */
  footnoteInset(panel: Panel | null | undefined, frameWidthPx: number, framePx: number): number {
    return footnoteInsetPx(this.panelBorderOf(panel), frameWidthPx, framePx);
  }

  /** Panel view: the corner inset for the current panel box. */
  panelFootnoteInset(panel: Panel | null | undefined): number {
    return this.footnoteInset(panel, this.panelBox?.width ?? 0, this.panelBorderBox.width);
  }

  /** Page view: the corner inset for a placement's frame on the current page. */
  placementFootnoteInset(placement: PanelPlacement, panel: Panel | null | undefined): number {
    const frameOnScreen = this.getPagePanelWidth(placement) * this.cropOf(placement).vw;
    return this.footnoteInset(panel, frameOnScreen, this.borderFrameOf(placement, this.page).width);
  }

  onFootnoteActivate(panelId: string | null | undefined, footnoteId: string): void {
    if (!panelId || !this.interactive) return;
    this.footnoteActivate.emit({ panelId, footnoteId });
  }

  /**
   * Handle panel click in page view
   */
  onPanelClick(event: MouseEvent, panelId: string): void {
    event.stopPropagation();
    
    // Get click coordinates relative to panel
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    // Emit viewport click with panel context
    this.viewportClick.emit({ x, y });

    console.log(`Panel clicked: ${panelId} at (${x.toFixed(0)}, ${y.toFixed(0)})`);
  }

  /**
   * Keyboard activation (Enter/Space) of a focusable page-view panel —
   * mirrors onPanelClick with the panel center as the activation point.
   */
  onPanelKeyboardActivate(event: Event, panelId: string): void {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.viewportClick.emit({ x: rect.width / 2, y: rect.height / 2 });
    console.log(`Panel activated via keyboard: ${panelId}`);
  }

  /**
   * Check if point is inside a rotated panel
   * Used for precise hit testing when panels have rotation
   */
  isPointInRotatedPanel(
    point: { x: number; y: number },
    placement: PanelPlacement,
    canvasWidth: number,
    canvasHeight: number
  ): boolean {
    // Convert the normalized FRAME (the panel as the page shows it) to pixel coordinates
    const frame = placementFrame(placement);
    const panelX = frame.x * canvasWidth;
    const panelY = frame.y * canvasHeight;
    const panelWidth = frame.w * canvasWidth;
    const panelHeight = frame.h * canvasHeight;

    // If no rotation, simple bounding box check
    if (!placement.r || placement.r === 0) {
      return (
        point.x >= panelX &&
        point.x <= panelX + panelWidth &&
        point.y >= panelY &&
        point.y <= panelY + panelHeight
      );
    }

    // For rotated panels, transform point to panel's local space
    const origin = placement.origin || { x: 0.5, y: 0.5 };
    const originX = panelX + panelWidth * origin.x;
    const originY = panelY + panelHeight * origin.y;

    // Translate point to origin
    const translatedX = point.x - originX;
    const translatedY = point.y - originY;

    // Rotate point by negative rotation angle (inverse rotation)
    const angleRad = (-placement.r * Math.PI) / 180;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);

    const rotatedX = translatedX * cos - translatedY * sin;
    const rotatedY = translatedX * sin + translatedY * cos;

    // Translate back and check if in axis-aligned bounding box
    const localX = rotatedX + panelWidth * origin.x;
    const localY = rotatedY + panelHeight * origin.y;

    return (
      localX >= 0 &&
      localX <= panelWidth &&
      localY >= 0 &&
      localY <= panelHeight
    );
  }

  /**
   * Get the panel at a specific point, considering rotation and z-index
   * Returns the top-most panel (highest z-index) at the given point
   */
  getPanelAtPoint(point: { x: number; y: number }): PanelPlacement | null {
    if (!this.page?.layout.placements) return null;

    const canvas = document.querySelector('.page-canvas') as HTMLElement;
    if (!canvas) return null;

    const canvasWidth = canvas.offsetWidth;
    const canvasHeight = canvas.offsetHeight;

    // Check from highest z-index to lowest (reverse of render order)
    const sortedPanels = this.getSortedPanels().reverse();

    for (const placement of sortedPanels) {
      if (this.isPointInRotatedPanel(point, placement, canvasWidth, canvasHeight)) {
        return placement;
      }
    }

    return null;
  }

  /**
   * Get panel by ID from panels map
   */
  getPanel(panelId: string): Panel | undefined {
    if (!this.panels || !this.panels[panelId]) {
      console.warn(`Panel not found: ${panelId}`);
      return undefined;
    }
    return this.panels[panelId];
  }

  /**
   * Whether a page-view panel renders interactive hotspots. Such panels
   * must not be buttons themselves — nesting the hotspot buttons inside
   * an interactive container breaks screen readers (axe: nested-interactive).
   */
  panelHasHotspots(panelId: string): boolean {
    const panel = this.panels?.[panelId];
    return this.interactive && !!panel?.hotspots?.length;
  }

  /**
   * Alt text of a layer: for the panel's main image its description
   * (`accessibility.alt`, format 1.19), else the asset's alt from the catalog.
   */
  getAltText(layer: Layer, panel?: Pick<Panel, 'layers' | 'accessibility'> | null): string {
    return layerAltTextFor(this.manifestService.getManifest()?.assets?.catalog, layer, panel, this.locale);
  }

  /** Accessible name of a page-view panel tile: its description, else "Panel <id>". */
  panelLabel(panelId: string): string {
    return panelDescriptionText(this.getPanel(panelId), this.locale) || 'Panel ' + panelId;
  }

  /**
   * Detect swipe gesture
   */
  private detectSwipe(endX: number, endY: number): void {
    const deltaX = endX - this.swipeStartX;
    const deltaY = endY - this.swipeStartY;
    const deltaTime = Date.now() - this.swipeStartTime;
    
    // Calculate distance and velocity
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    const velocity = distance / deltaTime; // pixels per millisecond
    
    // Check if it's a valid swipe (fast enough and far enough)
    if (deltaTime > this.maxSwipeTime || distance < this.minSwipeDistance) {
      return; // Not a swipe, just a slow drag
    }
    
    if (velocity < this.minSwipeVelocity) {
      return; // Too slow to be considered a swipe
    }
    
    // Determine swipe direction (prioritize horizontal or vertical)
    const absDeltaX = Math.abs(deltaX);
    const absDeltaY = Math.abs(deltaY);
    
    if (absDeltaX > absDeltaY) {
      // Horizontal swipe
      if (deltaX > 0) {
        this.swipe.emit('right');
      } else {
        this.swipe.emit('left');
      }
    } else {
      // Vertical swipe
      if (deltaY > 0) {
        this.swipe.emit('down');
      } else {
        this.swipe.emit('up');
      }
    }
  }

  /**
   * Handle viewport mouse move for navigation arrows
   */
  onViewportMouseMove(event: MouseEvent): void {
    // Arrows in panel view (previous / next panel) and page view (pages)
    if (this.viewMode !== 'panel' && this.viewMode !== 'page') {
      this.showLeftArrow = false;
      this.showRightArrow = false;
      return;
    }

    const target = event.currentTarget as HTMLElement;
    if (!target) return;

    const rect = target.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const width = rect.width;

    const leftZoneWidth = width * this.hoverZonePercent;
    const rightZoneStart = width - (width * this.hoverZonePercent);

    this.showLeftArrow = x <= leftZoneWidth;
    this.showRightArrow = x >= rightZoneStart;
  }

  /** Double-click: open the panel under the pointer (page view) / go back to the page (panel view). */
  onViewportDoubleClick(event: MouseEvent): void {
    // A double tap already handled by detectDoubleTap — the browser may still
    // send its own dblclick, which would toggle the view straight back.
    if (Date.now() - this.lastTouchDoubleTapAt < 1000) {
      return;
    }
    this.toggleViewAt(event.target as Element | null);
  }

  /** Touch counterpart of `dblclick`: two quick taps close together. */
  private detectDoubleTap(event: TouchEvent, touch: Touch): void {
    const now = Date.now();
    const moved = Math.hypot(touch.clientX - this.touchStartX, touch.clientY - this.touchStartY);
    if (moved > this.tapMaxMovement || now - this.swipeStartTime > this.tapMaxDuration) {
      this.lastTapTime = 0;
      return;
    }
    const isSecondTap = this.lastTapTime > 0
      && now - this.lastTapTime <= this.doubleTapMaxDelay
      && Math.hypot(touch.clientX - this.lastTapX, touch.clientY - this.lastTapY) <= this.doubleTapMaxDistance;
    if (!isSecondTap) {
      this.lastTapTime = now;
      this.lastTapX = touch.clientX;
      this.lastTapY = touch.clientY;
      return;
    }
    this.lastTapTime = 0;
    this.lastTouchDoubleTapAt = now;
    this.toggleViewAt(event.target as Element | null);
  }

  private toggleViewAt(target: Element | null): void {
    if (target?.closest?.('button, a, input, select, textarea')) {
      return;
    }
    if (this.viewMode === 'page') {
      const host = target?.closest?.('[data-panel-id]');
      this.panelDoubleClick.emit(host?.getAttribute('data-panel-id') ?? null);
    } else if (this.viewMode === 'panel') {
      this.panelDoubleClick.emit(this.currentPanelId);
    }
  }

  /**
   * Handle viewport mouse leave - hide arrows
   */
  onViewportMouseLeave(): void {
    this.showLeftArrow = false;
    this.showRightArrow = false;
  }

  /**
   * Navigate to previous panel
   */
  onNavigatePrevious(): void {
    this.navigatePrevious.emit();
  }

  /**
   * Navigate to next panel
   */
  onNavigateNext(): void {
    this.navigateNext.emit();
  }

  /**
   * Set focus on a specific panel
   */
  focusPanel(panelId: string | null): void {
    this.focusedPanelId = panelId;
    
    if (panelId && this.page?.readingOrder) {
      this.focusedPanelIndex = this.page.readingOrder.indexOf(panelId);
    } else {
      this.focusedPanelIndex = -1;
    }
    
    this.panelFocus.emit(panelId);
  }

  /**
   * Handle keyboard navigation (Tab key)
   */
  // Angular 21 types key-event listener arguments as `Event`.
  @HostListener('keydown.tab', ['$event'])
  onKeydownTab(event: Event): void {
    if (this.viewMode !== 'page' || !this.page?.readingOrder) return;
    
    event.preventDefault();
    
    const readingOrder = this.page.readingOrder;
    const currentIndex = this.focusedPanelIndex;
    
    if ((event as KeyboardEvent).shiftKey) {
      // Navigate backwards (Shift+Tab)
      const newIndex = currentIndex <= 0 ? readingOrder.length - 1 : currentIndex - 1;
      this.focusPanel(readingOrder[newIndex]);
    } else {
      // Navigate forwards (Tab)
      const newIndex = currentIndex >= readingOrder.length - 1 ? 0 : currentIndex + 1;
      this.focusPanel(readingOrder[newIndex]);
    }
  }

  /**
   * Handle arrow key navigation
   */
  @HostListener('keydown.arrowRight', ['$event'])
  @HostListener('keydown.arrowDown', ['$event'])
  onKeydownNext(event: Event): void {
    if (this.viewMode !== 'page' || !this.page?.readingOrder) return;
    
    event.preventDefault();
    
    const readingOrder = this.page.readingOrder;
    const currentIndex = this.focusedPanelIndex;
    const newIndex = currentIndex >= readingOrder.length - 1 ? 0 : currentIndex + 1;
    
    this.focusPanel(readingOrder[newIndex]);
  }

  @HostListener('keydown.arrowLeft', ['$event'])
  @HostListener('keydown.arrowUp', ['$event'])
  onKeydownPrevious(event: Event): void {
    if (this.viewMode !== 'page' || !this.page?.readingOrder) return;
    
    event.preventDefault();
    
    const readingOrder = this.page.readingOrder;
    const currentIndex = this.focusedPanelIndex;
    const newIndex = currentIndex <= 0 ? readingOrder.length - 1 : currentIndex - 1;
    
    this.focusPanel(readingOrder[newIndex]);
  }

  /**
   * Handle panel click with overlap handling
   * Enhanced to set focus on clicked panel
   */
  onPanelClickWithFocus(event: MouseEvent): void {
    if (this.viewMode !== 'page') return;
    
    const canvas = event.currentTarget as HTMLElement;
    if (!canvas) return;
    
    // Determine which panel was clicked
    const rect = canvas.getBoundingClientRect();
    const point = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
    
    // Find the top-most panel at click position
    const clickedPanel = this.getPanelAtPoint(point);
    
    if (clickedPanel) {
      this.focusPanel(clickedPanel.panelId);
      console.log(`Panel focused: ${clickedPanel.panelId} (z-index: ${clickedPanel.z || 0})`);
    } else {
      // Clicked on empty space - clear focus
      this.focusPanel(null);
    }
  }

  /**
   * Handle keyboard activation of canvas (Enter/Space)
   * Focuses on the first panel in reading order if nothing is focused
   */
  onCanvasKeyboardActivate(event: Event): void {
    if (this.viewMode !== 'page') return;
    
    event.preventDefault();
    
    // If nothing is focused, focus on the first panel in reading order
    if (!this.focusedPanelId && this.page?.readingOrder && this.page.readingOrder.length > 0) {
      this.focusPanel(this.page.readingOrder[0]);
    }
  }

  /**
   * Get focus rect for a panel (accounting for rotation)
   * Returns the bounding box coordinates for focus visualization
   */
  getFocusRect(placement: PanelPlacement): {
    left: number;
    top: number;
    width: number;
    height: number;
    rotation: number;
  } | null {
    const canvas = document.querySelector('.page-canvas') as HTMLElement;
    if (!canvas) return null;
    
    const canvasWidth = canvas.offsetWidth;
    const canvasHeight = canvas.offsetHeight;

    // Convert the normalized frame to pixel coordinates
    const frame = placementFrame(placement);
    const left = frame.x * canvasWidth;
    const top = frame.y * canvasHeight;
    const width = frame.w * canvasWidth;
    const height = frame.h * canvasHeight;
    
    return {
      left,
      top,
      width,
      height,
      rotation: placement.r || 0
    };
  }

  /**
   * Check if a panel is currently focused
   */
  isPanelFocused(panelId: string): boolean {
    return this.focusedPanelId === panelId;
  }

  /**
   * Check if a panel is visible in viewport (for culling)
   */
  isPanelVisible(placement: PanelPlacement): boolean {
    if (!this.enableViewportCulling) {
      return true; // Always visible if culling disabled
    }

    const canvas = document.querySelector('.page-canvas') as HTMLElement;
    if (!canvas) return true;
    
    // Convert the normalized frame to pixel coordinates
    const frame = placementFrame(placement);
    const panelLeft = frame.x * canvas.offsetWidth;
    const panelTop = frame.y * canvas.offsetHeight;
    const panelWidth = frame.w * canvas.offsetWidth;
    const panelHeight = frame.h * canvas.offsetHeight;

    // Simple bounding box check (could be enhanced for rotation)
    const panelRight = panelLeft + panelWidth;
    const panelBottom = panelTop + panelHeight;

    // Check if panel intersects viewport
    const isVisible = !(
      panelRight < 0 ||
      panelBottom < 0 ||
      panelLeft > canvas.offsetWidth ||
      panelTop > canvas.offsetHeight
    );

    // Track visible panels
    if (isVisible) {
      this.visiblePanels.add(placement.panelId);
    } else {
      this.visiblePanels.delete(placement.panelId);
    }

    return isVisible;
  }

  /**
   * Start performance measurement
   */
  startPerformanceMeasurement(): void {
    this.performanceStartTime = performance.now();
  }

  /**
   * End performance measurement and emit metrics
   */
  endPerformanceMeasurement(): void {
    if (this.performanceStartTime === 0) return;

    const renderTime = performance.now() - this.performanceStartTime;
    const panelCount = this.page?.layout.placements.length || 0;
    const visiblePanelCount = this.visiblePanels.size;
    const culledPanelCount = panelCount - visiblePanelCount;

    // Calculate memory usage if available
    let memoryUsage: number | undefined;
    if ('memory' in performance) {
      const perfMemory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      if (perfMemory) {
        memoryUsage = perfMemory.usedJSHeapSize / 1024 / 1024; // MB
      }
    }

    const metrics: PerformanceMetrics = {
      renderTime,
      panelCount,
      visiblePanelCount,
      culledPanelCount,
      memoryUsage,
      transformCalculationTime: 0 // Updated separately if needed
    };

    this.performanceMetrics.emit(metrics);
    this.renderCount++;
  }

  /**
   * Get lazy loading state for images
   * Returns 'lazy' if lazy loading is enabled, 'eager' otherwise
   */
  getImageLoadingStrategy(): 'lazy' | 'eager' {
    return this.enableLazyLoading ? 'lazy' : 'eager';
  }

  /**
   * Measure transform calculation performance
   */
  measureTransformPerformance(callback: () => void): number {
    const start = performance.now();
    callback();
    const end = performance.now();
    return end - start;
  }

  /**
   * Get performance statistics
   */
  getPerformanceStats(): {
    totalRenders: number;
    averageRenderTime: number;
    visiblePanelCount: number;
    memoryUsage?: number;
  } {
    let memoryUsage: number | undefined;
    if ('memory' in performance) {
      const perfMemory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      if (perfMemory) {
        memoryUsage = perfMemory.usedJSHeapSize / 1024 / 1024; // MB
      }
    }

    return {
      totalRenders: this.renderCount,
      averageRenderTime: 0, // Would need to track average over time
      visiblePanelCount: this.visiblePanels.size,
      memoryUsage
    };
  }

  /**
   * Force garbage collection (if available)
   * Note: This is only available in dev mode or with specific flags
   */
  forceGarbageCollection(): void {
    const globalWithGC = globalThis as unknown as { gc?: () => void };
    if ('gc' in globalThis && typeof globalWithGC.gc === 'function') {
      globalWithGC.gc();
      console.log('[Performance] Garbage collection triggered');
    } else {
      console.warn('[Performance] Garbage collection not available');
    }
  }

  /**
   * Profile memory usage
   */
  profileMemory(): {
    totalJSHeapSize?: number;
    usedJSHeapSize?: number;
    jsHeapSizeLimit?: number;
  } {
    if ('memory' in performance) {
      const perfMemory = (performance as unknown as { 
        memory?: { 
          totalJSHeapSize: number; 
          usedJSHeapSize: number; 
          jsHeapSizeLimit: number 
        } 
      }).memory;
      
      if (perfMemory) {
        return {
          totalJSHeapSize: perfMemory.totalJSHeapSize / 1024 / 1024, // MB
          usedJSHeapSize: perfMemory.usedJSHeapSize / 1024 / 1024, // MB
          jsHeapSizeLimit: perfMemory.jsHeapSizeLimit / 1024 / 1024 // MB
        };
      }
    }
    return {};
  }

  /**
   * Log performance metrics to console
   */
  logPerformanceMetrics(): void {
    const stats = this.getPerformanceStats();
    const memory = this.profileMemory();

    console.group('[Performance Metrics]');
    console.log('Total Renders:', stats.totalRenders);
    console.log('Visible Panels:', stats.visiblePanelCount);
    if (stats.memoryUsage) {
      console.log('Memory Usage:', stats.memoryUsage.toFixed(2), 'MB');
    }
    if (memory.usedJSHeapSize) {
      console.log('Heap Used:', memory.usedJSHeapSize.toFixed(2), 'MB');
      console.log('Heap Total:', memory.totalJSHeapSize?.toFixed(2), 'MB');
      console.log('Heap Limit:', memory.jsHeapSizeLimit?.toFixed(2), 'MB');
    }
    console.groupEnd();
  }
}
