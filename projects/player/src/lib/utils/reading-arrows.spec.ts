// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/reading-arrows.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import {
  DEFAULT_READING_ARROW_STYLE,
  layoutReadingArrows,
  pageReadingArrows,
  panelOrder,
  readReadingArrows,
  readingArrowLength,
  readingArrowOffset,
  readingArrowPlacement,
  readingArrowShape,
  resolveReadingArrowStyle,
  type ArrowFrame,
  type ArrowPage,
  type ReadingArrowStyle,
} from './reading-arrows';

const A4 = { width: 800, height: 1000 };

const frame = (panelId: string, x: number, y: number, width: number, height: number, extra: Partial<ArrowFrame> = {}): ArrowFrame => ({
  panelId,
  x,
  y,
  width,
  height,
  ...extra,
});

/** Two stacked panels beside a tall one, a wide one below (the layout of the concept's §1). */
const textbook = (extra: Partial<ArrowPage> = {}): ArrowPage => ({
  size: A4,
  frames: [frame('p1', 40, 40, 350, 300), frame('p2', 40, 360, 350, 300), frame('p3', 410, 40, 350, 620), frame('p4', 40, 680, 720, 280)],
  readingOrder: ['p1', 'p2', 'p3', 'p4'],
  ...extra,
});

const style = (patch: Partial<ReadingArrowStyle> = {}): ReadingArrowStyle => ({ ...DEFAULT_READING_ARROW_STYLE, ...patch });

/** Absolute points of a path made of M / L commands. */
const pointsOf = (d: string): [number, number][] =>
  d
    .replace(/^M|Z$/g, '')
    .split('L')
    .map((pair) => pair.split(' ').map(Number) as [number, number]);

describe('reading-arrows', () => {
  describe('panelOrder', () => {
    it("follows the page's readingOrder", () => {
      expect(panelOrder(textbook({ readingOrder: ['p3', 'p1', 'p2', 'p4'] }))).toEqual(['p3', 'p1', 'p2', 'p4']);
    });

    it('falls back to the order of the placements', () => {
      expect(panelOrder(textbook({ readingOrder: undefined }))).toEqual(['p1', 'p2', 'p3', 'p4']);
      expect(panelOrder(textbook({ readingOrder: [] }))).toEqual(['p1', 'p2', 'p3', 'p4']);
    });

    it('leaves out panels that are not placed on the page, and repeats', () => {
      expect(panelOrder(textbook({ readingOrder: ['p1', 'ghost', 'p2', 'p1'] }))).toEqual(['p1', 'p2']);
    });
  });

  describe('readReadingArrows', () => {
    it('keeps the fields an arrow may have and drops the rest', () => {
      expect(readReadingArrows([{ from: 'p1', offset: [0.1, -0.2], angle: 45, scale: 2, color: 'red' }])).toEqual([
        { from: 'p1', offset: [0.1, -0.2], angle: 45, scale: 2 },
      ]);
    });

    it('treats invalid values as absent, field by field, and clamps numbers', () => {
      expect(readReadingArrows([{ from: 'p1', offset: [0.1], angle: 'up', scale: null }])).toEqual([{ from: 'p1' }]);
      expect(readReadingArrows([{ from: 'p1', offset: [9, -9], angle: 400, scale: 99 }])).toEqual([
        { from: 'p1', offset: [1, -1], angle: 180, scale: 3 },
      ]);
    });

    it('keeps the first of two entries for one panel and skips entries without a panel', () => {
      expect(readReadingArrows([{ from: 'p1', scale: 2 }, { from: 'p1' }, {}, null, 'p2', { from: '' }])).toEqual([{ from: 'p1', scale: 2 }]);
    });

    it('reads anything that is no list as no arrows', () => {
      expect(readReadingArrows(undefined)).toEqual([]);
      expect(readReadingArrows({ from: 'p1' })).toEqual([]);
    });
  });

  describe('pageReadingArrows', () => {
    const links = (page: ArrowPage, branch?: Parameters<typeof pageReadingArrows>[1]) =>
      pageReadingArrows(page, branch).map((l) => `${l.from}>${l.to}`);

    it('leads to the next panel of the order', () => {
      expect(links(textbook({ readingArrows: [{ from: 'p1' }, { from: 'p2' }] }))).toEqual(['p1>p2', 'p2>p3']);
    });

    it('follows when the order changes', () => {
      expect(links(textbook({ readingOrder: ['p1', 'p3', 'p2', 'p4'], readingArrows: [{ from: 'p1' }] }))).toEqual(['p1>p3']);
    });

    it('draws nothing for the last panel and for a panel that is not on the page', () => {
      expect(links(textbook({ readingArrows: [{ from: 'p4' }, { from: 'ghost' }] }))).toEqual([]);
    });

    describe('on a branching page', () => {
      // p1 is the choice, p2 and p3 its options, p4 where they meet again.
      const page = textbook({ readingArrows: [{ from: 'p1' }, { from: 'p2' }, { from: 'p3' }] });
      const sets = (unchosen: string[], hidden: string[]) => ({ unchosen: new Set(unchosen), hidden: new Set(hidden) });

      it('shows no arrow towards a branch while the choice is open', () => {
        expect(links(page, sets([], ['p2', 'p3']))).toEqual([]);
      });

      it('skips the panel the reader decided against', () => {
        expect(links(page, sets(['p2'], ['p2']))).toEqual(['p1>p3', 'p3>p4']);
        expect(links(page, sets(['p3'], ['p3']))).toEqual(['p1>p2', 'p2>p4']);
      });

      it('draws every arrow without branch sets (editor, print)', () => {
        expect(links(page)).toEqual(['p1>p2', 'p2>p3', 'p3>p4']);
      });
    });
  });

  describe('resolveReadingArrowStyle', () => {
    it('fills in the format defaults', () => {
      expect(resolveReadingArrowStyle(undefined)).toEqual({
        shape: 'arrow',
        line: 'clean',
        size: 3.5,
        color: '#ffffff',
        outlineColor: '#000000',
        outlineWidth: 2,
      });
    });

    it('treats empty and invalid values as unset, field by field', () => {
      expect(
        resolveReadingArrowStyle({ shape: 'star', line: '', size: '', color: 'white', outlineColor: '', outlineWidth: 'thick' }),
      ).toEqual(DEFAULT_READING_ARROW_STYLE);
      expect(resolveReadingArrowStyle({ shape: 'chevron', size: 'big' })).toEqual(style({ shape: 'chevron' }));
    });

    it('accepts numeric strings and clamps the ranges', () => {
      expect(resolveReadingArrowStyle({ size: '5', outlineWidth: 99 })).toEqual(style({ size: 5, outlineWidth: 10 }));
      expect(resolveReadingArrowStyle({ size: 0.1, outlineWidth: -3 })).toEqual(style({ size: 1, outlineWidth: 0 }));
    });
  });

  describe('readingArrowLength', () => {
    it("is a percentage of the page's shorter side, times the arrow's scale", () => {
      expect(readingArrowLength(style({ size: 5 }), A4)).toBe(40);
      expect(readingArrowLength(style({ size: 5 }), { width: 1000, height: 500 })).toBe(25);
      expect(readingArrowLength(style({ size: 5 }), A4, 1.5)).toBe(60);
    });

    it('never goes below the floor, when there is one', () => {
      expect(readingArrowLength(style({ size: 1 }), A4, 1, 20)).toBe(20);
      expect(readingArrowLength(style({ size: 5 }), A4, 1, 20)).toBe(40);
    });
  });

  describe('readingArrowPlacement', () => {
    const at = (page: ArrowPage, from: string, to: string, arrow = {}, s = style({ size: 5 })) => {
      const { x, y, angle } = readingArrowPlacement(page, { from, to, arrow: { from, ...arrow } }, s)!;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, angle: Math.round(angle * 10) / 10 };
    };

    it('sits in the gap below and points down when the next panel is underneath', () => {
      // p1 spans y 40–340, p2 starts at 360; both span x 40–390.
      expect(at(textbook(), 'p1', 'p2')).toEqual({ x: 215, y: 350, angle: 90 });
    });

    it('sits in the gap beside, at the middle of the shared height, and points across', () => {
      // p2 spans y 360–660, p3 y 40–660: shared 360–660.
      expect(at(textbook(), 'p2', 'p3')).toEqual({ x: 400, y: 510, angle: 0 });
      expect(at(textbook(), 'p3', 'p2')).toEqual({ x: 400, y: 510, angle: 180 });
    });

    it('points up when the next panel is above', () => {
      expect(at(textbook(), 'p2', 'p1')).toEqual({ x: 215, y: 350, angle: -90 });
    });

    it('lies on the line between the centres for diagonal neighbours', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', 100, 100, 200, 200), frame('b', 340, 340, 200, 200)] };
      // The line leaves a at (300, 300) and enters b at (340, 340).
      expect(at(page, 'a', 'b')).toEqual({ x: 320, y: 320, angle: 45 });
    });

    it('stays within one arrow length of the panel it leaves when the next one is far away', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', 0, 0, 100, 100), frame('b', 700, 900, 100, 100)] };
      const p = readingArrowPlacement(page, { from: 'a', to: 'b', arrow: { from: 'a' } }, style({ size: 5 }))!;
      const exit = { x: 50 + (50 * 700) / 900, y: 100 };
      expect(Math.hypot(p.x - exit.x, p.y - exit.y)).toBeCloseTo(40, 3);
    });

    it('sits halfway between the centres of overlapping panels', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', 100, 100, 300, 300), frame('b', 300, 200, 300, 300)] };
      expect(at(page, 'a', 'b')).toEqual({ x: 350, y: 300, angle: 26.6 });
    });

    it('counts a tilted panel with the bounding box of its turned frame', () => {
      const page: ArrowPage = {
        size: A4,
        frames: [frame('a', 100, 100, 200, 200), frame('b', 400, 150, 200, 100, { rotation: 90 })],
      };
      // Turned by 90° about its centre, b covers x 450–550 and y 100–300.
      expect(at(page, 'a', 'b')).toEqual({ x: 375, y: 200, angle: 0 });
    });

    it('turns a panel about its own origin', () => {
      const page: ArrowPage = {
        size: A4,
        frames: [frame('a', 100, 100, 200, 200), frame('b', 500, 100, 200, 100, { rotation: 90, originX: 0, originY: 0 })],
      };
      // About its top-left corner, b covers x 400–500 and y 100–300.
      expect(at(page, 'a', 'b')).toEqual({ x: 350, y: 200, angle: 0 });
    });

    it('takes frames that overlap by a hair as neighbours', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', 100, 100, 200, 200), frame('b', 299, 100, 200, 200)] };
      expect(at(page, 'a', 'b')).toEqual({ x: 299.5, y: 200, angle: 0 });
    });

    it('moves by the offset, a fraction of the page, and keeps its direction', () => {
      expect(at(textbook(), 'p1', 'p2', { offset: [0.1, -0.05] })).toEqual({ x: 295, y: 300, angle: 90 });
    });

    it('points where the author turned it', () => {
      expect(at(textbook(), 'p1', 'p2', { angle: -45 })).toEqual({ x: 215, y: 350, angle: -45 });
    });

    it("keeps the whole arrow inside the box of the page's frames", () => {
      const s = style({ size: 5, outlineWidth: 2 });
      const right = readingArrowPlacement(textbook(), { from: 'p1', to: 'p2', arrow: { from: 'p1', offset: [1, 0], angle: 0 } }, s)!;
      expect(right.x).toBeCloseTo(760 - 20 - 2, 3);
      const top = readingArrowPlacement(textbook(), { from: 'p1', to: 'p2', arrow: { from: 'p1', offset: [0, -1] } }, s)!;
      expect(top.y).toBeCloseTo(40 + 20 + 2, 3);
    });

    it('never counts frame parts outside the page into that box', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', -200, 0, 500, 400), frame('b', 350, 0, 700, 400)] };
      const p = readingArrowPlacement(page, { from: 'a', to: 'b', arrow: { from: 'a', offset: [1, 0] } }, style({ size: 5 }))!;
      expect(p.x).toBeLessThanOrEqual(800 - 20);
    });

    it('centres an arrow that is larger than the box', () => {
      const page: ArrowPage = { size: A4, frames: [frame('a', 100, 100, 20, 10), frame('b', 120, 100, 20, 10)] };
      expect(at(page, 'a', 'b', { scale: 3 }, style({ size: 10 }))).toEqual({ x: 120, y: 105, angle: 0 });
    });

    it('reports the automatic place beside the final one', () => {
      const p = readingArrowPlacement(textbook(), { from: 'p1', to: 'p2', arrow: { from: 'p1', offset: [0.1, 0], angle: 10 } }, style())!;
      expect([p.autoX, p.autoY, p.autoAngle]).toEqual([215, 350, 90]);
    });

    it('is null when one of the panels is not on the page', () => {
      expect(readingArrowPlacement(textbook(), { from: 'p1', to: 'ghost', arrow: { from: 'p1' } }, style())).toBeNull();
    });
  });

  describe('readingArrowOffset', () => {
    it('is the offset that brings the arrow to a place, and drops to nothing at the automatic one', () => {
      const auto = { autoX: 215, autoY: 350 };
      expect(readingArrowOffset(A4, auto, 295, 300)).toEqual([0.1, -0.05]);
      expect(readingArrowOffset(A4, auto, 215, 350)).toBeUndefined();
    });

    it('stays within the limits of the format', () => {
      expect(readingArrowOffset(A4, { autoX: 0, autoY: 0 }, 5000, -5000)).toEqual([1, -1]);
    });
  });

  describe('readingArrowShape', () => {
    for (const shape of ['arrow', 'chevron', 'triangle'] as const) {
      it(`${shape}: one closed path around the origin, the tip on the axis to the right`, () => {
        const d = readingArrowShape(style({ shape }), 100, 'p1');
        expect(d).toMatch(/^M[^Z]+Z$/);
        const pts = pointsOf(d);
        const tip = pts.reduce((a, b) => (b[0] > a[0] ? b : a));
        expect(tip[1]).toBe(0);
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        expect(Math.max(...ys)).toBeCloseTo(-Math.min(...ys), 5);
        expect(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))).toBeLessThanOrEqual(100);
      });
    }

    it('arrow is as long as asked', () => {
      const xs = pointsOf(readingArrowShape(style(), 40, 'p1')).map((p) => p[0]);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([-20, 20]);
    });

    it('ignores the outline and, when clean, the seed', () => {
      expect(readingArrowShape(style({ outlineWidth: 9 }), 40, 'p1')).toBe(readingArrowShape(style({ outlineWidth: 0 }), 40, 'p2'));
    });

    describe('hand-drawn', () => {
      const drawn = (seed: string, length = 100) => readingArrowShape(style({ line: 'hand-drawn' }), length, seed);

      it('draws the same arrow for the same panel and another for another', () => {
        expect(drawn('p1')).toBe(drawn('p1'));
        expect(drawn('p1')).not.toBe(drawn('p2'));
        expect(drawn('p1')).not.toBe(readingArrowShape(style(), 100, 'p1'));
      });

      it('keeps the tip where it is', () => {
        for (const seed of ['p1', 'p2', 'some-panel', 'x']) {
          expect(pointsOf(drawn(seed)).some(([x, y]) => x === 50 && y === 0))
            .withContext(seed)
            .toBeTrue();
        }
      });

      it('wobbles by at most 3 % of the length', () => {
        // Every point of the drawn outline lies within the amplitude of the clean outline.
        const clean = pointsOf(readingArrowShape(style(), 100, ''));
        const distance = (p: [number, number], a: [number, number], b: [number, number]) => {
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
        };
        for (const seed of ['p1', 'p2', 'p3', 'p4', 'p5']) {
          for (const p of pointsOf(drawn(seed))) {
            const d = Math.min(...clean.map((a, i) => distance(p, a, clean[(i + 1) % clean.length])));
            expect(d).toBeLessThanOrEqual(3.02);
          }
        }
      });
    });
  });

  describe('layoutReadingArrows', () => {
    it('gives every drawn arrow its place, size and outline', () => {
      const page = textbook({ readingArrows: [{ from: 'p1' }, { from: 'p2', scale: 2 }, { from: 'p4' }] });
      const drawn = layoutReadingArrows(page, style({ size: 5 }));
      expect(drawn.map((a) => [a.from, a.to, a.length])).toEqual([
        ['p1', 'p2', 40],
        ['p2', 'p3', 80],
      ]);
      expect(drawn[0]).toEqual(jasmine.objectContaining({ x: 215, y: 350, angle: 90, d: readingArrowShape(style(), 40, 'p1') }));
    });

    it('draws nothing on a page without arrows', () => {
      expect(layoutReadingArrows(textbook(), style())).toEqual([]);
    });

    it('applies the floor and the branch sets', () => {
      const page = textbook({ readingArrows: [{ from: 'p1' }] });
      expect(layoutReadingArrows(page, style({ size: 1 }), { minLength: 30 })[0].length).toBe(30);
      expect(layoutReadingArrows(page, style(), { branch: { unchosen: new Set(), hidden: new Set(['p2']) } })).toEqual([]);
    });
  });
});
