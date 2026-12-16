import { ViewportComponent } from '../components/viewport/viewport.component';
import {
  ScrollLayout,
  SCROLL_MAX_STRIP_WIDTH,
  scrollAnchorAt,
  scrollChapterHeight,
  scrollCropRect,
  scrollGapShare,
  scrollMountRange,
  scrollNeedsMore,
  scrollPanelGapShare,
  scrollPanelGeometry,
  scrollPreloadRange,
  scrollStripWidth,
  scrollTopForAnchor,
} from './scroll-layout';

describe('scroll-layout', () => {
  it('strip width: the container, at most 800 px', () => {
    expect(scrollStripWidth(390)).toBe(390);
    expect(scrollStripWidth(390.7)).toBe(390);
    expect(scrollStripWidth(1180)).toBe(SCROLL_MAX_STRIP_WIDTH);
    expect(scrollStripWidth(0)).toBe(0);
  });

  describe('scrollCropRect', () => {
    const rect = { x: 0.2, y: 0, w: 0.5, h: 1 };
    it('reads the home format, else mobile-portrait', () => {
      expect(scrollCropRect({ 'tablet-portrait': { minimalFocusRect: rect } }, 'tablet-portrait')).toEqual(rect);
      expect(scrollCropRect({ 'mobile-portrait': { minimalFocusRect: rect } }, 'tablet-portrait')).toEqual(rect);
      expect(scrollCropRect({ 'flex-landscape': { minimalFocusRect: rect } }, 'mobile-portrait')).toBeNull();
      expect(scrollCropRect(undefined, 'mobile-portrait')).toBeNull();
    });
    it('ignores unusable rects and clamps the rest to the panel', () => {
      expect(scrollCropRect({ 'mobile-portrait': { minimalFocusRect: { x: 0, y: 0, w: 0, h: 1 } } }, 'mobile-portrait')).toBeNull();
      const clamped = scrollCropRect({ 'mobile-portrait': { minimalFocusRect: { x: 0.8, y: 0, w: 0.5, h: 1 } } }, 'mobile-portrait')!;
      expect(clamped.x).toBe(0.8);
      expect(clamped.w).toBeCloseTo(0.2, 9);
    });
  });

  describe('scrollPanelGeometry (the crop rule)', () => {
    it('without a crop the panel fills the strip width, whole', () => {
      const g = scrollPanelGeometry(390, 16 / 9, null);
      expect(g.zoom).toBe(1);
      expect(g.boxWidth).toBe(390);
      expect(g.boxHeight).toBeCloseTo(390 / (16 / 9), 6);
      expect(g.windowX).toBe(0);
      expect(g.visible).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    });

    it('a crop zooms until it fills the width and centres the window on it', () => {
      const g = scrollPanelGeometry(400, 2, { x: 0.25, y: 0, w: 0.5, h: 1 });
      expect(g.zoom).toBe(2);
      expect(g.boxWidth).toBe(800);
      expect(g.boxHeight).toBe(400);
      expect(g.windowX).toBe(200);
      expect(g.visible).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
    });

    it('the window stays inside the box when the crop sits at an edge', () => {
      const left = scrollPanelGeometry(400, 2, { x: 0, y: 0, w: 0.4, h: 1 });
      expect(left.windowX).toBe(0);
      const right = scrollPanelGeometry(400, 2, { x: 0.7, y: 0, w: 0.3, h: 1 });
      expect(right.windowX).toBeCloseTo(right.boxWidth - 400, 6);
      expect(right.visible.x + right.visible.w).toBeCloseTo(1, 6);
    });

    it('the zoom is capped at 3x and never below 1x', () => {
      expect(scrollPanelGeometry(390, 2, { x: 0.45, y: 0.4, w: 0.1, h: 0.1 }).zoom).toBe(3);
      expect(scrollPanelGeometry(390, 2, { x: 0, y: 0, w: 1, h: 1 }).zoom).toBe(1);
    });

    it('there is no vertical crop: the item is as tall as the box', () => {
      const g = scrollPanelGeometry(390, 16 / 9, { x: 0.3, y: 0.3, w: 0.4, h: 0.2 });
      expect(g.visible.y).toBe(0);
      expect(g.visible.h).toBe(1);
      expect(g.boxHeight).toBeCloseTo(g.boxWidth / (16 / 9), 6);
    });

    it('panels without dimensions are laid out at 16:9', () => {
      expect(scrollPanelGeometry(390, 0, null).boxHeight).toBeCloseTo(390 / (16 / 9), 6);
    });

    it('equals phone panel view’s box for a wide panel (the two views show the same picture)', () => {
      // Phone portrait viewport, wide panels with a phone crop: panel view sizes
      // the box with fitBox(vw / r.w, vh / r.h, A).
      const vw = 390;
      const vh = 760;
      for (const [aspect, rect] of [
        [16 / 9, { x: 0.3, y: 0, w: 0.5, h: 1 }],
        [2.4, { x: 0.1, y: 0.1, w: 0.6, h: 0.8 }],
        [1.5, { x: 0.25, y: 0, w: 0.7, h: 1 }],
      ] as const) {
        const panelView = ViewportComponent.fitBox(vw / rect.w, vh / rect.h, aspect)!;
        const strip = scrollPanelGeometry(vw, aspect, rect);
        expect(Math.abs(strip.boxWidth - panelView.width)).toBeLessThanOrEqual(1);
        expect(Math.abs(strip.boxHeight - panelView.height)).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('gaps', () => {
    it('the work gap defaults to 0.05 and is clamped to 0–0.5', () => {
      expect(scrollGapShare(undefined)).toBe(0.05);
      expect(scrollGapShare({ scrollGap: 0 })).toBe(0);
      expect(scrollGapShare({ scrollGap: 0.15 })).toBe(0.15);
      expect(scrollGapShare({ scrollGap: 3 })).toBe(0.5);
    });

    it('a panel gap overrides the work gap (home format, else mobile-portrait), clamped to 0–2', () => {
      expect(scrollPanelGapShare(undefined, 'mobile-portrait', 0.05)).toBe(0.05);
      expect(scrollPanelGapShare({ 'mobile-portrait': { scrollGapBefore: 0.6 } }, 'mobile-portrait', 0.05)).toBe(0.6);
      expect(scrollPanelGapShare({ 'mobile-portrait': { scrollGapBefore: 0.6 } }, 'tablet-portrait', 0.05)).toBe(0.6);
      expect(scrollPanelGapShare({ 'mobile-portrait': { scrollGapBefore: 0.6 }, 'tablet-portrait': { scrollGapBefore: 0.2 } }, 'tablet-portrait', 0.05)).toBe(0.2);
      expect(scrollPanelGapShare({ 'mobile-portrait': { scrollGapBefore: 9 } }, 'mobile-portrait', 0.05)).toBe(2);
      expect(scrollPanelGapShare({ 'mobile-portrait': { scrollGapBefore: 0 } }, 'mobile-portrait', 0.05)).toBe(0);
    });
  });

  it('chapter dividers are half the strip width, at least 160 px', () => {
    expect(scrollChapterHeight(390)).toBe(195);
    expect(scrollChapterHeight(240)).toBe(160);
    expect(scrollChapterHeight(800)).toBe(400);
  });

  describe('ScrollLayout', () => {
    // Heights 100, 200, 300 with gaps of 10 (the first gap is ignored).
    const make = (): ScrollLayout =>
      new ScrollLayout([
        { height: 100, gapBefore: 10 },
        { height: 200, gapBefore: 10 },
        { height: 300, gapBefore: 10 },
      ]);

    it('tops and total height', () => {
      const l = make();
      expect([l.topOf(0), l.topOf(1), l.topOf(2)]).toEqual([0, 110, 320]);
      expect(l.totalHeight).toBe(620);
      expect(new ScrollLayout().totalHeight).toBe(0);
    });

    it('itemAt: a gap belongs to the item above', () => {
      const l = make();
      expect(l.itemAt(-5)).toBe(0);
      expect(l.itemAt(50)).toBe(0);
      expect(l.itemAt(105)).toBe(0);
      expect(l.itemAt(110)).toBe(1);
      expect(l.itemAt(9999)).toBe(2);
      expect(new ScrollLayout().itemAt(0)).toBe(-1);
    });

    it('rangeFor: the items intersecting a band', () => {
      const l = make();
      expect(l.rangeFor(0, 50)).toEqual({ start: 0, end: 1 });
      expect(l.rangeFor(105, 109)).toEqual({ start: 1, end: 1 });
      expect(l.rangeFor(50, 120)).toEqual({ start: 0, end: 2 });
      expect(l.rangeFor(100, 320)).toEqual({ start: 1, end: 2 });
      expect(l.rangeFor(-1000, 10000)).toEqual({ start: 0, end: 3 });
      expect(l.rangeFor(700, 900)).toEqual({ start: 3, end: 3 });
      expect(l.rangeFor(50, 50)).toEqual({ start: 0, end: 0 });
    });

    it('append, replaceFrom, setHeight and prepend', () => {
      const l = make();
      l.append([{ height: 50, gapBefore: 20 }]);
      expect(l.topOf(3)).toBe(640);
      expect(l.totalHeight).toBe(690);

      l.replaceFrom(1, [{ height: 40, gapBefore: 0 }]);
      expect(l.length).toBe(2);
      expect(l.totalHeight).toBe(140);

      expect(l.setHeight(0, 150)).toBe(50);
      expect(l.topOf(1)).toBe(150);
      expect(l.setHeight(0, 150)).toBe(0);

      const moved = l.prepend([{ height: 80, gapBefore: 0 }, { height: 20, gapBefore: 5 }]);
      // The old first item now starts below the prepended two plus its own gap (10).
      expect(moved).toBe(80 + 5 + 20 + 10);
      expect(l.topOf(2)).toBe(moved);
    });
  });

  describe('anchors', () => {
    const keys = ['a', 'b', 'c'];
    const layout = (h: number): ScrollLayout =>
      new ScrollLayout([
        { height: 500, gapBefore: 0 },
        { height: h, gapBefore: 20 },
        { height: 500, gapBefore: 20 },
      ]);

    it('restores the place under the reading line after a relayout', () => {
      const before = layout(400);
      const vh = 800;
      const scrollTop = 450; // reading line at 450 + 320 = 770 → item b (top 520), 250 px in
      const anchor = scrollAnchorAt(before, keys, scrollTop, vh)!;
      expect(anchor.key).toBe('b');
      expect(anchor.fraction).toBeCloseTo(250 / 400, 6);

      // Item b doubles in height (a wider strip): the line stays at the same share of b.
      const after = layout(800);
      const top = scrollTopForAnchor(after, keys, anchor, vh)!;
      expect(top + vh * 0.4).toBeCloseTo(after.topOf(1) + 0.625 * 800, 6);
    });

    it('a gone anchor gives null; scrollTop is clamped', () => {
      const l = layout(400);
      expect(scrollTopForAnchor(l, keys, { key: 'x', fraction: 0 }, 800)).toBeNull();
      expect(scrollTopForAnchor(l, keys, { key: 'a', fraction: 0 }, 800)).toBe(0);
      expect(scrollAnchorAt(new ScrollLayout(), [], 0, 800)).toBeNull();
    });
  });

  describe('windows', () => {
    // 40 items of 100 px, no gaps.
    const l = new ScrollLayout(Array.from({ length: 40 }, () => ({ height: 100, gapBefore: 0 })));

    it('mount range: 1.5 viewport heights above, 2.5 below', () => {
      // viewport 1000..1400 (vh 400): mount 400 .. 2400
      const r = scrollMountRange(l, 1000, 400, () => false, 10);
      expect(r).toEqual({ start: 4, end: 24 });
    });

    it('mount range: at most 14 panels, trimmed away from the current item', () => {
      const r = scrollMountRange(l, 1000, 400, () => true, 12);
      expect(r.end - r.start).toBe(14);
      expect(r.start).toBeLessThanOrEqual(12);
      expect(r.end).toBeGreaterThan(12);
    });

    it('preload range: from the viewport bottom down to 6 viewport heights', () => {
      expect(scrollPreloadRange(l, 1000, 400)).toEqual({ start: 14, end: 38 });
    });

    it('needs more while less than 4 viewport heights lie below', () => {
      expect(scrollNeedsMore(l, 0, 400)).toBeFalse(); // 3600 below
      expect(scrollNeedsMore(l, 2100, 400)).toBeTrue(); // 1500 below
    });
  });
});
