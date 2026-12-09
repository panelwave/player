import { stageHotspotChoices, stageSkippedInteractions } from './stage-interactions';
import type { Hotspot, PanelWaveManifest } from '../types';

const rect = { type: 'rect', x: 0, y: 0, w: 0.1, h: 0.1 };
const goTo = (id: string, to: string, visibleIf?: unknown): Hotspot =>
  ({ id, shape: rect, label: { 'en-US': id }, action: { type: 'goTo', to }, ...(visibleIf ? { visibleIf } : {}) }) as unknown as Hotspot;
const modal = (id: string): Hotspot =>
  ({ id, shape: rect, label: { 'en-US': id }, action: { type: 'openModal', title: {}, content: {} } }) as unknown as Hotspot;

describe('stage-interactions', () => {
  describe('stageHotspotChoices', () => {
    it('goTo hotspots leading to two or more panels are a choice, one per target', () => {
      const hotspots = [goTo('a', 'p2'), modal('m'), goTo('b', 'p3'), goTo('a2', 'p2')];
      expect(stageHotspotChoices(hotspots).map((h) => h.id)).toEqual(['a', 'b']);
    });

    it('a single jump (or several to one panel) is no choice', () => {
      expect(stageHotspotChoices([goTo('a', 'p2'), modal('m')])).toEqual([]);
      expect(stageHotspotChoices([goTo('a', 'p2'), goTo('b', 'p2')])).toEqual([]);
      expect(stageHotspotChoices(undefined)).toEqual([]);
    });

    it('only visible hotspots count', () => {
      const hotspots = [goTo('a', 'p2'), goTo('b', 'p3', { var: 'open' })];
      expect(stageHotspotChoices(hotspots, (h) => !h.visibleIf)).toEqual([]);
      expect(stageHotspotChoices(hotspots).length).toBe(2);
    });
  });

  describe('stageSkippedInteractions', () => {
    it('counts every hotspot that is not part of a choice, variants included', () => {
      const manifest = {
        chapters: [
          {
            id: 'c1',
            panels: {
              p1: { hotspots: [goTo('a', 'p2'), goTo('b', 'p3'), goTo('a2', 'p2'), modal('m')] },
              p2: { hotspots: [goTo('back', 'p1')], variants: [{ id: 'v', when: true, overrides: { hotspots: [modal('m2')] } }] },
              p3: {},
            },
          },
        ],
      } as unknown as PanelWaveManifest;
      // p1: the modal; p2: the single jump; the variant: its modal.
      expect(stageSkippedInteractions(manifest)).toBe(3);
    });

    it('is 0 for a work without hotspots', () => {
      expect(stageSkippedInteractions({ chapters: [{ id: 'c1', panels: { p1: {} } }] } as unknown as PanelWaveManifest)).toBe(0);
      expect(stageSkippedInteractions(null)).toBe(0);
    });
  });
});
