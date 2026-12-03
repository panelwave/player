// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/footnote-marks.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Panel footnotes (format 1.17.0 — docs/improvements/panel-footnotes.md):
 * numbering, resolution for display and the position of the numbered marks.
 * Pure, no DOM, no imports.
 *
 * MASTER COPY: panelwave-cms/apps/cms-frontend/src/app/core/utils/footnote-marks.ts.
 * The player (projects/player/src/lib/utils) and the export worker
 * (apps/worker-export/src/generators/vendor) keep synced copies — run
 * `npm run sync:balloon` in panelwave-cms — so the editor, every reader and
 * every export number and place the marks the same way.
 *
 * Numbering (schema `Panel.footnotes`): numbers run through a chapter starting
 * at 1, in the reading order of one page format — the chapter's pages of that
 * format in order, on each page its panels in `readingOrder`, then the panels
 * on no page of that format in `chapter.panels` order. A panel counts once
 * (where it first appears); its footnotes count in array order. A withheld
 * panel (paywall) carries `x-footnote-count` instead of its footnotes.
 * Language, reading path and variants never change a number.
 */

// ---------------------------------------------------------------------------
// Input shapes (structural, every field unchecked — manifest or editor data)
// ---------------------------------------------------------------------------

/** A LocalizedString, or a bare string (legacy / editor input). */
export type FootnoteText = Record<string, unknown> | string | null | undefined;

export interface FootnoteSource {
  id?: unknown;
  kind?: unknown;
  text?: FootnoteText;
  url?: unknown;
  sourceId?: unknown;
  locator?: FootnoteText;
  bubbleId?: unknown;
  anchor?: unknown;
}

export interface FootnoteSourceEntry {
  id?: unknown;
  name?: unknown;
  citation?: FootnoteText;
  url?: unknown;
}

export interface FootnotePanel {
  id?: unknown;
  footnotes?: unknown;
  speechBubbles?: unknown;
  'x-footnote-count'?: unknown;
}

export interface FootnotePage {
  layout?: { format?: unknown; placements?: unknown } | null;
  readingOrder?: unknown;
}

export interface FootnoteChapter {
  pages?: unknown;
  panels?: unknown;
}

// ---------------------------------------------------------------------------
// Output shapes
// ---------------------------------------------------------------------------

export type FootnoteKind = 'note' | 'source';

/** Where a footnote's mark sits. `bubble` falls back to `point`, then `corner`, while the bubble is not shown. */
export type FootnotePlace =
  | { type: 'bubble'; bubbleId: string }
  | { type: 'point'; x: number; y: number }
  | { type: 'corner' };

export interface ResolvedFootnote {
  /** The footnote's id (unique in its panel). */
  id: string;
  /** Its number in the chapter (1-based). */
  number: number;
  kind: FootnoteKind;
  /** The cited source's full citation (listed sources only), else ''. Markdown subset. */
  citation: string;
  /** The cited source's short name (listed sources only), else ''. */
  sourceName: string;
  /** The place in the source ('p. 45'), listed sources only, else ''. */
  locator: string;
  /** The note / free-text citation / remark. Markdown subset; '' when none. */
  text: string;
  /** A safe http(s) link: the footnote's, else the cited source's; null when none. */
  url: string | null;
  /** Id of the cited source when it exists in the list, else null. */
  sourceId: string | null;
  /** The mark's place by the stored fields (the view applies the bubble-visibility fallback). */
  place: FootnotePlace;
  /** The place when the bubble is not shown: `point` or `corner`. */
  fallbackPlace: Exclude<FootnotePlace, { type: 'bubble' }>;
}

/** One panel's footnotes in numbering order (collectChapterNotes). */
export interface PanelNotes {
  panelKey: string;
  /** First number of this panel (its footnotes follow consecutively). */
  start: number;
  notes: ResolvedFootnote[];
}

// ---------------------------------------------------------------------------
// Limits (schema / API)
// ---------------------------------------------------------------------------

export const MAX_FOOTNOTES_PER_PANEL = 20;
export const MAX_FOOTNOTE_TEXT = 2000;
export const MAX_FOOTNOTE_LOCATOR = 200;
export const MAX_FOOTNOTE_URL = 2000;
export const MAX_SOURCE_NAME = 80;
export const MAX_SOURCES_PER_WORK = 500;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** An http(s) link a reader may open; anything else (javascript:, mailto:, relative) is not. */
export function isSafeFootnoteUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= MAX_FOOTNOTE_URL && /^https?:\/\/[^\s<>"]+$/i.test(url.trim());
}

const baseLanguage = (locale: string): string => (locale || '').split(/[-_]/)[0].toLowerCase();

/**
 * Text of a LocalizedString in `locale`: exact key → same base language →
 * `fallbackLocale` → its base language → the first non-empty value. A bare
 * string is returned as it is. Empty values never win.
 */
export function localizedFootnoteText(value: FootnoteText, locale: string, fallbackLocale = 'en-US'): string {
  if (typeof value === 'string') return value;
  if (!isObject(value)) return '';
  const entries = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.trim() !== '') as [string, string][];
  if (!entries.length) return '';
  const find = (pred: (key: string) => boolean) => entries.find(([k]) => pred(k))?.[1];
  const lc = (s: string) => (s || '').toLowerCase();
  return (
    find((k) => k === locale) ??
    find((k) => lc(k) === lc(locale)) ??
    find((k) => baseLanguage(k) === baseLanguage(locale)) ??
    find((k) => k === fallbackLocale) ??
    find((k) => baseLanguage(k) === baseLanguage(fallbackLocale)) ??
    entries[0][1]
  );
}

/** Has the footnote anything to show: text in some language, or a source reference? */
export function footnoteHasContent(f: FootnoteSource): boolean {
  if (typeof f.sourceId === 'string' && f.sourceId.trim() !== '') return true;
  const text = f.text;
  if (typeof text === 'string') return text.trim() !== '';
  return isObject(text) && Object.values(text).some((v) => typeof v === 'string' && v.trim() !== '');
}

/**
 * A panel's footnotes that take a number: objects with a string id and some
 * content (a draft without text is not numbered — the manifest builder
 * leaves it out, so editor and reader count alike), in stored order, at
 * most 20.
 */
export function panelFootnotes(panel: FootnotePanel | null | undefined): FootnoteSource[] {
  const list = panel && Array.isArray(panel.footnotes) ? panel.footnotes : [];
  return (list as unknown[])
    .filter((f): f is FootnoteSource => isObject(f) && typeof f['id'] === 'string' && f['id'] !== '' && footnoteHasContent(f as FootnoteSource))
    .slice(0, MAX_FOOTNOTES_PER_PANEL);
}

/** How many numbers a panel takes: its footnotes, or the `x-footnote-count` of a withheld panel. */
export function footnoteSlots(panel: FootnotePanel | null | undefined): number {
  const own = panelFootnotes(panel).length;
  if (own > 0) return own;
  const count = panel ? panel['x-footnote-count'] : undefined;
  return typeof count === 'number' && Number.isInteger(count) && count > 0 ? Math.min(count, MAX_FOOTNOTES_PER_PANEL) : 0;
}

/** Does this panel show (or withhold) any footnote? */
export function panelHasFootnotes(panel: FootnotePanel | null | undefined): boolean {
  return footnoteSlots(panel) > 0;
}

/** Does the manifest have a footnote on any panel or an entry in its source list? */
export function manifestHasFootnotes(manifest: { chapters?: unknown; sources?: unknown } | null | undefined): boolean {
  if (!manifest) return false;
  if (Array.isArray(manifest.sources) && manifest.sources.some((s) => isObject(s))) return true;
  const chapters = Array.isArray(manifest.chapters) ? manifest.chapters : [];
  return chapters.some((c) => isObject(c) && isObject(c['panels'])
    && Object.values(c['panels'] as Record<string, unknown>).some((p) => isObject(p) && panelHasFootnotes(p as FootnotePanel)));
}

/** The format of a page (`layout.format`), or null. */
function pageFormat(page: FootnotePage): string | null {
  const f = page?.layout?.format;
  return typeof f === 'string' && f !== '' ? f : null;
}

/**
 * The pages of a chapter shown for `format` — the player's `pagesForFormat`
 * rule: no format = every page; else the pages of that format plus pages
 * without a format.
 */
export function footnotePagesForFormat(chapter: FootnoteChapter | null | undefined, format: string | null | undefined): FootnotePage[] {
  const pages = (chapter && Array.isArray(chapter.pages) ? chapter.pages : []).filter(isObject) as FootnotePage[];
  if (!format) return pages;
  return pages.filter((p) => {
    const f = pageFormat(p);
    return f === null || f === format;
  });
}

/** Panel refs of a page in reading order: `readingOrder`, else its placements' order. */
function pagePanelRefs(page: FootnotePage): string[] {
  if (Array.isArray(page.readingOrder) && page.readingOrder.length) {
    return (page.readingOrder as unknown[]).filter((r): r is string => typeof r === 'string');
  }
  const placements = page.layout && Array.isArray(page.layout.placements) ? (page.layout.placements as unknown[]) : [];
  return placements
    .filter(isObject)
    .map((p) => p['panelId'])
    .filter((r): r is string => typeof r === 'string');
}

/**
 * The chapter's panel keys in numbering order for `format` (see the file
 * header). A page ref may name a panel by its key or by the panel's own `id`
 * (editor manifests key panels by uuid, `id` is the friendly id).
 */
export function footnotePanelOrder(chapter: FootnoteChapter | null | undefined, format: string | null | undefined): string[] {
  const panels = chapter && isObject(chapter.panels) ? (chapter.panels as Record<string, FootnotePanel>) : {};
  const keys = Object.keys(panels);
  const byId = new Map<string, string>();
  for (const key of keys) {
    const id = panels[key] && typeof panels[key].id === 'string' ? (panels[key].id as string) : '';
    if (id && !(id in panels) && !byId.has(id)) byId.set(id, key);
  }
  const order: string[] = [];
  const seen = new Set<string>();
  for (const page of footnotePagesForFormat(chapter, format)) {
    for (const ref of pagePanelRefs(page)) {
      const key = ref in panels ? ref : byId.get(ref);
      if (key && !seen.has(key)) {
        seen.add(key);
        order.push(key);
      }
    }
  }
  for (const key of keys) {
    if (!seen.has(key)) {
      seen.add(key);
      order.push(key);
    }
  }
  return order;
}

/** Panel key → the number of its first footnote, for every panel that takes numbers. */
export function footnoteStartNumbers(chapter: FootnoteChapter | null | undefined, format: string | null | undefined): Map<string, number> {
  const panels = chapter && isObject(chapter.panels) ? (chapter.panels as Record<string, FootnotePanel>) : {};
  const starts = new Map<string, number>();
  let next = 1;
  for (const key of footnotePanelOrder(chapter, format)) {
    const slots = footnoteSlots(panels[key]);
    if (slots > 0) {
      starts.set(key, next);
      next += slots;
    }
  }
  return starts;
}

/** Source id → source entry, for the entries that have a string id (first one wins). */
export function footnoteSourceIndex(sources: unknown): Map<string, FootnoteSourceEntry> {
  const index = new Map<string, FootnoteSourceEntry>();
  for (const s of Array.isArray(sources) ? sources : []) {
    if (isObject(s) && typeof s['id'] === 'string' && s['id'] !== '' && !index.has(s['id'])) {
      index.set(s['id'], s as FootnoteSourceEntry);
    }
  }
  return index;
}

function bubbleIdsOf(panel: FootnotePanel | null | undefined): Set<string> {
  const ids = new Set<string>();
  for (const b of panel && Array.isArray(panel.speechBubbles) ? panel.speechBubbles : []) {
    if (isObject(b) && typeof b['id'] === 'string') ids.add(b['id']);
  }
  return ids;
}

/** A valid `[x, y]` in 0–1, else null. */
export function footnoteAnchor(anchor: unknown): { x: number; y: number } | null {
  if (!Array.isArray(anchor) || anchor.length !== 2) return null;
  const [x, y] = anchor;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

/**
 * A panel's footnotes ready to show, numbered from `start`. Footnotes with
 * nothing to show (no text and no known source) are left out; their numbers
 * stay taken, so a number never changes between languages.
 */
export function resolveFootnotes(
  panel: FootnotePanel | null | undefined,
  start: number,
  sources: Map<string, FootnoteSourceEntry> | unknown,
  locale: string,
  fallbackLocale = 'en-US',
): ResolvedFootnote[] {
  const index = sources instanceof Map ? (sources as Map<string, FootnoteSourceEntry>) : footnoteSourceIndex(sources);
  const bubbles = bubbleIdsOf(panel);
  const out: ResolvedFootnote[] = [];
  panelFootnotes(panel).forEach((f, i) => {
    const sourceRef = str(f.sourceId);
    const source = sourceRef ? index.get(sourceRef) : undefined;
    const citation = source ? localizedFootnoteText(source.citation, locale, fallbackLocale).trim() : '';
    const text = localizedFootnoteText(f.text, locale, fallbackLocale).trim();
    if (!citation && !text) return;
    const anchor = footnoteAnchor(f.anchor);
    const fallbackPlace: ResolvedFootnote['fallbackPlace'] = anchor ? { type: 'point', ...anchor } : { type: 'corner' };
    const bubbleId = str(f.bubbleId);
    const ownUrl = isSafeFootnoteUrl(f.url) ? f.url.trim() : null;
    const sourceUrl = source && isSafeFootnoteUrl(source.url) ? (source.url as string).trim() : null;
    out.push({
      id: f.id as string,
      number: start + i,
      kind: sourceRef || f.kind === 'source' ? 'source' : 'note',
      citation,
      sourceName: source ? str(source.name).trim() : '',
      locator: source ? localizedFootnoteText(f.locator, locale, fallbackLocale).trim() : '',
      text,
      url: ownUrl ?? sourceUrl,
      sourceId: source ? sourceRef : null,
      place: bubbleId && bubbles.has(bubbleId) ? { type: 'bubble', bubbleId } : fallbackPlace,
      fallbackPlace,
    });
  });
  return out;
}

/** Every panel with footnotes of a chapter, in numbering order, resolved for `locale`. */
export function collectChapterNotes(
  chapter: FootnoteChapter | null | undefined,
  format: string | null | undefined,
  sources: Map<string, FootnoteSourceEntry> | unknown,
  locale: string,
  fallbackLocale = 'en-US',
): PanelNotes[] {
  const panels = chapter && isObject(chapter.panels) ? (chapter.panels as Record<string, FootnotePanel>) : {};
  const index = sources instanceof Map ? (sources as Map<string, FootnoteSourceEntry>) : footnoteSourceIndex(sources);
  const out: PanelNotes[] = [];
  for (const [panelKey, start] of footnoteStartNumbers(chapter, format)) {
    const notes = resolveFootnotes(panels[panelKey], start, index, locale, fallbackLocale);
    if (notes.length) out.push({ panelKey, start, notes });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Text for display and print
// ---------------------------------------------------------------------------

/**
 * A citation followed by its place: "M. Harbour: *Lights*. Example Press,
 * 2019." + "p. 45" → "M. Harbour: *Lights*. Example Press, 2019, p. 45.".
 */
export function joinCitation(citation: string, locator: string): string {
  const c = (citation || '').trim();
  const l = (locator || '').trim();
  if (!l) return c;
  if (!c) return l;
  const endsWithPeriod = /\.\s*$/.test(c);
  return `${c.replace(/[.\s]+$/, '')}, ${l}${endsWithPeriod && !/[.!?]$/.test(l) ? '.' : ''}`;
}

/**
 * The citation line of a footnote: a listed source's citation with its place
 * (`short`: the source's short name when it has one — printed notes, whose
 * full citations are listed once under "Sources"), else ''.
 */
export function footnoteCitationLine(note: ResolvedFootnote, short = false): string {
  if (!note.sourceId) return '';
  const base = short && note.sourceName ? note.sourceName : note.citation;
  return joinCitation(base, note.locator);
}

/** Plain-text summary of a footnote (aria labels, tooltips, excerpts): Markdown markers removed. */
export function footnotePlainText(note: ResolvedFootnote, maxLength = 160): string {
  const parts = [footnoteCitationLine(note, true), note.text].filter((p) => p !== '');
  const plain = parts
    .join(' — ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength - 1).trimEnd()}…` : plain;
}

// ---------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------

/** The label of a mark that stands for several footnotes: "12", or "12+" for more than one. */
export function cornerMarkLabel(numbers: readonly number[]): string {
  if (!numbers.length) return '';
  const first = Math.min(...numbers);
  return numbers.length > 1 ? `${first}+` : String(first);
}

/**
 * Mark height in px for a page whose shorter side is `pageShortSidePx` px:
 * 2.2 % of it; on screen clamped to 16–26 CSS px, in print unclamped
 * (A4 at 794 px → 17.5 px ≈ 4.6 mm).
 */
export function footnoteMarkSize(pageShortSidePx: number, print = false): number {
  const raw = Math.max(0, pageShortSidePx || 0) * 0.022;
  return print ? raw : Math.min(26, Math.max(16, raw));
}

/** Mark width for a label: a circle for one or two characters, wider for longer labels. */
export function footnoteMarkWidth(label: string, size: number): number {
  const n = Math.max(1, (label || '').length);
  return n <= 2 ? size : size + (n - 2) * size * 0.45;
}

/** The minimum hit area of a mark on screen (WCAG 2.2 target size), CSS px. */
export const FOOTNOTE_MARK_MIN_HIT = 24;

/**
 * Clamp a normalized point into a visible window of the panel box (framed
 * placements show only part of the panel). `margin*` keep the mark's half
 * size inside, as fractions of the panel box.
 */
export function clampFootnotePoint(
  x: number,
  y: number,
  win: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: 1, h: 1 },
  marginX = 0,
  marginY = 0,
): { x: number; y: number } {
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return {
    x: clamp(x, win.x + marginX, win.x + win.w - marginX),
    y: clamp(y, win.y + marginY, win.y + win.h - marginY),
  };
}

/**
 * Centre of the corner mark in a frame of `width` × `height` px: bottom-right
 * (bottom-left when `rtl`), inset by `inset` px (the panel border + 6 px).
 */
export function cornerMarkCenter(width: number, height: number, size: number, inset: number, rtl = false): { x: number; y: number } {
  const half = size / 2;
  return {
    x: rtl ? inset + half : Math.max(half, width - inset - half),
    y: Math.max(half, height - inset - half),
  };
}

/**
 * A balloon body's outline, for placing its marks: a rectangle (captions),
 * or the superellipse |x/rx|^n + |y/ry|^n = 1 the balloon engine draws
 * (`exponent` n = 2 + (1 − cornerRadius) · 3; n = 2 is an ellipse).
 */
export type BalloonMarkOutline = { kind: 'rect' } | { kind: 'round'; exponent: number };

/** Balloon types drawn as a box (rectangle, narrator caption, Panel Top captions). */
const RECT_MARK_TYPES = new Set(['rectangle', 'narrator', 'cutTop', 'cutTopRight', 'cutTopLeft']);

/**
 * The outline of a balloon type with its effective corner radius (0–1,
 * default 0.45 like the balloon engine). Thought clouds and shouts grow their
 * bumps and spikes outwards from an ellipse.
 */
export function balloonMarkOutline(balloonType: unknown, cornerRadius?: unknown): BalloonMarkOutline {
  const type = String(balloonType ?? '');
  if (RECT_MARK_TYPES.has(type)) return { kind: 'rect' };
  if (type === 'thought' || type === 'shout') return { kind: 'round', exponent: 2 };
  const r = typeof cornerRadius === 'number' && Number.isFinite(cornerRadius) ? Math.min(1, Math.max(0, cornerRadius)) : 0.45;
  return r === 0 ? { kind: 'rect' } : { kind: 'round', exponent: 2 + (1 - r) * 3 };
}

/** How far a mark reaches into the balloon past its outline, as a share of its radius: over the stroke, short of the lettering. */
export const MARK_OUTLINE_OVERLAP = 0.25;

interface MarkPoint {
  x: number;
  y: number;
}

interface MarkBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Mark centres from the corner on, `count` of them, outside one edge (top, or bottom when `below`). */
function marksFromCorner(body: MarkBox, outline: BalloonMarkOutline, count: number, size: number, rtl: boolean, below: boolean): MarkPoint[] {
  const off = (size / 2) * (1 - MARK_OUTLINE_OVERLAP);
  const step = size * 1.1;
  const out: MarkPoint[] = [];
  if (outline.kind === 'rect') {
    const x0 = rtl ? body.x : body.x + body.width;
    const y = below ? body.y + body.height + off : body.y - off;
    for (let k = 0; k < count; k++) out.push({ x: x0 + (rtl ? 1 : -1) * k * step, y });
    return out;
  }
  // Superellipse: start at the 45° point of the corner, walk along the
  // outline towards the middle of the edge, the mark pushed out along the
  // outline's normal so it only touches the stroke.
  const a = body.width / 2;
  const b = body.height / 2;
  const cx = body.x + a;
  const cy = body.y + b;
  const n = Math.max(1.01, outline.exponent);
  const sh = rtl ? -1 : 1;
  const sv = below ? 1 : -1;
  const at = (u: number): MarkPoint => {
    const c = Math.cos(u);
    const s = Math.sin(u);
    const px = sh * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
    const py = sv * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
    let gx = (Math.sign(px) * Math.pow(Math.abs(px), n - 1)) / (a || 1);
    let gy = (Math.sign(py) * Math.pow(Math.abs(py), n - 1)) / (b || 1);
    const len = Math.hypot(gx, gy) || 1;
    gx /= len;
    gy /= len;
    return { x: cx + a * px + gx * off, y: cy + b * py + gy * off };
  };
  let u = Math.PI / 4;
  let prev = at(u);
  out.push(prev);
  while (out.length < count && u < Math.PI * 2) {
    u += 0.004;
    const p = at(u);
    if (Math.hypot(p.x - prev.x, p.y - prev.y) >= step) {
      out.push(p);
      prev = p;
    }
  }
  while (out.length < count) out.push(prev);
  return out;
}

/**
 * Centres of a balloon's `count` footnote marks (px, the body box's space),
 * in footnote order. The marks sit just outside the body, touching its
 * outline — they cover the stroke, never the lettering — in a row from the
 * top-right corner (top-left when `rtl`) along the top edge, following its
 * curve. The numbers read in the work's direction: left to right, the first
 * footnote is the leftmost and the last sits at the corner; right to left
 * mirrors it. When the row would leave the visible area above (`room.top`,
 * same space: a caption hung from the panel's top edge) it runs along the
 * bottom edge instead, if that fits (`room.bottom`).
 */
export function bubbleMarkRow(
  body: MarkBox,
  outline: BalloonMarkOutline,
  count: number,
  size: number,
  rtl = false,
  room: { top?: number; bottom?: number } = {},
): MarkPoint[] {
  const total = Math.max(0, Math.floor(count));
  if (!total) return [];
  const half = size / 2;
  const top = marksFromCorner(body, outline, total, size, rtl, false).reverse();
  if (room.top === undefined || Math.min(...top.map((p) => p.y)) - half >= room.top - 0.5) return top;
  const bottom = marksFromCorner(body, outline, total, size, rtl, true).reverse();
  if (room.bottom === undefined || Math.max(...bottom.map((p) => p.y)) + half <= room.bottom + 0.5) return bottom;
  return top;
}

/** Centre of the `slot`-th (0-based) of a balloon's `count` marks — see bubbleMarkRow. */
export function bubbleMarkCenter(body: MarkBox, outline: BalloonMarkOutline, slot: number, count: number, size: number, rtl = false): MarkPoint {
  const row = bubbleMarkRow(body, outline, Math.max(count, slot + 1), size, rtl);
  return row[Math.min(row.length - 1, Math.max(0, slot))];
}
