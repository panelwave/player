/**
 * Scroll text reading layout (format 1.16, `ScrollTextLayer.layout: "reading"`):
 * a page of text. The text size follows the page format (like a book page,
 * not the widget box), a column holds at most ~70 characters, and a landscape
 * box gets two columns when two readable columns fit side by side.
 *
 * Pure and dependency-free: the CMS copies this file for its editor preview
 * (panelwave-cms: npm run sync:markdown).
 */

/** The text style size the reading sizes are for: 10.5 pt = 14 px on an A4 page. */
export const READING_BASE_PT = 10.5;

/**
 * Body text size in px of the page's format frame (A4 portrait 794 × 1123,
 * Desktop 1920 × 1080, …) for a 10.5 pt text style: book size on paper,
 * screen reading size on phones, tablets and monitors (a page is shown about
 * 1:1 on its device).
 */
const READING_FRAME_PX: Readonly<Record<string, number>> = {
  'mobile-portrait': 16,
  'tablet-portrait': 18,
  square: 18,
  'a4-portrait': 14,
  'a4-landscape': 14,
  'us-portrait': 14,
  'us-landscape': 14,
  'flex-landscape': 17,
  'desktop-landscape': 20,
  'video-16-9': 20,
  'bigscreen-landscape': 40,
};

/** At most ~70 characters per line (a column is at most this many em wide). */
export const READING_MEASURE_EM = 33;
/** Two columns need at least this width each (~42 characters). */
export const READING_MIN_COLUMN_EM = 20;
/** Space between the two columns. */
export const READING_COLUMN_GAP_EM = 2.5;
/** Screen: two columns that do not fit shrink to this (70 % of the reading size) before they fall back to one scrolling column. */
export const READING_MIN_SHRINK = 0.7;

/**
 * Body text size (px of the page's format frame) for a 10.5 pt style. Unknown
 * formats: from the frame's shorter side (1080 → 20, 2160 → 40), 14–40.
 */
export function readingTextFramePx(format: string | null | undefined, frame: { width: number; height: number }): number {
  const known = format ? READING_FRAME_PX[format] : undefined;
  if (known) return known;
  const short = Math.min(frame.width, frame.height);
  if (!(short > 0)) return 16;
  return Math.min(40, Math.max(14, Math.round(short / 54)));
}

/** Font scale of a text style in the reading layout (`sizePt` relative to 10.5 pt; no size = 1). */
export function readingStyleRatio(sizePt: number | null | undefined): number {
  return typeof sizePt === 'number' && sizePt > 0 ? sizePt / READING_BASE_PT : 1;
}

export interface ReadingColumns {
  columns: 1 | 2;
  /** Width of the text block in px (centred in the box). */
  width: number;
  /** Gap between the columns in px. */
  gap: number;
}

/**
 * The columns of a reading-layout text in a box (px) at a font size (px):
 * two when the box is landscape and two columns of READING_MIN_COLUMN_EM fit,
 * each at most READING_MEASURE_EM wide; otherwise one column of at most
 * READING_MEASURE_EM (the full width on a phone). `maxColumns: 1` forces one.
 */
export function readingColumns(box: { width: number; height: number }, fontPx: number, maxColumns: 1 | 2 = 2): ReadingColumns {
  const em = fontPx > 0 ? fontPx : 16;
  const gap = READING_COLUMN_GAP_EM * em;
  const measure = READING_MEASURE_EM * em;
  const width = Math.max(0, box.width);
  if (maxColumns === 2 && box.width > box.height && width >= 2 * READING_MIN_COLUMN_EM * em + gap) {
    const column = Math.min(measure, (width - gap) / 2);
    return { columns: 2, width: 2 * column + gap, gap };
  }
  return { columns: 1, width: Math.min(width, measure), gap };
}
