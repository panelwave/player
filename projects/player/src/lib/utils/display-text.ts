// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/display-text.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Text block engine (format 1.22 `DisplayTextLayer` / `DisplayStyle`) —
 * panels made of type: chapter headings, quotes, intertitles, dedications.
 *
 * A text block's words come by ROLE (kicker, title, subtitle, body,
 * attribution, number) and are FITTED to the box: there is no font size, the
 * box is the size. The engine finds the largest UNIT — the font size of a
 * role with `size: 1` — for which the stack of roles fits inside the margin,
 * breaks every role's lines for that unit (balanced headings, running text
 * without a lone last word, poster lines scaled to the full width) and
 * returns a render-neutral PAINT LIST: the ground, the ornaments and the
 * placed words. `displayPaintToSvg` turns the list into SVG (player, print);
 * the editor paints the same list on its canvas (`display-text-canvas.ts`),
 * so what an author sets is what a reader gets.
 *
 * Words are measured once, at DISPLAY_NOMINAL_SIZE (100 px), in their own
 * face; widths at any size follow by multiplication, so a fit trial is
 * arithmetic and every host breaks the lines at the same places. Lines are
 * drawn word by word, never letter by letter: joined scripts, ligatures and
 * kerning inside a word survive.
 *
 * Pure functions. The host picks the language (fallback chain), resolves the
 * placeholders (`displayBlocks`) and supplies the measure
 * (`canvasDisplayMeasure` in browsers) and the fonts (`displayFontSpecs`).
 *
 * MASTER COPY (synced to the player with `npm run sync:balloon` in
 * panelwave-cms).
 */

import { BalloonFace, balloonFontSpec, emphasisFace, parseBalloonText, stripBalloonMarkup } from './balloon-markup';

// ── Model ─────────────────────────────────────────────────────────────────

export type DisplayRole = 'kicker' | 'title' | 'subtitle' | 'body' | 'attribution' | 'number';
export type DisplayPurpose = 'chapter' | 'part' | 'quote' | 'intertitle' | 'dedication' | 'end' | 'credits' | 'note';
export type DisplayAlign = 'start' | 'center' | 'end';
export type DisplayVAlign = 'top' | 'middle' | 'bottom';
export type DisplayCase = 'none' | 'upper' | 'lower';
export type DisplayWrap = 'balance' | 'pretty' | 'fit';
export type DisplayQuoteMarks = 'none' | 'inline' | 'hang' | 'big';
export type DisplayNumberPlace = 'flow' | 'behind';
export type DisplayEnter = 'none' | 'fade' | 'rise' | 'lines';
export type DisplayRule = 'none' | DisplayRole;
/** A role's colour: one of the design's three colours by name, or a `#rrggbb` colour. */
export type DisplayColor = 'ink' | 'accent' | 'ground' | string;
/** The face a piece of text is set in (CSS family list, weight, style). */
export type DisplayFace = BalloonFace;

/** The roles in the default stacking order (the number last). */
export const DISPLAY_ROLES: readonly DisplayRole[] = ['kicker', 'title', 'subtitle', 'body', 'attribution', 'number'];
/** What a text panel is; the eight built-in design names of a sheet are the same words. */
export const DISPLAY_PURPOSES: readonly DisplayPurpose[] = ['chapter', 'part', 'quote', 'intertitle', 'dedication', 'end', 'credits', 'note'];
export const DISPLAY_ENTERS: readonly DisplayEnter[] = ['none', 'fade', 'rise', 'lines'];
const ALIGNS: readonly DisplayAlign[] = ['start', 'center', 'end'];
const VALIGNS: readonly DisplayVAlign[] = ['top', 'middle', 'bottom'];
const CASES: readonly DisplayCase[] = ['none', 'upper', 'lower'];
const WRAPS: readonly DisplayWrap[] = ['balance', 'pretty', 'fit'];
const QUOTE_MODES: readonly DisplayQuoteMarks[] = ['none', 'inline', 'hang', 'big'];
const NUMBER_PLACES: readonly DisplayNumberPlace[] = ['flow', 'behind'];
const RULES: readonly DisplayRule[] = ['none', ...DISPLAY_ROLES];

/** Characters per role: what reads comfortably, and the hard limit (longer text belongs in a scroll text layer). */
export const DISPLAY_TEXT_LIMITS: Readonly<Record<DisplayRole, { readonly comfortable: number; readonly max: number }>> = Object.freeze({
  kicker: { comfortable: 40, max: 200 },
  title: { comfortable: 80, max: 200 },
  subtitle: { comfortable: 120, max: 200 },
  body: { comfortable: 600, max: 1200 },
  attribution: { comfortable: 120, max: 200 },
  number: { comfortable: 6, max: 8 },
});

/** How one role is set. Every field is optional: absent = inherit. Lengths in em of the role's own size. */
export interface DisplayRoleStyle {
  /** `heading`, `text` (the design's two faces) or a CSS family list. */
  font?: string;
  /** × the unit. */
  size?: number;
  case?: DisplayCase;
  letterSpacing?: number;
  lineHeight?: number;
  color?: DisplayColor;
  opacity?: number;
  wrap?: DisplayWrap;
  /** Longest line as a share of the box's inner width. */
  measure?: number;
  maxLines?: number;
  align?: DisplayAlign;
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowX?: number;
  shadowY?: number;
  shadowBlur?: number;
}

/** How a text block is set (schema `DisplayStyle`). Every field is optional: absent = inherit. */
export interface DisplayStyle {
  headingFont?: string;
  textFont?: string;
  ink?: string;
  ground?: string;
  accent?: string;
  ground2?: string;
  groundAngle?: number;
  groundAssetId?: string;
  groundFocusX?: number;
  groundFocusY?: number;
  groundDim?: number;
  groundOpacity?: number;
  align?: DisplayAlign;
  valign?: DisplayVAlign;
  /** Margin as a share of the box's short side. */
  padding?: number;
  /** Space between two roles, in em of the unit. */
  gap?: number;
  order?: DisplayRole[];
  /** The largest unit as a share of the box's short side. */
  maxUnit?: number;
  rule?: DisplayRule;
  ruleWidth?: number;
  ruleWeight?: number;
  frameWeight?: number;
  frameInset?: number;
  quoteMarks?: DisplayQuoteMarks;
  numberPlace?: DisplayNumberPlace;
  numberOpacity?: number;
  enter?: DisplayEnter;
  enterMs?: number;
  roles?: Partial<Record<DisplayRole, DisplayRoleStyle>>;
}

/** A diff over a resolved style: the same fields, only the ones that differ; `roles` per role and field. */
export type DisplayStyleOverride = DisplayStyle;

/** A role style with every inherited field filled in. The optional ones switch a feature on or override the design. */
export interface ResolvedDisplayRoleStyle {
  font: string;
  size: number;
  case: DisplayCase;
  letterSpacing: number;
  lineHeight: number;
  color: DisplayColor;
  opacity: number;
  wrap: DisplayWrap;
  measure: number;
  maxLines: number;
  align?: DisplayAlign;
  strokeColor?: string;
  strokeWidth: number;
  shadowColor?: string;
  shadowX: number;
  shadowY: number;
  shadowBlur: number;
}

/** A style with every inherited field filled in; `order` lists all six roles. */
export interface ResolvedDisplayStyle {
  headingFont: string;
  textFont: string;
  ink: string;
  ground: string;
  accent: string;
  ground2?: string;
  groundAngle: number;
  groundAssetId?: string;
  groundFocusX: number;
  groundFocusY: number;
  groundDim: number;
  groundOpacity: number;
  align: DisplayAlign;
  valign: DisplayVAlign;
  padding: number;
  gap: number;
  order: DisplayRole[];
  maxUnit: number;
  rule: DisplayRule;
  ruleWidth: number;
  ruleWeight: number;
  frameWeight: number;
  frameInset: number;
  quoteMarks: DisplayQuoteMarks;
  numberPlace: DisplayNumberPlace;
  numberOpacity: number;
  enter: DisplayEnter;
  enterMs: number;
  roles: Record<DisplayRole, ResolvedDisplayRoleStyle>;
}

function roleDefaults(
  font: string, size: number, textCase: DisplayCase, letterSpacing: number, lineHeight: number,
  color: DisplayColor, wrap: DisplayWrap, measure: number, maxLines: number, opacity = 1,
): ResolvedDisplayRoleStyle {
  return Object.freeze({
    font, size, case: textCase, letterSpacing, lineHeight, color, opacity, wrap, measure, maxLines,
    strokeWidth: 0, shadowX: 0, shadowY: 0, shadowBlur: 0,
  });
}

/** The format defaults (schema `DisplayStyle`, role table in `roles`). */
export const DEFAULT_DISPLAY_STYLE: Readonly<ResolvedDisplayStyle> = Object.freeze({
  headingFont: "'Anton', 'Arial Narrow', sans-serif",
  textFont: "'Crimson Text', Georgia, serif",
  ink: '#111111',
  ground: '#FFFFFF',
  accent: '#C8102E',
  groundAngle: 90,
  groundFocusX: 0.5,
  groundFocusY: 0.5,
  groundDim: 0.5,
  groundOpacity: 1,
  align: 'center',
  valign: 'middle',
  padding: 0.08,
  gap: 0.6,
  order: Object.freeze([...DISPLAY_ROLES]) as DisplayRole[],
  maxUnit: 0.22,
  rule: 'none',
  ruleWidth: 0.12,
  ruleWeight: 0.03,
  frameWeight: 0,
  frameInset: 0.04,
  quoteMarks: 'none',
  numberPlace: 'flow',
  numberOpacity: 0.12,
  enter: 'none',
  enterMs: 400,
  roles: Object.freeze({
    kicker: roleDefaults('text', 0.28, 'upper', 0.18, 1.2, 'accent', 'balance', 1, 2),
    title: roleDefaults('heading', 1, 'none', 0, 0.95, 'ink', 'balance', 1, 4),
    subtitle: roleDefaults('text', 0.34, 'none', 0, 1.25, 'ink', 'balance', 0.9, 3),
    body: roleDefaults('text', 0.42, 'none', 0, 1.35, 'ink', 'pretty', 0.86, 16),
    attribution: roleDefaults('text', 0.26, 'none', 0.04, 1.2, 'ink', 'balance', 0.86, 2, 0.8),
    number: roleDefaults('heading', 2.4, 'none', 0, 0.8, 'accent', 'balance', 1, 1),
  }) as Record<DisplayRole, ResolvedDisplayRoleStyle>,
});

type StyleNumberField =
  | 'groundAngle' | 'groundFocusX' | 'groundFocusY' | 'groundDim' | 'groundOpacity' | 'padding' | 'gap' | 'maxUnit'
  | 'ruleWidth' | 'ruleWeight' | 'frameWeight' | 'frameInset' | 'numberOpacity' | 'enterMs';

/** Ranges of the numeric design fields (schema `DisplayStyle`). */
export const DISPLAY_STYLE_RANGES: Readonly<Record<StyleNumberField, readonly [number, number]>> = Object.freeze({
  groundAngle: [0, 360],
  groundFocusX: [0, 1],
  groundFocusY: [0, 1],
  groundDim: [0, 1],
  groundOpacity: [0, 1],
  padding: [0, 0.3],
  gap: [0, 3],
  maxUnit: [0.02, 0.6],
  ruleWidth: [0, 1],
  ruleWeight: [0, 0.2],
  frameWeight: [0, 0.1],
  frameInset: [0, 0.2],
  numberOpacity: [0, 1],
  enterMs: [0, 2000],
});

type RoleNumberField =
  | 'size' | 'letterSpacing' | 'lineHeight' | 'opacity' | 'measure' | 'maxLines' | 'strokeWidth' | 'shadowX' | 'shadowY' | 'shadowBlur';

/** Ranges of the numeric role fields (schema `DisplayRoleStyle`). */
export const DISPLAY_ROLE_RANGES: Readonly<Record<RoleNumberField, readonly [number, number]>> = Object.freeze({
  size: [0.05, 4],
  letterSpacing: [-0.1, 1],
  lineHeight: [0.7, 2],
  opacity: [0, 1],
  measure: [0.2, 1],
  maxLines: [1, 40],
  strokeWidth: [0, 0.3],
  shadowX: [-0.5, 0.5],
  shadowY: [-0.5, 0.5],
  shadowBlur: [0, 0.5],
});

const STYLE_NUMBER_FIELDS = Object.keys(DISPLAY_STYLE_RANGES) as StyleNumberField[];
const ROLE_NUMBER_FIELDS = Object.keys(DISPLAY_ROLE_RANGES) as RoleNumberField[];
const INTEGER_FIELDS = new Set<string>(['enterMs', 'maxLines']);
const STYLE_COLOR_FIELDS = ['ink', 'ground', 'accent', 'ground2'] as const;
const HEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
const HEX_ALPHA = /^#([A-Fa-f0-9]{8}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
const IDENTIFIER = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/;
const NAMED_COLORS = ['ink', 'accent', 'ground'];

/** A font-family value that cannot leave its CSS declaration or its attribute: no `; { } < > \`, no control characters. */
function isSafeFontFamily(value: string): boolean {
  if (!value || value.length > 200) return false;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) < 32 || ';{}<>\\'.includes(value[i])) return false;
  }
  return true;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function clampField(key: string, v: number, range: readonly [number, number]): number {
  const c = clamp(v, range[0], range[1]);
  return INTEGER_FIELDS.has(key) ? Math.round(c) : c;
}

/** The valid fields of a role style, numbers clamped; anything else is dropped. */
export function sanitizeDisplayRoleStyle(style: DisplayRoleStyle | null | undefined): DisplayRoleStyle {
  const out: DisplayRoleStyle = {};
  if (!style || typeof style !== 'object') return out;
  const s = style as Record<string, unknown>;
  for (const key of ROLE_NUMBER_FIELDS) {
    const v = s[key];
    if (typeof v === 'number' && isFinite(v)) out[key] = clampField(key, v, DISPLAY_ROLE_RANGES[key]);
  }
  if (typeof s['font'] === 'string') {
    const font = s['font'].trim();
    if (font === 'heading' || font === 'text' || isSafeFontFamily(font)) out.font = font;
  }
  const textCase = oneOf(s['case'], CASES);
  if (textCase) out.case = textCase;
  const wrap = oneOf(s['wrap'], WRAPS);
  if (wrap) out.wrap = wrap;
  const align = oneOf(s['align'], ALIGNS);
  if (align) out.align = align;
  const color = s['color'];
  if (typeof color === 'string' && (NAMED_COLORS.includes(color) || HEX.test(color))) out.color = color;
  if (typeof s['strokeColor'] === 'string' && HEX.test(s['strokeColor'])) out.strokeColor = s['strokeColor'];
  if (typeof s['shadowColor'] === 'string' && HEX_ALPHA.test(s['shadowColor'])) out.shadowColor = s['shadowColor'];
  return out;
}

/**
 * The valid fields of a style, numbers clamped to their ranges; everything
 * else (unknown keys, `x-` fields, wrong types, bad colours) is dropped. This
 * is what a style may contain when it is stored or merged.
 */
export function sanitizeDisplayStyle(style: DisplayStyle | null | undefined): DisplayStyle {
  const out: DisplayStyle = {};
  if (!style || typeof style !== 'object') return out;
  const s = style as Record<string, unknown>;
  for (const key of STYLE_NUMBER_FIELDS) {
    const v = s[key];
    if (typeof v === 'number' && isFinite(v)) out[key] = clampField(key, v, DISPLAY_STYLE_RANGES[key]);
  }
  for (const key of STYLE_COLOR_FIELDS) {
    const v = s[key];
    if (typeof v === 'string' && HEX.test(v)) out[key] = v;
  }
  for (const key of ['headingFont', 'textFont'] as const) {
    const v = s[key];
    if (typeof v === 'string' && isSafeFontFamily(v.trim())) out[key] = v.trim();
  }
  if (typeof s['groundAssetId'] === 'string' && IDENTIFIER.test(s['groundAssetId'])) out.groundAssetId = s['groundAssetId'];
  const align = oneOf(s['align'], ALIGNS);
  if (align) out.align = align;
  const valign = oneOf(s['valign'], VALIGNS);
  if (valign) out.valign = valign;
  const rule = oneOf(s['rule'], RULES);
  if (rule) out.rule = rule;
  const quoteMarks = oneOf(s['quoteMarks'], QUOTE_MODES);
  if (quoteMarks) out.quoteMarks = quoteMarks;
  const numberPlace = oneOf(s['numberPlace'], NUMBER_PLACES);
  if (numberPlace) out.numberPlace = numberPlace;
  const enter = oneOf(s['enter'], DISPLAY_ENTERS);
  if (enter) out.enter = enter;
  if (Array.isArray(s['order'])) {
    const order: DisplayRole[] = [];
    for (const role of s['order']) {
      const r = oneOf(role, DISPLAY_ROLES);
      if (r && !order.includes(r)) order.push(r);
    }
    if (order.length) out.order = order;
  }
  const roles = s['roles'];
  if (roles && typeof roles === 'object' && !Array.isArray(roles)) {
    const map: Partial<Record<DisplayRole, DisplayRoleStyle>> = {};
    for (const role of DISPLAY_ROLES) {
      const clean = sanitizeDisplayRoleStyle((roles as Record<string, unknown>)[role] as DisplayRoleStyle);
      if (Object.keys(clean).length) map[role] = clean;
    }
    if (Object.keys(map).length) out.roles = map;
  }
  return out;
}

/** All six roles: the given ones first, the missing ones after them in the default order. */
export function displayFullOrder(order: readonly DisplayRole[] | null | undefined): DisplayRole[] {
  const given = (order ?? []).filter((r, i, all) => DISPLAY_ROLES.includes(r) && all.indexOf(r) === i);
  return [...given, ...DISPLAY_ROLES.filter((r) => !given.includes(r))];
}

function cloneResolved(style: Readonly<ResolvedDisplayStyle>): ResolvedDisplayStyle {
  const roles = {} as Record<DisplayRole, ResolvedDisplayRoleStyle>;
  for (const role of DISPLAY_ROLES) roles[role] = { ...style.roles[role] };
  return { ...style, order: [...style.order], roles };
}

/**
 * The style cascade: format default → the work's base (`display_style`) → a
 * named design (`displayStyles[styleRef]`) → the layer's own `style`. Later
 * levels win, field by field; `roles` merge per role and field.
 */
export function resolveDisplayStyle(...levels: readonly (DisplayStyle | null | undefined)[]): ResolvedDisplayStyle {
  const out = cloneResolved(DEFAULT_DISPLAY_STYLE);
  for (const level of levels) {
    const { roles, order, ...rest } = sanitizeDisplayStyle(level);
    Object.assign(out, rest);
    if (order) out.order = displayFullOrder(order);
    if (roles) for (const role of DISPLAY_ROLES) if (roles[role]) Object.assign(out.roles[role], roles[role]);
  }
  return out;
}

/**
 * The style one text block is set in (the levels of `resolveDisplayStyle`).
 *
 * A block that fills its panel takes the design as it is. A block with a box
 * of its own — on artwork, or a second block on a text panel — differs in two
 * fields, because a design is made for a whole panel:
 * - the ground is transparent unless a level names `groundOpacity`;
 * - the box the author draws is the size limit: the design's `maxUnit` (a
 *   share of a panel's short side) is not used, only the block's own.
 */
export function resolveDisplayBlockStyle(
  hasBox: boolean,
  base: DisplayStyle | null | undefined,
  design: DisplayStyle | null | undefined,
  own: DisplayStyle | null | undefined,
): ResolvedDisplayStyle {
  if (!hasBox) return resolveDisplayStyle(base, design, own);
  const style = resolveDisplayStyle({ groundOpacity: 0 }, base, design, own);
  style.maxUnit = sanitizeDisplayStyle(own).maxUnit ?? 1;
  return style;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  if (typeof a === 'string' && typeof b === 'string' && a.startsWith('#')) return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

/** The fields of `edited` that differ from `base` — what a design or a layer stores. */
export function diffDisplayStyle(base: ResolvedDisplayStyle, edited: DisplayStyle): DisplayStyleOverride {
  const { roles, order, ...rest } = sanitizeDisplayStyle(edited);
  const ref = base as unknown as Record<string, unknown>;
  const given = edited as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  // Compared as given too: a resolved value may lie outside the stored range (a box's `maxUnit` of 1).
  for (const [key, value] of Object.entries(rest)) if (!sameValue(value, ref[key]) && !sameValue(given[key], ref[key])) out[key] = value;
  if (order) {
    const full = displayFullOrder(order);
    if (full.some((role, i) => role !== base.order[i])) out['order'] = full;
  }
  if (roles) {
    const roleDiff: Partial<Record<DisplayRole, DisplayRoleStyle>> = {};
    for (const role of DISPLAY_ROLES) {
      const edit = roles[role];
      if (!edit) continue;
      const baseRole = base.roles[role] as unknown as Record<string, unknown>;
      const diff: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(edit)) if (!sameValue(value, baseRole[key])) diff[key] = value;
      if (Object.keys(diff).length) roleDiff[role] = diff as DisplayRoleStyle;
    }
    if (Object.keys(roleDiff).length) out['roles'] = roleDiff;
  }
  return out as DisplayStyleOverride;
}

/** The CSS family list a role is set in. */
export function displayRoleFamily(style: ResolvedDisplayStyle, role: DisplayRole): string {
  const font = style.roles[role].font;
  return font === 'heading' ? style.headingFont : font === 'text' ? style.textFont : font;
}

/** A role colour as a `#rrggbb` value: the design's colours by name. */
export function displayColorOf(style: ResolvedDisplayStyle, color: DisplayColor): string {
  return color === 'ink' ? style.ink : color === 'accent' ? style.accent : color === 'ground' ? style.ground : color;
}

/** The roles of the stack, top to bottom: the number is left out when it stands behind. */
export function displayStackOrder(style: Pick<ResolvedDisplayStyle, 'order' | 'numberPlace'>): DisplayRole[] {
  const order = displayFullOrder(style.order);
  return style.numberPlace === 'behind' ? order.filter((r) => r !== 'number') : order;
}

// ── Placeholders ──────────────────────────────────────────────────────────

export const DISPLAY_PLACEHOLDERS = ['chapter.number', 'chapter.number:roman', 'chapter.number:00', 'chapter.title', 'work.title'] as const;
export type DisplayPlaceholder = (typeof DISPLAY_PLACEHOLDERS)[number];

/**
 * What placeholders become. A value that is `undefined` is unknown in the
 * host's context: its placeholder stays as typed. `chapterNumber: null` is a
 * chapter that is not numbered: its number placeholders become nothing, and
 * `displayBlocks` leaves out every role that names one.
 */
export interface DisplayPlaceholderValues {
  /** The chapter's position among the work's numbered chapters, from 1; `null` = not numbered. */
  chapterNumber?: number | null;
  chapterTitle?: string | null;
  workTitle?: string | null;
}

/** 1–3999 in Roman numerals; other numbers as digits. */
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const table: readonly (readonly [number, string])[] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let rest = n;
  let out = '';
  for (const [value, letters] of table) {
    while (rest >= value) {
      out += letters;
      rest -= value;
    }
  }
  return out;
}

/** Walk `{name}` placeholders: `\{` is a literal brace; `replace` returns null to keep a placeholder as typed. */
function scanPlaceholders(text: string, replace: (name: string) => string | null): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '{') {
      out += '{';
      i += 2;
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end > i) {
        const name = text.slice(i + 1, end);
        if (!name.includes('{') && !name.includes('\n')) {
          out += replace(name) ?? text.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/** Inserted text is literal: its asterisks and backslashes must not become marks. */
function escapeMarks(value: string): string {
  return value.replace(/[\\*]/g, '\\$&');
}

/**
 * Resolve the placeholders of one text in the language shown. With `spoken`,
 * the chapter number is a plain number whatever its written format (the
 * narrator says *3*, not *III* or *03*). An unknown placeholder is kept as
 * typed; `\{` becomes a literal brace.
 */
export function resolveDisplayPlaceholders(
  text: string | null | undefined,
  values: DisplayPlaceholderValues,
  options: { spoken?: boolean } = {},
): string {
  const source = text ?? '';
  if (!source.includes('{')) return source;
  const n = values.chapterNumber;
  const numbered = typeof n === 'number' && Number.isInteger(n) && n >= 1;
  const number = (format: (k: number) => string): string | null =>
    n === undefined ? null : numbered ? (options.spoken ? String(n) : format(n as number)) : '';
  return scanPlaceholders(source, (name) => {
    switch (name) {
      case 'chapter.number': return number(String);
      case 'chapter.number:roman': return number(toRoman);
      case 'chapter.number:00': return number((k) => (k < 10 ? `0${k}` : String(k)));
      case 'chapter.title': return values.chapterTitle === undefined ? null : escapeMarks(values.chapterTitle ?? '');
      case 'work.title': return values.workTitle === undefined ? null : escapeMarks(values.workTitle ?? '');
      default: return null;
    }
  });
}

/** The placeholders of a text by name, known and unknown (escaped braces are not placeholders). */
export function displayPlaceholdersIn(text: string | null | undefined): { known: DisplayPlaceholder[]; unknown: string[] } {
  const known: DisplayPlaceholder[] = [];
  const unknown: string[] = [];
  scanPlaceholders(text ?? '', (name) => {
    if ((DISPLAY_PLACEHOLDERS as readonly string[]).includes(name)) {
      if (!known.includes(name as DisplayPlaceholder)) known.push(name as DisplayPlaceholder);
    } else if (!unknown.includes(name)) {
      unknown.push(name);
    }
    return null;
  });
  return { known, unknown };
}

/**
 * Whether a text is nothing but placeholders, digits, white space and
 * punctuation (`{chapter.title}`, `{chapter.number}`, `3`): not a string to
 * translate (T17).
 */
export function isDisplayPlaceholderOnly(text: string | null | undefined): boolean {
  const rest = scanPlaceholders(text ?? '', (name) => ((DISPLAY_PLACEHOLDERS as readonly string[]).includes(name) ? '' : null));
  return !/[^\s\p{N}\p{P}\p{S}]/u.test(rest);
}

// ── Blocks and plain text ─────────────────────────────────────────────────

/** One role's text in the language shown, placeholders resolved, marks still in. */
export interface DisplayBlock {
  role: DisplayRole;
  text: string;
}

/** A text block's texts in the language shown, by role (the host has applied the fallback chain). */
export type DisplayTexts = Partial<Record<DisplayRole, string | null | undefined>>;

/** The text as shown: marks removed, soft hyphens removed, white space collapsed. */
function plainOf(text: string): string {
  return stripBalloonMarkup(text).replace(/­/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * A role that names the chapter's number has nothing to say in a chapter that
 * is not numbered: *Chapter {chapter.number}* of a prologue would read
 * *Chapter*. Such a role is left out whole.
 */
function dropsWithoutNumber(raw: string, values: DisplayPlaceholderValues): boolean {
  return values.chapterNumber === null && displayPlaceholdersIn(raw).known.some((name) => name.startsWith('chapter.number'));
}

/**
 * The blocks to set: the roles in stacking order with placeholders resolved;
 * a role without text in the language shown is left out, and so is a role
 * that names the number of a chapter that is not numbered.
 */
export function displayBlocks(
  texts: DisplayTexts,
  style: Pick<ResolvedDisplayStyle, 'order'>,
  values: DisplayPlaceholderValues = {},
): DisplayBlock[] {
  const out: DisplayBlock[] = [];
  for (const role of displayFullOrder(style.order)) {
    const raw = texts[role];
    if (typeof raw !== 'string' || dropsWithoutNumber(raw, values)) continue;
    const text = resolveDisplayPlaceholders(raw.replace(/\r\n?/g, '\n'), values);
    if (plainOf(text)) out.push({ role, text });
  }
  return out;
}

/** The words of the blocks as plain text, one role per line (labels, the outline, `accessibility.alt`). */
export function displayPlainText(blocks: readonly DisplayBlock[], separator = '\n'): string {
  return blocks.map((b) => plainOf(b.text)).filter(Boolean).join(separator);
}

const SENTENCE_END = /[.!?…:;。！？．][\s"'”’»›」』)）\]]*$/u;
const CJK_TEXT = /[⺀-鿿豈-﫿＀-￯]|[\ud840-\ud87f][\udc00-\udfff]/;

/**
 * What the narrator reads (P14): every role that is shown, in stacking order,
 * each as a sentence of its own — placeholders resolved with plain chapter
 * numbers, marks removed, a full stop added where a role ends without closing
 * punctuation. Never spoken: the `number` role and added quotation marks.
 */
export function displaySpokenText(
  texts: DisplayTexts,
  style: Pick<ResolvedDisplayStyle, 'order'>,
  values: DisplayPlaceholderValues = {},
): string {
  const parts: string[] = [];
  for (const role of displayFullOrder(style.order)) {
    if (role === 'number') continue;
    const raw = texts[role];
    if (typeof raw !== 'string' || dropsWithoutNumber(raw, values)) continue;
    const plain = plainOf(resolveDisplayPlaceholders(raw, values, { spoken: true }));
    if (!plain) continue;
    if (SENTENCE_END.test(plain)) parts.push(plain);
    else parts.push(plain + (CJK_TEXT.test(plain[plain.length - 1] ?? '') ? '。' : '.'));
  }
  return parts.join(' ');
}

/**
 * Reading time of a text panel (T18): 2.5 s + 0.3 s per word, between 3 and
 * 60 s. Pass the panel's text of one language; the host takes the longest
 * language. Chinese and Japanese count two characters as a word.
 */
export function displayReadingMs(text: string | null | undefined): number {
  const plain = plainOf(text ?? '');
  const cjk = (plain.match(new RegExp(CJK_TEXT.source, 'g')) ?? []).length;
  const latin = (plain.replace(new RegExp(CJK_TEXT.source, 'g'), ' ').match(/[\p{L}\p{N}]+/gu) ?? []).length;
  const words = latin + Math.ceil(cjk / 2);
  return Math.round(clamp(2500 + 300 * words, 3000, 60000));
}

// ── Quotation marks ───────────────────────────────────────────────────────

const QUOTE_MARKS: Readonly<Record<string, readonly [string, string]>> = {
  en: ['“', '”'],
  de: ['„', '“'],
  cs: ['„', '“'],
  sk: ['„', '“'],
  sl: ['„', '“'],
  lt: ['„', '“'],
  pl: ['„', '”'],
  hu: ['„', '”'],
  ro: ['„', '”'],
  hr: ['„', '”'],
  nl: ['“', '”'],
  fr: ['« ', ' »'],
  es: ['«', '»'],
  it: ['«', '»'],
  pt: ['«', '»'],
  ca: ['«', '»'],
  el: ['«', '»'],
  uk: ['«', '»'],
  nb: ['«', '»'],
  nn: ['«', '»'],
  no: ['«', '»'],
  da: ['»', '«'],
  sv: ['”', '”'],
  fi: ['”', '”'],
  tr: ['“', '”'],
  ja: ['「', '」'],
  zh: ['“', '”'],
  ko: ['“', '”'],
};

/** The opening and closing quotation marks of a language (“ ” · „ “ · « »). */
export function displayQuoteMarks(locale?: string | null): readonly [string, string] {
  const tag = (locale || 'en').toLowerCase();
  if (tag === 'pt-br') return QUOTE_MARKS['en'];
  if (tag === 'de-ch' || tag === 'it-ch') return ['«', '»'];
  if (tag.startsWith('zh-hant') || tag === 'zh-tw' || tag === 'zh-hk') return ['「', '」'];
  return QUOTE_MARKS[tag.split('-')[0]] ?? QUOTE_MARKS['en'];
}

/** A text that already starts with a quotation mark gets none added. */
const QUOTE_START = /^["'«»‘’‚‛“”„‟‹›「『〝＂]/;

// ── Fonts and measuring ───────────────────────────────────────────────────

/** Size words are measured at; widths at any size follow by multiplication. */
export const DISPLAY_NOMINAL_SIZE = 100;

/** How far the ink of a text reaches above and below its baseline, in px at DISPLAY_NOMINAL_SIZE. */
export interface DisplayInk {
  ascent: number;
  descent: number;
}

/**
 * Advance width of `text` in `face` at DISPLAY_NOMINAL_SIZE px, without
 * tracking. With `ink` the layout also keeps the letters of two lines apart.
 */
export type DisplayMeasure = ((text: string, face: DisplayFace) => number) & { ink?: (text: string, face: DisplayFace) => DisplayInk };

/**
 * Every face the blocks are set in, as CSS `font` shorthands to load before
 * measuring (`document.fonts.load`): each role's face and the emphasis faces
 * of its marked text. Canvas text never triggers a web font download.
 */
export function displayFontSpecs(blocks: readonly DisplayBlock[], style: ResolvedDisplayStyle): string[] {
  const specs: string[] = [];
  const add = (spec: string) => {
    if (!specs.includes(spec)) specs.push(spec);
  };
  for (const block of blocks) {
    const family = displayRoleFamily(style, block.role);
    add(`${DISPLAY_NOMINAL_SIZE}px ${family}`);
    for (const run of parseBalloonText(block.text)) {
      if (run.bold || run.italic) add(balloonFontSpec(emphasisFace(family, run.bold, run.italic), DISPLAY_NOMINAL_SIZE));
    }
  }
  return specs;
}

interface SegmenterLike { segment(input: string): Iterable<{ segment: string; index: number }> }
type SegmenterCtor = new (locale?: string, options?: { granularity: string }) => SegmenterLike;

function segmenterCtor(): SegmenterCtor | undefined {
  return (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
}

let graphemeSegmenter: SegmenterLike | null | undefined;
const wordSegmenters = new Map<string, SegmenterLike | null>();

/** The letters of a text as a reader counts them (grapheme clusters). */
function graphemes(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    const ctor = segmenterCtor();
    graphemeSegmenter = ctor ? new ctor(undefined, { granularity: 'grapheme' }) : null;
  }
  return graphemeSegmenter ? Array.from(graphemeSegmenter.segment(text), (s) => s.segment) : Array.from(text);
}

function wordSegmenter(locale: string): SegmenterLike | null {
  let seg = wordSegmenters.get(locale);
  if (seg === undefined) {
    const ctor = segmenterCtor();
    try {
      seg = ctor ? new ctor(locale || undefined, { granularity: 'word' }) : null;
    } catch {
      seg = ctor ? new ctor(undefined, { granularity: 'word' }) : null;
    }
    wordSegmenters.set(locale, seg);
  }
  return seg;
}

// ── Words ─────────────────────────────────────────────────────────────────

/** Spaces a line may break at (not the no-break spaces U+00A0, U+2007, U+202F). */
const BREAK_SPACE = /[ \t\u1680\u2000-\u2006\u2008-\u200A\u205F\u3000]/;
const WORDISH = /[\p{L}\p{N}]/u;
const SOFT_HYPHEN = '\u00AD';
/** Characters a line never starts with. */
const CLOSING = new Set(Array.from(
  ')]}»›”’.,;:!?…‥、。，．：；！？・ーヽヾゝゞ々〻' +
  '」』】〕〉》）］｝〙〗' +
  'ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ%‰°′″',
));
/** Characters a line never ends with. */
const OPENING = new Set(Array.from('([{«‹“‘„‚¿¡「『【〔〈《（［｛〘〖'));

interface Piece {
  text: string;
  face: DisplayFace;
  /** Advance at DISPLAY_NOMINAL_SIZE, tracking included. */
  width: number;
}

interface Word {
  pieces: Piece[];
  /** Σ pieces. */
  width: number;
  /** The space after the word when a line goes on after it (0: the next word follows directly). */
  space: number;
  /** The hyphen drawn when a line ends after this word at a soft hyphen (0: none). */
  hyphen: number;
  /** An opening quotation mark that hangs outside the text edge (not counted for the line). */
  hang: number;
  /** The tracking after the word's last letter (not counted at the end of a line). */
  trail: number;
}

interface WordRange {
  start: number;
  end: number;
  glue: 'space' | 'soft' | 'none';
}

function codePointBefore(s: string, p: number): string {
  if (p <= 0) return '';
  const low = s.charCodeAt(p - 1);
  return low >= 0xdc00 && low <= 0xdfff && p >= 2 ? s.slice(p - 2, p) : s[p - 1];
}

function codePointAt(s: string, p: number): string {
  if (p >= s.length) return '';
  const high = s.charCodeAt(p);
  return high >= 0xd800 && high <= 0xdbff && p + 1 < s.length ? s.slice(p, p + 2) : s[p];
}

/** Places inside a run of non-space text where a line may break. */
function innerBreaks(s: string, from: number, to: number, locale: string): { at: number; resume: number; glue: 'soft' | 'none' }[] {
  const found = new Map<number, { at: number; resume: number; glue: 'soft' | 'none' }>();
  for (let k = from + 1; k < to - 1; k++) {
    const ch = s[k];
    if (ch === SOFT_HYPHEN) {
      found.set(k, { at: k, resume: k + 1, glue: 'soft' });
    } else if (ch === '-' || ch === '‐' || ch === '–' || ch === '—') {
      const prev = s[k - 1], next = s[k + 1];
      const dash = ch === '–' || ch === '—';
      const ok = dash ? prev !== SOFT_HYPHEN && !CLOSING.has(next) : WORDISH.test(prev) && WORDISH.test(next);
      if (ok) found.set(k + 1, { at: k + 1, resume: k + 1, glue: 'none' });
    }
  }
  const text = s.slice(from, to);
  if (CJK_TEXT.test(text)) {
    const seg = wordSegmenter(locale);
    const positions: number[] = [];
    if (seg) {
      for (const part of seg.segment(text)) if (part.index > 0) positions.push(from + part.index);
    } else {
      let p = from;
      for (const cp of Array.from(text)) {
        if (p > from) positions.push(p);
        p += cp.length;
      }
    }
    for (const p of positions) {
      if (found.has(p)) continue;
      const before = codePointBefore(s, p), after = codePointAt(s, p);
      if (!CJK_TEXT.test(before) && !CJK_TEXT.test(after)) continue;
      if (CLOSING.has(after) || OPENING.has(before) || before === SOFT_HYPHEN || after === SOFT_HYPHEN) continue;
      found.set(p, { at: p, resume: p, glue: 'none' });
    }
  }
  return [...found.values()].sort((a, b) => a.at - b.at);
}

/**
 * The words of one typed line, as ranges: chunks between breakable spaces,
 * where a chunk of nothing but punctuation joins its neighbour (« Bonjour »,
 * a spaced dash), split further after hyphens and dashes, at soft hyphens and
 * at the word boundaries of Chinese and Japanese text.
 */
function segmentLine(s: string, locale: string, openMark: string): WordRange[] {
  const chunks: { start: number; end: number }[] = [];
  let pendingStart = -1;
  let pendingEnd = -1;
  let i = 0;
  while (i < s.length) {
    while (i < s.length && BREAK_SPACE.test(s[i])) i++;
    if (i >= s.length) break;
    const start = i;
    while (i < s.length && !BREAK_SPACE.test(s[i])) i++;
    const text = s.slice(start, i);
    if (!WORDISH.test(text)) {
      // Punctuation alone: an opening mark (or a line's first chunk) waits for
      // the next chunk, anything else stays with the chunk before.
      const first = codePointAt(text, 0);
      if (OPENING.has(first) || openMark.startsWith(first) || (!chunks.length && pendingStart < 0)) {
        if (pendingStart < 0) pendingStart = start;
        pendingEnd = i;
        continue;
      }
      if (pendingStart < 0 && chunks.length) {
        chunks[chunks.length - 1].end = i;
        continue;
      }
    }
    chunks.push({ start: pendingStart >= 0 ? pendingStart : start, end: i });
    pendingStart = -1;
  }
  if (pendingStart >= 0) chunks.push({ start: pendingStart, end: pendingEnd });

  const out: WordRange[] = [];
  chunks.forEach((chunk, ci) => {
    let start = chunk.start;
    for (const b of innerBreaks(s, chunk.start, chunk.end, locale)) {
      if (b.at > start) out.push({ start, end: b.at, glue: b.glue });
      start = b.resume;
    }
    out.push({ start, end: chunk.end, glue: ci < chunks.length - 1 ? 'space' : 'none' });
  });
  return out;
}

/** A role, prepared once per layout: its words measured at the nominal size. */
interface PreparedRole {
  role: DisplayRole;
  rs: ResolvedDisplayRoleStyle;
  family: string;
  rtl: boolean;
  /** One entry per typed line; an empty array is a blank line. */
  paragraphs: Word[][];
  tracking: number;
  /** The opening mark drawn large above the body (`quoteMarks: 'big'`). */
  bigMark?: string;
}

type CachedMeasure = (text: string, face: DisplayFace) => number;

function cachedMeasure(measure: DisplayMeasure): CachedMeasure {
  const cache = new Map<string, number>();
  return (text, face) => {
    const key = `${face.weight}|${face.style}|${face.family}\u0000${text}`;
    let w = cache.get(key);
    if (w === undefined) {
      w = measure(text, face) || 0;
      cache.set(key, w);
    }
    return w;
  };
}

const RTL_LETTER = /[֐-ࣿיִ-﷿ﹰ-﻾]/;

/** Right-to-left when the first letter is Hebrew or Arabic (or another script of those ranges). */
function isRtl(text: string): boolean {
  const first = /\p{L}/u.exec(text);
  return !!first && RTL_LETTER.test(first[0]);
}

function applyCase(text: string, textCase: DisplayCase, locale: string): string {
  if (textCase === 'none') return text;
  try {
    return textCase === 'upper' ? text.toLocaleUpperCase(locale || undefined) : text.toLocaleLowerCase(locale || undefined);
  } catch {
    return textCase === 'upper' ? text.toUpperCase() : text.toLowerCase();
  }
}

function makePiece(text: string, face: DisplayFace, tracking: number, measure: CachedMeasure): Piece {
  return { text, face, width: measure(text, face) + tracking * graphemes(text).length };
}

function prepareRole(
  block: DisplayBlock, style: ResolvedDisplayStyle, locale: string, measure: CachedMeasure,
): PreparedRole {
  const role = block.role;
  const rs = style.roles[role];
  const family = displayRoleFamily(style, role);
  const tracking = rs.letterSpacing * DISPLAY_NOMINAL_SIZE;
  const text = applyCase(block.text, rs.case, locale);
  const marks = displayQuoteMarks(locale);
  const rtl = isRtl(stripBalloonMarkup(text));
  const quoted = role === 'body' && style.quoteMarks !== 'none' && !QUOTE_START.test(stripBalloonMarkup(text).trimStart());

  // Runs by face, split into typed lines.
  const lines: { text: string; face: DisplayFace }[][] = [[]];
  for (const run of parseBalloonText(text)) {
    const face = run.bold || run.italic ? emphasisFace(family, run.bold, run.italic) : { family, weight: 'normal' as const, style: 'normal' as const };
    run.text.split('\n').forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, face });
    });
  }
  while (lines.length > 1 && !lines[0].some((f) => f.text.trim())) lines.shift();
  while (lines.length > 1 && !lines[lines.length - 1].some((f) => f.text.trim())) lines.pop();

  const paragraphs = lines.map((frags) => {
    const s = frags.map((f) => f.text).join('');
    const faceAt: DisplayFace[] = frags.flatMap((f) => new Array<DisplayFace>(f.text.length).fill(f.face));
    const words: Word[] = [];
    for (const range of segmentLine(s, locale, marks[0])) {
      const pieces: Piece[] = [];
      let k = range.start;
      while (k < range.end) {
        const face = faceAt[k];
        let end = k + 1;
        while (end < range.end && faceAt[end] === face) end++;
        const pieceText = s.slice(k, end).replace(/­/g, '');
        if (pieceText) pieces.push(makePiece(pieceText, face, tracking, measure));
        k = end;
      }
      if (!pieces.length) continue;
      const lastFace = pieces[pieces.length - 1].face;
      const spaceFace = faceAt[range.end] ?? lastFace;
      words.push({
        pieces,
        width: pieces.reduce((w, p) => w + p.width, 0),
        space: range.glue === 'space' ? measure(' ', spaceFace) + tracking : 0,
        hyphen: range.glue === 'soft' ? measure('-', lastFace) + tracking : 0,
        hang: 0,
        trail: tracking,
      });
    }
    return words;
  });

  const prepared: PreparedRole = { role, rs, family, rtl, paragraphs, tracking };
  if (quoted && style.quoteMarks === 'big') {
    prepared.bigMark = marks[0].trim() === '„' ? '“' : marks[0].trim() === '‚' ? '‘' : marks[0].trim();
  } else if (quoted) {
    const firstWords = paragraphs.find((p) => p.length);
    const lastWords = [...paragraphs].reverse().find((p) => p.length);
    if (firstWords && lastWords) {
      const first = firstWords[0];
      const open = makePiece(marks[0], first.pieces[0].face, tracking, measure);
      first.pieces.unshift(open);
      first.width += open.width;
      if (style.quoteMarks === 'hang' && !rtl) first.hang = open.width;
      const last = lastWords[lastWords.length - 1];
      const close = makePiece(marks[1], last.pieces[last.pieces.length - 1].face, tracking, measure);
      last.pieces.push(close);
      last.width += close.width;
    }
  }
  return prepared;
}

// ── Line breaking ─────────────────────────────────────────────────────────

/** Bisection steps of `balance`. */
const BALANCE_STEPS = 8;
/** `pretty`: a last line shorter than this share of the measure is re-broken with the line before. */
const PRETTY_LAST_LINE = 0.25;
/** `fit`: the scale of one line stays within these factors of the role size. */
export const DISPLAY_FIT_SCALE: readonly [number, number] = [0.6, 2.2];

interface Breaks {
  /** End (exclusive) of each line, as a word index. */
  ends: number[];
  /** Width of each line at the nominal size. */
  widths: number[];
  /** A word is wider than the measure. */
  overflow: boolean;
}

/** Width of words[from..to) set on one line, at the nominal size. */
function lineWidth(words: readonly Word[], from: number, to: number): number {
  let w = -words[from].hang;
  for (let i = from; i < to; i++) {
    w += words[i].width;
    if (i < to - 1) w += words[i].space;
  }
  return w + words[to - 1].hyphen - words[to - 1].trail;
}

function fitsWithin(width: number, cap: number): boolean {
  return width <= cap + Math.max(1e-6, cap * 1e-9);
}

/** First fit: as many words on a line as the measure takes. */
function greedyBreaks(words: readonly Word[], cap: number, from = 0, to = words.length): Breaks {
  const ends: number[] = [];
  const widths: number[] = [];
  let overflow = false;
  let a = from;
  while (a < to) {
    let b = a + 1;
    let w = lineWidth(words, a, b);
    while (b < to) {
      const next = lineWidth(words, a, b + 1);
      if (!fitsWithin(next, cap)) break;
      b++;
      w = next;
    }
    if (!fitsWithin(w, cap)) overflow = true;
    ends.push(b);
    widths.push(w);
    a = b;
  }
  return { ends, widths, overflow };
}

/** The fewest lines that fit the measure, then the narrowest measure that keeps that number: lines of even length. */
function balancedBreaks(words: readonly Word[], cap: number, from = 0, to = words.length): Breaks {
  const first = greedyBreaks(words, cap, from, to);
  const count = first.ends.length;
  if (count <= 1 || first.overflow) return first;
  let lo = 0;
  for (let i = from; i < to; i++) lo = Math.max(lo, lineWidth(words, i, i + 1));
  let hi = cap;
  for (let step = 0; step < BALANCE_STEPS; step++) {
    const mid = (lo + hi) / 2;
    const trial = greedyBreaks(words, mid, from, to);
    if (!trial.overflow && trial.ends.length <= count) hi = mid;
    else lo = mid;
  }
  return greedyBreaks(words, hi, from, to);
}

/**
 * First fit, but a short last line (under PRETTY_LAST_LINE of the measure)
 * takes words from the line before — one at a time and only as many as it
 * needs, never so many that the line before becomes the shorter one or keeps
 * a single word. Re-breaking the last two lines evenly would leave a short
 * line in the middle of the rag.
 */
function prettyBreaks(words: readonly Word[], cap: number): Breaks {
  const breaks = greedyBreaks(words, cap);
  const n = breaks.ends.length;
  if (n < 2 || breaks.overflow || breaks.widths[n - 1] >= cap * PRETTY_LAST_LINE) return breaks;
  const lineStart = n > 2 ? breaks.ends[n - 3] : 0;
  let split = breaks.ends[n - 2];
  while (split - lineStart > 2 && lineWidth(words, split, words.length) < cap * PRETTY_LAST_LINE) {
    const last = lineWidth(words, split - 1, words.length);
    if (!fitsWithin(last, cap) || lineWidth(words, lineStart, split - 1) < last) break;
    split--;
  }
  if (split === breaks.ends[n - 2]) return breaks;
  return {
    ends: [...breaks.ends.slice(0, n - 2), split, words.length],
    widths: [...breaks.widths.slice(0, n - 2), lineWidth(words, lineStart, split), lineWidth(words, split, words.length)],
    overflow: false,
  };
}

/** Last resort for a word wider than the measure at the smallest size: break it between letters. */
function splitWideWords(words: readonly Word[], cap: number, tracking: number, measure: CachedMeasure): { words: Word[]; split: boolean } {
  const out: Word[] = [];
  let split = false;
  for (const word of words) {
    if (fitsWithin(word.width - word.hang - word.trail + word.hyphen, cap)) {
      out.push(word);
      continue;
    }
    split = true;
    const units = word.pieces.flatMap((p) => graphemes(p.text).map((g) => ({ text: g, face: p.face })));
    let chunk: { text: string; face: DisplayFace }[] = [];
    let width = 0;
    const flush = (last: boolean) => {
      const pieces: Piece[] = [];
      for (const u of chunk) {
        const prev = pieces[pieces.length - 1];
        if (prev && prev.face === u.face) prev.text += u.text;
        else pieces.push({ text: u.text, face: u.face, width: 0 });
      }
      for (const p of pieces) p.width = measure(p.text, p.face) + tracking * graphemes(p.text).length;
      out.push({
        pieces,
        width: pieces.reduce((w, p) => w + p.width, 0),
        space: last ? word.space : 0,
        hyphen: last ? word.hyphen : 0,
        hang: 0,
        trail: tracking,
      });
      chunk = [];
      width = 0;
    };
    for (const u of units) {
      const w = measure(u.text, u.face) + tracking;
      if (chunk.length && !fitsWithin(width + w - tracking, cap)) flush(false);
      chunk.push(u);
      width += w;
    }
    if (chunk.length) flush(true);
  }
  return { words: out, split };
}

// ── The fit ───────────────────────────────────────────────────────────────

/** Bisection steps of the unit search. */
const UNIT_STEPS = 14;
/** Share of the em above the baseline in a line box of one em (half-leading model). */
export const DISPLAY_ASCENT = 0.8;
/** Height of capitals and figures as a share of the em (the numeral behind, the large quotation mark). */
export const DISPLAY_CAP_HEIGHT = 0.72;
/** A numeral behind the stack is this share of the box height. */
export const DISPLAY_NUMBER_BEHIND_HEIGHT = 0.7;
/** The large quotation mark: font size as a multiple of the body size, and the height it takes in the stack. */
const BIG_MARK_SIZE = 3;
const BIG_MARK_RESERVE = 0.45;
/** Free space between a frame and the text, in em of the unit. */
const FRAME_CLEARANCE = 0.35;

interface LaidLine {
  words: readonly Word[];
  from: number;
  to: number;
  /** Width at the nominal size. */
  width: number;
  /** `fit`: this line's factor on the role size. */
  scale: number;
  /** The line ends at a soft hyphen: a hyphen is drawn. */
  hyphen: boolean;
}

interface LaidRole {
  prep: PreparedRole;
  /** Font size of the role in px. */
  size: number;
  lines: LaidLine[];
  height: number;
  overflow: boolean;
  split: boolean;
}

function layRole(prep: PreparedRole, unit: number, innerWidth: number, lastResort: boolean, measure: CachedMeasure): LaidRole {
  const rs = prep.rs;
  const size = rs.size * unit;
  const cap = (rs.measure * innerWidth * DISPLAY_NOMINAL_SIZE) / size;
  const lines: LaidLine[] = [];
  let overflow = false;
  let split = false;
  for (const paragraph of prep.paragraphs) {
    if (!paragraph.length) {
      lines.push({ words: paragraph, from: 0, to: 0, width: 0, scale: 1, hyphen: false });
      continue;
    }
    let words: readonly Word[] = paragraph;
    if (lastResort) {
      const r = splitWideWords(paragraph, cap, prep.tracking, measure);
      words = r.words;
      split = split || r.split;
    }
    const breaks = rs.wrap === 'pretty' ? prettyBreaks(words, cap) : balancedBreaks(words, cap);
    overflow = overflow || breaks.overflow;
    let from = 0;
    breaks.ends.forEach((to, k) => {
      const width = breaks.widths[k];
      const scale = rs.wrap === 'fit' && width > 0 ? clamp(cap / width, DISPLAY_FIT_SCALE[0], DISPLAY_FIT_SCALE[1]) : 1;
      lines.push({ words, from, to, width, scale, hyphen: words[to - 1].hyphen > 0 && to < words.length });
      from = to;
    });
  }
  const height = lines.reduce((h, line) => h + rs.lineHeight * size * line.scale, 0);
  return { prep, size, lines, height, overflow, split };
}

interface Trial {
  unit: number;
  pad: number;
  innerWidth: number;
  innerHeight: number;
  roles: LaidRole[];
  stack: number;
  fits: boolean;
}

// ── Paint list ────────────────────────────────────────────────────────────

export interface DisplayShadow {
  color: string;
  opacity: number;
  dx: number;
  dy: number;
  /** Blur in px (a Gaussian of half this deviation). */
  blur: number;
}

/**
 * One word (or one face of a word) set at a place: drawn with its left end at
 * `x` on the alphabetic baseline `y`, in px of the box.
 */
export interface DisplayWord {
  text: string;
  x: number;
  y: number;
  size: number;
  face: DisplayFace;
  /** Letter spacing in px. */
  tracking: number;
  fill: string;
  opacity: number;
  stroke?: string;
  /** Full stroke width in px (twice the outline: half of it lies under the fill). */
  strokeWidth?: number;
  shadow?: DisplayShadow;
  role: DisplayRole;
  /** Index of the line in the stack (the `lines` entrance); -1 for the numeral behind. */
  line: number;
}

export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayRulePaint extends DisplayRect {
  color: string;
  line: number;
}

export interface DisplayFrame extends DisplayRect {
  strokeWidth: number;
  color: string;
}

export interface DisplayGround {
  color: string;
  /** Second colour: the ground is a linear gradient from `color` to `color2` along `gradient` (x1, y1, x2, y2). */
  color2?: string;
  gradient?: readonly [number, number, number, number];
  /** The picture behind the type: the host resolves the catalog id; it covers the box, the focus point stays in view. */
  image?: { assetId: string; focusX: number; focusY: number; dim: number };
  opacity: number;
}

export interface DisplayRoleBox extends DisplayRect {
  role: DisplayRole;
}

/** What the hosts may do with: the smallest size of each role in px, and whether the text still had to be forced. */
export interface DisplayReport {
  sizes: Partial<Record<DisplayRole, number>>;
  lines: Partial<Record<DisplayRole, number>>;
  /** A word had to break between letters (it was wider than its measure even at 1 px). */
  brokeWord: boolean;
  /** False when even the smallest unit did not fit: the text is still set, over its limits. */
  fits: boolean;
}

/** The render-neutral result of a layout, in px of the box, back to front. */
export interface DisplayPaint {
  width: number;
  height: number;
  /** Nothing to draw: an empty box, or no ground and no text. */
  empty: boolean;
  /** Font size of a role with `size: 1`, in px. */
  unit: number;
  ground: DisplayGround | null;
  frame: DisplayFrame | null;
  /** The numeral behind the stack. */
  behind: DisplayWord[];
  words: DisplayWord[];
  rules: DisplayRulePaint[];
  /** The large opening quotation mark. */
  marks: DisplayWord[];
  /** Lines of the stack (the `lines` entrance). */
  lineCount: number;
  /** Where each role stands (the editor's hit test and text field). */
  roles: DisplayRoleBox[];
  enter: DisplayEnter;
  enterMs: number;
  report: DisplayReport;
}

export interface DisplayLayoutInput {
  /** The roles of the language shown, placeholders resolved (`displayBlocks`). */
  blocks: readonly DisplayBlock[];
  style: ResolvedDisplayStyle;
  /** The box in px. */
  width: number;
  height: number;
  /** Language shown: line breaking, case and quotation marks. */
  locale?: string;
  measure: DisplayMeasure;
}

/** Free space kept between the letters of two lines, in em. */
const LINE_CLEARANCE = 0.04;
/** Lines this far apart never touch: they are not looked at. */
const SAFE_LINE_HEIGHT = 1.3;
/** Opened lines stay within this line height. */
const MAX_OPENED_LINE_HEIGHT = 1.6;
/** Rounds of opening: wider lines can make the type smaller and break it elsewhere. */
const OPEN_ROUNDS = 3;

/**
 * Lays a text block out for its box: the largest unit at which the stack
 * fits, the lines, the paint list.
 *
 * A heading is set tight, for capitals. Where a comma, a descender or the
 * dots of an Ä would run into the letters of the next line, the lines of that
 * text are opened as far as needed, all alike, and the stack is fitted again.
 */
export function layoutDisplayText(input: DisplayLayoutInput): DisplayPaint {
  let style = input.style;
  let paint = layoutOnce(input);
  for (let pass = 0; pass < OPEN_ROUNDS; pass++) {
    const opened = openTouchingLines(paint, style, input.measure);
    if (!opened) break;
    style = opened;
    paint = layoutOnce({ ...input, style });
  }
  return paint;
}

interface GlyphBox { x0: number; x1: number; up: number; down: number }

/** The glyph boxes of the words of one line (a word of a right-to-left script is one box). */
function glyphBoxes(words: readonly DisplayWord[], measure: DisplayMeasure): GlyphBox[] {
  const ink = measure.ink as NonNullable<DisplayMeasure['ink']>;
  const boxes: GlyphBox[] = [];
  for (const word of words) {
    const k = word.size / DISPLAY_NOMINAL_SIZE;
    let x = word.x;
    for (const text of isRtl(word.text) ? [word.text] : graphemes(word.text)) {
      const width = measure(text, word.face) * k;
      const { ascent, descent } = ink(text, word.face);
      boxes.push({ x0: x, x1: x + width, up: ascent * k, down: descent * k });
      x += width + word.tracking;
    }
  }
  return boxes;
}

/** The style with the line heights at which no letters touch; null when none do. */
function openTouchingLines(paint: DisplayPaint, style: ResolvedDisplayStyle, measure: DisplayMeasure): ResolvedDisplayStyle | null {
  if (!measure.ink || paint.lineCount < 2) return null;
  const lines: DisplayWord[][] = [];
  for (const word of paint.words) (lines[word.line] ??= []).push(word);
  const opened: Partial<Record<DisplayRole, number>> = {};
  for (let i = 1; i < paint.lineCount; i++) {
    const [above, below] = [lines[i - 1], lines[i]];
    if (!above || !below || above[0].role !== below[0].role) continue;
    const role = below[0].role;
    const lineHeight = style.roles[role].lineHeight;
    if (lineHeight >= SAFE_LINE_HEIGHT) continue;
    const [a, b] = [above[0].size, below[0].size];
    const clear = LINE_CLEARANCE * Math.min(a, b);
    const lower = glyphBoxes(below, measure);
    let reach = 0;
    for (const g of glyphBoxes(above, measure)) {
      for (const h of lower) {
        if (g.x0 - clear < h.x1 && h.x0 < g.x1 + clear) reach = Math.max(reach, g.down + h.up);
      }
    }
    if (reach <= 0 || below[0].y - above[0].y >= reach + clear - 0.01) continue;
    const needed = 1 + (2 * (reach + clear - (1 - DISPLAY_ASCENT) * a - DISPLAY_ASCENT * b)) / (a + b);
    const next = Math.min(needed + 0.001, MAX_OPENED_LINE_HEIGHT);
    if (next > Math.max(lineHeight, opened[role] ?? 0)) opened[role] = next;
  }
  const roles = Object.keys(opened) as DisplayRole[];
  if (!roles.length) return null;
  const next = { ...style, roles: { ...style.roles } };
  for (const role of roles) next.roles[role] = { ...style.roles[role], lineHeight: opened[role] as number };
  return next;
}

/** One layout with the line heights as given. */
function layoutOnce(input: DisplayLayoutInput): DisplayPaint {
  const style = input.style;
  const W = Math.max(0, input.width || 0);
  const H = Math.max(0, input.height || 0);
  const locale = input.locale || 'en';
  const measure = cachedMeasure(input.measure);
  const report: DisplayReport = { sizes: {}, lines: {}, brokeWord: false, fits: true };
  const paint: DisplayPaint = {
    width: W, height: H, empty: true, unit: 0, ground: null, frame: null, behind: [], words: [], rules: [], marks: [],
    lineCount: 0, roles: [], enter: style.enter, enterMs: style.enterMs, report,
  };
  if (W <= 0 || H <= 0) return paint;
  paint.ground = groundOf(style, W, H);

  const blocks = new Map<DisplayRole, DisplayBlock>();
  for (const block of input.blocks) if (!blocks.has(block.role) && plainOf(block.text)) blocks.set(block.role, block);
  const stack = displayStackOrder(style)
    .filter((role) => blocks.has(role))
    .map((role) => prepareRole(blocks.get(role) as DisplayBlock, style, locale, measure));
  const numberBlock = style.numberPlace === 'behind' ? blocks.get('number') : undefined;
  paint.empty = !paint.ground && !stack.length && !numberBlock;
  if (!stack.length && !numberBlock) return paint;

  const short = Math.min(W, H);
  const trial = (unit: number, lastResort: boolean): Trial => {
    let pad = style.padding * short;
    if (style.frameWeight > 0) pad = Math.max(pad, style.frameInset * short + (style.frameWeight + FRAME_CLEARANCE) * unit);
    const innerWidth = W - 2 * pad;
    const innerHeight = H - 2 * pad;
    if (innerWidth <= 0 || innerHeight <= 0) {
      return { unit, pad, innerWidth, innerHeight, roles: [], stack: 0, fits: false };
    }
    const roles = stack.map((prep) => layRole(prep, unit, innerWidth, lastResort, measure));
    let height = 0;
    let fits = true;
    roles.forEach((laid, k) => {
      if (k > 0) height += style.gap * unit;
      if (laid.prep.bigMark) height += BIG_MARK_RESERVE * BIG_MARK_SIZE * laid.size;
      height += laid.height;
      if (style.rule === laid.prep.role) height += (style.gap + style.ruleWeight) * unit;
      if (!lastResort && (laid.overflow || laid.lines.length > laid.prep.rs.maxLines)) fits = false;
    });
    return { unit, pad, innerWidth, innerHeight, roles, stack: height, fits: fits && height <= innerHeight + 1e-6 };
  };

  // The unit: the largest that fits, by bisection between 1 px and maxUnit × the short side.
  const top = style.maxUnit * short;
  let best = trial(top, false);
  if (!best.fits) {
    let lo = Math.min(1, top);
    let hi = top;
    let low = trial(lo, false);
    if (low.fits) {
      for (let step = 0; step < UNIT_STEPS; step++) {
        const mid = (lo + hi) / 2;
        const t = trial(mid, false);
        if (t.fits) {
          lo = mid;
          low = t;
        } else {
          hi = mid;
        }
      }
      best = low;
    } else {
      // Never clip, never refuse: set it at the smallest unit, over its limits.
      best = trial(lo, true);
      report.fits = false;
    }
  }
  paint.unit = round(best.unit);
  const unit = best.unit;
  const pad = Math.max(0, best.pad);
  const innerWidth = Math.max(0, best.innerWidth);
  const innerHeight = Math.max(0, best.innerHeight);

  if (style.frameWeight > 0) {
    const weight = style.frameWeight * unit;
    const inset = style.frameInset * short + weight / 2;
    paint.frame = {
      x: round(inset), y: round(inset), width: round(W - 2 * inset), height: round(H - 2 * inset),
      strokeWidth: round(weight), color: style.accent,
    };
  }

  if (numberBlock) placeNumberBehind(paint, prepareRole(numberBlock, style, locale, measure), style, W, H, pad, innerWidth, report);

  // The stack, placed by `valign`; each line by its alignment.
  let y = pad + (style.valign === 'top' ? 0 : style.valign === 'bottom' ? innerHeight - best.stack : (innerHeight - best.stack) / 2);
  let lineIndex = 0;
  best.roles.forEach((laid, k) => {
    const { prep, size } = laid;
    const rs = prep.rs;
    if (k > 0) y += style.gap * unit;
    const align = resolveAlign(rs.align ?? style.align, prep.rtl);
    const roleTop = y;
    let left = Infinity, right = -Infinity;
    if (prep.bigMark) {
      const markSize = BIG_MARK_SIZE * size;
      const face: DisplayFace = { family: prep.family, weight: 'normal', style: 'normal' };
      const markWidth = (measure(prep.bigMark, face) * markSize) / DISPLAY_NOMINAL_SIZE;
      const x = pad + alignOffset(align, innerWidth, markWidth);
      paint.marks.push({
        text: prep.bigMark, x: round(x), y: round(y + (DISPLAY_ASCENT - 0.05) * markSize), size: round(markSize), face,
        tracking: 0, fill: style.accent, opacity: rs.opacity, role: prep.role, line: lineIndex,
      });
      left = Math.min(left, x);
      right = Math.max(right, x + markWidth);
      y += BIG_MARK_RESERVE * markSize;
    }
    let smallest = Infinity;
    for (const line of laid.lines) {
      const lineSize = size * line.scale;
      const lineBox = rs.lineHeight * lineSize;
      const baseline = y + (lineBox - lineSize) / 2 + DISPLAY_ASCENT * lineSize;
      const width = (line.width * lineSize) / DISPLAY_NOMINAL_SIZE;
      const x = pad + alignOffset(align, innerWidth, width);
      if (line.to > line.from) {
        placeLine(paint.words, line, prep, style, x, baseline, lineSize, lineIndex);
        left = Math.min(left, x);
        right = Math.max(right, x + width);
      }
      smallest = Math.min(smallest, lineSize);
      y += lineBox;
      lineIndex++;
    }
    report.sizes[prep.role] = round(smallest);
    report.lines[prep.role] = laid.lines.length;
    report.brokeWord = report.brokeWord || laid.split;
    if (right > left) {
      paint.roles.push({ role: prep.role, x: round(left), y: round(roleTop), width: round(right - left), height: round(y - roleTop) });
    }
    if (style.rule === prep.role) {
      y += style.gap * unit;
      const ruleWidth = style.ruleWidth * innerWidth;
      const weight = style.ruleWeight * unit;
      if (ruleWidth > 0 && weight > 0) {
        const x = pad + alignOffset(align, innerWidth, ruleWidth);
        paint.rules.push({ x: round(x), y: round(y), width: round(ruleWidth), height: round(weight), color: style.accent, line: lineIndex - 1 });
      }
      y += weight;
    }
  });
  paint.lineCount = lineIndex;
  paint.empty = !paint.ground && !paint.words.length && !paint.behind.length;
  return paint;
}

function resolveAlign(align: DisplayAlign, rtl: boolean): 'left' | 'center' | 'right' {
  if (align === 'center') return 'center';
  return (align === 'start') !== rtl ? 'left' : 'right';
}

function alignOffset(align: 'left' | 'center' | 'right', room: number, width: number): number {
  return align === 'left' ? 0 : align === 'right' ? room - width : (room - width) / 2;
}

function roleInk(style: ResolvedDisplayStyle, rs: ResolvedDisplayRoleStyle, size: number, role: DisplayRole, line: number) {
  const ink: Omit<DisplayWord, 'text' | 'x' | 'y' | 'face'> = {
    size: round(size), tracking: round(rs.letterSpacing * size), fill: displayColorOf(style, rs.color), opacity: rs.opacity, role, line,
  };
  if (rs.strokeWidth > 0) {
    ink.stroke = rs.strokeColor ?? style.ground;
    ink.strokeWidth = round(2 * rs.strokeWidth * size);
  }
  if (rs.shadowColor && (rs.shadowX || rs.shadowY || rs.shadowBlur)) {
    const { color, opacity } = parseHexAlpha(rs.shadowColor);
    if (opacity > 0) {
      ink.shadow = { color, opacity, dx: round(rs.shadowX * size), dy: round(rs.shadowY * size), blur: round(rs.shadowBlur * size) };
    }
  }
  return ink;
}

function placeLine(
  out: DisplayWord[], line: LaidLine, prep: PreparedRole, style: ResolvedDisplayStyle, x0: number, baseline: number, size: number, index: number,
): void {
  const k = size / DISPLAY_NOMINAL_SIZE;
  const ink = roleInk(style, prep.rs, size, prep.role, index);
  const words = line.words;
  const y = round(baseline);
  const last = words[line.to - 1];
  const lastFace = last.pieces[last.pieces.length - 1].face;
  if (!prep.rtl) {
    let x = x0 - words[line.from].hang * k;
    for (let i = line.from; i < line.to; i++) {
      const word = words[i];
      for (const p of word.pieces) {
        out.push({ ...ink, text: p.text, x: round(x), y, face: p.face });
        x += p.width * k;
      }
      if (i < line.to - 1) x += word.space * k;
    }
    if (line.hyphen) out.push({ ...ink, text: '-', x: round(x), y, face: lastFace });
    return;
  }
  // Right to left: whole words in order from the right edge.
  let x = x0 + line.width * k;
  for (let i = line.from; i < line.to; i++) {
    const word = words[i];
    let px = x;
    for (const p of word.pieces) {
      px -= p.width * k;
      out.push({ ...ink, text: p.text, x: round(px), y, face: p.face });
    }
    x -= word.width * k;
    if (i < line.to - 1) x -= word.space * k;
  }
  if (line.hyphen) out.push({ ...ink, text: '-', x: round(x0), y, face: lastFace });
}

/** The numeral behind the stack: one line, 70 % of the box height, no wider than the inner box. */
function placeNumberBehind(
  paint: DisplayPaint, prep: PreparedRole, style: ResolvedDisplayStyle, W: number, H: number, pad: number, innerWidth: number, report: DisplayReport,
): void {
  const words = prep.paragraphs.flat();
  if (!words.length) return;
  const width = lineWidth(words, 0, words.length);
  let size = (DISPLAY_NUMBER_BEHIND_HEIGHT * H) / DISPLAY_CAP_HEIGHT;
  if (width > 0 && (width * size) / DISPLAY_NOMINAL_SIZE > innerWidth) size = (innerWidth * DISPLAY_NOMINAL_SIZE) / width;
  if (size <= 0) return;
  const lineW = (width * size) / DISPLAY_NOMINAL_SIZE;
  const x = pad + alignOffset(resolveAlign(prep.rs.align ?? style.align, prep.rtl), innerWidth, lineW);
  const baseline = H / 2 + (DISPLAY_CAP_HEIGHT * size) / 2;
  const line: LaidLine = { words, from: 0, to: words.length, width, scale: 1, hyphen: false };
  const start = paint.behind.length;
  placeLine(paint.behind, line, prep, style, x, baseline, size, -1);
  for (let i = start; i < paint.behind.length; i++) {
    paint.behind[i].opacity = round(style.numberOpacity * prep.rs.opacity, 4);
    delete paint.behind[i].shadow;
  }
  report.sizes.number = round(size);
  report.lines.number = 1;
}

function groundOf(style: ResolvedDisplayStyle, W: number, H: number): DisplayGround | null {
  if (style.groundOpacity <= 0) return null;
  const ground: DisplayGround = { color: style.ground, opacity: style.groundOpacity };
  if (style.ground2 && style.ground2.toLowerCase() !== style.ground.toLowerCase()) {
    const a = (style.groundAngle * Math.PI) / 180;
    const dx = Math.cos(a), dy = Math.sin(a);
    const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
    ground.color2 = style.ground2;
    ground.gradient = [round(W / 2 - dx * half), round(H / 2 - dy * half), round(W / 2 + dx * half), round(H / 2 + dy * half)];
  }
  if (style.groundAssetId) {
    ground.image = { assetId: style.groundAssetId, focusX: style.groundFocusX, focusY: style.groundFocusY, dim: style.groundDim };
  }
  return ground;
}

/**
 * Where a picture of `imageWidth × imageHeight` is drawn to cover a box of
 * `width × height`: scaled to cover, cropped around the focus point (0–1 on
 * each axis; 0.5 = centred).
 */
export function displayCoverRect(
  imageWidth: number, imageHeight: number, width: number, height: number, focusX = 0.5, focusY = 0.5,
): DisplayRect {
  if (imageWidth <= 0 || imageHeight <= 0) return { x: 0, y: 0, width, height };
  const scale = Math.max(width / imageWidth, height / imageHeight);
  const w = imageWidth * scale, h = imageHeight * scale;
  return { x: round((width - w) * clamp(focusX, 0, 1)), y: round((height - h) * clamp(focusY, 0, 1)), width: round(w), height: round(h) };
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
function parseHexAlpha(value: string): { color: string; opacity: number } {
  const hex = value.replace('#', '');
  if (hex.length === 8) return { color: `#${hex.slice(0, 6)}`, opacity: round(parseInt(hex.slice(6), 16) / 255, 4) };
  return { color: `#${hex}`, opacity: 1 };
}

// ── SVG painter ───────────────────────────────────────────────────────────

export interface DisplaySvgOptions {
  /** URL of the ground picture (the host resolves `ground.image.assetId`); without it the ground colour is drawn instead. */
  groundImageHref?: string;
  /** Natural size of the ground picture: with it the focus point is honoured exactly, otherwise the nearest edge or the centre. */
  groundImageSize?: { width: number; height: number };
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function svgFace(word: DisplayWord): string {
  let a = ` x="${word.x}" y="${word.y}" font-family="${escapeXml(word.face.family)}" font-size="${word.size}"`;
  if (word.face.weight !== 'normal') a += ` font-weight="${word.face.weight}"`;
  if (word.face.style !== 'normal') a += ` font-style="${word.face.style}"`;
  if (word.tracking) a += ` letter-spacing="${word.tracking}"`;
  return a;
}

function svgWord(word: DisplayWord): string {
  let a = svgFace(word) + ` fill="${word.fill}"`;
  if (word.opacity < 1) a += ` opacity="${word.opacity}"`;
  if (word.stroke && word.strokeWidth) a += ` stroke="${word.stroke}" stroke-width="${word.strokeWidth}" paint-order="stroke"`;
  return `<text${a}>${escapeXml(word.text)}</text>`;
}

function svgShadow(word: DisplayWord, filterId: (blur: number) => string): string {
  const s = word.shadow as DisplayShadow;
  let a = svgFace(word) + ` fill="${s.color}"`;
  const opacity = round(s.opacity * word.opacity, 4);
  if (opacity < 1) a += ` opacity="${opacity}"`;
  if (word.stroke && word.strokeWidth) a += ` stroke="${s.color}" stroke-width="${word.strokeWidth}"`;
  if (s.dx || s.dy) a += ` transform="translate(${s.dx} ${s.dy})"`;
  if (s.blur > 0) a += ` filter="url(#${filterId(s.blur)})"`;
  return `<text${a}>${escapeXml(word.text)}</text>`;
}

/**
 * The paint list as SVG markup for the inside of an `<svg>` whose user units
 * are px of the box (`viewBox="0 0 width height"`). `idPrefix` must be unique
 * in the document (the gradient, the clip and the blur filters get ids). The
 * lines of the stack are groups `<g class="pw-display-line" data-line="n">`
 * for the `lines` entrance.
 */
export function displayPaintToSvg(paint: DisplayPaint, idPrefix: string, options: DisplaySvgOptions = {}): string {
  if (paint.empty) return '';
  const id = idPrefix.replace(/[^A-Za-z0-9_-]/g, '_') || 'display';
  const defs: string[] = [];
  const filters = new Map<number, string>();
  const filterId = (blur: number): string => {
    let fid = filters.get(blur);
    if (!fid) {
      fid = `${id}-b${filters.size}`;
      filters.set(blur, fid);
      defs.push(`<filter id="${fid}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(blur / 2)}"/></filter>`);
    }
    return fid;
  };
  const parts: string[] = [];

  const ground = paint.ground;
  if (ground) {
    defs.push(`<clipPath id="${id}-clip"><rect width="${paint.width}" height="${paint.height}"/></clipPath>`);
    let fill = ground.color;
    if (ground.color2 && ground.gradient) {
      const [x1, y1, x2, y2] = ground.gradient;
      defs.push(
        `<linearGradient id="${id}-gr" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
        `<stop offset="0" stop-color="${ground.color}"/><stop offset="1" stop-color="${ground.color2}"/></linearGradient>`,
      );
      fill = `url(#${id}-gr)`;
    }
    const rect = (extra = '') => `<rect width="${paint.width}" height="${paint.height}" fill="${fill}"${extra}/>`;
    let inner: string;
    if (ground.image && options.groundImageHref) {
      const href = escapeXml(options.groundImageHref);
      const size = options.groundImageSize;
      let image: string;
      if (size && size.width > 0 && size.height > 0) {
        const r = displayCoverRect(size.width, size.height, paint.width, paint.height, ground.image.focusX, ground.image.focusY);
        image = `<image href="${href}" x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" preserveAspectRatio="none"/>`;
      } else {
        const ax = ground.image.focusX < 1 / 3 ? 'xMin' : ground.image.focusX > 2 / 3 ? 'xMax' : 'xMid';
        const ay = ground.image.focusY < 1 / 3 ? 'YMin' : ground.image.focusY > 2 / 3 ? 'YMax' : 'YMid';
        image = `<image href="${href}" width="${paint.width}" height="${paint.height}" preserveAspectRatio="${ax}${ay} slice"/>`;
      }
      inner = image + (ground.image.dim > 0 ? rect(` opacity="${ground.image.dim}"`) : '');
    } else {
      inner = rect();
    }
    const opacity = ground.opacity < 1 ? ` opacity="${ground.opacity}"` : '';
    parts.push(`<g class="pw-display-ground" clip-path="url(#${id}-clip)"${opacity}>${inner}</g>`);
  }

  if (paint.frame) {
    const f = paint.frame;
    parts.push(`<rect class="pw-display-frame" x="${f.x}" y="${f.y}" width="${f.width}" height="${f.height}" fill="none" stroke="${f.color}" stroke-width="${f.strokeWidth}"/>`);
  }

  if (paint.behind.length) {
    parts.push(`<g class="pw-display-behind">${paint.behind.map(svgWord).join('')}</g>`);
  }

  for (let line = 0; line < paint.lineCount; line++) {
    const words = paint.words.filter((w) => w.line === line);
    const shadows = words.filter((w) => w.shadow).map((w) => svgShadow(w, filterId)).join('');
    const rules = paint.rules
      .filter((r) => r.line === line)
      .map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="${r.color}"/>`)
      .join('');
    const marks = paint.marks.filter((m) => m.line === line).map(svgWord).join('');
    const body = marks + shadows + words.map(svgWord).join('') + rules;
    if (body) parts.push(`<g class="pw-display-line" data-line="${line}">${body}</g>`);
  }

  return (
    `<g class="pw-display-paint" text-anchor="start" font-weight="normal" font-style="normal" ` +
    `stroke-linejoin="round" text-rendering="geometricPrecision" style="white-space:pre">` +
    (defs.length ? `<defs>${defs.join('')}</defs>` : '') + parts.join('') + `</g>`
  );
}

/**
 * A complete `<svg>` element of the box size with the text block inside,
 * hidden from assistive technology: the host gives it a semantic copy of the
 * words (a heading, a quotation).
 */
export function displayPaintToSvgElement(paint: DisplayPaint, idPrefix: string, options: DisplaySvgOptions = {}): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="pw-display" viewBox="0 0 ${round(paint.width)} ${round(paint.height)}" ` +
    `width="100%" height="100%" preserveAspectRatio="none" overflow="visible" aria-hidden="true" focusable="false">` +
    `${displayPaintToSvg(paint, idPrefix, options)}</svg>`
  );
}

// ── Measuring in a browser ────────────────────────────────────────────────

let measureContext: CanvasRenderingContext2D | null | undefined;
const measureCache = new Map<string, DisplayInk & { width: number }>();
const MEASURE_CACHE_LIMIT = 8000;

function canvasMetrics(text: string, face: DisplayFace): DisplayInk & { width: number } {
  const spec = balloonFontSpec(face, DISPLAY_NOMINAL_SIZE);
  const key = `${spec}\u0000${text}`;
  const cached = measureCache.get(key);
  if (cached !== undefined) return cached;
  if (measureContext === undefined) {
    measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  }
  const ctx = measureContext;
  if (!ctx) return { width: 0, ascent: 0, descent: 0 };
  ctx.font = spec;
  const spacing = ctx as unknown as { letterSpacing?: string };
  if (typeof spacing.letterSpacing === 'string') spacing.letterSpacing = '0px';
  const metrics = ctx.measureText(text);
  const measured = { width: metrics.width, ascent: metrics.actualBoundingBoxAscent || 0, descent: metrics.actualBoundingBoxDescent || 0 };
  if (measureCache.size >= MEASURE_CACHE_LIMIT) measureCache.clear();
  measureCache.set(key, measured);
  return measured;
}

/**
 * The measure for browsers: a canvas 2D context, cached per face and text.
 * Call `clearDisplayMeasureCache()` when a web font arrives — the numbers of
 * the fallback face are in the cache until then.
 */
export const canvasDisplayMeasure: DisplayMeasure = Object.assign(
  (text: string, face: DisplayFace) => canvasMetrics(text, face).width,
  { ink: (text: string, face: DisplayFace): DisplayInk => canvasMetrics(text, face) },
);

export function clearDisplayMeasureCache(): void {
  measureCache.clear();
}
