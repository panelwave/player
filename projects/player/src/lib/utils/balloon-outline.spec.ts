// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/balloon-outline.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import {
  BALLOON_STYLE_CONSTANTS, Polyline, brushInk, circlePolyline, flattenPath, pointsToPath, polylineOrientation,
  roughAmplitude, roughen, sampleOutline, splitDashes,
} from './balloon-outline';
import { periodicNoise, seedHash, seededRandom } from './seeded-noise';

describe('seeded-noise', () => {
  it('hashes and draws deterministically per seed', () => {
    expect(seedHash('b7')).toBe(seedHash('b7'));
    expect(seedHash('b7')).not.toBe(seedHash('b8'));
    const a = seededRandom(42), b = seededRandom(42);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    xs.forEach((x) => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); });
  });

  it('periodic noise closes on itself and stays in [-1, 1]', () => {
    const n = periodicNoise(7, seededRandom(3));
    expect(n(0, 100)).toBeCloseTo(n(100, 100), 12);
    expect(n(-25, 100)).toBeCloseTo(n(75, 100), 12);
    for (let s = 0; s < 100; s += 3.3) expect(Math.abs(n(s, 100))).toBeLessThanOrEqual(1);
  });
});

describe('balloon-outline', () => {
  const square: Polyline = flattenPath('M 0 0 L 100 0 L 100 100 L 0 100 Z')[0];

  describe('flattenPath', () => {
    it('reads closed line paths without repeating the start point', () => {
      expect(square.closed).toBe(true);
      expect(square.points).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]);
    });

    it('flattens quadratic and cubic curves and keeps open paths open', () => {
      const [q] = flattenPath('M 0 0 Q 50 50 100 0', 3);
      expect(q.closed).toBe(false);
      expect(q.points.length).toBeGreaterThan(10);
      expect(q.points[q.points.length - 1]).toEqual({ x: 100, y: 0 });
      const mid = q.points[Math.floor(q.points.length / 2)];
      expect(mid.y).toBeGreaterThan(20); // bends towards the control point
      const [c] = flattenPath('M 0 0 C 0 50 100 50 100 0 Z', 3);
      expect(c.closed).toBe(true);
      expect(c.points.length).toBeGreaterThan(10);
    });

    it('reads several subpaths', () => {
      expect(flattenPath('M0 0L10 0L10 10Z M20 20 L30 20').length).toBe(2);
    });
  });

  describe('sampleOutline', () => {
    it('samples by arc length with outward normals for both orientations', () => {
      const cw = sampleOutline(square, { step: 10 });
      expect(cw.length).toBeCloseTo(400, 6);
      expect(cw.samples.length).toBe(40);
      const topMid = cw.samples.find((p) => p.x === 50 && p.y === 0)!;
      expect([topMid.nx, topMid.ny]).toEqual([0, -1]);
      const ccw = sampleOutline({ points: [...square.points].reverse(), closed: true }, { step: 10 });
      const topMid2 = ccw.samples.find((p) => p.x === 50 && p.y === 0)!;
      expect(topMid2.ny).toBe(-1);
      expect(polylineOrientation(square.points)).toBe(1);
    });

    it('marks corners with a bisector normal and a limited miter', () => {
      const o = sampleOutline(square, { step: 10 });
      const corner = o.samples.find((p) => p.x === 100 && p.y === 0)!;
      expect(corner.corner).toBe(true);
      expect(corner.nx).toBeCloseTo(Math.SQRT1_2, 6);
      expect(corner.ny).toBeCloseTo(-Math.SQRT1_2, 6);
      expect(corner.miter).toBeCloseTo(Math.SQRT2, 6);
      const spike = sampleOutline(flattenPath('M 0 0 L 50 -200 L 100 0 L 50 50 Z')[0], { step: 10 });
      expect(spike.samples.find((p) => p.y === -200)!.miter).toBe(BALLOON_STYLE_CONSTANTS.miterLimit);
    });

    it('flags locked points and tips', () => {
      const o = sampleOutline(square, { step: 10, isLocked: (p) => p.y === 0, isTip: (p) => p.x === 0 && p.y === 0 });
      expect(o.samples.filter((p) => p.locked).length).toBe(11);
      expect(o.samples.filter((p) => p.tip).length).toBe(1);
    });

    it('uses the given orientation for an open line', () => {
      const line = sampleOutline({ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], closed: false }, { step: 10, orientation: -1 });
      expect(line.samples[5].ny).toBe(1);
      expect(line.samples.length).toBe(11);
    });
  });

  describe('roughen', () => {
    const outline = () => sampleOutline(square, { step: 2.5, isLocked: (p) => p.x === 0 && p.y === 0 });

    it('is deterministic per seed and different for another seed', () => {
      const a = roughen(outline(), { width: 2, seed: 'b1' });
      expect(roughen(outline(), { width: 2, seed: 'b1' })).toEqual(a);
      expect(roughen(outline(), { width: 2, seed: 'b2' })).not.toEqual(a);
    });

    it('stays within the amplitude and keeps locked points', () => {
      const o = outline();
      const pts = roughen(o, { width: 4, seed: 'x' });
      const amp = roughAmplitude(4);
      pts.forEach((p, i) => expect(Math.hypot(p.x - o.samples[i].x, p.y - o.samples[i].y)).toBeLessThanOrEqual(amp + 1e-9));
      expect(pts[0]).toEqual({ x: 0, y: 0 });
      expect(pts.some((p, i) => Math.hypot(p.x - o.samples[i].x, p.y - o.samples[i].y) > amp / 4)).toBe(true);
    });

    it('scales its amplitude with renderScale', () => {
      expect(roughAmplitude(2, BALLOON_STYLE_CONSTANTS, 2)).toBeCloseTo(2 * BALLOON_STYLE_CONSTANTS.roughAmp + 2 * BALLOON_STYLE_CONSTANTS.roughAmpPerW, 9);
    });
  });

  describe('brushInk', () => {
    it('inks a closed outline as outer and reversed inner contour', () => {
      const d = brushInk(sampleOutline(square, { step: 2.5 }), { width: 3, seed: 'b1' });
      expect(d.match(/M/g)!.length).toBe(2);
      expect(d.match(/Z/g)!.length).toBe(2);
      expect(brushInk(sampleOutline(square, { step: 2.5 }), { width: 3, seed: 'b1' })).toBe(d);
    });

    it('keeps the width within the clamp and lifts towards a tip', () => {
      const o = sampleOutline(square, { step: 2.5, isLocked: (p) => p.x === 0 && p.y === 0, isTip: (p) => p.x === 0 && p.y === 0 });
      const [outer, inner] = flattenPath(brushInk(o, { width: 4, seed: 'w' }), 1000);
      const innerFwd = [...inner.points].reverse();
      const widths = outer.points.map((p, i) => Math.hypot(p.x - innerFwd[i].x, p.y - innerFwd[i].y) / (o.samples[i].miter));
      widths.forEach((w) => {
        expect(w).toBeLessThanOrEqual(4 * BALLOON_STYLE_CONSTANTS.brushMax + 1e-6);
        expect(w).toBeGreaterThanOrEqual(4 * BALLOON_STYLE_CONSTANTS.brushTipFactor - 1e-6);
      });
      const c = BALLOON_STYLE_CONSTANTS;
      expect(widths[0]).toBeLessThanOrEqual(4 * c.brushMax * c.brushTipFactor + 1e-6); // lifted to 35 % at the tip
      expect(widths[0]).toBeGreaterThanOrEqual(4 * c.brushMin - 1e-6);
      expect(Math.max(...widths)).toBeGreaterThan(4);
    });

    it('inks an open line as one closed contour tapered at both ends', () => {
      const o = sampleOutline({ points: [{ x: 0, y: 0 }, { x: 60, y: 0 }], closed: false }, { step: 2 });
      const d = brushInk(o, { width: 4, seed: 'o' });
      expect(d.match(/M/g)!.length).toBe(1);
      const [contour] = flattenPath(d, 1000);
      const n = o.samples.length;
      const endWidth = Math.hypot(contour.points[0].x - contour.points[2 * n - 1].x, contour.points[0].y - contour.points[2 * n - 1].y);
      const mid = Math.hypot(contour.points[n >> 1].x - contour.points[2 * n - 1 - (n >> 1)].x, contour.points[n >> 1].y - contour.points[2 * n - 1 - (n >> 1)].y);
      expect(endWidth).toBeGreaterThanOrEqual(4 * BALLOON_STYLE_CONSTANTS.brushMin - 1e-6);
      expect(endWidth).toBeLessThan(mid * 0.6);
    });
  });

  describe('splitDashes', () => {
    it('cuts an outline into dash pieces', () => {
      const pieces = splitDashes(sampleOutline(square, { step: 1 }), 10, 6);
      expect(pieces.length).toBe(25);
      pieces.forEach((p) => {
        expect(p.closed).toBe(false);
        expect(p.length).toBeLessThanOrEqual(10);
        expect(p.samples[0].s).toBe(0);
      });
    });
  });

  it('draws a circle polyline and path data', () => {
    const c = circlePolyline(10, 10, 5);
    expect(c.closed).toBe(true);
    c.points.forEach((p) => expect(Math.hypot(p.x - 10, p.y - 10)).toBeCloseTo(5, 9));
    expect(pointsToPath([{ x: 0, y: 0 }, { x: 1.234, y: 2 }], true)).toBe('M0 0L1.23 2Z');
  });
});
