// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/reading-arrows.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Reading arrows (format 1.23.0 — docs/improvements/reading-arrows.md): arrows
 * on a page that lead from a panel to the next one. Which panel an arrow leads
 * to, where it sits and how it looks. Pure, no DOM.
 *
 * MASTER COPY: panelwave-cms/apps/cms-frontend/src/app/core/utils/reading-arrows.ts.
 * The player and the MCP gateway keep synced copies (run `npm run sync:balloon`
 * in panelwave-cms), so the editor, every reader and every export draw the
 * same arrow. `seeded-noise.ts` is the only import allowed here.
 *
 * Units are "frame px": px of the page's output-format frame (A4 portrait
 * 794 × 1123, …). Callers compute the frames; the host scales the result with
 * the page. Angles are degrees clockwise from "to the right".
 */

import { periodicNoise, seedHash, seededRandom } from './seeded-noise';

export type ReadingArrowShapeName = 'arrow' | 'chevron' | 'triangle';
export type ReadingArrowLine = 'clean' | 'hand-drawn';

/** Every shape and line, in the order editors list them. */
export const READING_ARROW_SHAPES: readonly ReadingArrowShapeName[] = ['arrow', 'chevron', 'triangle'];
export const READING_ARROW_LINES: readonly ReadingArrowLine[] = ['clean', 'hand-drawn'];

/** The work's arrow look with every field decided (schema `ReadingArrowStyle`). */
export interface ReadingArrowStyle {
  shape: ReadingArrowShapeName;
  line: ReadingArrowLine;
  /** Length as a percentage of the page's shorter side, 1–10. */
  size: number;
  /** CSS hex colours. */
  color: string;
  outlineColor: string;
  /** Frame px, 0–10; lies outside the fill. */
  outlineWidth: number;
}

/** The format default: what a work without a setting gets. */
export const DEFAULT_READING_ARROW_STYLE: Readonly<ReadingArrowStyle> = Object.freeze({
  shape: 'arrow' as ReadingArrowShapeName,
  line: 'clean' as ReadingArrowLine,
  size: 3.5,
  color: '#ffffff',
  outlineColor: '#000000',
  outlineWidth: 2,
});

/** An arrow of a page (schema `ReadingArrow`), checked. */
export interface ReadingArrow {
  /** The panel the arrow leaves. */
  from: string;
  /** Moved from the automatic place, as fractions of the page width and height. */
  offset?: [number, number];
  /** Direction; absent = towards the next panel. */
  angle?: number;
  /** Factor on the work's arrow size; absent = 1. */
  scale?: number;
}

/** Ranges of the stored fields (schema 1.23.0). */
export const READING_ARROW_LIMITS = Object.freeze({
  perPage: 100,
  offset: [-1, 1] as const,
  angle: [-180, 180] as const,
  scale: [0.5, 3] as const,
  size: [1, 10] as const,
  outlineWidth: [0, 10] as const,
});

/** On screen an arrow is never shorter than this many CSS px; print has no floor. */
export const READING_ARROW_MIN_SCREEN_PX = 14;

/** A panel's frame on the page (what page view shows of it), in frame px. */
export interface ArrowFrame {
  panelId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Tilt in degrees, about `originX` / `originY` (fractions of the frame, default its centre). */
  rotation?: number;
  originX?: number;
  originY?: number;
}

/** What the rules need to know about a page. */
export interface ArrowPage {
  /** Page size in frame px. */
  size: { width: number; height: number };
  /** The placed panels, in the order of the placements. */
  frames: readonly ArrowFrame[];
  /** `Page.readingOrder`; absent or empty = the order of the placements. */
  readingOrder?: unknown;
  /** `Page.readingArrows` as stored (unchecked). */
  readingArrows?: unknown;
}

/** An arrow with its derived target. */
export interface ReadingArrowLink {
  from: string;
  to: string;
  arrow: ReadingArrow;
}

/** The reader's branch state (page view): `hidden` contains `unchosen`. */
export interface ArrowBranch {
  /** Panels the reader decided against. */
  unchosen: ReadonlySet<string>;
  /** `unchosen` plus the branches of choices still open. */
  hidden: ReadonlySet<string>;
}

export interface ReadingArrowPlacement {
  /** Centre of the arrow, frame px. */
  x: number;
  y: number;
  angle: number;
  length: number;
  /** Where the arrow sits without `offset` and `angle`. */
  autoX: number;
  autoY: number;
  autoAngle: number;
}

export interface DrawnReadingArrow extends ReadingArrowPlacement {
  from: string;
  to: string;
  /** Closed SVG path around the origin, pointing right. */
  d: string;
}

export interface ArrowBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const COLOR_HEX = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  // "+ 0" turns -0 into 0.
  return Math.round(value * factor) / factor + 0;
}

// ─── Which panel an arrow leads to ──────────────────────────────────────────

/** The panels of a page in reading order: `readingOrder`, else the placements' order; only placed panels, each once. */
export function panelOrder(page: ArrowPage): string[] {
  const placed = page.frames.map((f) => f.panelId);
  const stored = Array.isArray(page.readingOrder) ? (page.readingOrder as unknown[]) : [];
  const order = stored.length ? stored.filter((id): id is string => typeof id === 'string' && placed.includes(id)) : placed;
  return [...new Set(order)];
}

/** Stored arrows, checked: invalid values count as absent, numbers are clamped, the first entry per panel counts. */
export function readReadingArrows(value: unknown): ReadingArrow[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const arrows: ReadingArrow[] = [];
  for (const entry of value as unknown[]) {
    const source = asRecord(entry);
    const from = source?.['from'];
    if (!source || typeof from !== 'string' || !from || seen.has(from)) continue;
    seen.add(from);
    const arrow: ReadingArrow = { from };
    const offset = source['offset'];
    if (Array.isArray(offset) && offset.length === 2) {
      const [dx, dy] = offset.map(asNumber);
      const [min, max] = READING_ARROW_LIMITS.offset;
      if (dx !== null && dy !== null) arrow.offset = [clamp(dx, min, max), clamp(dy, min, max)];
    }
    const angle = asNumber(source['angle']);
    if (angle !== null) arrow.angle = clamp(angle, ...READING_ARROW_LIMITS.angle);
    const scale = asNumber(source['scale']);
    if (scale !== null) arrow.scale = clamp(scale, ...READING_ARROW_LIMITS.scale);
    arrows.push(arrow);
  }
  return arrows;
}

/** The panel that follows `from` on the page, or null (last panel, or not on the page). */
export function nextPanelOf(page: ArrowPage, from: string): string | null {
  const order = panelOrder(page);
  const index = order.indexOf(from);
  return index < 0 ? null : (order[index + 1] ?? null);
}

/**
 * The page's arrows with their targets. An arrow without a target is left out.
 * With the reader's branch state an arrow never shows a path that was not
 * chosen: it needs its own panel to be shown, skips the panels decided against
 * and is left out while the next panel is hidden behind an open choice.
 */
export function pageReadingArrows(page: ArrowPage, branch?: ArrowBranch | null): ReadingArrowLink[] {
  const order = panelOrder(page);
  const links: ReadingArrowLink[] = [];
  for (const arrow of readReadingArrows(page.readingArrows)) {
    const index = order.indexOf(arrow.from);
    if (index < 0 || branch?.hidden.has(arrow.from)) continue;
    const to = order.slice(index + 1).find((id) => !branch?.unchosen.has(id));
    if (to && !branch?.hidden.has(to)) links.push({ from: arrow.from, to, arrow });
  }
  return links;
}

// ─── Place and direction ────────────────────────────────────────────────────

/** Share of the lower height (or narrower width) two frames must have in common to count as neighbours. */
export const NEIGHBOUR_OVERLAP = 0.25;
/** Frames that overlap by less than this share of the page's shorter side still count as apart. */
export const FRAME_TOLERANCE = 0.01;

/** The bounding box of a frame, turned by its tilt. */
export function turnedBox(frame: ArrowFrame): ArrowBox {
  const angle = ((frame.rotation ?? 0) * Math.PI) / 180;
  if (!angle) return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ox = frame.x + frame.width * (frame.originX ?? 0.5);
  const oy = frame.y + frame.height * (frame.originY ?? 0.5);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const px of [frame.x, frame.x + frame.width]) {
    for (const py of [frame.y, frame.y + frame.height]) {
      xs.push(ox + (px - ox) * cos - (py - oy) * sin);
      ys.push(oy + (px - ox) * sin + (py - oy) * cos);
    }
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Length of the stretch two ranges have in common (0 when apart). */
export function sharedRange(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

/** The box of the page's frames, cut to the page: what a phone fits to the screen. */
function framesBox(page: ArrowPage): ArrowBox {
  const { width, height } = page.size;
  const x0 = clamp(Math.min(...page.frames.map((f) => f.x)), 0, width);
  const y0 = clamp(Math.min(...page.frames.map((f) => f.y)), 0, height);
  const x1 = clamp(Math.max(...page.frames.map((f) => f.x + f.width)), 0, width);
  const y1 = clamp(Math.max(...page.frames.map((f) => f.y + f.height)), 0, height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Middle of the stretch two ranges share. */
const sharedMiddle = (a0: number, a1: number, b0: number, b1: number): number => (Math.max(a0, b0) + Math.min(a1, b1)) / 2;

/** Place and direction computed from the two boxes (concept §5.2). */
function automaticPlace(a: ArrowBox, b: ArrowBox, length: number, tolerance: number): { x: number; y: number; angle: number } {
  const ax = a.x + a.width / 2;
  const ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2;
  const by = b.y + b.height / 2;
  const right = bx >= ax;
  const below = by >= ay;
  const gapX = right ? b.x - (a.x + a.width) : a.x - (b.x + b.width);
  const gapY = below ? b.y - (a.y + a.height) : a.y - (b.y + b.height);
  const sharedY = sharedRange(a.y, a.y + a.height, b.y, b.y + b.height);
  const sharedX = sharedRange(a.x, a.x + a.width, b.x, b.x + b.width);

  if (gapX >= -tolerance && sharedY >= NEIGHBOUR_OVERLAP * Math.min(a.height, b.height)) {
    return {
      x: right ? a.x + a.width + gapX / 2 : a.x - gapX / 2,
      y: sharedMiddle(a.y, a.y + a.height, b.y, b.y + b.height),
      angle: right ? 0 : 180,
    };
  }
  if (gapY >= -tolerance && sharedX >= NEIGHBOUR_OVERLAP * Math.min(a.width, b.width)) {
    return {
      x: sharedMiddle(a.x, a.x + a.width, b.x, b.x + b.width),
      y: below ? a.y + a.height + gapY / 2 : a.y - gapY / 2,
      angle: below ? 90 : -90,
    };
  }

  const dx = bx - ax;
  const dy = by - ay;
  const distance = Math.hypot(dx, dy);
  if (!distance) return { x: ax, y: ay, angle: 90 };
  // Where the line between the centres leaves a and enters b, as shares of that line.
  const reach = (box: ArrowBox) => Math.min(dx ? box.width / 2 / Math.abs(dx) : Infinity, dy ? box.height / 2 / Math.abs(dy) : Infinity);
  const leave = reach(a);
  const enter = 1 - reach(b);
  const t = leave < enter ? Math.min((leave + enter) / 2, leave + length / distance) : 0.5;
  return { x: ax + dx * t, y: ay + dy * t, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}

/**
 * Where an arrow sits: the automatic place and direction, the author's offset
 * and angle on top, and the whole arrow kept inside the box of the page's
 * frames. Null when one of the panels is not on the page.
 */
export function readingArrowPlacement(
  page: ArrowPage,
  link: ReadingArrowLink,
  style: ReadingArrowStyle,
  minLength = 0,
): ReadingArrowPlacement | null {
  const from = page.frames.find((f) => f.panelId === link.from);
  const to = page.frames.find((f) => f.panelId === link.to);
  if (!from || !to) return null;
  const length = readingArrowLength(style, page.size, link.arrow.scale, minLength);
  const tolerance = FRAME_TOLERANCE * Math.min(page.size.width, page.size.height);
  const auto = automaticPlace(turnedBox(from), turnedBox(to), length, tolerance);
  const [dx, dy] = link.arrow.offset ?? [0, 0];
  const angle = link.arrow.angle ?? auto.angle;

  const bounds = framesBox(page);
  const box = SHAPE_BOX[style.shape];
  const wobble = style.line === 'hand-drawn' ? WOBBLE * length : 0;
  const halfLong = (box.width * length) / 2 + wobble;
  const halfWide = (box.height * length) / 2 + wobble;
  const cos = Math.abs(Math.cos((angle * Math.PI) / 180));
  const sin = Math.abs(Math.sin((angle * Math.PI) / 180));
  const keep = (value: number, start: number, size: number, half: number) =>
    size < 2 * half ? start + size / 2 : clamp(value, start + half, start + size - half);

  return {
    x: keep(auto.x + dx * page.size.width, bounds.x, bounds.width, cos * halfLong + sin * halfWide + style.outlineWidth),
    y: keep(auto.y + dy * page.size.height, bounds.y, bounds.height, sin * halfLong + cos * halfWide + style.outlineWidth),
    angle,
    length,
    autoX: auto.x,
    autoY: auto.y,
    autoAngle: auto.angle,
  };
}

/** The stored `offset` for an arrow dropped at (x, y); undefined at its automatic place. */
export function readingArrowOffset(
  size: { width: number; height: number },
  auto: Pick<ReadingArrowPlacement, 'autoX' | 'autoY'>,
  x: number,
  y: number,
): [number, number] | undefined {
  const [min, max] = READING_ARROW_LIMITS.offset;
  const dx = round(clamp((x - auto.autoX) / size.width, min, max), 4);
  const dy = round(clamp((y - auto.autoY) / size.height, min, max), 4);
  return dx || dy ? [dx, dy] : undefined;
}

// ─── Size and shape ─────────────────────────────────────────────────────────

/** The work's arrow look: each valid field of `settings.typography.reading_arrow_style`, else the format default. */
export function resolveReadingArrowStyle(source: unknown): ReadingArrowStyle {
  const s = asRecord(source) ?? {};
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;
  const color = (value: unknown, fallback: string) =>
    typeof value === 'string' && COLOR_HEX.test(value.trim()) ? value.trim() : fallback;
  const number = (value: unknown, [min, max]: readonly [number, number], fallback: number) => {
    const n = asNumber(value);
    return n === null ? fallback : clamp(n, min, max);
  };
  const d = DEFAULT_READING_ARROW_STYLE;
  return {
    shape: pick(s['shape'], READING_ARROW_SHAPES, d.shape),
    line: pick(s['line'], READING_ARROW_LINES, d.line),
    size: number(s['size'], READING_ARROW_LIMITS.size, d.size),
    color: color(s['color'], d.color),
    outlineColor: color(s['outlineColor'], d.outlineColor),
    outlineWidth: number(s['outlineWidth'], READING_ARROW_LIMITS.outlineWidth, d.outlineWidth),
  };
}

/** Length of an arrow in frame px; `minLength` is the host's floor (readers on screen). */
export function readingArrowLength(
  style: ReadingArrowStyle,
  size: { width: number; height: number },
  scale = 1,
  minLength = 0,
): number {
  return Math.max(minLength, round((style.size / 100) * Math.min(size.width, size.height) * scale, 2));
}

type Point = readonly [number, number];

/** Outlines around the origin, pointing right, for an arrow of length 1. The first point is the tip. */
const SHAPE_POINTS: Record<ReadingArrowShapeName, readonly Point[]> = {
  arrow: [
    [0.5, 0],
    [0.05, 0.31],
    [0.05, 0.14],
    [-0.5, 0.14],
    [-0.5, -0.14],
    [0.05, -0.14],
    [0.05, -0.31],
  ],
  chevron: [
    [0.31, 0],
    [0.01, 0.45],
    [-0.31, 0.45],
    [-0.01, 0],
    [-0.31, -0.45],
    [0.01, -0.45],
  ],
  triangle: [
    [0.4, 0],
    [-0.36, 0.42],
    [-0.36, -0.42],
  ],
};

/** Extent of each outline around the origin (twice the larger half), for an arrow of length 1. */
const SHAPE_BOX = Object.fromEntries(
  Object.entries(SHAPE_POINTS).map(([name, points]) => [
    name,
    {
      width: 2 * Math.max(...points.map(([x]) => Math.abs(x))),
      height: 2 * Math.max(...points.map(([, y]) => Math.abs(y))),
    },
  ]),
) as Record<ReadingArrowShapeName, { width: number; height: number }>;

/** How far a hand-drawn outline leaves the clean one, as a share of the arrow's length. */
const WOBBLE = 0.03;

/** The clean outline cut into short pieces and moved by smooth noise; the tip keeps its place. */
function handDrawn(points: readonly Point[], seed: string): Point[] {
  const edges = points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { a, b, length, nx: (b[1] - a[1]) / length, ny: -(b[0] - a[0]) / length };
  });
  const perimeter = edges.reduce((sum, e) => sum + e.length, 0);
  const rnd = seededRandom(seedHash(seed || 'arrow'));
  const bow = periodicNoise(9, rnd);
  const tremble = periodicNoise(26, rnd);
  const tip = points[0];
  const out: Point[] = [tip];
  let s = 0;
  for (const { a, b, length, nx, ny } of edges) {
    const pieces = Math.max(2, Math.round(length / 0.07));
    for (let i = 1; i <= pieces; i++) {
      const u = i / pieces;
      const x = a[0] + (b[0] - a[0]) * u;
      const y = a[1] + (b[1] - a[1]) * u;
      const at = s + length * u;
      // Nothing moves at the tip, everything from a fifth of the arrow on.
      const free = Math.min(1, Math.hypot(x - tip[0], y - tip[1]) / 0.2);
      const move = WOBBLE * free * (0.75 * bow(at, perimeter) + 0.25 * tremble(at, perimeter));
      out.push([x + nx * move, y + ny * move]);
    }
    s += length;
  }
  return out.slice(0, -1);
}

/**
 * The outline of an arrow of `length`: one closed path around the origin,
 * pointing right. Fill it, then stroke it under the fill
 * (`paint-order: stroke`, width 2 × outlineWidth, round joins), so the outline
 * grows outward only. `seed` (the `from` panel) makes a hand-drawn arrow the
 * same in every render.
 */
export function readingArrowShape(style: Pick<ReadingArrowStyle, 'shape' | 'line'>, length: number, seed: string): string {
  const points = SHAPE_POINTS[style.shape];
  const outline = style.line === 'hand-drawn' ? handDrawn(points, seed) : points;
  return 'M' + outline.map(([x, y]) => `${round(x * length, 2)} ${round(y * length, 2)}`).join('L') + 'Z';
}

/** Every arrow a page shows, ready to draw. */
export function layoutReadingArrows(
  page: ArrowPage,
  style: ReadingArrowStyle,
  options: { branch?: ArrowBranch | null; minLength?: number } = {},
): DrawnReadingArrow[] {
  return pageReadingArrows(page, options.branch).flatMap((link) => {
    const place = readingArrowPlacement(page, link, style, options.minLength);
    return place ? [{ from: link.from, to: link.to, ...place, d: readingArrowShape(style, place.length, link.from) }] : [];
  });
}
