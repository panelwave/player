/**
 * Vertical scroll view (format 1.20): the geometry of the strip.
 *
 * Everything here depends on the strip WIDTH only (concept T2): item heights
 * come from the artwork aspect, the phone crop and the gaps, so a phone's URL
 * bar collapsing (a viewport height change) never relays out the strip. The
 * viewport height enters only the windows (what is mounted, what preloads)
 * and the reading line.
 */
import type { FormatView, NormalizedRect, OutputPreset } from '../types';

/** The strip never gets wider than this (CSS px); wider containers centre it. */
export const SCROLL_MAX_STRIP_WIDTH = 800;
/** A small phone crop must not blow a panel up into a wall. */
export const SCROLL_MAX_CROP_ZOOM = 3;
/** Format default of `FormatPreset.scrollGap` (share of the strip width). */
export const SCROLL_DEFAULT_GAP = 0.05;
/** Schema bounds of `FormatPreset.scrollGap` and `PanelFormatView.scrollGapBefore`. */
export const SCROLL_MAX_GAP = 0.5;
export const SCROLL_MAX_GAP_BEFORE = 2;
/** Chapter divider: half the strip width, at least this many px. */
export const SCROLL_CHAPTER_HEIGHT_SHARE = 0.5;
export const SCROLL_CHAPTER_MIN_HEIGHT = 160;
/** The reading line, as a share of the viewport height from its top. */
export const SCROLL_READING_LINE = 0.4;
/** Mounted window: this many viewport heights above the viewport and below it. */
export const SCROLL_MOUNT_ABOVE = 1.5;
export const SCROLL_MOUNT_BELOW = 2.5;
/** At most this many panel items are mounted at once. */
export const SCROLL_MAX_MOUNTED_PANELS = 14;
/** Images are preloaded down to this many viewport heights below the viewport. */
export const SCROLL_PRELOAD_BELOW = 6;
/** The path is extended while less than this many viewport heights of content lie below the viewport. */
export const SCROLL_LOOK_AHEAD = 4;

/** The strip's width in a container: the container's, at most {@link SCROLL_MAX_STRIP_WIDTH}. */
export function scrollStripWidth(containerWidth: number): number {
  if (!(containerWidth > 0)) return 0;
  return Math.min(Math.floor(containerWidth), SCROLL_MAX_STRIP_WIDTH);
}

function usableRect(rect: NormalizedRect | null | undefined): NormalizedRect | null {
  if (!rect) return null;
  const { x, y, w, h } = rect;
  if (![x, y, w, h].every((v) => Number.isFinite(v)) || w <= 0 || h <= 0) return null;
  const cx = Math.min(1, Math.max(0, x));
  const cy = Math.min(1, Math.max(0, y));
  const cw = Math.min(w, 1 - cx);
  const ch = Math.min(h, 1 - cy);
  return cw > 0 && ch > 0 ? { x: cx, y: cy, w: cw, h: ch } : null;
}

/**
 * The phone crop scroll view uses for a panel: the home format's
 * `minimalFocusRect`, else `mobile-portrait`'s, else none (the whole panel).
 */
export function scrollCropRect(
  formatViews: Record<string, FormatView> | null | undefined,
  homeFormat: string
): NormalizedRect | null {
  if (!formatViews) return null;
  return usableRect(formatViews[homeFormat]?.minimalFocusRect) ?? usableRect(formatViews['mobile-portrait']?.minimalFocusRect);
}

/** A panel in the strip: its box (the panel, which layers and balloons are normalized to) and the window shown of it. */
export interface ScrollPanelGeometry {
  /** Horizontal zoom of the crop (1 = the panel fills the strip width). */
  zoom: number;
  /** The panel box, CSS px. `boxHeight` is the item's height: the strip never crops vertically. */
  boxWidth: number;
  boxHeight: number;
  /** Left edge of the window inside the box, CSS px (the box is shifted left by this). */
  windowX: number;
  /** The window in fractions of the box — the `visibleX/Y/W/H` inputs of balloons and footnote marks. */
  visible: NormalizedRect;
}

/**
 * The crop rule (concept §6.2). A panel fills the strip width; with a phone
 * crop it is enlarged until the crop fills the width (at most
 * {@link SCROLL_MAX_CROP_ZOOM}×) and cut at the sides only, the window
 * centred on the crop as far as the box allows.
 */
export function scrollPanelGeometry(
  stripWidth: number,
  aspect: number,
  rect: NormalizedRect | null | undefined
): ScrollPanelGeometry {
  const W = stripWidth > 0 ? stripWidth : 0;
  const A = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
  const r = usableRect(rect);
  const zoom = r ? Math.min(SCROLL_MAX_CROP_ZOOM, Math.max(1, 1 / r.w)) : 1;
  const boxWidth = W * zoom;
  const boxHeight = boxWidth / A;
  const centre = r ? (r.x + r.w / 2) * boxWidth : boxWidth / 2;
  const windowX = boxWidth > W ? Math.min(boxWidth - W, Math.max(0, centre - W / 2)) : 0;
  const visible: NormalizedRect = boxWidth > 0
    ? { x: windowX / boxWidth, y: 0, w: W / boxWidth, h: 1 }
    : { x: 0, y: 0, w: 1, h: 1 };
  return { zoom, boxWidth, boxHeight, windowX, visible };
}

/** The work's gap between items as a share of the strip width (`scrollGap`, clamped to the schema range). */
export function scrollGapShare(preset: OutputPreset | null | undefined): number {
  const gap = preset?.scrollGap;
  return typeof gap === 'number' && Number.isFinite(gap) ? Math.min(SCROLL_MAX_GAP, Math.max(0, gap)) : SCROLL_DEFAULT_GAP;
}

/**
 * The gap above a panel as a share of the strip width: its own
 * `scrollGapBefore` (home format's entry, else mobile-portrait's), else the
 * work's gap.
 */
export function scrollPanelGapShare(
  formatViews: Record<string, FormatView> | null | undefined,
  homeFormat: string,
  workGap: number
): number {
  const own = formatViews?.[homeFormat]?.scrollGapBefore ?? formatViews?.['mobile-portrait']?.scrollGapBefore;
  return typeof own === 'number' && Number.isFinite(own) ? Math.min(SCROLL_MAX_GAP_BEFORE, Math.max(0, own)) : workGap;
}

/** Height of a chapter divider in a strip of this width. */
export function scrollChapterHeight(stripWidth: number): number {
  return Math.max(SCROLL_CHAPTER_MIN_HEIGHT, stripWidth * SCROLL_CHAPTER_HEIGHT_SHARE);
}

/** One item for the layout: its height and the gap above it (both CSS px). */
export interface ScrollLayoutSize {
  height: number;
  gapBefore: number;
}

/** Index range `[start, end)` of items. */
export interface ScrollRange {
  start: number;
  end: number;
}

/**
 * Where the reading line is inside an item: the item's key and the line's
 * offset from the item's top as a share of its height (can exceed 1 when the
 * line is in the gap below it). Restores the place after a relayout.
 */
export interface ScrollAnchor {
  key: string;
  fraction: number;
}

const finite = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

/**
 * Tops and heights of the strip's items. The first item sits at 0 (its gap is
 * ignored); every other item sits its gap below the previous one. Lookups are
 * binary searches over the tops — no DOM measurement while scrolling.
 */
export class ScrollLayout {
  private heights: number[] = [];
  private gaps: number[] = [];
  private tops: number[] = [];
  private total = 0;

  constructor(sizes: readonly ScrollLayoutSize[] = []) {
    this.replaceFrom(0, sizes);
  }

  get length(): number {
    return this.heights.length;
  }

  /** Height of the whole strip, CSS px. */
  get totalHeight(): number {
    return this.total;
  }

  topOf(index: number): number {
    return this.tops[index] ?? this.total;
  }

  heightOf(index: number): number {
    return this.heights[index] ?? 0;
  }

  bottomOf(index: number): number {
    return this.topOf(index) + this.heightOf(index);
  }

  /** Append items at the end. */
  append(sizes: readonly ScrollLayoutSize[]): void {
    this.replaceFrom(this.heights.length, sizes);
  }

  /** Drop every item from `index` on and append `sizes` there (a cut, a re-plan). */
  replaceFrom(index: number, sizes: readonly ScrollLayoutSize[]): void {
    const at = Math.max(0, Math.min(index, this.heights.length));
    this.heights.length = at;
    this.gaps.length = at;
    for (const size of sizes) {
      this.heights.push(finite(size.height));
      this.gaps.push(finite(size.gapBefore));
    }
    this.recomputeFrom(at);
  }

  /** Insert items at the start (an earlier chapter); returns how far everything moved down. */
  prepend(sizes: readonly ScrollLayoutSize[]): number {
    if (!sizes.length) return 0;
    const hadItems = this.heights.length > 0;
    this.heights.unshift(...sizes.map((s) => finite(s.height)));
    this.gaps.unshift(...sizes.map((s) => finite(s.gapBefore)));
    this.recomputeFrom(0);
    return hadItems ? this.topOf(sizes.length) : this.total;
  }

  /** Change one item's height (a measured card, a corrected panel); returns the change in px. */
  setHeight(index: number, height: number): number {
    if (index < 0 || index >= this.heights.length) return 0;
    const next = finite(height);
    const delta = next - this.heights[index];
    if (delta === 0) return 0;
    this.heights[index] = next;
    this.recomputeFrom(index + 1);
    return delta;
  }

  /** The item at `y`: the last item whose top is at or above it (a gap belongs to the item above). -1 when empty. */
  itemAt(y: number): number {
    const n = this.tops.length;
    if (!n) return -1;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.tops[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Items that intersect `[top, bottom)` (an item's gap does not count as part of it). */
  rangeFor(top: number, bottom: number): ScrollRange {
    const n = this.tops.length;
    if (!n || !(bottom > top)) return { start: 0, end: 0 };
    let start = Math.max(0, this.itemAt(top));
    if (this.bottomOf(start) <= top) start++;
    // First item that starts at or below `bottom`.
    let lo = start;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.tops[mid] < bottom) lo = mid + 1;
      else hi = mid;
    }
    return start < lo ? { start, end: lo } : { start: lo, end: lo };
  }

  private recomputeFrom(index: number): void {
    const n = this.heights.length;
    this.tops.length = n;
    for (let i = index; i < n; i++) {
      this.tops[i] = i === 0 ? 0 : this.tops[i - 1] + this.heights[i - 1] + this.gaps[i];
    }
    this.total = n ? this.tops[n - 1] + this.heights[n - 1] : 0;
  }
}

/** The reading line's y in strip coordinates. */
export function scrollReadingLine(scrollTop: number, viewportHeight: number): number {
  return scrollTop + viewportHeight * SCROLL_READING_LINE;
}

/** The anchor at the reading line; null for an empty strip. */
export function scrollAnchorAt(layout: ScrollLayout, keys: readonly string[], scrollTop: number, viewportHeight: number): ScrollAnchor | null {
  const line = scrollReadingLine(scrollTop, viewportHeight);
  const index = layout.itemAt(line);
  if (index < 0 || !keys[index]) return null;
  const height = layout.heightOf(index);
  return { key: keys[index], fraction: height > 0 ? (line - layout.topOf(index)) / height : 0 };
}

/** The scrollTop that puts the anchor back under the reading line (after a relayout); null when its item is gone. */
export function scrollTopForAnchor(
  layout: ScrollLayout,
  keys: readonly string[],
  anchor: ScrollAnchor,
  viewportHeight: number
): number | null {
  const index = keys.indexOf(anchor.key);
  if (index < 0 || index >= layout.length) return null;
  const line = layout.topOf(index) + anchor.fraction * layout.heightOf(index);
  const max = Math.max(0, layout.totalHeight - viewportHeight);
  return Math.min(max, Math.max(0, line - viewportHeight * SCROLL_READING_LINE));
}

/**
 * Items to mount for a viewport: those within {@link SCROLL_MOUNT_ABOVE}
 * viewport heights above it and {@link SCROLL_MOUNT_BELOW} below it, with at
 * most `maxPanels` panel items — trimmed from the end farther from `centre`
 * (the current item).
 */
export function scrollMountRange(
  layout: ScrollLayout,
  scrollTop: number,
  viewportHeight: number,
  isPanel: (index: number) => boolean,
  centre: number,
  maxPanels = SCROLL_MAX_MOUNTED_PANELS
): ScrollRange {
  const range = layout.rangeFor(
    scrollTop - viewportHeight * SCROLL_MOUNT_ABOVE,
    scrollTop + viewportHeight * (1 + SCROLL_MOUNT_BELOW)
  );
  let { start, end } = range;
  const count = (): number => {
    let n = 0;
    for (let i = start; i < end; i++) if (isPanel(i)) n++;
    return n;
  };
  let panels = count();
  const c = Math.min(Math.max(centre, start), Math.max(start, end - 1));
  while (panels > maxPanels && end > start) {
    // Trim the side with more items beyond the centre.
    if (end - 1 - c >= c - start) {
      end--;
      if (isPanel(end)) panels--;
    } else {
      if (isPanel(start)) panels--;
      start++;
    }
  }
  return { start, end };
}

/** Items whose images to preload: from the viewport's bottom down to {@link SCROLL_PRELOAD_BELOW} viewport heights. */
export function scrollPreloadRange(layout: ScrollLayout, scrollTop: number, viewportHeight: number): ScrollRange {
  const bottom = scrollTop + viewportHeight;
  return layout.rangeFor(bottom, bottom + viewportHeight * SCROLL_PRELOAD_BELOW);
}

/** True while less than {@link SCROLL_LOOK_AHEAD} viewport heights of content lie below the viewport. */
export function scrollNeedsMore(layout: ScrollLayout, scrollTop: number, viewportHeight: number): boolean {
  return layout.totalHeight - (scrollTop + viewportHeight) < viewportHeight * SCROLL_LOOK_AHEAD;
}
