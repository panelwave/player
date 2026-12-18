// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/comic-balloon.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Comic Book Balloon Renderer (TypeScript)
 * Creates dynamic speech balloons with auto-sizing and smooth tails.
 *
 * MASTER COPY of the balloon engine (the editor is where balloons are
 * designed and tested). The player library holds a synced copy so the
 * reader/preview render balloons exactly like the editor — edit here, then
 * run `npm run sync:balloon` in panelwave-cms.
 */

import { thoughtTrailCircles } from './balloon-geometry';
import { fillBalloonText, parseBalloonText } from './balloon-markup';
import {
  BALLOON_STYLE_CONSTANTS, OutlinePoint, Polyline, SampledOutline,
  brushInk, circlePolyline, flattenPath, pointsToPath, polylineOrientation, roughAmplitude, roughen, sampleOutline, splitDashes,
} from './balloon-outline';

/**
 * How a balloon's outline is inked (schema 1.17 `strokeStyle`): independent of
 * the balloon type. A whisper breaks the line of any style into dashes.
 */
export type BalloonStrokeStyle = 'solid' | 'dashed' | 'dotted' | 'brush' | 'rough' | 'none';

/**
 * How a balloon treats text that needs more room than its authored size
 * (`maxWidth × maxHeight`, schema 1.8 `BalloonConfig.textFit`):
 * - `grow` (default): the balloon grows beyond the authored size until the
 *   text fits — proportionally first (the shape keeps its aspect ratio), then
 *   in height; see {@link BALLOON_GROWTH_MAX}.
 * - `fixed`: the balloon keeps its authored size and the text spills over the
 *   edges (pre-1.8 behaviour); `textOverflows` reports it.
 */
export type BalloonTextFit = 'grow' | 'fixed';

/**
 * Largest proportional growth factor per dimension (2 = each side may double).
 * Text that still does not fit at this width is given its natural height.
 */
export const BALLOON_GROWTH_MAX = 2;

/**
 * Safety margin on the measured text height when deciding whether a grown
 * body fits: the editor canvas wraps text with Canvas2D `measureText`, the
 * engine with DOM layout, and the two can differ by a hair at a line break.
 */
const GROWTH_SLACK = 1.02;

export interface BalloonPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface BalloonOptions {
  /** Authored width in px; 0 = natural width. With textFit 'grow' the body may become wider. */
  maxWidth: number;
  /** Authored height in px; 0 = natural height. With textFit 'grow' the body may become taller. */
  maxHeight: number;
  /** What happens when the text needs more room than the authored size (default 'grow'). */
  textFit: BalloonTextFit;
  padding: BalloonPadding;
  strokeWidth: number;
  strokeColor: string;
  fillColor: string;
  /** Lettering colour (CSS colour; BalloonConfig.textColor, schema 1.7.0). */
  textColor: string;
  tailWidth: number;
  cornerRadius: number;
  fontFamily: string;
  fontSize: number;
  /**
   * Factor the pixel values above were scaled by from their design values
   * (the CMS editor draws a format-scaled config in frame px; the player
   * renders design values and CSS-scales the SVG). Scales the engine's own
   * fixed design-px details — text inset, shout spikes, thought bumps — the
   * same way, so the shape looks the same at every scale. Default 1.
   */
  renderScale: number;
  lineHeight: number;
  textAlign: string;
  isThought: boolean;
  isShout: boolean;
  isWhisper: boolean;
  /** Truly square corners (narrator caption boxes); only meaningful with cornerRadius 0. */
  sharpCorners: boolean;
  cutTop: boolean;
  cutRight: boolean;
  cutLeft: boolean;
  openTail: boolean;
  hideBorder: { angle: number; arc: number } | null;
  /** How the outline is inked (schema 1.17); default 'solid'. A strokeWidth of 0 draws no line in any style. */
  strokeStyle: BalloonStrokeStyle;
  /** Soft edge in px (schema 1.17): the fill fades into the artwork across this band around the outline. 0 = crisp. */
  fillFade: number;
  /** Opacity of the fill, 0–1 (schema 1.17); line and lettering stay opaque. */
  fillOpacity: number;
  /** Seed of the hand-made lines (`brush`, `rough`): the bubble id, so every render draws the same line. */
  seed: string;
}

export interface TailOptions {
  x?: number;
  y?: number;
  position?: number;
  length?: number;
  curve?: 'straight' | 'left' | 'right';
  curveAmount?: number;
}

export interface CutOptions {
  top?: boolean;
  right?: boolean;
  left?: boolean;
  bottom?: boolean;
}

interface PathPoint {
  x: number;
  y: number;
  origX: number;
  origY: number;
}

export interface BalloonRenderResult {
  /** Rendered body width (the authored width, or more when the balloon grew). */
  width: number;
  /** Rendered body height (the authored height, or more when the balloon grew). */
  height: number;
  /** The authored body size the growth started from (maxWidth/maxHeight, or the natural size for 0). */
  authoredWidth: number;
  authoredHeight: number;
  /** True when the body is larger than the authored size because the text needed more room. */
  grown: boolean;
  /** Proportional growth factor applied to the authored size (1 when not grown); for a Panel Top caption, which only grows downwards, the height factor. */
  growth: number;
  svg: SVGSVGElement;
  /** How far ink reaches outside the body box (px), not counting the tail, shout spikes and thought bumps. */
  inkOutset: number;
  /** True when the text needs more height than the body gives it (textFit 'fixed' only). */
  textOverflows: boolean;
  balloon: ComicBalloon;
  update: (newText?: string, newTailOptions?: TailOptions | null) => BalloonRenderResult;
  updateTail: (newTailOptions: TailOptions | null) => BalloonRenderResult;
  updateText: (newText: string) => BalloonRenderResult;
}

/**
 * One paint operation of a balloon, render-neutral: the SVG painter
 * (`ComicBalloon.paintSvg`) and the editor's Canvas2D painter
 * (`paintBalloonOnCanvas` in balloon-canvas.ts) only translate it.
 */
export interface BalloonPaintOp {
  /** Body shape or thought-trail circle; the painters keep body and trail in this order. */
  role: 'fill' | 'line' | 'trail-fill' | 'trail-line';
  /** Path data in the coordinates the paint list was built in (Path2D-compatible). */
  d: string;
  /** Set for a thought-trail circle (the SVG painter emits a <circle>). */
  circle?: { cx: number; cy: number; r: number };
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dash?: number[] | null;
  cap?: 'round' | 'butt';
  join?: 'round' | 'miter';
  /** Path the op is clipped to (hideBorder). */
  clip?: string;
}

const STROKE_STYLES: BalloonStrokeStyle[] = ['solid', 'dashed', 'dotted', 'brush', 'rough', 'none'];

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

/** Everything a balloon paints, without its text. */
export interface BalloonPaint {
  /** Fill ops: the body silhouette, then the thought-trail circles. */
  fill: BalloonPaintOp[];
  /** Gaussian blur of the whole fill (soft edge), σ in px; 0 = none. */
  fillBlur: number;
  /** Opacity of the whole fill; 1 = opaque. */
  fillOpacity: number;
  /**
   * Line ops: the body outline, then the thought-trail circles. A `brush`
   * line is ink to fill (`fill` set, nonzero rule), every other line a stroke.
   */
  line: BalloonPaintOp[];
  /** The whole fill is clipped to this path (keeps the cut edges of a faded Panel Top caption crisp). */
  fillClip?: string;
  /** Box the fill paints in, blur included (set when the fill fades or is see-through). */
  fillRegion?: { x: number; y: number; width: number; height: number };
  /** How far ink reaches outside the body box (px), not counting the tail, shout spikes and thought bumps. */
  inkOutset: number;
}

let paintIdSeq = 0;

export class ComicBalloon {
  container: HTMLElement;
  options: BalloonOptions;
  svg: SVGSVGElement | null = null;
  textElement: HTMLElement | null = null;
  balloonPath: SVGPathElement | null = null;
  tailPath: SVGPathElement | null = null;
  tailCurve = 'straight';
  tailCurveAmount = 0.4;

  constructor(container: string | HTMLElement, options: Partial<BalloonOptions> = {}) {
    this.container = typeof container === 'string'
      ? document.querySelector(container) as HTMLElement
      : container;

    this.options = {
      // 0 (or any non-positive value) means "natural width", consistent with
      // maxHeight (default 0). Only a missing/non-finite value falls back to 140.
      maxWidth: typeof options.maxWidth === 'number' && Number.isFinite(options.maxWidth) ? options.maxWidth : 140,
      maxHeight: options.maxHeight || 0,
      textFit: options.textFit === 'fixed' ? 'fixed' : 'grow',
      padding: options.padding || { top: 14, right: 18, bottom: 14, left: 18 },
      // 0 is a valid width (no line); only a missing or invalid value falls back to 2.
      strokeWidth: typeof options.strokeWidth === 'number' && Number.isFinite(options.strokeWidth) && options.strokeWidth >= 0
        ? options.strokeWidth : 2,
      strokeColor: options.strokeColor || '#000',
      fillColor: options.fillColor || '#fff',
      textColor: options.textColor || '#000',
      tailWidth: options.tailWidth || 18,
      cornerRadius: options.cornerRadius ?? 0.45,
      fontFamily: options.fontFamily || "'Ames Italic', 'Comic Neue', sans-serif",
      fontSize: options.fontSize || 12,
      lineHeight: options.lineHeight || 1.3,
      renderScale: options.renderScale || 1,
      textAlign: options.textAlign || 'center',
      isThought: options.isThought || false,
      isShout: options.isShout || false,
      isWhisper: options.isWhisper || false,
      sharpCorners: options.sharpCorners || false,
      cutTop: options.cutTop || false,
      cutRight: options.cutRight || false,
      cutLeft: options.cutLeft || false,
      openTail: options.openTail || false,
      hideBorder: options.hideBorder || null,
      strokeStyle: STROKE_STYLES.includes(options.strokeStyle as BalloonStrokeStyle) ? options.strokeStyle! : 'solid',
      fillFade: clampNumber(options.fillFade, 0, 40, 0),
      fillOpacity: clampNumber(options.fillOpacity, 0, 1, 1),
      seed: options.seed || '',
    };
  }

  /**
   * Render the balloon with given text and tail options
   */
  render(text: string, tailOptions: TailOptions | null = null): BalloonRenderResult {
    // Clear container
    this.container.innerHTML = '';

    // Create SVG element
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg') as SVGSVGElement;
    this.svg.setAttribute('class', 'comic-balloon-svg');

    // Text inset for wrapping (14 design px on each side), scaled with the config.
    const textPadding = 14 * (this.options.renderScale || 1);
    const availableWidthFor = (bodyWidth: number) =>
      bodyWidth > 0 ? bodyWidth - textPadding * 2 : 140 - textPadding * 2;

    // Text styles shared by the measuring element and the rendered text, so
    // both wrap identically. Everything that inherits is pinned: the rendered
    // text inherits from the host page (player shell, editor), the measuring
    // element from <body>.
    const textStyle = `
      font-family: ${this.options.fontFamily};
      font-size: ${this.options.fontSize}px;
      font-weight: normal;
      font-style: normal;
      letter-spacing: normal;
      word-spacing: normal;
      line-height: ${this.options.lineHeight};
      text-align: ${this.options.textAlign};
      text-transform: uppercase;
      white-space: pre-wrap;
      word-wrap: break-word;
    `;

    // Create a temporary text element to measure (re-used for every probe of
    // the growth search below, so one DOM node serves all measurements).
    const tempDiv = document.createElement('div');
    tempDiv.style.cssText = `
      position: absolute;
      visibility: hidden;
      width: ${availableWidthFor(this.options.maxWidth)}px;
      ${textStyle}
    `;
    // Text, never HTML: balloon text comes from the manifest (any author, any
    // translation) and must not create elements or run script in the page.
    // Marks (**bold**, *italic*, format 1.21) become spans in their face, in
    // the measuring element too, so the size includes the wider bold letters.
    const runs = parseBalloonText(text);
    fillBalloonText(tempDiv, runs, this.options.fontFamily);
    document.body.appendChild(tempDiv);

    let extraPad = 0;
    if (this.options.isShout) extraPad = Math.round(this.options.fontSize * 0.4);
    if (this.options.isThought) extraPad = Math.round(this.options.fontSize * 0.4);
    const padW = this.options.padding.left + this.options.padding.right + extraPad * 2;
    const padH = this.options.padding.top + this.options.padding.bottom + extraPad * 2;

    /** Text block size when wrapped inside a body of the given width. */
    const measureAt = (bodyWidth: number): { textWidth: number; textHeight: number } => {
      const available = availableWidthFor(bodyWidth);
      tempDiv.style.width = `${available}px`;
      return { textWidth: Math.min(tempDiv.scrollWidth, available), textHeight: tempDiv.scrollHeight };
    };
    /** Body height the text needs inside a body of the given width. */
    const naturalHeightAt = (bodyWidth: number) => measureAt(bodyWidth).textHeight + padH;

    // Measure at the authored width
    let { textWidth, textHeight } = measureAt(this.options.maxWidth);

    // Calculate balloon dimensions
    const naturalWidth = textWidth + padW;
    let naturalHeight = textHeight + padH;

    const authoredWidth = this.options.maxWidth > 0 ? this.options.maxWidth : naturalWidth;
    const authoredHeight = this.options.maxHeight > 0 ? this.options.maxHeight : naturalHeight;
    let balloonWidth = authoredWidth;
    let balloonHeight = authoredHeight;
    let growth = 1;

    // Auto-grow: the authored size is the floor. When the text needs more
    // room, grow proportionally (the shape keeps its aspect ratio; a wider
    // body takes fewer lines) up to BALLOON_GROWTH_MAX, else keep that width
    // and take the natural height — the text always ends up inside the body.
    if (
      this.options.textFit !== 'fixed'
      && this.options.maxWidth > 0 && this.options.maxHeight > 0
      && naturalHeight * GROWTH_SLACK > authoredHeight + 0.5
    ) {
      // Ovals are narrower at the top and bottom lines than at the middle,
      // so a grown oval gets half a line height of vertical room (a quarter
      // line above and below the block); rectangles need none. Growth is
      // proportional, so this also widens the body a little.
      const isOval = this.options.isThought || this.options.isShout || this.options.cornerRadius > 0;
      const ovalRoom = isOval ? 0.5 * this.options.fontSize * this.options.lineHeight : 0;
      const fits = (s: number) =>
        naturalHeightAt(authoredWidth * s) * GROWTH_SLACK + ovalRoom <= authoredHeight * s + 0.5;
      if (this.options.cutTop) {
        // A Panel Top caption hangs from the panel border: it keeps its
        // authored width (same side margins, same line length as authored)
        // and only grows downwards, as tall as the text needs. `growth`
        // reports the height increase.
        balloonHeight = Math.max(authoredHeight, Math.ceil(naturalHeightAt(authoredWidth) * GROWTH_SLACK + ovalRoom));
        growth = balloonHeight / authoredHeight;
      } else if (fits(BALLOON_GROWTH_MAX)) {
        // Binary search for the smallest factor that fits (monotone: wider = fewer lines).
        let lo = 1;
        let hi = BALLOON_GROWTH_MAX;
        for (let i = 0; i < 6; i++) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) hi = mid; else lo = mid;
        }
        growth = hi;
        balloonWidth = Math.ceil(authoredWidth * growth);
        balloonHeight = Math.ceil(authoredHeight * growth);
      } else {
        growth = BALLOON_GROWTH_MAX;
        balloonWidth = Math.ceil(authoredWidth * growth);
        balloonHeight = Math.ceil(naturalHeightAt(balloonWidth) * GROWTH_SLACK + ovalRoom);
      }
      ({ textWidth, textHeight } = measureAt(balloonWidth));
      naturalHeight = textHeight + padH;
    }
    document.body.removeChild(tempDiv);
    const grown = balloonWidth > authoredWidth + 0.5 || balloonHeight > authoredHeight + 0.5;

    const cx = balloonWidth / 2;
    const cy = balloonHeight / 2;
    const rx = balloonWidth / 2;
    const ry = balloonHeight / 2;

    // Process tail options
    let tailTip: { x: number; y: number } | null = null;
    let tailCurve = 'straight';
    let tailCurveAmount = 0.4;

    if (tailOptions) {
      if (tailOptions.x !== undefined && tailOptions.y !== undefined) {
        tailTip = { x: tailOptions.x, y: tailOptions.y };
      } else if (tailOptions.position !== undefined) {
        const position = tailOptions.position;
        const length = tailOptions.length || 50;
        const angle = (position / 360) * Math.PI * 2 - Math.PI / 2;
        const n = 2 + (1 - this.options.cornerRadius) * 3;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const signX = cosA >= 0 ? 1 : -1;
        const signY = sinA >= 0 ? 1 : -1;
        const edgeX = cx + signX * rx * Math.pow(Math.abs(cosA), 2 / n);
        const edgeY = cy + signY * ry * Math.pow(Math.abs(sinA), 2 / n);
        const dirX = edgeX - cx;
        const dirY = edgeY - cy;
        const dirLen = Math.sqrt(dirX * dirX + dirY * dirY);
        tailTip = {
          x: edgeX + (dirX / dirLen) * length,
          y: edgeY + (dirY / dirLen) * length,
        };
      }

      tailCurve = tailOptions.curve || 'straight';
      tailCurveAmount = tailOptions.curveAmount !== undefined ? tailOptions.curveAmount : 0.4;
    }

    this.tailCurve = tailCurve;
    this.tailCurveAmount = tailCurveAmount;

    // Paint list first: its ink outset (line style, soft edge) sizes the viewBox.
    const paint = this.buildPaint(cx, cy, balloonWidth, balloonHeight, tailTip);

    // Calculate SVG viewBox
    const extraPadding = this.options.isThought ? 20 : (this.options.isShout ? 12 : 5);
    // Solid line: 2 × W/2 = the stroke width, as before styles; a soft edge needs 3σ.
    const strokePadding = Math.max(2 * paint.inkOutset, 3 * paint.fillBlur) + extraPadding;
    let viewBoxX = -strokePadding;
    let viewBoxY = -strokePadding;
    let viewBoxWidth = balloonWidth + strokePadding * 2;
    let viewBoxHeight = balloonHeight + strokePadding * 2;

    if (tailTip) {
      const tailPadding = 20;
      const minX = Math.min(viewBoxX, tailTip.x - tailPadding);
      const minY = Math.min(viewBoxY, tailTip.y - tailPadding);
      const maxX = Math.max(viewBoxX + viewBoxWidth, tailTip.x + tailPadding);
      const maxY = Math.max(viewBoxY + viewBoxHeight, tailTip.y + tailPadding);
      viewBoxX = minX;
      viewBoxY = minY;
      viewBoxWidth = maxX - minX;
      viewBoxHeight = maxY - minY;
    }

    this.svg.setAttribute('viewBox', `${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`);
    this.svg.style.width = viewBoxWidth + 'px';
    this.svg.style.height = viewBoxHeight + 'px';
    this.svg.style.overflow = 'visible';

    // Paint the balloon: one render-neutral paint list (shared with the
    // editor's Canvas2D painter), translated to SVG.
    this.paintSvg(paint);

    // Create text element using foreignObject
    const foreignObject = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');

    // The text box spans the whole balloon body and centers the text block
    // by layout, horizontally and vertically — not by the measured height,
    // which drifts when the font finishes loading after measuring. Overflow
    // (text taller than a fixed maxHeight) spills evenly, never clipped.
    foreignObject.setAttribute('x', '0');
    foreignObject.setAttribute('y', '0');
    foreignObject.setAttribute('width', String(balloonWidth));
    foreignObject.setAttribute('height', String(balloonHeight));
    foreignObject.style.overflow = 'visible';

    const centerDiv = document.createElement('div');
    centerDiv.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    centerDiv.style.cssText = `
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
    `;

    const textDiv = document.createElement('div');
    textDiv.style.cssText = `
      flex: none;
      width: ${textWidth}px;
      ${textStyle}
      color: ${this.options.textColor};
    `;
    fillBalloonText(textDiv, runs, this.options.fontFamily);

    centerDiv.appendChild(textDiv);
    foreignObject.appendChild(centerDiv);
    this.svg.appendChild(foreignObject);

    this.container.appendChild(this.svg);

    return {
      width: balloonWidth,
      height: balloonHeight,
      authoredWidth,
      authoredHeight,
      grown,
      growth,
      textOverflows: this.options.maxHeight > 0 && naturalHeight > balloonHeight + 0.5,
      svg: this.svg,
      inkOutset: paint.inkOutset,
      balloon: this,
      update: (newText?: string, newTailOptions?: TailOptions | null) =>
        this.render(newText || text, newTailOptions !== undefined ? newTailOptions : tailOptions),
      updateTail: (newTailOptions: TailOptions | null) => this.render(text, newTailOptions),
      updateText: (newText: string) => this.render(newText, tailOptions),
    };
  }

  /**
   * The balloon's paint list for a body of `width` × `height` centred on
   * (cx, cy), with the tail ending at `tailTip`. Pure geometry, no DOM; the
   * coordinates of the result are those of cx / cy.
   */
  buildPaint(
    cx: number, cy: number,
    width: number, height: number,
    tailTip: { x: number; y: number } | null,
  ): BalloonPaint {
    const o = this.options;
    const s = o.renderScale || 1;
    const k = BALLOON_STYLE_CONSTANTS;
    let shape: string | { fill: string; stroke: string };
    if (o.isThought) {
      shape = this.createThoughtBalloonPath(cx, cy, width, height);
    } else if (o.isShout) {
      shape = this.createShoutBalloonPath(cx, cy, width, height, tailTip);
    } else {
      shape = this.createSquirclePath(cx, cy, width, height, o.cornerRadius, tailTip, {
        top: o.cutTop,
        right: o.cutRight,
        left: o.cutLeft,
      });
    }
    const fillD = typeof shape === 'string' ? shape : shape.fill;
    const lineD = typeof shape === 'string' ? shape : shape.stroke;

    const W = o.strokeWidth;
    const style: BalloonStrokeStyle = W > 0 ? o.strokeStyle : 'none';
    const seed = o.seed || 'balloon';
    const left = cx - width / 2;
    const right = cx + width / 2;
    const top = cy - height / 2;
    // The tail tip stays on the speaker; cut edges stay on the panel border.
    const tipOnOutline = !!tailTip && !o.isThought && !o.openTail;
    const isTip = (p: OutlinePoint) => tipOnOutline && Math.hypot(p.x - tailTip!.x, p.y - tailTip!.y) < 0.6;
    const isLocked = (p: OutlinePoint) => isTip(p)
      || (o.cutTop && p.y <= top + 0.01) || (o.cutRight && p.x >= right - 0.01) || (o.cutLeft && p.x <= left + 0.01);
    const hideClip = o.hideBorder ? this.hideBorderClip(cx, cy, width, height, tailTip) : undefined;
    // Whisper (T3): the line of the style in dashes; dotted stays dotted.
    const dash = (): number[] | null => {
      if (style === 'dotted') return [0, 2.2 * W];
      if (o.isWhisper || style === 'dashed') return [6 * s, 4 * s];
      return null;
    };
    const cap = 'round' as const;

    const fill: BalloonPaintOp[] = [];
    const line: BalloonPaintOp[] = [];
    let bodyFillPoly: Polyline | null = null;

    /** Fill and line ops of one shape (the body, or one trail circle). */
    const addShape = (
      trail: boolean,
      shapeFillD: string,
      shapeLineD: string,
      circle: { cx: number; cy: number; r: number } | undefined,
      shapeSeed: string,
    ) => {
      const fillRole = trail ? 'trail-fill' as const : 'fill' as const;
      const lineRole = trail ? 'trail-line' as const : 'line' as const;
      const clip = trail ? undefined : hideClip;
      if (style !== 'rough' && style !== 'brush') {
        fill.push({ role: fillRole, d: shapeFillD, circle, fill: o.fillColor });
        if (style === 'none') return;
        line.push({
          role: lineRole, d: shapeLineD, circle, stroke: o.strokeColor, strokeWidth: W,
          ...(trail ? {} : { cap, join: 'round' as const, dash: dash(), clip }),
        });
        return;
      }
      const fillPoly = circle ? circlePolyline(circle.cx, circle.cy, circle.r, 3 * s) : flattenPath(shapeFillD)[0];
      const linePoly = circle ? fillPoly : (flattenPath(shapeLineD)[0] ?? fillPoly);
      if (!trail) bodyFillPoly = fillPoly;
      const outline: SampledOutline = sampleOutline(linePoly, {
        step: k.sampleStep * s, isLocked, isTip, orientation: polylineOrientation(fillPoly.points),
      });
      if (style === 'rough') {
        const pts = roughen(outline, { width: W, seed: shapeSeed, scale: s });
        if (!trail) bodyFillPoly = { points: pts, closed: true };
        fill.push({ role: fillRole, d: pointsToPath(pts, true), fill: o.fillColor });
        line.push({
          role: lineRole, d: pointsToPath(pts, linePoly.closed), stroke: o.strokeColor, strokeWidth: W,
          cap, join: 'round', dash: o.isWhisper ? [6 * s, 4 * s] : null, clip,
        });
        return;
      }
      // brush: the line is ink to fill; a whisper cuts it into short strokes.
      fill.push({ role: fillRole, d: shapeFillD, circle, fill: o.fillColor });
      const pieces = o.isWhisper ? splitDashes(outline, k.dash * s, k.gap * s) : [outline];
      for (const piece of pieces) {
        line.push({
          role: lineRole,
          d: brushInk(piece, { width: W, seed: shapeSeed, scale: s, taperEnds: o.isWhisper || !linePoly.closed }),
          fill: o.strokeColor,
          clip,
        });
      }
    };

    addShape(false, fillD, lineD, undefined, seed);
    if (o.isThought && tailTip) {
      thoughtTrailCircles({ cx, cy, width, height }, tailTip, s).forEach((c, i) => {
        const circle = { cx: c.x, cy: c.y, r: c.r };
        const d = circlePathData(c.x, c.y, c.r);
        addShape(true, d, d, circle, `${seed}:t${i}`);
      });
    }

    const sigma = o.fillFade / 4;
    const paint: BalloonPaint = { fill, fillBlur: sigma, fillOpacity: o.fillOpacity, line, inkOutset: balloonInkOutset(o) };

    if (sigma > 0 || o.fillOpacity < 1) {
      const poly = bodyFillPoly ?? flattenPath(fillD)[0];
      if (sigma > 0 && (o.cutTop || o.cutRight || o.cutLeft) && poly) {
        this.keepCutEdgesCrisp(paint, poly.points, { left, right, top, cy, height }, sigma);
      }
      paint.fillRegion = fillRegion(fill, 3 * sigma + 2);
    }
    return paint;
  }

  /**
   * A faded Panel Top caption fades only on its free sides: the silhouette is
   * extended 3σ beyond each cut edge and the blurred fill clipped on it.
   */
  private keepCutEdgesCrisp(
    paint: BalloonPaint,
    points: OutlinePoint[],
    box: { left: number; right: number; top: number; cy: number; height: number },
    sigma: number,
  ): void {
    const o = this.options;
    const e = 3 * sigma + 1;
    const rect = (x0: number, y0: number, x1: number, y1: number) =>
      `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${x1.toFixed(2)} ${y0.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x0.toFixed(2)} ${y1.toFixed(2)} Z`;
    const span = (sel: (p: OutlinePoint) => boolean, axis: 'x' | 'y'): [number, number] | null => {
      const v = points.filter(sel).map((p) => p[axis]);
      return v.length ? [Math.min(...v), Math.max(...v)] : null;
    };
    if (o.cutTop) {
      const xs = span((p) => p.y <= box.top + 0.01, 'x');
      if (xs) paint.fill.push({ role: 'fill', d: rect(xs[0] - (o.cutLeft ? e : 0), box.top - e, xs[1] + (o.cutRight ? e : 0), box.top + 0.5), fill: o.fillColor });
    }
    if (o.cutRight) {
      const ys = span((p) => p.x >= box.right - 0.01, 'y');
      if (ys) paint.fill.push({ role: 'fill', d: rect(box.right - 0.5, ys[0] - (o.cutTop ? e : 0), box.right + e, ys[1]), fill: o.fillColor });
    }
    if (o.cutLeft) {
      const ys = span((p) => p.x <= box.left + 0.01, 'y');
      if (ys) paint.fill.push({ role: 'fill', d: rect(box.left - e, ys[0] - (o.cutTop ? e : 0), box.left + 0.5, ys[1]), fill: o.fillColor });
    }
    const far = 10 * (box.right - box.left + box.height) + 1000;
    const x0 = o.cutLeft ? box.left : box.left - far;
    const x1 = o.cutRight ? box.right : box.right + far;
    const y0 = o.cutTop ? box.top : box.top - far;
    paint.fillClip = rect(x0, y0, x1, box.cy + far);
  }

  /**
   * hideBorder: the region where the line stays visible — everything but a
   * wedge of `arc` degrees around `angle` (compass: 0 = top, 90 = right),
   * from the body centre.
   */
  private hideBorderClip(
    cx: number, cy: number, width: number, height: number, tailTip: { x: number; y: number } | null,
  ): string {
    const { angle, arc } = this.options.hideBorder!;
    const startVisible = angle + arc / 2;
    const visibleArc = 360 - arc;
    const reach = tailTip ? Math.hypot(tailTip.x - cx, tailTip.y - cy) : 0;
    const R = 2 * (width + height) + reach;
    const steps = 36;
    let d = `M ${cx.toFixed(2)} ${cy.toFixed(2)}`;
    for (let i = 0; i <= steps; i++) {
      const deg = startVisible + (i / steps) * visibleArc;
      const rad = (deg / 360) * Math.PI * 2 - Math.PI / 2;
      d += ` L ${(cx + R * Math.cos(rad)).toFixed(2)} ${(cy + R * Math.sin(rad)).toFixed(2)}`;
    }
    return d + ' Z';
  }

  /**
   * Translates a paint list to SVG elements in `this.svg`. Body before
   * trail, fill before line within each; with a soft edge or a see-through
   * fill all fills form one group (blurred / faded together) below all lines.
   */
  private paintSvg(paint: BalloonPaint): void {
    const svg = this.svg!;
    const NS = 'http://www.w3.org/2000/svg';
    let defs: SVGDefsElement | null = null;
    const ensureDefs = () => {
      if (!defs) {
        defs = document.createElementNS(NS, 'defs') as SVGDefsElement;
        svg.appendChild(defs);
      }
      return defs;
    };
    const shapeEl = (op: BalloonPaintOp): SVGElement => {
      if (op.circle) {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', op.circle.cx.toFixed(2));
        c.setAttribute('cy', op.circle.cy.toFixed(2));
        c.setAttribute('r', String(op.circle.r));
        return c;
      }
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', op.d);
      return p;
    };
    const fillEl = (op: BalloonPaintOp) => {
      const e = shapeEl(op);
      e.setAttribute('fill', op.fill ?? 'none');
      e.setAttribute('stroke', 'none');
      return e;
    };
    const lineEl = (op: BalloonPaintOp) => {
      const e = shapeEl(op);
      if (op.fill && !op.stroke) {
        // Brush ink: a filled shape.
        e.setAttribute('fill', op.fill);
        e.setAttribute('fill-rule', 'nonzero');
        e.setAttribute('stroke', 'none');
      } else {
        e.setAttribute('fill', 'none');
        e.setAttribute('stroke', op.stroke ?? 'none');
        e.setAttribute('stroke-width', String(op.strokeWidth ?? 0));
        if (op.join) e.setAttribute('stroke-linejoin', op.join);
        if (op.cap) e.setAttribute('stroke-linecap', op.cap);
        if (op.dash?.length) e.setAttribute('stroke-dasharray', op.dash.join(' '));
      }
      if (op.clip) {
        const id = `pw-balloon-clip-${++paintIdSeq}`;
        const clipPath = document.createElementNS(NS, 'clipPath');
        clipPath.setAttribute('id', id);
        const clipShape = document.createElementNS(NS, 'path');
        clipShape.setAttribute('d', op.clip);
        clipPath.appendChild(clipShape);
        ensureDefs().appendChild(clipPath);
        e.setAttribute('clip-path', `url(#${id})`);
      }
      return e;
    };

    this.balloonPath = null;
    const keepMain = (e: SVGElement, op: BalloonPaintOp) => {
      if (op.role === 'line' && !this.balloonPath) this.balloonPath = e as SVGPathElement;
    };
    const grouped = paint.fillBlur > 0 || paint.fillOpacity < 1;
    if (grouped) {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'pw-balloon-fill');
      if (paint.fillOpacity < 1) g.setAttribute('opacity', String(paint.fillOpacity));
      if (paint.fillBlur > 0) {
        const id = `pw-balloon-blur-${++paintIdSeq}`;
        const filter = document.createElementNS(NS, 'filter');
        filter.setAttribute('id', id);
        const r = paint.fillRegion;
        if (r) {
          filter.setAttribute('filterUnits', 'userSpaceOnUse');
          filter.setAttribute('x', r.x.toFixed(2));
          filter.setAttribute('y', r.y.toFixed(2));
          filter.setAttribute('width', r.width.toFixed(2));
          filter.setAttribute('height', r.height.toFixed(2));
        } else {
          filter.setAttribute('x', '-50%');
          filter.setAttribute('y', '-50%');
          filter.setAttribute('width', '200%');
          filter.setAttribute('height', '200%');
        }
        filter.setAttribute('color-interpolation-filters', 'sRGB');
        const blur = document.createElementNS(NS, 'feGaussianBlur');
        blur.setAttribute('stdDeviation', String(paint.fillBlur));
        filter.appendChild(blur);
        ensureDefs().appendChild(filter);
        g.setAttribute('filter', `url(#${id})`);
      }
      if (paint.fillClip) {
        // Applied after the filter: the blurred fill is cut on the panel border.
        const id = `pw-balloon-clip-${++paintIdSeq}`;
        const clipPath = document.createElementNS(NS, 'clipPath');
        clipPath.setAttribute('id', id);
        const clipShape = document.createElementNS(NS, 'path');
        clipShape.setAttribute('d', paint.fillClip);
        clipPath.appendChild(clipShape);
        ensureDefs().appendChild(clipPath);
        g.setAttribute('clip-path', `url(#${id})`);
      }
      for (const op of paint.fill) g.appendChild(fillEl(op));
      svg.appendChild(g);
      for (const op of paint.line) {
        const e = lineEl(op);
        keepMain(e, op);
        svg.appendChild(e);
      }
    } else {
      for (const layer of [['fill', 'line'], ['trail-fill', 'trail-line']]) {
        for (const op of paint.fill) if (op.role === layer[0]) svg.appendChild(fillEl(op));
        for (const op of paint.line) {
          if (op.role !== layer[1]) continue;
          const e = lineEl(op);
          keepMain(e, op);
          svg.appendChild(e);
        }
      }
    }
    if (!this.balloonPath) this.balloonPath = svg.querySelector('path');
  }

  /**
   * Create a "squircle" path - hybrid between ellipse and rounded rectangle
   */
  createSquirclePath(
    cx: number, cy: number,
    width: number, height: number,
    cornerRadius = 0.4,
    tailTip: { x: number; y: number } | null = null,
    cutOptions: CutOptions = {}
  ): string | { fill: string; stroke: string } {
    const rx = width / 2;
    const ry = height / 2;
    const numPoints = 180;
    const points: PathPoint[] = [];

    if (cornerRadius === 0) {
      // sharpCorners (narrator boxes) => truly square corners; otherwise a
      // small 8px rounding keeps the 'rectangle' type friendly.
      const r = this.options.sharpCorners ? 0 : Math.min(8, rx, ry);
      const edgeT = Math.max(0, 2 * rx - 2 * r);
      const edgeR = Math.max(0, 2 * ry - 2 * r);
      const arc = (Math.PI / 2) * r;
      const perim = 2 * edgeT + 2 * edgeR + 4 * arc;

      const segments: { type: string; len: number; start?: { x: number; y: number }; end?: { x: number; y: number }; center?: { x: number; y: number }; startAngle?: number; endAngle?: number }[] = [
        { type: 'line', len: edgeR / 2, start: { x: cx - rx, y: cy }, end: { x: cx - rx, y: cy - ry + r } },
        { type: 'arc', len: arc, center: { x: cx - rx + r, y: cy - ry + r }, startAngle: Math.PI, endAngle: Math.PI * 1.5 },
        { type: 'line', len: edgeT, start: { x: cx - rx + r, y: cy - ry }, end: { x: cx + rx - r, y: cy - ry } },
        { type: 'arc', len: arc, center: { x: cx + rx - r, y: cy - ry + r }, startAngle: -Math.PI / 2, endAngle: 0 },
        { type: 'line', len: edgeR, start: { x: cx + rx, y: cy - ry + r }, end: { x: cx + rx, y: cy + ry - r } },
        { type: 'arc', len: arc, center: { x: cx + rx - r, y: cy + ry - r }, startAngle: 0, endAngle: Math.PI / 2 },
        { type: 'line', len: edgeT, start: { x: cx + rx - r, y: cy + ry }, end: { x: cx - rx + r, y: cy + ry } },
        { type: 'arc', len: arc, center: { x: cx - rx + r, y: cy + ry - r }, startAngle: Math.PI / 2, endAngle: Math.PI },
        { type: 'line', len: edgeR / 2, start: { x: cx - rx, y: cy + ry - r }, end: { x: cx - rx, y: cy } },
      ];

      for (let i = 0; i < numPoints; i++) {
        const d = (i / numPoints) * perim;
        let currentD = 0;
        let p: { x: number; y: number } | null = null;
        for (const seg of segments) {
          if (d <= currentD + seg.len || seg === segments[segments.length - 1]) {
            const t = seg.len > 0 ? (d - currentD) / seg.len : 0;
            if (seg.type === 'line') {
              p = {
                x: seg.start!.x + (seg.end!.x - seg.start!.x) * t,
                y: seg.start!.y + (seg.end!.y - seg.start!.y) * t,
              };
            } else {
              const angle = seg.startAngle! + (seg.endAngle! - seg.startAngle!) * t;
              p = {
                x: seg.center!.x + r * Math.cos(angle),
                y: seg.center!.y + r * Math.sin(angle),
              };
            }
            break;
          }
          currentD += seg.len;
        }

        let x = p!.x;
        let y = p!.y;
        if (cutOptions.top && y < cy - ry + 1) y = cy - ry;
        if (cutOptions.right && x > cx + rx - 1) x = cx + rx;
        if (cutOptions.left && x < cx - rx + 1) x = cx - rx;
        if (cutOptions.bottom && y > cy + ry - 1) y = cy + ry;

        points.push({ x, y, origX: p!.x, origY: p!.y });
      }
    } else {
      const n = 2 + (1 - cornerRadius) * 3;
      const stretchFactor = 1.3;

      for (let i = 0; i < numPoints; i++) {
        const angle = (i / numPoints) * Math.PI * 2 - Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const signX = cosA >= 0 ? 1 : -1;
        const signY = sinA >= 0 ? 1 : -1;

        let currentRx = rx;
        let currentRy = ry;
        if (cutOptions.top && signY < 0) currentRy = ry * stretchFactor;
        if (cutOptions.bottom && signY > 0) currentRy = ry * stretchFactor;
        if (cutOptions.right && signX > 0) currentRx = rx * stretchFactor;
        if (cutOptions.left && signX < 0) currentRx = rx * stretchFactor;

        const origX = cx + signX * currentRx * Math.pow(Math.abs(cosA), 2 / n);
        const origY = cy + signY * currentRy * Math.pow(Math.abs(sinA), 2 / n);

        let x = origX;
        let y = origY;
        if (cutOptions.top && y < cy - ry + 1) y = cy - ry;
        if (cutOptions.right && x > cx + rx - 1) x = cx + rx;
        if (cutOptions.left && x < cx - rx + 1) x = cx - rx;
        if (cutOptions.bottom && y > cy + ry - 1) y = cy + ry;

        points.push({ x, y, origX, origY });
      }
    }

    // Remove duplicate points created by clamping
    const filteredPoints: PathPoint[] = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (filteredPoints.length === 0) {
        filteredPoints.push(p);
      } else {
        const lastP = filteredPoints[filteredPoints.length - 1];
        const distSq = (p.x - lastP.x) ** 2 + (p.y - lastP.y) ** 2;
        if (distSq > 0.1 || i === points.length - 1) {
          filteredPoints.push(p);
        }
      }
    }

    const numFilteredPoints = filteredPoints.length;

    // If no tail, create simple path
    if (!tailTip) {
      let path = `M ${filteredPoints[0].x.toFixed(2)} ${filteredPoints[0].y.toFixed(2)}`;
      for (let i = 1; i < numFilteredPoints; i++) {
        path += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
      }
      path += ' Z';
      return path;
    }

    // Find the path point whose angle matches tail angle
    const tailAngle = Math.atan2(tailTip.y - cy, tailTip.x - cx);
    let centerIdx = 0;
    let minAngleDiff = Infinity;
    for (let i = 0; i < numFilteredPoints; i++) {
      const actualAngle = Math.atan2(filteredPoints[i].origY - cy, filteredPoints[i].origX - cx);
      const diff = Math.abs(this.normalizeAngle(actualAngle - tailAngle));
      if (diff < minAngleDiff) {
        minAngleDiff = diff;
        centerIdx = i;
      }
    }

    // Find base points (connector/open tails are drawn narrower than pointed
    // tails). Design px, scaled like the config: a slim tail — 8 px base at
    // font size 12 (the old fixed 16 px looked right only where the editor
    // drew it unscaled on a big frame).
    const tailHalfWidth = (this.options.openTail ? 3 : (cornerRadius === 0 ? 3 : 4)) * (this.options.renderScale || 1);
    let idx1 = (centerIdx - 1 + numFilteredPoints) % numFilteredPoints;
    let idx2 = (centerIdx + 1) % numFilteredPoints;
    const centerPt = filteredPoints[centerIdx];

    for (let step = 1; step < numFilteredPoints / 2; step++) {
      const testIdx = (centerIdx - step + numFilteredPoints) % numFilteredPoints;
      const dist = Math.hypot(filteredPoints[testIdx].x - centerPt.x, filteredPoints[testIdx].y - centerPt.y);
      if (dist >= tailHalfWidth) {
        idx1 = testIdx;
        break;
      }
    }

    for (let step = 1; step < numFilteredPoints / 2; step++) {
      const testIdx = (centerIdx + step) % numFilteredPoints;
      const dist = Math.hypot(filteredPoints[testIdx].x - centerPt.x, filteredPoints[testIdx].y - centerPt.y);
      if (dist >= tailHalfWidth) {
        idx2 = testIdx;
        break;
      }
    }

    if (idx1 === idx2) {
      idx2 = (idx1 + 1) % numFilteredPoints;
    }

    const lowerBase = Math.min(idx1, idx2);
    const higherBase = Math.max(idx1, idx2);
    const directDist = higherBase - lowerBase;
    const wrapDist = numFilteredPoints - directDist;
    const isWrap = wrapDist < directDist;

    // Open tail: return separate fill (closed) and stroke (open) paths
    if (this.options.openTail) {
      const tdx = tailTip.x - cx;
      const tdy = tailTip.y - cy;
      const tdLen = Math.sqrt(tdx * tdx + tdy * tdy);
      const perpX = -tdy / tdLen;
      const perpY = tdx / tdLen;
      const openHW = tailHalfWidth;

      let end1 = { x: tailTip.x + perpX * openHW, y: tailTip.y + perpY * openHW };
      let end2 = { x: tailTip.x - perpX * openHW, y: tailTip.y - perpY * openHW };

      const d1 = Math.hypot(end1.x - filteredPoints[lowerBase].x, end1.y - filteredPoints[lowerBase].y);
      const d2 = Math.hypot(end2.x - filteredPoints[lowerBase].x, end2.y - filteredPoints[lowerBase].y);
      if (d1 > d2) [end1, end2] = [end2, end1];

      let strokePath: string;

      if (isWrap) {
        strokePath = `M ${end1.x.toFixed(2)} ${end1.y.toFixed(2)}`;
        strokePath += ` L ${filteredPoints[lowerBase].x.toFixed(2)} ${filteredPoints[lowerBase].y.toFixed(2)}`;
        for (let i = lowerBase + 1; i <= higherBase; i++) {
          strokePath += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
        }
        strokePath += ` L ${end2.x.toFixed(2)} ${end2.y.toFixed(2)}`;
      } else {
        strokePath = `M ${end2.x.toFixed(2)} ${end2.y.toFixed(2)}`;
        strokePath += ` L ${filteredPoints[higherBase].x.toFixed(2)} ${filteredPoints[higherBase].y.toFixed(2)}`;
        for (let i = higherBase + 1; i < numFilteredPoints; i++) {
          strokePath += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
        }
        for (let i = 0; i <= lowerBase; i++) {
          strokePath += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
        }
        strokePath += ` L ${end1.x.toFixed(2)} ${end1.y.toFixed(2)}`;
      }

      return { fill: strokePath + ' Z', stroke: strokePath };
    }

    // Build tail path segment helper
    const curve = this.tailCurve || 'straight';
    // `??` (not `||`): an explicit curveAmount of 0 is a valid, deliberate value.
    const curveAmount = this.tailCurveAmount ?? 0.4;

    const buildTailSegment = (fromPt: PathPoint, toPt: PathPoint): string => {
      const midX = (fromPt.x + toPt.x) / 2;
      const midY = (fromPt.y + toPt.y) / 2;
      const dx = tailTip!.x - midX;
      const dy = tailTip!.y - midY;
      const len = Math.sqrt(dx * dx + dy * dy);

      if (curve === 'straight' || len < 1) {
        return ` L ${tailTip!.x.toFixed(2)} ${tailTip!.y.toFixed(2)} L ${toPt.x.toFixed(2)} ${toPt.y.toFixed(2)}`;
      }

      const perpXC = -dy / len;
      const perpYC = dx / len;
      const curveDir = curve === 'left' ? -1 : 1;
      const curveOffset = len * curveAmount * 0.3 * curveDir;
      const mid1X = (fromPt.x + tailTip!.x) / 2;
      const mid1Y = (fromPt.y + tailTip!.y) / 2;
      const ctrl1X = mid1X + perpXC * curveOffset;
      const ctrl1Y = mid1Y + perpYC * curveOffset;
      const mid2X = (tailTip!.x + toPt.x) / 2;
      const mid2Y = (tailTip!.y + toPt.y) / 2;
      const ctrl2X = mid2X + perpXC * curveOffset;
      const ctrl2Y = mid2Y + perpYC * curveOffset;
      return ` Q ${ctrl1X.toFixed(2)} ${ctrl1Y.toFixed(2)} ${tailTip!.x.toFixed(2)} ${tailTip!.y.toFixed(2)} Q ${ctrl2X.toFixed(2)} ${ctrl2Y.toFixed(2)} ${toPt.x.toFixed(2)} ${toPt.y.toFixed(2)}`;
    };

    let path: string;

    if (isWrap) {
      const startIdx = lowerBase + 1;
      if (startIdx >= higherBase) {
        path = `M ${filteredPoints[0].x.toFixed(2)} ${filteredPoints[0].y.toFixed(2)}`;
        for (let i = 1; i < numFilteredPoints; i++) {
          path += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
        }
        path += ' Z';
      } else {
        path = `M ${filteredPoints[startIdx].x.toFixed(2)} ${filteredPoints[startIdx].y.toFixed(2)}`;
        for (let i = startIdx + 1; i <= higherBase; i++) {
          path += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
        }
        path += buildTailSegment(filteredPoints[higherBase], filteredPoints[lowerBase]);
        path += ' Z';
      }
    } else {
      path = `M ${filteredPoints[0].x.toFixed(2)} ${filteredPoints[0].y.toFixed(2)}`;
      for (let i = 1; i <= lowerBase; i++) {
        path += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
      }
      path += buildTailSegment(filteredPoints[lowerBase], filteredPoints[higherBase]);
      for (let i = higherBase + 1; i < numFilteredPoints; i++) {
        path += ` L ${filteredPoints[i].x.toFixed(2)} ${filteredPoints[i].y.toFixed(2)}`;
      }
      path += ' Z';
    }

    return path;
  }

  /** Normalize angle to -PI to PI range */
  normalizeAngle(angle: number): number {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  }

  /** Create thought balloon (cloud shape with bumpy outline) */
  createThoughtBalloonPath(cx: number, cy: number, width: number, height: number): string {
    const rx = width / 2;
    const ry = height / 2;
    const s = this.options.renderScale || 1;

    const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const avgRadius = (rx + ry) / 2;
    const sizeFactor = Math.max(0.4, Math.min(1, avgRadius / (80 * s)));
    const targetBumpLength = 35 * s / sizeFactor;
    const bumps = Math.max(6, Math.floor(perimeter / targetBumpLength));

    const points: { x: number; y: number }[] = [];
    const pseudoRandom = (i: number) => {
      const x = Math.sin(i * 9999.99) * 10000;
      return x - Math.floor(x);
    };

    for (let i = 0; i < bumps; i++) {
      const t = i / bumps;
      const angleOffset = (pseudoRandom(i) - 0.5) * (Math.PI * 2 / bumps) * 0.4;
      const angle = t * Math.PI * 2 + angleOffset;
      const x = cx + rx * Math.cos(angle);
      const y = cy + ry * Math.sin(angle);
      points.push({ x, y });
    }

    let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
    for (let i = 0; i < bumps; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % bumps];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const nx = dy / dist;
      const ny = -dx / dist;
      const bumpOut = dist * (0.3 + 0.3 * sizeFactor);
      const cp1x = p1.x + dx * 0.2 + nx * bumpOut;
      const cp1y = p1.y + dy * 0.2 + ny * bumpOut;
      const cp2x = p1.x + dx * 0.8 + nx * bumpOut;
      const cp2y = p1.y + dy * 0.8 + ny * bumpOut;
      path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }
    path += ' Z';
    return path;
  }

  /** Create shout balloon (jagged/burst edges) */
  createShoutBalloonPath(
    cx: number, cy: number,
    width: number, height: number,
    tailTip: { x: number; y: number } | null = null
  ): string {
    // Spike geometry in design px (15–30 px spikes every 25 px around a body
    // inset by 10 px), scaled with the config so a shout keeps its look.
    const s = this.options.renderScale || 1;
    const rx = width / 2 + 10 * s;
    const ry = height / 2 + 10 * s;

    const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const targetSpikeWidth = 25 * s;
    const spikes = Math.max(10, Math.floor(perimeter / targetSpikeWidth));

    const points: { x: number; y: number; angle: number }[] = [];
    const numPoints = spikes * 2;

    const pseudoRandom = (i: number) => {
      const x = Math.sin(i * 1234.56) * 10000;
      return x - Math.floor(x);
    };

    for (let i = 0; i < numPoints; i++) {
      const t = i / numPoints;
      const isPeak = i % 2 === 0;
      const angleOffset = (pseudoRandom(i) - 0.5) * (Math.PI * 2 / numPoints) * 0.5;
      const angle = t * Math.PI * 2 + angleOffset - Math.PI;
      const peakOut = (15 + pseudoRandom(i + 100) * 15) * s;
      const valleyIn = pseudoRandom(i + 200) * 10 * s;
      const offset = isPeak ? peakOut : -valleyIn;
      const x = cx + (rx + offset) * Math.cos(angle);
      const y = cy + (ry + offset) * Math.sin(angle);
      points.push({ x, y, angle });
    }

    if (tailTip) {
      const tailAngle = Math.atan2(tailTip.y - cy, tailTip.x - cx);
      let closestPeakIdx = 0;
      let minAngleDiffS = Infinity;

      for (let i = 0; i < numPoints; i += 2) {
        const actualAngle = Math.atan2(points[i].y - cy, points[i].x - cx);
        const diff = Math.abs(this.normalizeAngle(actualAngle - tailAngle));
        if (diff < minAngleDiffS) {
          minAngleDiffS = diff;
          closestPeakIdx = i;
        }
      }

      points[closestPeakIdx] = {
        x: tailTip.x,
        y: tailTip.y,
        angle: points[closestPeakIdx].angle,
      };
    }

    let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
    for (let i = 1; i < points.length; i++) {
      path += ` L ${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)}`;
    }
    path += ' Z';
    return path;
  }
}

/**
 * How far ink reaches outside a balloon's outline (px), not counting the
 * tail, shout spikes and thought bumps: half the line (more for brush and
 * hand-drawn lines), or the soft edge (2σ) when that reaches further.
 * Pure: the editor uses it to keep a styled balloon inside its panel.
 */
export function balloonInkOutset(o: {
  strokeWidth?: number; strokeStyle?: BalloonStrokeStyle; fillFade?: number; renderScale?: number;
}): number {
  const k = BALLOON_STYLE_CONSTANTS;
  const s = o.renderScale || 1;
  const W = typeof o.strokeWidth === 'number' && o.strokeWidth >= 0 ? o.strokeWidth : 2;
  const style = W > 0 ? (o.strokeStyle ?? 'solid') : 'none';
  const lineInk = style === 'none' ? 0
    : style === 'rough' ? W / 2 + roughAmplitude(W, k, s)
    : style === 'brush' ? (W * k.brushMax) / 2 + k.brushWobble * s + k.brushWobblePerW * W
    : W / 2;
  return Math.max(lineInk, 2 * ((o.fillFade ?? 0) / 4));
}

/** A circle as path data (two arcs), for Path2D and SVG alike. */
export function circlePathData(cx: number, cy: number, r: number): string {
  return `M ${(cx - r).toFixed(2)} ${cy.toFixed(2)} A ${r} ${r} 0 1 0 ${(cx + r).toFixed(2)} ${cy.toFixed(2)} A ${r} ${r} 0 1 0 ${(cx - r).toFixed(2)} ${cy.toFixed(2)} Z`;
}

/** Bounding box of fill ops (paths flattened, circles exact), grown by `pad`. */
function fillRegion(ops: BalloonPaintOp[], pad: number): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const op of ops) {
    if (op.circle) {
      x0 = Math.min(x0, op.circle.cx - op.circle.r); x1 = Math.max(x1, op.circle.cx + op.circle.r);
      y0 = Math.min(y0, op.circle.cy - op.circle.r); y1 = Math.max(y1, op.circle.cy + op.circle.r);
      continue;
    }
    for (const l of flattenPath(op.d, 6)) {
      for (const p of l.points) {
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0 - pad, y: y0 - pad, width: x1 - x0 + 2 * pad, height: y1 - y0 + 2 * pad };
}

/** Helper function to create a balloon quickly */
export function createBalloon(
  containerSelector: string | HTMLElement,
  text: string,
  tailOptions: TailOptions | null,
  options: Partial<BalloonOptions> = {}
): BalloonRenderResult {
  const balloon = new ComicBalloon(containerSelector, options);
  return balloon.render(text, tailOptions);
}
