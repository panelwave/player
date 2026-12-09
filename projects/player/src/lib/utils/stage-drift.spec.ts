import { STAGE_DRIFT_MS, stageDriftApplies, stageDriftFocusRect, stageDriftFor, withStageDrift } from './stage-drift';
import type { NormalizedRect, Panel, PanelAnimations } from '../types';

const isWhole = (rect: NormalizedRect) => rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1;
const center = (rect: NormalizedRect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
/** The drift rect (the end of a push-in, the start of a pull-back). */
const target = (panelId: string, focus: NormalizedRect | null, level: 'full' | 'calm') => {
  const drift = stageDriftFor(panelId, focus, level)!;
  return isWhole(drift.startViewportRect) ? drift.endViewportRect : drift.startViewportRect;
};
const ids = Array.from({ length: 40 }, (_, i) => `panel-${i}`);

describe('stage-drift', () => {
  describe('stageDriftFor', () => {
    it('is deterministic per panel id: rehearsal and show look the same', () => {
      expect(stageDriftFor('p7', null, 'full')).toEqual(stageDriftFor('p7', null, 'full'));
      expect(stageDriftFor('p7', null, 'full')).not.toEqual(stageDriftFor('p8', null, 'full'));
    });

    it('pushes in or pulls back between the whole panel and a 92 % rect, 24 s ease-out', () => {
      const kinds = new Set<string>();
      for (const id of ids) {
        const drift = stageDriftFor(id, null, 'full')!;
        expect(drift.durationMs).toBe(STAGE_DRIFT_MS);
        expect(drift.easing).toBe('ease-out');
        const pushIn = isWhole(drift.startViewportRect);
        expect(pushIn || isWhole(drift.endViewportRect)).toBeTrue();
        kinds.add(pushIn ? 'push' : 'pull');
        const rect = pushIn ? drift.endViewportRect : drift.startViewportRect;
        expect(rect.w).toBeCloseTo(0.92, 5);
        expect(rect.h).toBeCloseTo(0.92, 5);
        // Inside the panel.
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.w).toBeLessThanOrEqual(1 + 1e-9);
        expect(rect.y + rect.h).toBeLessThanOrEqual(1 + 1e-9);
      }
      expect(kinds).toEqual(new Set(['push', 'pull']));
    });

    it('Calm: a 95 % rect and no pan; None: no drift', () => {
      for (const id of ids) {
        const rect = target(id, null, 'calm');
        expect(rect.w).toBeCloseTo(0.95, 5);
      }
      expect(stageDriftFor('p1', null, 'none')).toBeNull();
      expect(stageDriftFor('', null, 'full')).toBeNull();
    });

    it('centres on the focus rect when the panel has one (pan at most 3 %)', () => {
      const focus = { x: 0.3, y: 0.35, w: 0.3, h: 0.3 }; // centre 0.45 / 0.5
      for (const id of ids) {
        const c = center(target(id, focus, 'full'));
        expect(Math.abs(c.x - 0.45)).toBeLessThanOrEqual(0.03 + 1e-9);
        expect(Math.abs(c.y - 0.5)).toBeLessThanOrEqual(0.03 + 1e-9);
        // Calm: no pan; a 95 % rect can only sit 2.5 % off-centre, so it leans towards the focus.
        const calm = center(target(id, focus, 'calm'));
        expect(calm.x).toBeCloseTo(0.475, 5);
        expect(calm.y).toBeCloseTo(0.5, 5);
      }
    });

    it('a focus rect near the edge keeps the drift rect inside the panel', () => {
      const rect = target('p1', { x: 0.9, y: 0.9, w: 0.1, h: 0.1 }, 'full');
      expect(rect.x + rect.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(rect.y + rect.h).toBeLessThanOrEqual(1 + 1e-9);
    });
  });

  describe('stageDriftApplies', () => {
    const still = { layers: [] } as unknown as Panel;
    it('takes panels without a camera move of their own', () => {
      expect(stageDriftApplies(still)).toBeTrue();
      expect(stageDriftApplies({ layers: [], animations: { keyframes: [] } } as unknown as Panel)).toBeTrue();
    });

    it('leaves out x-stage-still, video, an authored camera move, a looping animation', () => {
      expect(stageDriftApplies({ layers: [], 'x-stage-still': true } as unknown as Panel)).toBeFalse();
      expect(stageDriftApplies({ layers: [{ kind: 'video', id: 'v', assetId: 'a', z: 0 }] } as unknown as Panel)).toBeFalse();
      expect(stageDriftApplies({ layers: [], animations: { endViewportRect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } } } as unknown as Panel)).toBeFalse();
      expect(stageDriftApplies({ layers: [], animations: { loop: true, durationMs: 2000 } } as unknown as Panel)).toBeFalse();
      expect(stageDriftApplies(null)).toBeFalse();
    });
  });

  it('stageDriftFocusRect: the first focus rect a panel declares', () => {
    const rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    expect(stageDriftFocusRect({ formatViews: { a: {}, b: { minimalFocusRect: rect } } } as unknown as Panel)).toEqual(rect);
    expect(stageDriftFocusRect({} as Panel)).toBeNull();
  });

  describe('withStageDrift', () => {
    const drift = stageDriftFor('p1', null, 'full')!;

    it('adds the camera move; the running time covers drift and keyframes', () => {
      const keyframes: PanelAnimations = {
        durationMs: 800,
        keyframes: [{ layerId: 'l1', property: 'opacity', timeMs: 800, value: 1 }],
      };
      const merged = withStageDrift(keyframes, drift);
      expect(merged.keyframes).toBe(keyframes.keyframes);
      expect(merged.startViewportRect).toEqual(drift.startViewportRect);
      expect(merged.endViewportRect).toEqual(drift.endViewportRect);
      expect(merged.durationMs).toBe(STAGE_DRIFT_MS);
      expect(merged.easing).toBe('ease-out');
      expect(withStageDrift({ durationMs: 30_000 }, drift).durationMs).toBe(30_000);
    });

    it('works without an authored animation', () => {
      expect(withStageDrift(undefined, drift)).toEqual({ ...drift });
    });
  });
});
