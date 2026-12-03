// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/balloon-outline.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Outline sampling for balloon styles (schema 1.17 `strokeStyle`): flattens
 * the engine's balloon paths into polylines, samples them with arc length,
 * tangent and outward normal, and derives the hand-made lines from them —
 * `rough` (hand-drawn), `brush` (a broad nib) and the dash pieces of a
 * whispered brush line. Pure functions, no DOM.
 *
 * MASTER COPY (synced to the player with `npm run sync:balloon` in
 * panelwave-cms).
 */

import { periodicNoise, seedHash, seededRandom } from './seeded-noise';

export interface OutlinePoint {
  x: number;
  y: number;
}

export interface Polyline {
  points: OutlinePoint[];
  closed: boolean;
}

export interface OutlineSample {
  x: number;
  y: number;
  /** Unit tangent in the direction of travel. */
  tx: number;
  ty: number;
  /** Unit outward normal; at a corner the bisector of both sides' normals. */
  nx: number;
  ny: number;
  /** Length factor of the normal at a corner (miter, at most MITER_LIMIT); 1 elsewhere. */
  miter: number;
  /** Arc length from the start of the outline. */
  s: number;
  corner: boolean;
  /** Never displaced: the tail tip, points on a cut edge. */
  locked: boolean;
  /** A locked point the brush lifts towards (the tail tip); cut edges are locked but keep the full width. */
  tip: boolean;
}

export interface SampledOutline {
  samples: OutlineSample[];
  length: number;
  closed: boolean;
}

/** Tuning values of the hand-made lines, in design px (multiplied by renderScale) or factors of the line width W. */
export interface BalloonStyleConstants {
  /** Sample spacing along the outline. */
  sampleStep: number;
  /** A direction change above this angle (degrees) is a corner. */
  cornerAngle: number;
  /** Longest corner normal, as a factor of the line offset. */
  miterLimit: number;
  /** rough: displacement amplitude = roughAmp + roughAmpPerW · W. */
  roughAmp: number;
  roughAmpPerW: number;
  /** rough: noise knot spacing of the slow and the fast component. */
  roughCoarse: number;
  roughFine: number;
  /** brush: nib angle in degrees; the line is widest where it runs across the nib. */
  brushNibAngle: number;
  /** brush: width factor = base + swell · |sin(φ − nib)|, times (1 + noise · n). */
  brushBase: number;
  brushSwell: number;
  brushNoise: number;
  /** brush: clamp of the width factor. */
  brushMin: number;
  brushMax: number;
  /** brush: centre-line wobble amplitude = brushWobble + brushWobblePerW · W. */
  brushWobble: number;
  brushWobblePerW: number;
  /** brush: knot spacing of width noise and wobble. */
  brushNoiseSpacing: number;
  /** brush: the width is lifted to this fraction at the tail tip and at the ends of an open line or dash (never below brushMin). */
  brushTipFactor: number;
  /** whisper: dash and gap length along the line. */
  dash: number;
  gap: number;
}

export const BALLOON_STYLE_CONSTANTS: BalloonStyleConstants = {
  sampleStep: 2.5,
  cornerAngle: 35,
  miterLimit: 2,
  roughAmp: 0.9,
  roughAmpPerW: 0.15,
  roughCoarse: 28,
  roughFine: 9,
  brushNibAngle: 35,
  brushBase: 0.55,
  brushSwell: 0.9,
  brushNoise: 0.18,
  brushMin: 0.35,
  brushMax: 1.9,
  brushWobble: 0.3,
  brushWobblePerW: 0.25,
  brushNoiseSpacing: 22,
  brushTipFactor: 0.35,
  dash: 10,
  gap: 6,
};

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

/**
 * Flattens path data of the engine (absolute M, L, Q, C, Z only) into
 * polylines, curves in steps of about `curveStep` px.
 */
export function flattenPath(d: string, curveStep = 3): Polyline[] {
  const tokens = d.match(/[MLQCZmlqcz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const lines: Polyline[] = [];
  let current: Polyline | null = null;
  let cmd = '';
  let x = 0;
  let y = 0;
  let i = 0;
  const num = () => parseFloat(tokens[i++]);
  const push = (px: number, py: number) => {
    if (!current) {
      current = { points: [{ x, y }], closed: false };
      lines.push(current);
    }
    const last = current.points[current.points.length - 1];
    if (Math.abs(last.x - px) > 1e-6 || Math.abs(last.y - py) > 1e-6) current.points.push({ x: px, y: py });
  };
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[A-Za-z]/.test(t)) {
      cmd = t.toUpperCase();
      i++;
      if (cmd === 'Z') {
        if (current) {
          const c: Polyline = current;
          c.closed = true;
          const first = c.points[0];
          const last = c.points[c.points.length - 1];
          if (c.points.length > 1 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) c.points.pop();
          x = first.x;
          y = first.y;
        }
        current = null;
      }
      continue;
    }
    switch (cmd) {
      case 'M':
        x = num();
        y = num();
        current = { points: [{ x, y }], closed: false };
        lines.push(current);
        cmd = 'L';
        break;
      case 'L': {
        const nx = num();
        const ny = num();
        push(nx, ny);
        x = nx;
        y = ny;
        break;
      }
      case 'Q': {
        const x1 = num(), y1 = num(), x2 = num(), y2 = num();
        const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1);
        const n = Math.max(2, Math.ceil(len / curveStep));
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
          push(a * x + b * x1 + c * x2, a * y + b * y1 + c * y2);
        }
        x = x2;
        y = y2;
        break;
      }
      case 'C': {
        const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
        const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
        const n = Math.max(2, Math.ceil(len / curveStep));
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          const a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, c = 3 * (1 - u) * u * u, e = u ** 3;
          push(a * x + b * x1 + c * x2 + e * x3, a * y + b * y1 + c * y2 + e * y3);
        }
        x = x3;
        y = y3;
        break;
      }
      default:
        i++; // unknown token: skip
    }
  }
  return lines.filter((l) => l.points.length > 1);
}

/** A circle as a closed polyline (thought trail bubbles). */
export function circlePolyline(cx: number, cy: number, r: number, step = 3): Polyline {
  const n = Math.max(12, Math.ceil((2 * Math.PI * r) / step));
  const points: OutlinePoint[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 - Math.PI / 2;
    points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return { points, closed: true };
}

/** Shoelace sum; > 0 means clockwise on screen (y down). */
function signedArea(points: OutlinePoint[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

/** Orientation of a closed polyline: +1 clockwise on screen (y down), −1 counter-clockwise. */
export function polylineOrientation(points: OutlinePoint[]): 1 | -1 {
  return signedArea(points) >= 0 ? 1 : -1;
}

export interface SampleOptions {
  step?: number;
  cornerAngle?: number;
  miterLimit?: number;
  isLocked?: (p: OutlinePoint) => boolean;
  /** Locked points that are a tip (the tail tip): the brush lifts towards them. */
  isTip?: (p: OutlinePoint) => boolean;
  /**
   * Which side is outside, for an open line: the orientation of the closed
   * shape the line belongs to (+1 clockwise on screen, −1 counter-clockwise).
   * Default: the line's own orientation as if closed.
   */
  orientation?: 1 | -1;
}

/**
 * Samples a polyline every `step` px (keeping every vertex), with tangent,
 * outward normal and arc length. Corners (direction change above
 * `cornerAngle`) get the bisector normal with a miter factor.
 */
export function sampleOutline(line: Polyline, opts: SampleOptions = {}): SampledOutline {
  const step = opts.step ?? BALLOON_STYLE_CONSTANTS.sampleStep;
  const cornerCos = Math.cos(((opts.cornerAngle ?? BALLOON_STYLE_CONSTANTS.cornerAngle) * Math.PI) / 180);
  const miterLimit = opts.miterLimit ?? BALLOON_STYLE_CONSTANTS.miterLimit;
  const pts = line.points;
  const n = pts.length;
  const closed = line.closed;
  const orient = opts.orientation ?? (signedArea(pts) >= 0 ? 1 : -1);
  // Outward normal of a direction (tx, ty): clockwise shape → (ty, −tx).
  const normalOf = (tx: number, ty: number): [number, number] => (orient > 0 ? [ty, -tx] : [-ty, tx]);
  const segCount = closed ? n : n - 1;
  const dirs: [number, number, number][] = [];
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
    dirs.push([(b.x - a.x) / len, (b.y - a.y) / len, len]);
  }
  const samples: OutlineSample[] = [];
  let s = 0;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const [dx, dy, len] = dirs[i];
    // The vertex at the start of this segment.
    const prev = i > 0 ? dirs[i - 1] : closed ? dirs[segCount - 1] : null;
    let tx = dx, ty = dy, nx: number, ny: number, miter = 1, corner = false;
    if (prev) {
      const dot = prev[0] * dx + prev[1] * dy;
      const bx = prev[0] + dx;
      const by = prev[1] + dy;
      const bl = Math.hypot(bx, by);
      if (bl > 1e-6) {
        tx = bx / bl;
        ty = by / bl;
      }
      [nx, ny] = normalOf(tx, ty);
      if (dot < cornerCos) {
        corner = true;
        // Bisector normal; the offset along it is 1 / cos(half turn), limited.
        const halfCos = Math.sqrt(Math.max(0, (1 + dot) / 2));
        miter = Math.min(miterLimit, halfCos > 1e-6 ? 1 / halfCos : miterLimit);
      }
    } else {
      [nx, ny] = normalOf(dx, dy);
    }
    samples.push({ x: a.x, y: a.y, tx, ty, nx, ny, miter, s, corner, locked: opts.isLocked?.(a) ?? false, tip: opts.isTip?.(a) ?? false });
    const m = Math.max(1, Math.ceil(len / step));
    const [snx, sny] = normalOf(dx, dy);
    for (let k = 1; k < m; k++) {
      const u = k / m;
      const p = { x: a.x + (pts[(i + 1) % n].x - a.x) * u, y: a.y + (pts[(i + 1) % n].y - a.y) * u };
      samples.push({ ...p, tx: dx, ty: dy, nx: snx, ny: sny, miter: 1, s: s + len * u, corner: false, locked: opts.isLocked?.(p) ?? false, tip: opts.isTip?.(p) ?? false });
    }
    s += len;
  }
  if (!closed) {
    const last = pts[n - 1];
    const [dx, dy] = dirs[segCount - 1];
    const [lnx, lny] = normalOf(dx, dy);
    samples.push({ x: last.x, y: last.y, tx: dx, ty: dy, nx: lnx, ny: lny, miter: 1, s, corner: false, locked: opts.isLocked?.(last) ?? false, tip: opts.isTip?.(last) ?? false });
  }
  return { samples, length: s, closed };
}

/** Arc-length distance of every sample to the nearest locked (or tip) sample (Infinity when none). */
function distanceToLocked(o: SampledOutline, tipsOnly = false): number[] {
  const { samples, length, closed } = o;
  const dist = samples.map(() => Infinity);
  const lockedS = samples.filter((p) => (tipsOnly ? p.tip : p.locked)).map((p) => p.s);
  if (!lockedS.length) return dist;
  for (let i = 0; i < samples.length; i++) {
    let best = Infinity;
    for (const ls of lockedS) {
      let d = Math.abs(samples[i].s - ls);
      if (closed) d = Math.min(d, length - d);
      if (d < best) best = d;
    }
    dist[i] = best;
  }
  return dist;
}

export interface RoughOptions {
  width: number;
  seed: string;
  constants?: BalloonStyleConstants;
  scale?: number;
}

/** Amplitude of the hand-drawn displacement for a line width W (design px × scale). */
export function roughAmplitude(width: number, c: BalloonStyleConstants = BALLOON_STYLE_CONSTANTS, scale = 1): number {
  return (c.roughAmp * scale) + c.roughAmpPerW * width;
}

/**
 * `rough`: every sample displaced along its normal by seeded, periodic noise;
 * locked samples stay put and the displacement fades in around them.
 */
export function roughen(o: SampledOutline, opts: RoughOptions): OutlinePoint[] {
  const c = opts.constants ?? BALLOON_STYLE_CONSTANTS;
  const scale = opts.scale ?? 1;
  const amp = roughAmplitude(opts.width, c, scale);
  const L = Math.max(1, o.length);
  const rnd = seededRandom(seedHash(opts.seed || 'balloon'));
  const coarse = periodicNoise(Math.max(4, Math.round(L / (c.roughCoarse * scale))), rnd);
  const fine = periodicNoise(Math.max(8, Math.round(L / (c.roughFine * scale))), rnd);
  const dist = distanceToLocked(o);
  const fadeLen = 4 * amp + 6 * scale;
  return o.samples.map((p, i) => {
    if (p.locked) return { x: p.x, y: p.y };
    const k = smoothstep(dist[i] / fadeLen);
    const off = amp * (0.65 * coarse(p.s, L) + 0.35 * fine(p.s, L)) * k;
    return { x: p.x + p.nx * off, y: p.y + p.ny * off };
  });
}

/** Path data of a list of points. */
export function pointsToPath(points: OutlinePoint[], closed: boolean): string {
  if (!points.length) return '';
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let i = 1; i < points.length; i++) d += `L${fmt(points[i].x)} ${fmt(points[i].y)}`;
  return closed ? d + 'Z' : d;
}

export interface BrushOptions {
  width: number;
  seed: string;
  constants?: BalloonStyleConstants;
  scale?: number;
  /** Taper an open line at both ends (dash pieces, connector line). Default: true for open lines. */
  taperEnds?: boolean;
}

/**
 * `brush`: the line as a filled shape of varying width — a broad nib held at
 * `brushNibAngle`, so the line swells and thins around the balloon. Returns
 * path data to fill with `fill-rule: nonzero` (closed outline: outer contour
 * + reversed inner contour; open line: one closed contour).
 */
export function brushInk(o: SampledOutline, opts: BrushOptions): string {
  const c = opts.constants ?? BALLOON_STYLE_CONSTANTS;
  const scale = opts.scale ?? 1;
  const W = opts.width;
  const L = Math.max(1, o.length);
  const rnd = seededRandom(seedHash((opts.seed || 'balloon') + ':brush'));
  const knots = Math.max(4, Math.round(L / (c.brushNoiseSpacing * scale)));
  const widthNoise = periodicNoise(knots, rnd);
  const wobbleNoise = periodicNoise(knots, rnd);
  const nib = (c.brushNibAngle * Math.PI) / 180;
  const wobble = c.brushWobble * scale + c.brushWobblePerW * W;
  const dist = distanceToLocked(o);
  const tipDist = distanceToLocked(o, true);
  const tipLen = 3 * W + 4 * scale;
  const taper = opts.taperEnds ?? !o.closed;
  const outer: OutlinePoint[] = [];
  const inner: OutlinePoint[] = [];
  for (let i = 0; i < o.samples.length; i++) {
    const p = o.samples[i];
    const phi = Math.atan2(p.ty, p.tx);
    let f = c.brushBase + c.brushSwell * Math.abs(Math.sin(phi - nib));
    f *= 1 + c.brushNoise * widthNoise(p.s, L);
    f = Math.max(c.brushMin, Math.min(c.brushMax, f));
    // Lift the brush towards a locked point (the tail tip) and the ends of an open line.
    const tipK = smoothstep(tipDist[i] / tipLen);
    const lockK = smoothstep(dist[i] / tipLen);
    let lift = c.brushTipFactor + (1 - c.brushTipFactor) * tipK;
    if (taper) {
      const endD = Math.min(p.s, o.length - p.s);
      lift = Math.min(lift, c.brushTipFactor + (1 - c.brushTipFactor) * smoothstep(endD / Math.min(tipLen, o.length / 2 || 1)));
    }
    f = Math.min(f, Math.max(c.brushTipFactor, f * lift));
    const half = (W * f) / 2 * p.miter;
    const w = p.locked ? 0 : wobble * wobbleNoise(p.s, L) * lockK;
    const cx = p.x + p.nx * w;
    const cy = p.y + p.ny * w;
    outer.push({ x: cx + p.nx * half, y: cy + p.ny * half });
    inner.push({ x: cx - p.nx * half, y: cy - p.ny * half });
  }
  if (o.closed) return pointsToPath(outer, true) + pointsToPath(inner.reverse(), true);
  return pointsToPath([...outer, ...inner.reverse()], true);
}

/**
 * Cuts an outline into dash pieces of `dash` px with `gap` px between them
 * (whisper with a brush line). Each piece is an open outline of its own.
 */
export function splitDashes(o: SampledOutline, dash: number, gap: number): SampledOutline[] {
  const period = dash + gap;
  const pieces: SampledOutline[] = [];
  let cur: OutlineSample[] = [];
  const flush = () => {
    if (cur.length > 1) {
      const s0 = cur[0].s;
      const samples = cur.map((p) => ({ ...p, s: p.s - s0 }));
      pieces.push({ samples, length: samples[samples.length - 1].s, closed: false });
    }
    cur = [];
  };
  for (const p of o.samples) {
    if (p.s % period < dash) cur.push(p);
    else flush();
  }
  flush();
  return pieces;
}
