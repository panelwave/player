import { stageRangeReport } from './stage-report';
import { stageRangeSteps, type StageStep } from './stage-steps';
import type { PanelWaveManifest } from '../types';

describe('stage range report', () => {
  const manifest = {
    chapters: [
      {
        id: 'c1',
        panels: {
          a: { layers: [{ kind: 'image', id: 'a-bg' }], contentWarnings: ['violence'] },
          b: {
            layers: [
              { kind: 'sfx', id: 'b-boom', assetId: 'snd' },
              { kind: 'sfx', id: 'b-word' },
            ],
            accessibility: { audioAssetId: 'desc-b' },
          },
          c: { layers: [{ kind: 'video', id: 'c-clip' }], contentWarnings: ['violence', ' blood '] },
          d: { 'x-locked': true, layers: [] },
          e: { layers: [] },
        },
      },
    ],
  } as unknown as PanelWaveManifest;

  it('counts what the start screen names', () => {
    const report = stageRangeReport(manifest, ['a', 'b', 'c', 'd', 'e', 'a', 'zz'], (id) => (id === 'e' ? 'age' : null));
    expect(report).toEqual({
      panels: 5,
      locked: 2, // the locked stub and the age-checked panel
      ageLocked: ['e'],
      described: 1,
      videos: 1,
      contentWarnings: ['violence', 'blood'],
      sfxCues: 1, // lettering without a sound keeps its panel time
    });
  });

  it('an empty range reports nothing', () => {
    expect(stageRangeReport(null, [], () => null).panels).toBe(0);
  });

  describe('stageRangeSteps', () => {
    const steps: StageStep[] = [
      { kind: 'panel', chapterId: 'c1', panelId: 'a', pageId: 'P1' },
      { kind: 'panel', chapterId: 'c1', panelId: 'b', pageId: 'P1' },
      { kind: 'panel', chapterId: 'c1', panelId: 'c', pageId: 'P2' },
      { kind: 'panel', chapterId: 'c2', panelId: 'd', pageId: 'P3' },
      { kind: 'panel', chapterId: 'c2', panelId: 'e', pageId: 'P3' },
    ];
    const ids = (list: StageStep[]) => list.map((s) => s.panelId);

    it('is every step without a range', () => {
      expect(ids(stageRangeSteps(steps, null, null))).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('runs from the first step at from to the last step at to', () => {
      expect(ids(stageRangeSteps(steps, { chapterId: 'c1', pageId: 'P1', panelId: 'b' }, { chapterId: 'c2', pageId: 'P3' }))).toEqual(['b', 'c', 'd', 'e']);
      expect(ids(stageRangeSteps(steps, { chapterId: 'c1', pageId: 'P2' }, { chapterId: 'c1' }))).toEqual(['c']);
      expect(ids(stageRangeSteps(steps, { chapterId: 'c2' }, null))).toEqual(['d', 'e']);
    });

    it('is empty when the range is backwards or its start is unknown', () => {
      expect(stageRangeSteps(steps, { chapterId: 'c2', panelId: 'e' }, { chapterId: 'c1', panelId: 'a' })).toEqual([]);
      expect(stageRangeSteps(steps, { chapterId: 'c9' }, null)).toEqual([]);
    });
  });
});
