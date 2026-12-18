/**
 * Speech Bubbles Component
 * Renders speech bubbles using the ComicBalloon SVG renderer.
 * Supports all balloon types (normal, thought, shout, whisper, connector, cut-top variants),
 * configurable tails, hide-border effects, and per-character/per-bubble style overrides.
 * Works in both panel view and page view with normalized coordinate positioning.
 */

import {
  Component,
  Input,
  Output,
  EventEmitter,
  ElementRef,
  ChangeDetectionStrategy,
  OnChanges,
  SimpleChanges,
  AfterViewInit,
  OnDestroy,
  NgZone,
  inject,
} from '@angular/core';
import type { Subscription } from 'rxjs';

import type {
  LocaleCode,
  SpeechBubble,
  BalloonConfig,
  BalloonConfigOverride,
  Character,
} from '../../../types';
import { ComicBalloon } from '../../../utils/comic-balloon';
import type { TailOptions } from '../../../utils/comic-balloon';
import { balloonFontSpecs } from '../../../utils/balloon-markup';
import { DEFAULT_BALLOON_CONFIG, mergeBalloonConfig, balloonConfigToRenderOptions, balloonConfigToTailOptions, artworkLetteringScale } from '../../../utils/balloon-config';
import { placeGrownBody, tailConfigToTip, tailTipToTailConfig } from '../../../utils/balloon-geometry';
import { ManifestService } from '../../../services/manifest.service';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { bubbleShowAtMs } from '../../../utils/bubble-timing-utils';
import { bubbleAudioAssetId } from '../../../utils/bubble-voice-utils';
import { BubbleVoiceService } from '../../../services/bubble-voice.service';
import { FontLoaderService } from '../../../services/font-loader.service';
import { shouldReduceMotion } from '../../../utils/animation-utils';
import { isPrintRender } from '../../../utils/widget-utils';
import { type BalloonMarkOutline, balloonMarkOutline, bubbleMarkRow } from '../../../utils/footnote-marks';
import type { BubbleFootnoteMark } from '../../../utils/footnote-view';

/** Class of a timed balloon that waits for its time (schema 1.10 `showAtMs`). */
export const BUBBLE_PENDING_CLASS = 'pw-bubble-pending';

/** Where a rendered balloon's body sits, for its footnote marks (container px). */
interface BalloonGeometry {
  wrapper: HTMLElement;
  /** Wrapper's unscaled box: left/top and size (the wrapper scales about its centre). */
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
  /** The body in the wrapper's own (unscaled) px. */
  body: { x: number; y: number; width: number; height: number };
  /** The body's outline: the marks sit just outside it. */
  outline: BalloonMarkOutline;
}

/** Duration of the fade-in of a timed balloon when its time comes. */
export const BUBBLE_REVEAL_MS = 300;

/**
 * Balloons brought to the front stack from this level up. Balloons nobody
 * raised have no z-index of their own (DOM order), below the footnote marks
 * (z-index 6); a raised one covers the others and their marks, its own marks
 * on top of it.
 */
export const BUBBLE_BASE_Z = 10;

/** Smallest rendered lettering size in CSS px (balloons grow to keep text readable on small pages). */
export const MIN_LETTERING_PX = 9;

/** Centre coordinate that keeps a `size`-long balloon inside [0, extent] (centred when it cannot fit). */
export function clampCenter(center: number, size: number, extent: number): number {
  return clampCenterIn(center, size, 0, extent);
}

/** Centre coordinate that keeps a `size`-long balloon inside [lo, hi] (centred when it cannot fit). */
export function clampCenterIn(center: number, size: number, lo: number, hi: number): number {
  if (size >= hi - lo) return (lo + hi) / 2;
  return Math.min(hi - size / 2, Math.max(lo + size / 2, center));
}

/**
 * Speech Bubbles Component
 * Renders speech bubbles with SVG balloon shapes, tails, and localized text.
 * Positions bubbles using normalized coordinates relative to the container.
 */
@Component({
    selector: 'pw-speech-bubbles',
    imports: [],
    templateUrl: './speech-bubbles.component.html',
    styleUrls: ['./speech-bubbles.component.css', '../footnote-marks/footnote-mark.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class SpeechBubblesComponent implements OnChanges, AfterViewInit, OnDestroy {
  /**
   * Array of speech bubbles from the manifest (schema format)
   */
  @Input() bubbles: SpeechBubble[] = [];

  /**
   * Current locale for text resolution
   */
  @Input() locale: LocaleCode = 'en-US';

  /**
   * Container width in pixels (for converting normalized coords)
   */
  @Input() containerWidth = 0;

  /**
   * Container height in pixels (for converting normalized coords)
   */
  @Input() containerHeight = 0;

  /**
   * Base lettering scale relative to the balloon config's design values (DIN
   * A4 authoring frame = 1). Panel view passes the artwork-proportional scale
   * of the panel box (artworkLetteringScale); page view the page reading
   * scale. Lettering below MIN_LETTERING_PX is raised to it (the boosted
   * balloon keeps its tail tip, see anchorTailTip).
   */
  @Input() readingScale = 1;

  /**
   * CSS px on screen per container px (default 1). Canvas view renders each
   * panel at its placement size in world units and zooms the whole plane
   * with one transform, so it passes the camera's (settled) zoom: the
   * MIN_LETTERING_PX floor is a size on screen, not in container units.
   */
  @Input() screenScale = 1;

  /**
   * Smallest lettering in CSS px the balloons are raised to (default
   * MIN_LETTERING_PX). Page view passes the page format's floor: paper pages
   * (DIN A4, US Letter) letter smaller (utils/balloon-config pageMinLetteringPx).
   */
  @Input() minLetteringPx = MIN_LETTERING_PX;

  /**
   * Place a tailed balloon by its AUTHORED tail tip (the speaker on the
   * artwork) instead of centring its body on the stored box, and keep the
   * tail at its authored length when the MIN_LETTERING_PX floor boosts the
   * balloon — the CMS editor's rule (SpeechBubbleService.displayedFor in
   * panel view, PanelRenderer in page view). The viewport sets it in both
   * views; off, the body is centred on the box.
   */
  @Input() anchorTailTip = false;

  /**
   * With anchorTailTip: scale the tail along with the body when the
   * MIN_LETTERING_PX floor boosts the balloon (the whole balloon grows about
   * its tip — the editor's rule), instead of keeping the tail at its base
   * length (the former page-view counter-scaling). The viewport sets it in
   * both views.
   */
  @Input() scaleTailWithBoost = false;

  /**
   * The part of the container readers see, as fractions of it (schema 1.13
   * framed placements: the frame `vx`/`vy`/`vw`/`vh` of the image box the
   * balloons are normalized to). Balloons are kept, slid and glued inside it
   * instead of the whole container, so the frame never cuts them off. Default
   * 0 / 0 / 1 / 1 = the whole container.
   */
  @Input() visibleX = 0;
  @Input() visibleY = 0;
  @Input() visibleW = 1;
  @Input() visibleH = 1;

  /**
   * Work-level balloon config defaults (from settings.typography.balloon_config)
   */
  @Input() workBalloonConfig: BalloonConfig | null = null;

  /**
   * Characters array for resolving character-level balloon overrides
   */
  @Input() characters: Character[] = [];

  /**
   * Bubble clicked
   */
  @Output() bubbleClick = new EventEmitter<SpeechBubble>();

  /**
   * Bubble audio play requested
   */
  @Output() bubbleAudioPlay = new EventEmitter<{ bubble: SpeechBubble; audioAssetId: string }>();

  /**
   * Footnote marks on balloons (format 1.17): bubble id → its marks. They sit
   * on the balloon body's outline and follow the balloon — its place, its
   * growth per language and its `showAtMs` reveal.
   */
  @Input() footnoteMarks: ReadonlyMap<string, readonly BubbleFootnoteMark[]> | null = null;

  /** Mark height in container units (CSS px; world units on the canvas). */
  @Input() footnoteMarkSize = 20;

  /** False: the marks are drawn render-only (no tab stop, no click). */
  @Input() footnoteMarksInteractive = true;

  /** The footnote whose sheet is open (its mark shows as expanded). */
  @Input() activeFootnoteId: string | null = null;

  /** Right-to-left work: marks sit towards the balloon's top-left. */
  @Input() rtl = false;

  /** A balloon's footnote mark was activated: the footnote to open. */
  @Output() footnoteActivate = new EventEmitter<string>();

  /** Rendered balloon containers, keyed by bubble ID */
  private renderedBalloons = new Map<string, HTMLElement>();

  /** Body geometry of each rendered balloon, keyed by bubble ID (footnote marks). */
  private balloonGeometry = new Map<string, BalloonGeometry>();

  /**
   * Balloons brought to the front, bubble ID → stacking rank (higher = in
   * front). Overlap cannot always be avoided on small screens, where balloons
   * grow to stay legible: a tap (or keyboard focus) on a balloon lifts it
   * above the others so it can be read. Kept across re-renders (resize, font
   * load), so the balloon stays in front.
   */
  private raisedOrder = new Map<string, number>();

  /** Rank handed to the next balloon brought to the front. */
  private nextRaise = 1;

  /**
   * Font specs ("15px 'Ames Italic', sans-serif") whose loading this overlay
   * already requested. Web fonts load lazily on first use, so the first
   * render may have measured with a fallback face while document.fonts.ready
   * had long resolved (no font was in flight yet). Each new spec is loaded
   * explicitly and the balloons re-render once it arrives.
   */
  private fontsRequested = new Set<string>();

  /** The manifest font loader of the player shell (format 1.17), when there is one. */
  private fontLoader = inject(FontLoaderService, { optional: true });

  /** fontLoader.generation() the requested set belongs to. */
  private fontGeneration = -1;

  /** ResizeObserver for container size tracking */
  private resizeObserver: ResizeObserver | null = null;

  private initialized = false;

  private elementRef = inject(ElementRef<HTMLElement>);

  private manifestService = inject(ManifestService);

  private zone = inject(NgZone);

  /**
   * The panel clock timed balloons wait on (schema 1.10 `showAtMs`), owned by
   * the `pwBubbleClock` directive on the panel host around this overlay.
   * Without one (outgoing copies, standalone use) every balloon shows at once.
   */
  private clockHost = inject(BubbleClockDirective, { optional: true });

  /** Speaks a balloon's line again when it is tapped (format 1.12). */
  private voices = inject(BubbleVoiceService, { optional: true });

  private clockSubscription: Subscription | null = null;

  /** Pending reveal timers of timed balloons. */
  private revealTimers: ReturnType<typeof setTimeout>[] = [];

  ngAfterViewInit(): void {
    this.initialized = true;
    this.clockSubscription = this.clockHost?.clock.changes$.subscribe(() => this.applyClock()) ?? null;
    // First paint without blocking on fonts (font-display: swap shows a
    // fallback), small delay to ensure container dimensions are available.
    setTimeout(() => this.renderAllBalloons(), 50);
    // Re-render once the comic fonts are loaded so text measurement is exact
    // even when the balloon fonts arrive late.
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.ready.then(() => {
        if (this.initialized) {
          this.renderAllBalloons();
        }
      });
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.initialized) return;

    const needsRerender =
      changes['bubbles'] ||
      changes['locale'] ||
      changes['containerWidth'] ||
      changes['containerHeight'] ||
      changes['readingScale'] ||
      changes['screenScale'] ||
      changes['minLetteringPx'] ||
      changes['anchorTailTip'] ||
      changes['scaleTailWithBoost'] ||
      changes['visibleX'] ||
      changes['visibleY'] ||
      changes['visibleW'] ||
      changes['visibleH'] ||
      changes['workBalloonConfig'] ||
      changes['characters'];

    if (needsRerender) {
      this.renderAllBalloons();
    } else if (
      changes['footnoteMarks'] ||
      changes['footnoteMarkSize'] ||
      changes['footnoteMarksInteractive'] ||
      changes['activeFootnoteId'] ||
      changes['rtl']
    ) {
      this.renderFootnoteMarks();
    }
  }

  ngOnDestroy(): void {
    this.initialized = false;
    this.resizeObserver?.disconnect();
    this.clockSubscription?.unsubscribe();
    this.clockSubscription = null;
    this.clearRevealTimers();
    this.renderedBalloons.clear();
    this.balloonGeometry.clear();
  }

  /**
   * Draw the footnote marks of the rendered balloons (format 1.17). Marks are
   * siblings of the balloon wrappers, not children: a wrapper is `role="img"`,
   * whose children assistive technology does not reach. A balloon's marks
   * sit in a row just outside its body's outline, clear of the lettering
   * (see bubbleMarkRow), at a constant size whatever the balloon's reading
   * scale; under the body when it hangs from the top of the visible area.
   */
  renderFootnoteMarks(): void {
    const container = this.elementRef.nativeElement.querySelector('.speech-bubbles-container') as HTMLElement | null;
    if (!container) return;
    container.querySelectorAll('.pw-fn-mark').forEach((el: Element) => el.remove());
    const marksByBubble = this.footnoteMarks;
    if (!marksByBubble || marksByBubble.size === 0) {
      this.applyStacking();
      return;
    }
    const size = Math.max(1, this.footnoteMarkSize || 20);
    // A caption glued to the panel edge has its corner on the edge: keep the
    // whole mark inside the part of the panel readers see.
    const vis = this.visibleBounds();
    const half = size / 2;
    const inside = (v: number, lo: number, hi: number) => (hi - lo < size ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v)));

    for (const [bubbleId, geo] of this.balloonGeometry) {
      const marks = marksByBubble.get(bubbleId);
      if (!marks?.length) continue;
      // The body in wrapper px; the wrapper scales about its centre. The
      // visible area's top and bottom in the same px decide the row's side.
      const toLocalY = (y: number) => geo.height / 2 + (y - geo.top - geo.height / 2) / geo.scale;
      const row = bubbleMarkRow(geo.body, geo.outline, marks.length, size / geo.scale, this.rtl, { top: toLocalY(vis.top), bottom: toLocalY(vis.bottom) });
      marks.forEach((mark, slot) => {
        const local = row[slot];
        const x = inside(geo.left + geo.width / 2 + (local.x - geo.width / 2) * geo.scale, vis.left, vis.right);
        const y = inside(geo.top + geo.height / 2 + (local.y - geo.height / 2) * geo.scale, vis.top, vis.bottom);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pw-fn-mark';
        button.textContent = mark.label;
        button.style.left = `${x}px`;
        button.style.top = `${y}px`;
        button.style.setProperty('--pw-fn-size', `${size}px`);
        button.setAttribute('data-bubble-id', bubbleId);
        button.setAttribute('data-footnote-ids', mark.footnoteId);
        button.setAttribute('aria-label', mark.ariaLabel);
        if (mark.title) button.title = mark.title;
        if (this.footnoteMarksInteractive) {
          button.setAttribute('aria-haspopup', 'dialog');
          button.setAttribute('aria-expanded', String(this.activeFootnoteId === mark.footnoteId));
        } else {
          button.classList.add('pw-fn-mark--static');
          button.setAttribute('tabindex', '-1');
          button.setAttribute('aria-hidden', 'true');
        }
        const stop = (event: Event) => event.stopPropagation();
        for (const type of ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'keydown']) {
          button.addEventListener(type, stop);
        }
        button.addEventListener('click', (event: MouseEvent) => {
          event.stopPropagation();
          event.preventDefault();
          if (this.footnoteMarksInteractive) this.footnoteActivate.emit(mark.footnoteId);
        });
        container.appendChild(button);
      });
      this.syncFootnoteMarks(geo.wrapper);
    }
    this.applyStacking();
  }

  /**
   * Bring a rendered balloon to the front of the others (and its footnote
   * marks with it). Overlapping balloons on a small screen: the tapped one is
   * the one the reader wants to read.
   */
  bringToFront(bubbleId: string): void {
    if (!this.renderedBalloons.has(bubbleId)) return;
    const top = Math.max(0, ...this.raisedOrder.values());
    if (top > 0 && this.raisedOrder.get(bubbleId) === top) return; // already in front
    this.raisedOrder.set(bubbleId, this.nextRaise++);
    this.applyStacking();
  }

  /**
   * Stack the rendered balloons by raisedOrder: a balloon brought to the
   * front sits above the others, its footnote marks on top of it (they come
   * later in the DOM). Balloons nobody raised keep the DOM order.
   */
  private applyStacking(): void {
    const container = this.elementRef.nativeElement.querySelector('.speech-bubbles-container') as HTMLElement | null;
    // Ranks of balloons no longer shown (another panel) are dropped.
    for (const id of [...this.raisedOrder.keys()]) {
      if (!this.renderedBalloons.has(id)) this.raisedOrder.delete(id);
    }
    for (const [id, wrapper] of this.renderedBalloons) {
      const rank = this.raisedOrder.get(id);
      const z = rank ? String(BUBBLE_BASE_Z + rank) : '';
      wrapper.style.zIndex = z;
      container?.querySelectorAll<HTMLElement>('.pw-fn-mark').forEach((mark) => {
        if (mark.getAttribute('data-bubble-id') === id) mark.style.zIndex = z;
      });
    }
  }

  /** A timed balloon's marks wait with it (hidden, out of the tab order) and appear with it. */
  private syncFootnoteMarks(wrapper: HTMLElement): void {
    const bubbleId = wrapper.getAttribute('data-bubble-id');
    const container = wrapper.parentElement;
    if (!bubbleId || !container) return;
    const pending = wrapper.classList.contains(BUBBLE_PENDING_CLASS);
    container.querySelectorAll('.pw-fn-mark').forEach((el: Element) => {
      if (el.getAttribute('data-bubble-id') !== bubbleId) return;
      el.classList.toggle('pw-fn-mark--pending', pending);
      if (!this.footnoteMarksInteractive) return;
      if (pending) {
        el.setAttribute('tabindex', '-1');
        el.setAttribute('aria-hidden', 'true');
      } else {
        el.removeAttribute('tabindex');
        el.removeAttribute('aria-hidden');
      }
    });
  }

  /**
   * Resolve the effective BalloonConfig for a bubble.
   * Merges: work defaults -> character overrides -> styleRef preset -> bubble overrides
   */
  resolveEffectiveConfig(bubble: SpeechBubble): BalloonConfig {
    const manifest = this.manifestService.getManifest();

    // Start with work-level defaults (input, else manifest) layered onto the
    // library defaults, so partial work configs keep sane values for the rest
    const workConfig = this.workBalloonConfig
      ?? manifest?.settings?.typography?.balloon_config
      ?? null;
    const baseConfig = workConfig
      ? mergeBalloonConfig(DEFAULT_BALLOON_CONFIG, workConfig as BalloonConfigOverride)
      : { ...DEFAULT_BALLOON_CONFIG };

    // Apply character-level overrides if characterId is set
    let config = baseConfig;
    if (bubble.characterId) {
      const characters = this.characters.length > 0
        ? this.characters
        : manifest?.meta?.characters ?? [];
      const character = characters.find(c => c.id === bubble.characterId);
      if (character?.balloonConfig) {
        config = mergeBalloonConfig(config, character.balloonConfig);
      }
    }

    // Apply the named preset from settings.typography.balloonPresets (schema 1.3+).
    // Unknown styleRefs are ignored.
    if (bubble.styleRef) {
      const preset = manifest?.settings?.typography?.balloonPresets?.[bubble.styleRef];
      if (preset) {
        config = mergeBalloonConfig(config, preset);
      }
    }

    // Apply bubble-level overrides
    if (bubble.balloonConfig) {
      return mergeBalloonConfig(config, bubble.balloonConfig as BalloonConfigOverride);
    }

    return config;
  }

  /**
   * Get localized text for a bubble
   */
  getLocalizedText(bubble: SpeechBubble): string {
    if (!bubble.text || typeof bubble.text !== 'object') {
      return '';
    }

    // Try exact locale match
    if (bubble.text[this.locale]) {
      return bubble.text[this.locale];
    }

    // Try base language
    const baseLocale = this.locale.split('-')[0];
    const baseMatch = Object.keys(bubble.text).find(
      (key) => key.startsWith(baseLocale)
    );

    if (baseMatch && bubble.text[baseMatch]) {
      return bubble.text[baseMatch];
    }

    // Return first available
    const firstKey = Object.keys(bubble.text)[0];
    return firstKey ? bubble.text[firstKey] : '';
  }

  /** The visible part of the container in px (see visibleX…), clamped to the container. */
  visibleBounds(): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    const fraction = (v: number, fallback: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
    const x = fraction(this.visibleX, 0);
    const y = fraction(this.visibleY, 0);
    const w = Math.max(0.001, Math.min(1 - x, fraction(this.visibleW, 1)));
    const h = Math.max(0.001, Math.min(1 - y, fraction(this.visibleH, 1)));
    const left = x * this.containerWidth;
    const top = y * this.containerHeight;
    const width = w * this.containerWidth;
    const height = h * this.containerHeight;
    return { left, top, right: left + width, bottom: top + height, width, height };
  }

  /**
   * Compute the pixel position of a bubble from its normalized bounding box
   */
  computeBubblePosition(bubble: SpeechBubble): { left: number; top: number; width: number; height: number } {
    const cw = this.containerWidth || 1;
    const ch = this.containerHeight || 1;
    const shape = bubble.shape;

    if (!shape) {
      return { left: 0, top: 0, width: 120, height: 80 };
    }

    return {
      left: shape.x * cw + (shape.w * cw) / 2,
      top: shape.y * ch + (shape.h * ch) / 2,
      width: shape.w * cw,
      height: shape.h * ch,
    };
  }

  /**
   * Render all speech balloons into the DOM
   */
  renderAllBalloons(): void {
    const container = this.elementRef.nativeElement.querySelector('.speech-bubbles-container');
    if (!container) return;

    // Clear existing rendered balloons
    container.innerHTML = '';
    this.renderedBalloons.clear();
    this.balloonGeometry.clear();
    this.clearRevealTimers();

    if (!this.bubbles || this.bubbles.length === 0) return;
    if (this.containerWidth <= 0 || this.containerHeight <= 0) return;

    // Balloons fit, slide and glue inside the part readers see (a framed
    // placement's frame), not the whole image box they are normalized to.
    const vis = this.visibleBounds();

    const fontSpecs = new Set<string>();
    for (const bubble of this.bubbles) {
      const text = this.getLocalizedText(bubble);
      if (!text) continue;

      const config = this.resolveEffectiveConfig(bubble);
      // The balloon face and the faces its **bold** / *italic* marks letter in.
      for (const spec of balloonFontSpecs(text, config.fontFamily, config.fontSize)) fontSpecs.add(spec);
      const pos = this.computeBubblePosition(bubble);

      // Create wrapper div for positioning
      const wrapper = document.createElement('div');
      wrapper.classList.add('speech-bubble-wrapper');
      wrapper.setAttribute('data-bubble-id', bubble.id);
      wrapper.style.position = 'absolute';

      // Create balloon container
      const balloonContainer = document.createElement('div');
      balloonContainer.classList.add('balloon-container');

      // Build ComicBalloon render options from config
      // Seeded by the bubble id: brush and hand-drawn lines are the same in
      // every render (editor, reader, print), and in all four passes below.
      const renderOpts: Record<string, unknown> = { ...balloonConfigToRenderOptions(config), seed: bubble.id };
      const tailOpts = balloonConfigToTailOptions(config);

      try {
        let result = new ComicBalloon(balloonContainer, renderOpts).render(text, tailOpts as TailOptions | null);

        // The SVG is self-sized (natural, text-fitting balloon size)
        let svgWidth = result.svg?.style.width ? parseFloat(result.svg.style.width) : config.maxWidth;
        let svgHeight = result.svg?.style.height ? parseFloat(result.svg.style.height) : config.maxHeight;

        // The natural-size balloon is scaled by the reading scale (see the
        // input) — not to the authored shape box, which only places it.
        // Capped so a balloon never exceeds its panel container, and clamped
        // against broken measurements.
        const baseScale = Math.min(4, Math.max(0.05, this.readingScale || 1));
        let scale = baseScale;
        // Never letter below MIN_LETTERING_PX on screen: on a page shown small
        // (or a zoomed-out canvas) the balloon grows just enough (still
        // anchored and kept inside the panel below).
        const screenScale = this.screenScale > 0 ? this.screenScale : 1;
        if (config.fontSize > 0) {
          const floor = this.minLetteringPx > 0 ? this.minLetteringPx : MIN_LETTERING_PX;
          scale = Math.max(scale, floor / (config.fontSize * screenScale));
        }
        // Only the BODY (with its stroke) has to fit the panel: a long tail may
        // reach across the artwork to its speaker, so it never makes the
        // lettering shrink or the text re-wrap into a narrow column.
        // Per side: the stroke width as before styles, or the style's ink
        // outset when it reaches further (brush, hand-drawn line, soft edge).
        const strokeWidth = Number(renderOpts['strokeWidth']) || 2;
        const inkPad = (): number => Math.max(strokeWidth, result.inkOutset ?? 0);
        const bodyWidth = (): number => (result.width > 0 ? result.width + inkPad() * 2 : svgWidth);
        const bodyHeight = (): number => (result.height > 0 ? result.height + inkPad() * 2 : svgHeight);
        // Too wide for its panel at that size: re-wrap the text to the panel
        // width (more lines, natural height) rather than shrink the lettering.
        // The body can run a little wider than maxWidth (stroke), so narrow
        // by the remaining overshoot for up to three passes.
        let maxWidth = Number(renderOpts['maxWidth']) || svgWidth;
        let usedOpts: Record<string, unknown> = renderOpts;
        for (let pass = 0; pass < 3 && bodyWidth() > 0 && vis.width > 0 && bodyWidth() * scale > vis.width + 0.5; pass++) {
          const narrower = Math.max(40, Math.floor(maxWidth * (vis.width / (bodyWidth() * scale)) * 0.99));
          if (narrower >= maxWidth) break;
          maxWidth = narrower;
          usedOpts = { ...renderOpts, maxWidth, maxHeight: 0 };
          result = new ComicBalloon(balloonContainer, usedOpts).render(text, tailOpts as TailOptions | null);
          svgWidth = result.svg?.style.width ? parseFloat(result.svg.style.width) : maxWidth;
          svgHeight = result.svg?.style.height ? parseFloat(result.svg.style.height) : svgHeight;
        }
        if (bodyWidth() > 0 && bodyHeight() > 0) {
          scale = Math.max(0.05, Math.min(scale, vis.width / bodyWidth(), vis.height / bodyHeight()));
        }

        // Tip-anchored (anchorTailTip): the tail tip stays on the AUTHORED
        // tip and a readability boost above the base scale grows only the
        // body — the tail is rendered at length / boost so its visible length
        // stays authored (the editor's tail counter-scaling). Connectors keep
        // the centre rule: the editor glues them onto their target balloon.
        const tailLength = Number(tailOpts?.length) || 50;
        const cornerRadius = Number(renderOpts['cornerRadius'] ?? 0.45) || 0;
        const tipAnchored = this.anchorTailTip && !!tailOpts && tailOpts.position !== undefined
          && config.balloonType !== 'connector';

        // The stored box in container px. Its edges flush with the panel
        // border stay glued; for a tip-anchored balloon it is the body at
        // the artwork's base lettering scale, as the editor stores it.
        const boxLeft = (bubble.shape?.x ?? 0) * this.containerWidth;
        const boxTop = (bubble.shape?.y ?? 0) * this.containerHeight;
        const boxRight = boxLeft + (bubble.shape?.w ?? 0) * this.containerWidth;
        const boxBottom = boxTop + (bubble.shape?.h ?? 0) * this.containerHeight;
        // The authored tip: the stored box with the tail at the artwork's
        // base lettering scale — where the editor's panel view draws it.
        const authoredScale = artworkLetteringScale(this.containerWidth, this.containerHeight);
        const authoredW = boxRight - boxLeft > 1 ? boxRight - boxLeft : config.maxWidth * authoredScale;
        const authoredH = boxBottom - boxTop > 1 ? boxBottom - boxTop : config.maxHeight * authoredScale;
        const authoredTip = tipAnchored
          ? tailConfigToTip(
              { cx: (boxLeft + boxRight) / 2, cy: (boxTop + boxBottom) / 2, width: authoredW, height: authoredH },
              { position: Number(tailOpts!.position), length: tailLength * authoredScale },
              cornerRadius,
            )
          : null;

        let renderedTailLength = tailLength;
        if (tipAnchored && !this.scaleTailWithBoost && scale > baseScale * 1.001) {
          renderedTailLength = tailLength * baseScale / scale;
          result = new ComicBalloon(balloonContainer, usedOpts)
            .render(text, { ...tailOpts, length: renderedTailLength } as TailOptions);
          svgWidth = result.svg?.style.width ? parseFloat(result.svg.style.width) : svgWidth;
          svgHeight = result.svg?.style.height ? parseFloat(result.svg.style.height) : svgHeight;
        }
        let visualW = svgWidth * scale;
        let visualH = svgHeight * scale;

        // Auto-grow (schema 1.8 textFit): when the text needed more room than
        // the authored size, the engine grew the body. Place the grown body
        // so the tail tip stays on the speaker (the body moves away from it)
        // — the same rule the CMS editor applies; glued caption edges and the
        // panel clamp below still win. Offsets are in balloon px, scaled.
        let grownOffsetX = 0;
        let grownOffsetY = 0;
        if (result.grown) {
          const authoredRect = {
            x: -result.authoredWidth / 2, y: -result.authoredHeight / 2,
            width: result.authoredWidth, height: result.authoredHeight,
          };
          const tail = tailOpts && tailOpts.position !== undefined
            ? { position: tailOpts.position, length: tailOpts.length }
            : null;
          const placed = placeGrownBody(
            authoredRect, { width: result.width, height: result.height },
            tail, Number(renderOpts['cornerRadius']) || 0, null,
          );
          grownOffsetX = (placed.x + placed.width / 2) * scale;
          grownOffsetY = (placed.y + placed.height / 2) * scale;
          wrapper.setAttribute('data-grown', 'true');
        }

        // The stored box is the balloon BODY (the editor stores the body, not
        // the tail). The SVG's viewBox also holds the tail and the stroke
        // padding, so its centre is not the body's: offset of the body centre
        // from the SVG centre, in balloon px (the body starts at viewBox 0,0).
        const vb = (result.svg?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
        const hasViewBox = vb.length === 4 && vb.every((v) => Number.isFinite(v));
        let bodyOffsetX = hasViewBox ? (-vb[0] + result.width / 2) - svgWidth / 2 : 0;
        let bodyOffsetY = hasViewBox ? (-vb[1] + result.height / 2) - svgHeight / 2 : 0;

        // Anchor the body at the shape box's center (shifted for a grown
        // body) — but edges the authored box touches stay glued to the panel
        // border (narrator / Panel-Top caption boxes keep sitting exactly on
        // the border even though the visual size no longer equals the stored
        // box). centerX/centerY are where the SVG's centre goes.
        const eps = Math.max(4, 0.02 * Math.min(this.containerWidth, this.containerHeight));
        let centerX = pos.left + grownOffsetX - bodyOffsetX * scale;
        let centerY = pos.top + grownOffsetY - bodyOffsetY * scale;
        if (authoredTip) {
          // The rendered balloon's own tip, relative to its body centre,
          // lands on the authored tip — a grown or boosted body moves away
          // from the speaker, the tip stays.
          const localTip = tailConfigToTip(
            { cx: 0, cy: 0, width: result.width, height: result.height },
            { position: Number(tailOpts!.position), length: renderedTailLength },
            cornerRadius,
          );
          centerX = authoredTip.x - (localTip.x + bodyOffsetX) * scale;
          centerY = authoredTip.y - (localTip.y + bodyOffsetY) * scale;
        } else {
          // Glued to the visible edge (the container's, or a frame's that cuts it).
          if (boxLeft <= vis.left + eps) centerX = vis.left + visualW / 2;
          else if (boxRight >= vis.right - eps) centerX = vis.right - visualW / 2;
          if (boxTop <= vis.top + eps) centerY = vis.top + visualH / 2;
          else if (boxBottom >= vis.bottom - eps) centerY = vis.bottom - visualH / 2;
        }

        // A tip-anchored balloon whose body would cross the panel border keeps its
        // lettering size (one font size is one size across a page) and SLIDES
        // inside; its tail is re-aimed at the authored tip, as a letterer
        // would. Connectors keep the centre rule.
        if (authoredTip && tailOpts) {
          const placedCx = centerX + bodyOffsetX * scale;
          const placedCy = centerY + bodyOffsetY * scale;
          const bodyCx = clampCenterIn(placedCx, bodyWidth() * scale, vis.left, vis.right);
          const bodyCy = clampCenterIn(placedCy, bodyHeight() * scale, vis.top, vis.bottom);
          if (Math.abs(bodyCx - placedCx) > 0.5 || Math.abs(bodyCy - placedCy) > 0.5) {
            const aimed = tailTipToTailConfig(
              { cx: 0, cy: 0, width: result.width, height: result.height },
              (authoredTip.x - bodyCx) / scale, (authoredTip.y - bodyCy) / scale, cornerRadius,
            );
            result = new ComicBalloon(balloonContainer, usedOpts)
              .render(text, { ...tailOpts, position: aimed.position, length: Math.max(8, aimed.length) } as TailOptions);
            svgWidth = result.svg?.style.width ? parseFloat(result.svg.style.width) : svgWidth;
            svgHeight = result.svg?.style.height ? parseFloat(result.svg.style.height) : svgHeight;
            const vb2 = (result.svg?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
            const hasViewBox2 = vb2.length === 4 && vb2.every((v) => Number.isFinite(v));
            bodyOffsetX = hasViewBox2 ? (-vb2[0] + result.width / 2) - svgWidth / 2 : 0;
            bodyOffsetY = hasViewBox2 ? (-vb2[1] + result.height / 2) - svgHeight / 2 : 0;
            visualW = svgWidth * scale;
            visualH = svgHeight * scale;
            centerX = bodyCx - bodyOffsetX * scale;
            centerY = bodyCy - bodyOffsetY * scale;
          }
        }
        // A balloon bigger than its authored box (small screens) must not be
        // pushed across the panel border and clipped: keep its body inside the
        // panel. A balloon that is not anchored on an authored tip keeps its
        // tail inside too while the whole balloon fits.
        const keepBody = (center: number, offset: number, whole: number, body: number, lo: number, hi: number): number =>
          !authoredTip && whole <= hi - lo
            ? clampCenterIn(center, whole, lo, hi)
            : clampCenterIn(center + offset, body, lo, hi) - offset;
        centerX = keepBody(centerX, bodyOffsetX * scale, visualW, bodyWidth() * scale, vis.left, vis.right);
        centerY = keepBody(centerY, bodyOffsetY * scale, visualH, bodyHeight() * scale, vis.top, vis.bottom);

        // The wrapper is scaled about its center, so its visual center lands
        // exactly on (centerX, centerY).
        wrapper.style.left = `${centerX - svgWidth / 2}px`;
        wrapper.style.top = `${centerY - svgHeight / 2}px`;
        if (Math.abs(scale - 1) > 0.01) {
          wrapper.style.transform = `scale(${scale})`;
          wrapper.style.transformOrigin = 'center center';
        }

        // Click handler. A tap also brings the balloon to the front: where
        // balloons overlap (small screens), the tapped one can be read.
        wrapper.addEventListener('click', (event: MouseEvent) => {
          event.stopPropagation();
          this.bringToFront(bubble.id);
          this.bubbleClick.emit(bubble);

          // A tap on a voiced balloon speaks its line again (format 1.12) —
          // and tells the host, which may play it its own way.
          const audioAssetId = bubbleAudioAssetId(bubble);
          if (audioAssetId) {
            this.voices?.replay(bubble);
            this.bubbleAudioPlay.emit({ bubble, audioAssetId });
          }
        });

        // Accessibility
        wrapper.setAttribute('role', 'img');
        wrapper.setAttribute('aria-label', text);
        wrapper.setAttribute('tabindex', '0');

        // Keyboard support: a balloon reached with Tab comes to the front too.
        wrapper.addEventListener('focus', () => this.bringToFront(bubble.id));
        wrapper.addEventListener('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.bubbleClick.emit(bubble);
          }
        });

        // Timed balloon (schema 1.10): laid out like every other balloon, so
        // the reveal is instant and the layout never shifts; applyClock()
        // hides it until its time.
        const showAt = bubbleShowAtMs(bubble);
        if (showAt > 0) {
          wrapper.setAttribute('data-show-at', String(showAt));
        }

        wrapper.appendChild(balloonContainer);
        container.appendChild(wrapper);
        this.renderedBalloons.set(bubble.id, wrapper);

        // Footnote marks (format 1.17) sit on the body: its box in the
        // wrapper's own px (the body starts at viewBox 0,0).
        const vbBody = (result.svg?.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
        const bodyKnown = vbBody.length === 4 && vbBody.every((v) => Number.isFinite(v)) && vbBody[2] > 0 && vbBody[3] > 0;
        const ratioX = bodyKnown ? svgWidth / vbBody[2] : 1;
        const ratioY = bodyKnown ? svgHeight / vbBody[3] : 1;
        this.balloonGeometry.set(bubble.id, {
          wrapper,
          left: centerX - svgWidth / 2,
          top: centerY - svgHeight / 2,
          width: svgWidth,
          height: svgHeight,
          scale: Math.abs(scale - 1) > 0.01 ? scale : 1,
          body: bodyKnown && result.width > 0 && result.height > 0
            ? { x: -vbBody[0] * ratioX, y: -vbBody[1] * ratioY, width: result.width * ratioX, height: result.height * ratioY }
            : { x: 0, y: 0, width: svgWidth, height: svgHeight },
          outline: balloonMarkOutline(config.balloonType, cornerRadius),
        });
      } catch (e) {
        console.warn(`[pw-speech-bubbles] Failed to render balloon "${bubble.id}":`, e);
      }
    }
    this.renderFootnoteMarks();
    this.applyClock();
    this.ensureFontsLoaded(fontSpecs);
  }

  /**
   * Show or hide the timed balloons for the panel clock's current time and
   * schedule the reveals still to come. Runs after every render and on every
   * clock transition (start, pause, finish, restart).
   */
  private applyClock(): void {
    this.clearRevealTimers();
    const clock = this.clockHost?.clock ?? null;
    const timed = !!clock && !isPrintRender();
    const elapsed = clock ? clock.elapsed() : Number.POSITIVE_INFINITY;
    const upcoming: { wrapper: HTMLElement; showAt: number }[] = [];

    for (const wrapper of this.renderedBalloons.values()) {
      const showAt = Number(wrapper.getAttribute('data-show-at')) || 0;
      if (showAt <= 0) continue;
      if (timed && elapsed < showAt) {
        this.markPending(wrapper);
        upcoming.push({ wrapper, showAt });
      } else {
        this.reveal(wrapper);
      }
    }

    if (!clock || clock.state !== 'running' || upcoming.length === 0) return;
    this.zone.runOutsideAngular(() => {
      for (const { wrapper, showAt } of upcoming) {
        const wait = Math.max(0, showAt - elapsed);
        this.revealTimers.push(setTimeout(() => {
          // A timer can fire a hair early; re-check on the clock itself.
          if (clock.elapsed() + 1 >= showAt) this.reveal(wrapper);
          else this.applyClock();
        }, wait));
      }
    });
  }

  /** Hide a timed balloon until its time: invisible, not clickable, out of the tab order. */
  private markPending(wrapper: HTMLElement): void {
    if (wrapper.classList.contains(BUBBLE_PENDING_CLASS)) return;
    wrapper.classList.add(BUBBLE_PENDING_CLASS);
    wrapper.style.visibility = 'hidden';
    wrapper.style.pointerEvents = 'none';
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.setAttribute('tabindex', '-1');
    this.syncFootnoteMarks(wrapper);
  }

  /** Show a timed balloon whose time has come, fading it in. */
  private reveal(wrapper: HTMLElement): void {
    if (!wrapper.classList.contains(BUBBLE_PENDING_CLASS)) return;
    wrapper.classList.remove(BUBBLE_PENDING_CLASS);
    wrapper.style.removeProperty('visibility');
    wrapper.style.removeProperty('pointer-events');
    wrapper.removeAttribute('aria-hidden');
    wrapper.setAttribute('tabindex', '0');
    this.syncFootnoteMarks(wrapper);
    // The individual `scale` property composes with the wrapper's own
    // `transform: scale(...)` (reading scale), so the pop never snaps.
    if (typeof wrapper.animate === 'function' && !shouldReduceMotion() && !isPrintRender()) {
      wrapper.animate(
        [
          { opacity: 0, scale: '0.85' },
          { opacity: 1, scale: '1' },
        ],
        { duration: BUBBLE_REVEAL_MS, easing: 'ease-out' }
      );
    }
  }

  private clearRevealTimers(): void {
    for (const timer of this.revealTimers) clearTimeout(timer);
    this.revealTimers = [];
  }

  /**
   * Request every font spec the balloons use that was not requested before;
   * re-render once a face that was not yet available arrives, so balloons
   * measured with a fallback face are laid out again with the real one.
   */
  private ensureFontsLoaded(specs: Set<string>): void {
    if (typeof document === 'undefined' || !document.fonts?.load) return;
    // Fonts registered (or removed) by the manifest font loader: a spec
    // checked before its family was declared counted as available
    // (document.fonts.check is true for an unknown family) — ask again.
    const generation = this.fontLoader?.generation() ?? 0;
    if (generation !== this.fontGeneration) {
      this.fontGeneration = generation;
      this.fontsRequested.clear();
    }
    const pending: Promise<unknown>[] = [];
    for (const spec of specs) {
      if (this.fontsRequested.has(spec)) continue;
      this.fontsRequested.add(spec);
      let available = false;
      try {
        available = document.fonts.check(spec);
      } catch {
        available = false;
      }
      if (available) continue;
      try {
        pending.push(document.fonts.load(spec));
      } catch {
        // Unparseable spec (custom family string): nothing to wait for.
      }
    }
    if (pending.length === 0) return;
    Promise.allSettled(pending).then((results) => {
      const loadedAny = results.some((r) => r.status === 'fulfilled' && Array.isArray(r.value) && r.value.length > 0);
      if (loadedAny && this.initialized) {
        this.renderAllBalloons();
      }
    });
  }

  /**
   * Handle bubble click (called from template for any fallback interaction)
   */
  onBubbleClick(bubble: SpeechBubble, event: MouseEvent): void {
    event.stopPropagation();
    this.bubbleClick.emit(bubble);
  }
}
