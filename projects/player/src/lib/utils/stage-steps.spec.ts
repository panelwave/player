import { buildStageSteps, pageReadingOrder, reachedRangeEnd, resolveStageRef, stageSfxCues, stageStepIndex, type StageStep } from './stage-steps';
import type { Panel, PanelWaveManifest } from '../types';

const place = (ids: string[]) => ids.map((panelId, i) => ({ panelId, x: 0, y: i / ids.length, w: 1, h: 1 / ids.length }));
const page = (id: string, format: string, ids: string[], readingOrder?: string[]) => ({
  id,
  layout: { format, placements: place(ids) },
  ...(readingOrder ? { readingOrder } : {}),
});

/** c1: a → b → c (desktop: D1 [a,b], D2 [c]; mobile: M1 [a], M2 [b,c]); c2: x → y, no pages. */
const work = (): PanelWaveManifest =>
  ({
    chapters: [
      {
        id: 'c1',
        panels: { a: {}, b: {}, c: {} },
        graph: { entry: 'a', edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
        pages: [
          page('D1', 'desktop-landscape', ['a', 'b'], ['b', 'a']),
          page('D2', 'desktop-landscape', ['c']),
          page('M1', 'mobile-portrait', ['a']),
          page('M2', 'mobile-portrait', ['b', 'c']),
        ],
      },
      {
        id: 'c2',
        panels: { x: {}, y: {} },
        graph: { entry: 'x', edges: [{ from: 'x', to: 'y' }] },
      },
    ],
  }) as unknown as PanelWaveManifest;

const ids = (steps: StageStep[]) => steps.map((s) => `${s.kind}:${s.kind === 'page' ? s.pageId : s.panelId}`);

describe('stage-steps', () => {
  it('pageReadingOrder: readingOrder, else placement order', () => {
    expect(pageReadingOrder(page('P', 'f', ['a', 'b'], ['b', 'a']) as never)).toEqual(['b', 'a']);
    expect(pageReadingOrder(page('P', 'f', ['a', 'b']) as never)).toEqual(['a', 'b']);
  });

  describe('buildStageSteps', () => {
    it('panels: every panel in reading order, with the page of the format', () => {
      const steps = buildStageSteps(work(), { mode: 'panels', pageFormat: 'desktop-landscape' });
      expect(ids(steps)).toEqual(['panel:a', 'panel:b', 'panel:c', 'panel:x', 'panel:y']);
      expect(steps[2].pageId).toBe('D2');
      expect(steps[3].pageId).toBeUndefined();
    });

    it('pages: one step per page of the format; chapters without pages fall back to panels', () => {
      const steps = buildStageSteps(work(), { mode: 'pages', pageFormat: 'desktop-landscape' });
      expect(ids(steps)).toEqual(['page:D1', 'page:D2', 'panel:x', 'panel:y']);
      // A page step names the page's first panel in its reading order.
      expect(steps[0].panelId).toBe('b');
    });

    it('page-then-panels: the page, then its panels in reading order', () => {
      expect(ids(buildStageSteps(work(), { mode: 'page-then-panels', pageFormat: 'mobile-portrait' }))).toEqual([
        'page:M1',
        'panel:a',
        'page:M2',
        'panel:b',
        'panel:c',
        'panel:x',
        'panel:y',
      ]);
    });

    it('lists only the scoped chapter', () => {
      expect(ids(buildStageSteps(work(), { mode: 'panels', pageFormat: null, chapterIds: ['c2'] }))).toEqual([
        'panel:x',
        'panel:y',
      ]);
    });

    it('is empty without a manifest', () => {
      expect(buildStageSteps(null, { mode: 'panels', pageFormat: null })).toEqual([]);
    });
  });

  describe('resolveStageRef', () => {
    it('resolves chapters, pages and panels; a bare id is a page first, then a panel', () => {
      const m = work();
      expect(resolveStageRef(m, { chapterId: 'c2' })).toEqual({ chapterId: 'c2' });
      expect(resolveStageRef(m, { pageId: 'M2' })).toEqual({ chapterId: 'c1', pageId: 'M2' });
      expect(resolveStageRef(m, { panelId: 'c' }, 'mobile-portrait')).toEqual({ chapterId: 'c1', panelId: 'c', pageId: 'M2' });
      expect(resolveStageRef(m, { panelId: 'y' })).toEqual({ chapterId: 'c2', panelId: 'y' });
      expect(resolveStageRef(m, { id: 'D2' })).toEqual({ chapterId: 'c1', pageId: 'D2' });
      expect(resolveStageRef(m, { id: 'b' }, 'desktop-landscape')).toEqual({ chapterId: 'c1', panelId: 'b', pageId: 'D1' });
    });

    it('is null for nothing or an unknown id', () => {
      expect(resolveStageRef(work(), null)).toBeNull();
      expect(resolveStageRef(work(), { id: 'nope' })).toBeNull();
      expect(resolveStageRef(work(), { chapterId: 'nope' })).toBeNull();
    });
  });

  describe('reachedRangeEnd', () => {
    const panel = (panelId: string, pageId?: string, chapterId = 'c1'): StageStep => ({ kind: 'panel', chapterId, panelId, ...(pageId ? { pageId } : {}) });
    const pg = (pageId: string, panelId: string, chapterId = 'c1'): StageStep => ({ kind: 'page', chapterId, panelId, pageId });

    it('ends where the work (or scope) ends', () => {
      expect(reachedRangeEnd('panels', panel('c'), null, null)).toBeTrue();
      expect(reachedRangeEnd('panels', panel('b'), panel('c'), null)).toBeFalse();
    });

    it('to a panel: on that panel; page steps on its page', () => {
      const to = { chapterId: 'c1', panelId: 'b', pageId: 'D1' };
      expect(reachedRangeEnd('panels', panel('a', 'D1'), panel('b', 'D1'), to)).toBeFalse();
      expect(reachedRangeEnd('panels', panel('b', 'D1'), panel('c', 'D2'), to)).toBeTrue();
      expect(reachedRangeEnd('pages', pg('D1', 'a'), pg('D2', 'c'), to)).toBeTrue();
      // page-then-panels: the page is followed by its panels.
      expect(reachedRangeEnd('page-then-panels', pg('D1', 'a'), panel('a', 'D1'), to)).toBeFalse();
    });

    it('to a page: page steps on it, panel steps on its last panel', () => {
      const to = { chapterId: 'c1', pageId: 'M2' };
      expect(reachedRangeEnd('pages', pg('M2', 'b'), panel('x', undefined, 'c2'), to)).toBeTrue();
      expect(reachedRangeEnd('panels', panel('b', 'M2'), panel('c', 'M2'), to)).toBeFalse();
      expect(reachedRangeEnd('panels', panel('c', 'M2'), panel('x', undefined, 'c2'), to)).toBeTrue();
      expect(reachedRangeEnd('page-then-panels', pg('M2', 'b'), panel('b', 'M2'), to)).toBeFalse();
    });

    it('to a chapter: when the next step leaves it', () => {
      const to = { chapterId: 'c1' };
      expect(reachedRangeEnd('panels', panel('b'), panel('c'), to)).toBeFalse();
      expect(reachedRangeEnd('panels', panel('c'), panel('x', undefined, 'c2'), to)).toBeTrue();
      expect(reachedRangeEnd('page-then-panels', pg('D2', 'c'), panel('c', 'D2'), to)).toBeFalse();
    });
  });

  it('stageSfxCues: sound effects with a sound, in showAtMs order (ties: layer order), visible ones only', () => {
    const sfx = (id: string, extra: Record<string, unknown> = {}) => ({ kind: 'sfx', id, text: 'BANG', assetId: 'snd', ...extra });
    const panel = {
      layers: [
        { kind: 'image', id: 'bg' },
        sfx('late', { showAtMs: 900 }),
        sfx('silent', { assetId: undefined }),
        sfx('first'),
        sfx('tie', { showAtMs: 900 }),
        sfx('hidden', { visibleIf: { var: 'x' } }),
      ],
    } as unknown as Panel;
    expect(stageSfxCues(panel)).toEqual(['first', 'hidden', 'late', 'tie']);
    expect(stageSfxCues(panel, (layer) => !layer.visibleIf)).toEqual(['first', 'late', 'tie']);
    expect(stageSfxCues(null)).toEqual([]);
  });

  it('stageStepIndex finds a position by kind', () => {
    const steps = buildStageSteps(work(), { mode: 'page-then-panels', pageFormat: 'mobile-portrait' });
    expect(stageStepIndex(steps, { kind: 'page', chapterId: 'c1', panelId: 'b', pageId: 'M2' })).toBe(2);
    expect(stageStepIndex(steps, { kind: 'panel', chapterId: 'c1', panelId: 'c', pageId: 'M2' })).toBe(4);
    expect(stageStepIndex(steps, { kind: 'panel', chapterId: 'c9', panelId: 'q' })).toBe(-1);
  });
});
