import {
  applyVariantOverrides,
  resolvePanelVariant,
  resolvePanels,
  selectVariant,
} from './variant-utils';
import type { Panel, Layer, SpeechBubble } from '../types/panel.types';

describe('variant-utils', () => {
  const baseLayer: Layer = { kind: 'image', id: 'ly-base', assetId: 'img-base', z: 0 };
  const altLayer: Layer = { kind: 'image', id: 'ly-alt', assetId: 'img-alt', z: 0 };

  const panel: Panel = {
    title: { 'en-US': 'Base' },
    durationMs: 3000,
    layers: [baseLayer],
    variants: [
      {
        id: 'var-left',
        when: { '==': [{ var: 'path.choice' }, 'left'] },
        overrides: { title: { 'en-US': 'Left' }, layers: [altLayer] },
      },
      {
        id: 'var-adult',
        when: { '>=': [{ var: 'user.age' }, 18] },
        overrides: { durationMs: 9000 },
      },
    ],
  };

  describe('selectVariant', () => {
    it('returns undefined without variants or matches', () => {
      expect(selectVariant({ layers: [] }, {})).toBeUndefined();
      expect(selectVariant(panel, {})).toBeUndefined();
      expect(selectVariant(panel, { path: { choice: 'right' } })).toBeUndefined();
      expect(selectVariant(null, {})).toBeUndefined();
    });

    it('returns the first matching variant in manifest order', () => {
      // Both conditions hold -> the earlier variant wins.
      const context = { path: { choice: 'left' }, user: { age: 21 } };
      expect(selectVariant(panel, context)?.id).toBe('var-left');
      expect(selectVariant(panel, { user: { age: 21 } })?.id).toBe('var-adult');
    });

    it('fails closed on malformed conditions', () => {
      const broken: Panel = {
        layers: [],
        variants: [{ id: 'v', when: { 'no-such-op': [1] }, overrides: {} }],
      };
      expect(selectVariant(broken, {})).toBeUndefined();
    });
  });

  describe('applyVariantOverrides', () => {
    it('replaces overridden fields wholesale and keeps the rest', () => {
      const result = applyVariantOverrides(panel, panel.variants![0]);
      expect(result.title).toEqual({ 'en-US': 'Left' });
      expect(result.layers).toEqual([altLayer]);
      expect(result.durationMs).toBe(3000);
      // Base panel untouched.
      expect(panel.title).toEqual({ 'en-US': 'Base' });
      expect(panel.layers).toEqual([baseLayer]);
    });

    it('ignores non-PanelPartial keys in overrides', () => {
      const result = applyVariantOverrides(panel, {
        id: 'v',
        when: true,
        overrides: {
          durationMs: 500,
          variants: [{ id: 'nested', when: true, overrides: {} }],
          unknown: 'x',
        } as never,
      });
      expect(result.durationMs).toBe(500);
      expect(result.variants).toBe(panel.variants);
      expect((result as Record<string, unknown>)['unknown']).toBeUndefined();
    });
  });

  describe('resolvePanelVariant', () => {
    it('returns the same panel reference when nothing applies', () => {
      expect(resolvePanelVariant(panel, {}).panel).toBe(panel);
      expect(resolvePanelVariant(panel, {}).variantId).toBeUndefined();
      const plain: Panel = { layers: [] };
      expect(resolvePanelVariant(plain, { any: true }).panel).toBe(plain);
    });

    it('applies the first matching variant', () => {
      const result = resolvePanelVariant(panel, { path: { choice: 'left' } });
      expect(result.variantId).toBe('var-left');
      expect(result.panel.layers).toEqual([altLayer]);
    });

    it('honors a forced variant id regardless of conditions', () => {
      const result = resolvePanelVariant(panel, {}, 'var-adult');
      expect(result.variantId).toBe('var-adult');
      expect(result.panel.durationMs).toBe(9000);
    });

    it('forces the base panel with forcedVariantId null', () => {
      const context = { path: { choice: 'left' } };
      const result = resolvePanelVariant(panel, context, null);
      expect(result.panel).toBe(panel);
      expect(result.variantId).toBeUndefined();
    });

    it('falls back to condition matching for unknown forced ids', () => {
      const result = resolvePanelVariant(panel, { user: { age: 30 } }, 'nope');
      expect(result.variantId).toBe('var-adult');
    });
  });

  describe('resolvePanels', () => {
    it('returns the input record when no panel changes', () => {
      const panels = { a: { layers: [] } as Panel, b: panel };
      expect(resolvePanels(panels, {})).toBe(panels);
    });

    it('resolves only the affected panels, keeping other identities', () => {
      const plain: Panel = { layers: [] };
      const panels = { a: plain, b: panel };
      const resolved = resolvePanels(panels, { user: { age: 40 } });
      expect(resolved).not.toBe(panels);
      expect(resolved['a']).toBe(plain);
      expect(resolved['b']).not.toBe(panel);
      expect(resolved['b'].durationMs).toBe(9000);
    });
  });

  describe('conditional balloons (SpeechBubble.visibleIf)', () => {
    const says = (id: string, visibleIf?: unknown) =>
      ({ id, text: { 'en-US': id }, shape: { x: 0, y: 0, w: 0.2, h: 0.1 }, ...(visibleIf ? { visibleIf } : {}) }) as unknown as SpeechBubble;
    const chose = (value: string) => ({ '==': [{ var: 'choice' }, value] });
    const talking: Panel = { layers: [], speechBubbles: [says('always'), says('left', chose('left')), says('right', chose('right'))] };
    const ids = (p: Panel) => (p.speechBubbles ?? []).map((b) => b.id);

    it('shows only the balloons whose condition holds', () => {
      expect(ids(resolvePanelVariant(talking, { choice: 'left' }).panel)).toEqual(['always', 'left']);
      expect(ids(resolvePanelVariant(talking, { choice: 'right' }).panel)).toEqual(['always', 'right']);
      expect(ids(resolvePanelVariant(talking, {}).panel)).toEqual(['always']);
      expect(ids(talking)).toEqual(['always', 'left', 'right']); // the manifest stays as it is
    });

    it('shows every balloon while there is no variable context yet', () => {
      expect(resolvePanelVariant(talking, null).panel).toBe(talking);
    });

    it('keeps object identity while the same balloons show', () => {
      const first = resolvePanelVariant(talking, { choice: 'left' }).panel;
      const again = resolvePanelVariant(talking, { choice: 'left', other: 1 }).panel;
      expect(again).toBe(first);
      const all: Panel = { layers: [], speechBubbles: [says('a', chose('left'))] };
      expect(resolvePanelVariant(all, { choice: 'left' }).panel).toBe(all);
    });

    it('applies to the balloons of a variant and to a forced base panel', () => {
      const varied: Panel = { ...talking, variants: [{ id: 'v', when: { var: 'on' }, overrides: { speechBubbles: [says('v-left', chose('left')), says('v')] } }] };
      expect(ids(resolvePanelVariant(varied, { on: true }).panel)).toEqual(['v']);
      expect(resolvePanelVariant(varied, { on: true }).variantId).toBe('v');
      expect(ids(resolvePanelVariant(varied, { on: true, choice: 'right' }, null).panel)).toEqual(['always', 'right']);
      // the list of a variant is the same array each time, so nothing is drawn anew
      expect(resolvePanelVariant(varied, { on: true }).panel.speechBubbles).toBe(resolvePanelVariant(varied, { on: true }).panel.speechBubbles);
    });

    it('ignores the speech preference of old manifests (the toggle is implicit since 1.3)', () => {
      const old: Panel = { layers: [], speechBubbles: [says('a', { var: 'prefs.speech' }), says('b', { '==': [{ var: 'prefs.speech' }, true] })] };
      expect(resolvePanelVariant(old, { choice: 'left' }).panel).toBe(old);
    });

    it('resolvePanels filters the balloons of every panel', () => {
      const plain: Panel = { layers: [] };
      const resolved = resolvePanels({ a: plain, b: talking }, { choice: 'left' });
      expect(resolved['a']).toBe(plain);
      expect(ids(resolved['b'])).toEqual(['always', 'left']);
    });
  });
});
