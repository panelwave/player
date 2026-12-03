// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/comic-sfx.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Sound-effect lettering engine (schema 1.18 `SfxLayer` / `SfxStyle`).
 *
 * A sound effect is a word — BOOM, KRAK, ドドド — drawn as display lettering
 * and FITTED to its layer box: there is no font size, the box is the size.
 * This file resolves the style cascade, lays the letters out one by one
 * (which is what makes arc, wave, growth and jitter possible without font
 * outlines) and returns a render-neutral PAINT LIST. `sfxPaintToSvg` turns
 * the list into SVG (player, print); the editor paints the same list on its
 * canvas (`sfx-canvas.ts`), so what an author places is what a reader gets.
 *
 * Units: the layout works at a nominal letter size of SFX_NOMINAL_SIZE (100)
 * — style lengths are in em, so 0.08 em is 8 layout units — and `matrix`
 * maps layout units into the box (slant + fit).
 *
 * Pure functions; the host supplies the text measure (`canvasSfxMeasure`
 * for browsers).
 *
 * MASTER COPY (synced to the player with `npm run sync:balloon` in
 * panelwave-cms).
 */

import { seedHash, seededRandom } from './seeded-noise';

// ── Style ─────────────────────────────────────────────────────────────────

export type SfxWritingMode = 'horizontal' | 'vertical';
export type SfxLineJoin = 'round' | 'miter' | 'bevel';
export type SfxShadowStyle = 'drop' | 'block';
export type SfxEnter = 'none' | 'pop' | 'slam' | 'shake' | 'fade' | 'wipe';
export type SfxFit = 'contain' | 'stretch';

/** How a sound effect is lettered. Every field is optional: absent = inherit. Lengths in em. */
export interface SfxStyle {
  fontFamily?: string;
  uppercase?: boolean;
  letterSpacing?: number;
  lineHeight?: number;
  writingMode?: SfxWritingMode;
  fill?: string;
  fill2?: string;
  fillAngle?: number;
  strokeColor?: string;
  strokeWidth?: number;
  outerStrokeColor?: string;
  outerStrokeWidth?: number;
  lineJoin?: SfxLineJoin;
  shadowColor?: string;
  shadowX?: number;
  shadowY?: number;
  shadowBlur?: number;
  shadowStyle?: SfxShadowStyle;
  arc?: number;
  wave?: number;
  grow?: number;
  slant?: number;
  jitter?: number;
  enter?: SfxEnter;
  enterMs?: number;
}

/** A diff over a resolved style: the same fields, only the ones that differ. */
export type SfxStyleOverride = SfxStyle;

/** A style with every inherited field filled in. The three optional colours switch a feature on. */
export type ResolvedSfxStyle = Required<Omit<SfxStyle, 'fill2' | 'outerStrokeColor' | 'shadowColor'>> &
  Pick<SfxStyle, 'fill2' | 'outerStrokeColor' | 'shadowColor'>;

/** The built-in style names of an SFX style sheet: what kind of sound it is. */
export const SFX_STYLE_NAMES = ['impact', 'sharp', 'whoosh', 'rumble', 'soft', 'voice', 'electric', 'eerie'] as const;
export type SfxStyleName = (typeof SFX_STYLE_NAMES)[number];

export const SFX_ENTERS: readonly SfxEnter[] = ['none', 'pop', 'slam', 'shake', 'fade', 'wipe'];

/** The format defaults (schema `SfxStyle`). */
export const DEFAULT_SFX_STYLE: Readonly<ResolvedSfxStyle> = Object.freeze({
  fontFamily: "'Bangers', 'Comic Neue', sans-serif",
  uppercase: true,
  letterSpacing: 0,
  lineHeight: 0.9,
  writingMode: 'horizontal',
  fill: '#FFD400',
  fillAngle: 90,
  strokeColor: '#000000',
  strokeWidth: 0.08,
  outerStrokeWidth: 0,
  lineJoin: 'round',
  shadowX: 0.06,
  shadowY: 0.06,
  shadowBlur: 0,
  shadowStyle: 'drop',
  arc: 0,
  wave: 0,
  grow: 0,
  slant: 0,
  jitter: 0,
  enter: 'none',
  enterMs: 250,
});

type SfxNumberField =
  | 'letterSpacing' | 'lineHeight' | 'fillAngle' | 'strokeWidth' | 'outerStrokeWidth' | 'shadowX' | 'shadowY'
  | 'shadowBlur' | 'arc' | 'wave' | 'grow' | 'slant' | 'jitter' | 'enterMs';

/** Ranges of the numeric style fields (schema `SfxStyle`). */
export const SFX_STYLE_RANGES: Readonly<Record<SfxNumberField, readonly [number, number]>> = Object.freeze({
  letterSpacing: [-0.2, 1],
  lineHeight: [0.6, 2],
  fillAngle: [0, 360],
  strokeWidth: [0, 0.5],
  outerStrokeWidth: [0, 0.5],
  shadowX: [-1, 1],
  shadowY: [-1, 1],
  shadowBlur: [0, 1],
  arc: [-1, 1],
  wave: [0, 1],
  grow: [-1, 1],
  slant: [-40, 40],
  jitter: [0, 1],
  enterMs: [0, 2000],
});

const NUMBER_FIELDS = Object.keys(SFX_STYLE_RANGES) as SfxNumberField[];
const COLOR_FIELDS = ['fill', 'fill2', 'strokeColor', 'outerStrokeColor'] as const;
const HEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
const HEX_ALPHA = /^#([A-Fa-f0-9]{8}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;

/** A font-family value that cannot leave its CSS declaration or its attribute: no `; { } < > \`, no control characters. */
function isSafeFontFamily(value: string): boolean {
  if (!value || value.length > 200) return false;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) < 32 || ';{}<>\\'.includes(value[i])) return false;
  }
  return true;
}

/**
 * The valid fields of a style, numbers clamped to their ranges; everything
 * else (unknown keys, wrong types, bad colours) is dropped. This is what a
 * style may contain when it is stored or merged.
 */
export function sanitizeSfxStyle(style: SfxStyle | null | undefined): SfxStyle {
  const out: SfxStyle = {};
  if (!style || typeof style !== 'object') return out;
  const s = style as Record<string, unknown>;
  for (const key of NUMBER_FIELDS) {
    const v = s[key];
    if (typeof v !== 'number' || !isFinite(v)) continue;
    const [min, max] = SFX_STYLE_RANGES[key];
    out[key] = key === 'enterMs' ? Math.round(clamp(v, min, max)) : clamp(v, min, max);
  }
  for (const key of COLOR_FIELDS) {
    const v = s[key];
    if (typeof v === 'string' && HEX.test(v)) out[key] = v;
  }
  if (typeof s['shadowColor'] === 'string' && HEX_ALPHA.test(s['shadowColor'])) out.shadowColor = s['shadowColor'];
  if (typeof s['fontFamily'] === 'string' && isSafeFontFamily(s['fontFamily'].trim())) {
    out.fontFamily = s['fontFamily'].trim();
  }
  if (typeof s['uppercase'] === 'boolean') out.uppercase = s['uppercase'];
  if (s['writingMode'] === 'horizontal' || s['writingMode'] === 'vertical') out.writingMode = s['writingMode'];
  if (s['lineJoin'] === 'round' || s['lineJoin'] === 'miter' || s['lineJoin'] === 'bevel') out.lineJoin = s['lineJoin'];
  if (s['shadowStyle'] === 'drop' || s['shadowStyle'] === 'block') out.shadowStyle = s['shadowStyle'];
  if (typeof s['enter'] === 'string' && (SFX_ENTERS as readonly string[]).includes(s['enter'])) out.enter = s['enter'] as SfxEnter;
  return out;
}

/**
 * The style cascade: format default → the work's base style → a named
 * style → the layer's own override. Later levels win, field by field.
 */
export function resolveSfxStyle(...levels: readonly (SfxStyle | null | undefined)[]): ResolvedSfxStyle {
  const out: ResolvedSfxStyle = { ...DEFAULT_SFX_STYLE };
  for (const level of levels) Object.assign(out, sanitizeSfxStyle(level));
  return out;
}

/** The fields of `edited` that differ from `base` — what a layer or a named style stores. */
export function diffSfxStyle(base: ResolvedSfxStyle, edited: SfxStyle): SfxStyleOverride {
  const clean = sanitizeSfxStyle(edited) as Record<string, unknown>;
  const ref = base as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(clean)) {
    const a = clean[key];
    const b = ref[key];
    const same = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9
      : typeof a === 'string' && typeof b === 'string' && a.startsWith('#') ? a.toLowerCase() === b.toLowerCase()
      : a === b;
    if (!same) out[key] = a;
  }
  return out as SfxStyleOverride;
}

/** Whether the style draws a shadow: a colour that is not fully transparent, and an offset or a blur. */
export function sfxHasShadow(style: ResolvedSfxStyle): boolean {
  if (!style.shadowColor || parseHexAlpha(style.shadowColor).opacity <= 0) return false;
  return style.shadowX !== 0 || style.shadowY !== 0 || (style.shadowStyle === 'drop' && style.shadowBlur > 0);
}

/** Whether the fill is a gradient: a second colour that differs from the first. */
export function sfxHasGradient(style: ResolvedSfxStyle): boolean {
  return !!style.fill2 && style.fill2.toLowerCase() !== style.fill.toLowerCase();
}

/** Whether a second outline is drawn around the first. */
export function sfxHasOuterStroke(style: ResolvedSfxStyle): boolean {
  return !!style.outerStrokeColor && style.outerStrokeWidth > 0;
}

// ── Text ──────────────────────────────────────────────────────────────────

/** At most this many lines of a sound effect are drawn. */
export const SFX_MAX_LINES = 8;

/** The lines to letter: capitals when the style says so, explicit breaks only, no blank lines at the ends. */
export function sfxLines(text: string, style: Pick<ResolvedSfxStyle, 'uppercase'>): string[] {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n');
  const shown = style.uppercase ? raw.toUpperCase() : raw;
  const lines = shown.split('\n').map((l) => l.replace(/\s+$/u, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(0, SFX_MAX_LINES);
}

interface SegmenterLike { segment(input: string): Iterable<{ segment: string }> }
let segmenter: SegmenterLike | null | undefined;

/** The letters of a line as a reader counts them (grapheme clusters). */
export function sfxGraphemes(line: string): string[] {
  if (segmenter === undefined) {
    const ctor = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: string }) => SegmenterLike }).Segmenter;
    segmenter = ctor ? new ctor(undefined, { granularity: 'grapheme' }) : null;
  }
  return segmenter ? Array.from(segmenter.segment(line), (s) => s.segment) : Array.from(line);
}

/**
 * Scripts whose letters join or run right to left (Arabic, Hebrew, Syriac,
 * Thaana, N'Ko, the Indic scripts, Tibetan, Myanmar, Khmer, Mongolian): a
 * line in one of them is drawn as ONE run — per-letter effects would break
 * the script.
 */
const RUN_SCRIPT_RANGES: readonly (readonly [number, number])[] = [
  [0x0590, 0x08ff], // Hebrew, Arabic, Syriac, Thaana, N'Ko and their extensions
  [0x0900, 0x0dff], // Devanagari to Sinhala
  [0x0f00, 0x109f], // Tibetan, Myanmar
  [0x1780, 0x18af], // Khmer, Mongolian
  [0xfb1d, 0xfdff], // Hebrew and Arabic presentation forms A
  [0xfe70, 0xfefe], // Arabic presentation forms B
];

export function sfxIsRunScript(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
    if (RUN_SCRIPT_RANGES.some(([from, to]) => code >= from && code <= to)) return true;
  }
  return false;
}

/** Characters that lie down in vertical writing: long-vowel marks, dashes, ellipses, brackets. */
const VERTICAL_ROTATE = new Set([
  'ー', '〜', '～', '…', '‥', '—', '–', '―', '-', '‐', '=', '＝', '~',
  '(', ')', '（', '）', '[', ']', '［', '］', '{', '}', '「', '」', '『', '』', '〈', '〉', '《', '》', '【', '】', '<', '>',
]);

// ── Layout ────────────────────────────────────────────────────────────────

/** Nominal letter size the layout works at; 1 em = 100 layout units. */
export const SFX_NOMINAL_SIZE = 100;

/** Widest turn and shift of a letter at `jitter: 1`. */
export const SFX_JITTER_DEGREES = 8;
export const SFX_JITTER_SHIFT_EM = 0.06;
/** Amplitude of the baseline swing at `wave: 1`. */
export const SFX_WAVE_EM = 0.25;
/** Angle a line spans at `arc: ±1`: a third of a circle. */
export const SFX_ARC_RADIANS = (2 * Math.PI) / 3;
/** At most this many copies make up a block shadow. */
export const SFX_BLOCK_MAX_COPIES = 32;

/**
 * Metrics of a string at a font size: advance `width`, and the ink box
 * relative to the left alignment point on the baseline (`left` and `right`
 * as in TextMetrics.actualBoundingBoxLeft / Right; `ascent` above and
 * `descent` below the baseline, positive).
 */
export interface SfxTextMetrics {
  width: number;
  left: number;
  right: number;
  ascent: number;
  descent: number;
}

export type SfxMeasure = (text: string, fontFamily: string, fontSize: number) => SfxTextMetrics;

export interface SfxLayoutInput {
  /** The text of the language shown, as written (the engine applies `uppercase`). */
  text: string;
  style: ResolvedSfxStyle;
  /** The box the lettering is fitted to, in the host's units. */
  width: number;
  height: number;
  fit?: SfxFit;
  /** Seed of the jitter — the layer id, so every renderer draws the same shake. */
  seed?: string;
  measure: SfxMeasure;
}

/**
 * One letter (or, for a run script, one line): drawn at the origin with
 * `text-anchor: middle` on the alphabetic baseline, then scaled, turned
 * (degrees, clockwise) and moved to (x, y) in layout units.
 */
export interface SfxGlyph {
  text: string;
  x: number;
  y: number;
  rotate: number;
  scale: number;
  /** Gradient line of the fill in the letter's own coordinates (x1, y1, x2, y2), when the fill is a gradient. */
  gradient?: readonly [number, number, number, number];
}

/** One pass over all letters, shifted by (dx, dy) layout units. `fill: 'gradient'` uses each letter's gradient line. */
export interface SfxPaintOp {
  dx: number;
  dy: number;
  fill?: string;
  stroke?: string;
  /** Stroke width in layout units, centred on the letter edge. */
  strokeWidth?: number;
}

/** Passes that are composited as one layer: `opacity` and `blur` (a Gaussian sigma in layout units) apply to the whole group. */
export interface SfxPaintGroup {
  role: 'shadow' | 'lettering';
  opacity: number;
  blur: number;
  ops: SfxPaintOp[];
}

export interface SfxRect { x: number; y: number; width: number; height: number }

/** The render-neutral result of a layout: letters, paint passes back to front, and the matrix into the box. */
export interface SfxPaint {
  width: number;
  height: number;
  /** Nothing to draw: no text, no ink or an empty box. */
  empty: boolean;
  /** Layout units → box units (slant, then fit): x' = a·x + c·y + e, y' = b·x + d·y + f. */
  matrix: readonly [number, number, number, number, number, number];
  fontFamily: string;
  fontSize: number;
  lineJoin: SfxLineJoin;
  /** The two colours of a gradient fill, or null for a flat fill. */
  gradient: readonly [string, string] | null;
  glyphs: SfxGlyph[];
  groups: SfxPaintGroup[];
  /** Ink bounds of everything drawn, in layout units after the slant — what is fitted to the box. */
  ink: SfxRect;
  /** The same before the slant: the region a blur filter has to cover. */
  region: SfxRect;
  /** Letter size in box units (1 em after the fit, measured vertically). */
  emSize: number;
}

interface LaidGlyph extends SfxGlyph {
  /** Rotation in radians (the public `rotate` is degrees). */
  rad: number;
  /** Ink box in the glyph's own coordinates, or null for white space. */
  box: { x0: number; y0: number; x1: number; y1: number } | null;
}

const EMPTY_RECT: SfxRect = { x: 0, y: 0, width: 0, height: 0 };

/** Lays a sound effect out and fits it to its box. */
export function layoutSfx(input: SfxLayoutInput): SfxPaint {
  const style = input.style;
  const S = SFX_NOMINAL_SIZE;
  const width = Math.max(0, input.width || 0);
  const height = Math.max(0, input.height || 0);
  const measure = (text: string) => input.measure(text, style.fontFamily, S);
  const rnd = seededRandom(seedHash(input.seed ?? ''));
  const lines = sfxLines(input.text, style);

  const laid: LaidGlyph[] = [];
  lines.forEach((line, index) => {
    if (style.writingMode === 'vertical' && !sfxIsRunScript(line)) layVertical(laid, line, index, style, measure, rnd);
    else layHorizontal(laid, line, index, style, measure, rnd);
  });

  const k = Math.tan((style.slant * Math.PI) / 180);
  const outset = (style.strokeWidth + (sfxHasOuterStroke(style) ? style.outerStrokeWidth : 0)) * S;
  const text = new Bounds();     // letter ink only, before the slant (gradient)
  const region = new Bounds();   // with outlines, before the slant (filter region)
  const ink = new Bounds();      // with outlines, after the slant (fit)
  for (const g of laid) {
    if (!g.box) continue;
    const cos = Math.cos(g.rad), sin = Math.sin(g.rad);
    const o = outset * g.scale;
    for (const [lx, ly] of [[g.box.x0, g.box.y0], [g.box.x1, g.box.y0], [g.box.x0, g.box.y1], [g.box.x1, g.box.y1]]) {
      const px = g.x + g.scale * (lx * cos - ly * sin);
      const py = g.y + g.scale * (lx * sin + ly * cos);
      text.add(px, py, 0, 0);
      region.add(px, py, o, o);
      ink.add(px - py * k, py, o * (1 + Math.abs(k)), o);
    }
  }

  const base: SfxPaint = {
    width, height, empty: true, matrix: [1, 0, 0, 1, 0, 0], fontFamily: style.fontFamily, fontSize: S,
    lineJoin: style.lineJoin, gradient: null, glyphs: [], groups: [], ink: EMPTY_RECT, region: EMPTY_RECT, emSize: 0,
  };
  if (text.empty || width <= 0 || height <= 0) return base;

  // Shadow: the lettering moved by the offset (a block sweeps the path in between), widened by the blur.
  const shadow = sfxHasShadow(style);
  const sdx = style.shadowX * S, sdy = style.shadowY * S;
  const blur = shadow && style.shadowStyle === 'drop' ? style.shadowBlur * S : 0;
  if (shadow) {
    const r = region.rect(), i = ink.rect();
    region.add(r.x + sdx, r.y + sdy, blur, blur);
    region.add(r.x + r.width + sdx, r.y + r.height + sdy, blur, blur);
    const ix = sdx - sdy * k;
    ink.add(i.x + ix, i.y + sdy, blur * (1 + Math.abs(k)), blur);
    ink.add(i.x + i.width + ix, i.y + i.height + sdy, blur * (1 + Math.abs(k)), blur);
  }

  const inkRect = ink.rect();
  if (inkRect.width <= 0 || inkRect.height <= 0) return base;
  let sx = width / inkRect.width;
  let sy = height / inkRect.height;
  if (input.fit !== 'stretch') sx = sy = Math.min(sx, sy);
  const tx = (width - sx * inkRect.width) / 2 - sx * inkRect.x;
  const ty = (height - sy * inkRect.height) / 2 - sy * inkRect.y;

  // One gradient across the whole word, handed to each letter in its own coordinates.
  const gradient = sfxHasGradient(style) ? ([style.fill, style.fill2 as string] as const) : null;
  if (gradient) {
    const t = text.rect();
    const a = (style.fillAngle * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(t.width * dx) + Math.abs(t.height * dy)) / 2;
    const cx = t.x + t.width / 2, cy = t.y + t.height / 2;
    const ends = [[cx - dx * half, cy - dy * half], [cx + dx * half, cy + dy * half]];
    for (const g of laid) {
      const cos = Math.cos(-g.rad), sin = Math.sin(-g.rad);
      const local = ends.map(([px, py]) => {
        const ux = (px - g.x) / g.scale, uy = (py - g.y) / g.scale;
        return [ux * cos - uy * sin, ux * sin + uy * cos];
      });
      g.gradient = [round(local[0][0]), round(local[0][1]), round(local[1][0]), round(local[1][1])];
    }
  }

  const groups: SfxPaintGroup[] = [];
  if (shadow) {
    const { color, opacity } = parseHexAlpha(style.shadowColor as string);
    const paint = { fill: color, ...(outset > 0 ? { stroke: color, strokeWidth: round(2 * outset) } : {}) };
    const ops: SfxPaintOp[] = [];
    if (style.shadowStyle === 'block') {
      const copies = Math.min(SFX_BLOCK_MAX_COPIES, Math.max(2, Math.ceil(Math.hypot(sdx, sdy) / 0.75)));
      for (let i = 1; i <= copies; i++) ops.push({ dx: round((sdx * i) / copies), dy: round((sdy * i) / copies), ...paint });
    } else {
      ops.push({ dx: round(sdx), dy: round(sdy), ...paint });
    }
    groups.push({ role: 'shadow', opacity, blur: round(blur / 2), ops });
  }
  const lettering: SfxPaintOp[] = [];
  if (sfxHasOuterStroke(style)) {
    lettering.push({ dx: 0, dy: 0, stroke: style.outerStrokeColor, strokeWidth: round(2 * outset) });
  }
  if (style.strokeWidth > 0) {
    lettering.push({ dx: 0, dy: 0, stroke: style.strokeColor, strokeWidth: round(2 * style.strokeWidth * S) });
  }
  lettering.push({ dx: 0, dy: 0, fill: gradient ? 'gradient' : style.fill });
  groups.push({ role: 'lettering', opacity: 1, blur: 0, ops: lettering });

  return {
    ...base,
    empty: false,
    matrix: [round(sx, 6), 0, round(-k * sx, 6), round(sy, 6), round(tx), round(ty)],
    gradient,
    glyphs: laid.filter((g) => g.box).map((g) => ({
      text: g.text, x: round(g.x), y: round(g.y), rotate: round((g.rad * 180) / Math.PI), scale: round(g.scale, 4),
      ...(g.gradient ? { gradient: g.gradient } : {}),
    })),
    groups,
    ink: inkRect,
    region: region.rect(),
    emSize: S * sy,
  };
}

/**
 * The natural size of a sound effect — its ink bounds at the nominal letter
 * size. The editor gives a new sound effect a box of this proportion, so the
 * lettering fills it in both directions.
 */
export function sfxNaturalSize(text: string, style: ResolvedSfxStyle, measure: SfxMeasure, seed?: string): { width: number; height: number } {
  const paint = layoutSfx({ text, style, width: 1000, height: 1000, seed, measure });
  return { width: paint.ink.width, height: paint.ink.height };
}

type Rnd = () => number;
type MeasureAt = (text: string) => SfxTextMetrics;

function layHorizontal(out: LaidGlyph[], line: string, index: number, style: ResolvedSfxStyle, measure: MeasureAt, rnd: Rnd): void {
  const S = SFX_NOMINAL_SIZE;
  const run = sfxIsRunScript(line);
  const parts = run ? (line ? [line] : []) : sfxGraphemes(line);
  const n = parts.length;
  if (!n) return;

  // A letter starts where the line up to and including it ends, minus its own
  // width — so a kerning pair pulls the second letter in, as in a run of text.
  // `step` is the way from the previous letter's start to this one's.
  let prefix = '', startBefore = 0;
  const items = parts.map((part, i) => {
    prefix += part;
    const m = measure(part);
    const start = measure(prefix).width - m.width;
    const step = i === 0 ? 0 : start - startBefore;
    startBefore = start;
    return { part, step, m };
  });
  const inked = items.filter((it) => hasInk(it.m));
  const ascent = inked.length ? Math.max(...inked.map((it) => it.m.ascent)) : 0;
  const descent = inked.length ? Math.max(...inked.map((it) => it.m.descent)) : 0;
  const middle = (ascent - descent) / 2;

  const position = (i: number) => (n > 1 ? i / (n - 1) : 0.5);
  const scaleAt = (i: number) => (run || n < 2 || style.grow === 0 ? 1 : Math.pow(2, style.grow * (position(i) - 0.5)));
  const spacing = style.letterSpacing * S;
  let start = 0, scaleBefore = 1;
  const placed = items.map((it, i) => {
    const scale = scaleAt(i);
    if (i > 0) start += (it.step + spacing) * scaleBefore;
    scaleBefore = scale;
    return { ...it, scale, centre: start + (it.m.width * scale) / 2 };
  });
  const lineWidth = start + placed[n - 1].m.width * placed[n - 1].scale;
  const baseline = index * style.lineHeight * S;
  const theta = run ? 0 : style.arc * SFX_ARC_RADIANS;
  const radius = Math.abs(theta) > 1e-4 && lineWidth > 0 ? lineWidth / theta : 0;

  placed.forEach((it, i) => {
    const u = it.centre - lineWidth / 2;
    let x = u, y = baseline, rad = 0;
    if (radius) {
      rad = u / radius;
      x = radius * Math.sin(rad);
      y = baseline + radius * (1 - Math.cos(rad));
    }
    if (!run && style.wave > 0 && n > 1) y -= style.wave * SFX_WAVE_EM * S * Math.sin(2 * Math.PI * position(i));
    if (it.scale !== 1) {
      // A growing letter stays centred on the middle of the line instead of standing on the baseline.
      const off = middle * (it.scale - 1);
      x -= Math.sin(rad) * off;
      y += Math.cos(rad) * off;
    }
    const jr = rnd() * 2 - 1, jx = rnd() * 2 - 1, jy = rnd() * 2 - 1;
    if (!run && style.jitter > 0) {
      rad += (jr * SFX_JITTER_DEGREES * style.jitter * Math.PI) / 180;
      x += jx * SFX_JITTER_SHIFT_EM * S * style.jitter;
      y += jy * SFX_JITTER_SHIFT_EM * S * style.jitter;
    }
    const half = it.m.width / 2;
    out.push({
      text: it.part, x, y, rad, rotate: 0, scale: it.scale,
      box: hasInk(it.m) ? { x0: -half - it.m.left, x1: -half + it.m.right, y0: -it.m.ascent, y1: it.m.descent } : null,
    });
  });
}

function layVertical(out: LaidGlyph[], line: string, index: number, style: ResolvedSfxStyle, measure: MeasureAt, rnd: Rnd): void {
  const S = SFX_NOMINAL_SIZE;
  const parts = sfxGraphemes(line);
  const n = parts.length;
  if (!n) return;
  // Columns run right to left; each letter sits centred in a cell one em tall.
  const column = -index * style.lineHeight * S;
  const position = (i: number) => (n > 1 ? i / (n - 1) : 0.5);
  let pen = 0;
  parts.forEach((part, i) => {
    const scale = n < 2 || style.grow === 0 ? 1 : Math.pow(2, style.grow * (position(i) - 0.5));
    const m = measure(part);
    const cell = S * scale;
    let px = column, py = pen + cell / 2;
    pen += cell + style.letterSpacing * S * scale;
    if (style.wave > 0 && n > 1) px += style.wave * SFX_WAVE_EM * S * Math.sin(2 * Math.PI * position(i));
    let rad = VERTICAL_ROTATE.has(part) ? Math.PI / 2 : 0;
    const jr = rnd() * 2 - 1, jx = rnd() * 2 - 1, jy = rnd() * 2 - 1;
    if (style.jitter > 0) {
      rad += (jr * SFX_JITTER_DEGREES * style.jitter * Math.PI) / 180;
      px += jx * SFX_JITTER_SHIFT_EM * S * style.jitter;
      py += jy * SFX_JITTER_SHIFT_EM * S * style.jitter;
    }
    if (!hasInk(m)) {
      out.push({ text: part, x: px, y: py, rad, rotate: 0, scale, box: null });
      return;
    }
    const half = m.width / 2;
    const box = { x0: -half - m.left, x1: -half + m.right, y0: -m.ascent, y1: m.descent };
    // Put the centre of the ink on the centre of the cell.
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    out.push({
      text: part, rad, rotate: 0, scale, box,
      x: px - scale * (cx * cos - cy * sin),
      y: py - scale * (cx * sin + cy * cos),
    });
  });
}

function hasInk(m: SfxTextMetrics): boolean {
  return m.left + m.right > 0 && m.ascent + m.descent > 0;
}

class Bounds {
  private x0 = Infinity; private y0 = Infinity; private x1 = -Infinity; private y1 = -Infinity;
  get empty(): boolean { return this.x0 > this.x1; }
  add(x: number, y: number, padX: number, padY: number): void {
    this.x0 = Math.min(this.x0, x - padX); this.x1 = Math.max(this.x1, x + padX);
    this.y0 = Math.min(this.y0, y - padY); this.y1 = Math.max(this.y1, y + padY);
  }
  rect(): SfxRect {
    return this.empty ? EMPTY_RECT : { x: this.x0, y: this.y0, width: this.x1 - this.x0, height: this.y1 - this.y0 };
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round(v: number, digits = 3): number {
  const f = Math.pow(10, digits);
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa` → an opaque colour and an opacity. */
export function parseHexAlpha(value: string): { color: string; opacity: number } {
  const hex = value.replace('#', '');
  if (hex.length === 8) return { color: `#${hex.slice(0, 6)}`, opacity: round(parseInt(hex.slice(6), 16) / 255, 4) };
  return { color: `#${hex}`, opacity: 1 };
}

// ── SVG painter ───────────────────────────────────────────────────────────

/** Miter limit of both painters: sharp corners, no needles. */
export const SFX_MITER_LIMIT = 4;

/**
 * The paint list as SVG markup for the inside of an `<svg>` whose user units
 * are the box units (`viewBox="0 0 width height"`, `overflow: visible`).
 * `idPrefix` must be unique in the document (gradients, the letter group and
 * the blur filter get ids).
 */
export function sfxPaintToSvg(paint: SfxPaint, idPrefix: string): string {
  if (paint.empty) return '';
  const id = idPrefix.replace(/[^A-Za-z0-9_-]/g, '_') || 'sfx';
  const place = (g: SfxGlyph) =>
    `translate(${g.x} ${g.y})` + (g.rotate ? ` rotate(${g.rotate})` : '') + (g.scale !== 1 ? ` scale(${g.scale})` : '');
  const letters = paint.glyphs.map((g) => `<text transform="${place(g)}">${escapeXml(g.text)}</text>`).join('');
  const defs: string[] = [`<g id="${id}-g">${letters}</g>`];
  const colours = paint.gradient;
  if (colours) {
    paint.glyphs.forEach((g, i) => {
      const [x1, y1, x2, y2] = g.gradient ?? [0, 0, 0, 1];
      defs.push(
        `<linearGradient id="${id}-f${i}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
        `<stop offset="0" stop-color="${colours[0]}"/><stop offset="1" stop-color="${colours[1]}"/></linearGradient>`,
      );
    });
  }
  const body = paint.groups.map((group, gi) => {
    let attrs = '';
    if (group.opacity < 1) attrs += ` opacity="${group.opacity}"`;
    if (group.blur > 0) {
      const pad = group.blur * 3;
      const r = paint.region;
      defs.push(
        `<filter id="${id}-b${gi}" filterUnits="userSpaceOnUse" x="${round(r.x - pad)}" y="${round(r.y - pad)}" ` +
        `width="${round(r.width + 2 * pad)}" height="${round(r.height + 2 * pad)}"><feGaussianBlur stdDeviation="${group.blur}"/></filter>`,
      );
      attrs += ` filter="url(#${id}-b${gi})"`;
    }
    const ops = group.ops.map((op) => {
      const shift = op.dx || op.dy ? ` transform="translate(${op.dx} ${op.dy})"` : '';
      const stroke = op.stroke && op.strokeWidth ? ` stroke="${op.stroke}" stroke-width="${op.strokeWidth}"` : '';
      if (op.fill === 'gradient') {
        const filled = paint.glyphs.map((g, i) => `<text transform="${place(g)}" fill="url(#${id}-f${i})">${escapeXml(g.text)}</text>`).join('');
        return `<g${shift}${stroke}>${filled}</g>`;
      }
      return `<use href="#${id}-g"${shift} fill="${op.fill ?? 'none'}"${stroke}/>`;
    }).join('');
    return `<g class="pw-sfx-${group.role}"${attrs}>${ops}</g>`;
  }).join('');
  return (
    `<g transform="matrix(${paint.matrix.join(' ')})" font-family="${escapeXml(paint.fontFamily)}" font-size="${paint.fontSize}" ` +
    `font-weight="normal" font-style="normal" text-anchor="middle" stroke-linejoin="${paint.lineJoin}" ` +
    `stroke-miterlimit="${SFX_MITER_LIMIT}" style="white-space:pre">` +
    `<defs>${defs.join('')}</defs>${body}</g>`
  );
}

/** A complete `<svg>` element of the box size with the lettering inside. Nothing is clipped to the box. */
export function sfxPaintToSvgElement(paint: SfxPaint, idPrefix: string, label?: string): string {
  const a11y = label ? ` role="img" aria-label="${escapeXml(label)}"` : ' aria-hidden="true"';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="pw-sfx" viewBox="0 0 ${round(paint.width)} ${round(paint.height)}" ` +
    `width="100%" height="100%" preserveAspectRatio="none" overflow="visible"${a11y}>${sfxPaintToSvg(paint, idPrefix)}</svg>`
  );
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Measuring in a browser ────────────────────────────────────────────────

let measureContext: CanvasRenderingContext2D | null | undefined;
const measureCache = new Map<string, SfxTextMetrics>();
const MEASURE_CACHE_LIMIT = 4000;

/**
 * The measure for browsers: a canvas 2D context, cached per font and text.
 * Call `clearSfxMeasureCache()` when a web font arrives — the numbers of the
 * fallback face are in the cache until then.
 */
export const canvasSfxMeasure: SfxMeasure = (text, fontFamily, fontSize) => {
  const key = `${fontSize}|${fontFamily}|${text}`;
  const cached = measureCache.get(key);
  if (cached) return cached;
  if (measureContext === undefined) {
    measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  }
  const ctx = measureContext;
  if (!ctx) return { width: 0, left: 0, right: 0, ascent: 0, descent: 0 };
  ctx.font = `normal normal ${fontSize}px ${fontFamily}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(text);
  const metrics: SfxTextMetrics = {
    width: m.width,
    left: m.actualBoundingBoxLeft,
    right: m.actualBoundingBoxRight,
    ascent: m.actualBoundingBoxAscent,
    descent: m.actualBoundingBoxDescent,
  };
  if (measureCache.size >= MEASURE_CACHE_LIMIT) measureCache.clear();
  measureCache.set(key, metrics);
  return metrics;
};

export function clearSfxMeasureCache(): void {
  measureCache.clear();
}
