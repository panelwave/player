import { TestBed } from '@angular/core/testing';
import { FlowEngineService } from '../services/flow-engine.service';
import { VariableStoreService } from '../services/variable-store.service';
import type { Chapter, Edge, Panel } from '../types';
import { evaluateJsonLogic } from './json-logic-utils';
import { ScrollPathItem, ScrollPathSource, ScrollPathWalker, SCROLL_LOOP_LIMIT } from './scroll-path';

const panel = (id: string, extra: Partial<Panel> = {}): Panel => ({ id, layers: [], ...extra }) as unknown as Panel;
const panels = (...ids: string[]): Record<string, Panel> => Object.fromEntries(ids.map((id) => [id, panel(id)]));
const chapter = (id: string, ps: Record<string, Panel>, entry: string, edges: Edge[]): Chapter =>
  ({ id, title: { 'en-US': id }, panels: ps, graph: { entry, edges } }) as unknown as Chapter;

const keys = (items: readonly ScrollPathItem[]): string[] => items.map((item) => item.key);

describe('scroll-path', () => {
  let flow: FlowEngineService;
  let live: VariableStoreService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    flow = TestBed.inject(FlowEngineService);
    live = TestBed.inject(VariableStoreService);
    live.resetAll();
  });

  /** A source like the shell's: labelled open edges (two or more) are a decision. */
  function source(chapters: Chapter[], over: Partial<ScrollPathSource> = {}): ScrollPathSource {
    const owner = new Map<string, string>();
    for (const c of chapters) for (const id of Object.keys(c.panels ?? {})) owner.set(id, c.id);
    return {
      chapters,
      inScope: () => true,
      chapterOf: (id) => owner.get(id),
      next: (c, id, ctx) => flow.getNextInChapter(c, id, ctx),
      isDecision: (c, id, ctx) =>
        (c.graph?.edges ?? []).filter(
          (e) => e.from === id && !!e.label && (!e.condition || evaluateJsonLogic(e.condition, ctx))
        ).length > 1,
      isLocked: () => false,
      needsAgeGate: () => false,
      ...over,
    };
  }

  const linear = (): Chapter[] => [
    chapter('c1', panels('p1', 'p2', 'p3'), 'p1', [
      { from: 'p1', to: 'p2' },
      { from: 'p2', to: 'p3' },
    ]),
    chapter('c2', panels('q1', 'q2'), 'q1', [{ from: 'q1', to: 'q2' }]),
  ];

  it('walks a linear work across chapters, with dividers, to the end', () => {
    const walker = new ScrollPathWalker(source(linear()), live.clone());
    walker.begin('c1', 'p1', { divider: true });
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['chapter:c1#1', 'p1#1', 'p2#1', 'p3#1', 'chapter:c2#2', 'q1#1', 'q2#1', 'end']);
    expect(walker.done).toBeTrue();
    expect(walker.terminal?.kind).toBe('end');
    expect(walker.step()).toEqual([]);
  });

  describe('chapter headings (format 1.22)', () => {
    const heading = (id: string, purpose = 'chapter'): Panel =>
      panel(id, { layers: [{ id: `${id}-tb`, kind: 'displayText', purpose, texts: { title: { 'en-US': '{chapter.title}' } } }] } as never);
    const headed = (purpose = 'chapter'): Chapter[] => [
      chapter('c1', { h1: heading('h1', purpose), p1: panel('p1') }, 'h1', [{ from: 'h1', to: 'p1' }]),
      chapter('c2', { h2: heading('h2', purpose), q1: panel('q1') }, 'h2', [{ from: 'h2', to: 'q1' }]),
    ];

    it('a chapter that starts with its heading text panel gets no divider: the heading is the divider', () => {
      const walker = new ScrollPathWalker(source(headed()), live.clone());
      walker.begin('c1', 'h1', { divider: true });
      walker.extend(() => false);
      expect(keys(walker.items)).toEqual(['h1#1', 'p1#1', 'h2#1', 'q1#1', 'end']);
    });

    it('keeps the divider for another purpose, and for a locked heading', () => {
      let walker = new ScrollPathWalker(source(headed('quote')), live.clone());
      walker.begin('c1', 'h1', { divider: true });
      walker.extend(() => false);
      expect(keys(walker.items)).toEqual(['chapter:c1#1', 'h1#1', 'p1#1', 'chapter:c2#2', 'h2#1', 'q1#1', 'end']);

      walker = new ScrollPathWalker(source(headed(), { isLocked: (_c, id) => id === 'h2' }), live.clone());
      walker.begin('c1', 'h1', { divider: true });
      walker.extend(() => false);
      expect(keys(walker.items).slice(0, 4)).toEqual(['h1#1', 'p1#1', 'chapter:c2#1', 'lock:h2#1']);
    });

    it('starting in the middle with the path from the entry: the entry heading is the divider', () => {
      const walker = new ScrollPathWalker(source(headed()), live.clone());
      walker.begin('c1', 'p1', { fromEntry: true, divider: true });
      expect(keys(walker.items)).toEqual(['h1#1', 'p1#1']);
    });
  });

  it('opens with the cover instead of a divider', () => {
    const walker = new ScrollPathWalker(source(linear()), live.clone());
    walker.begin('c1', 'p1', { cover: true, divider: true });
    expect(keys(walker.items)).toEqual(['cover', 'p1#1']);
  });

  it('steps one panel at a time and stops when enough is planned', () => {
    const walker = new ScrollPathWalker(source(linear()), live.clone());
    walker.begin('c1', 'p1');
    expect(keys(walker.step())).toEqual(['p2#1']);
    let n = 0;
    walker.extend(() => ++n > 2);
    expect(keys(walker.items)).toEqual(['p1#1', 'p2#1', 'p3#1', 'chapter:c2#1', 'q1#1']);
    expect(walker.done).toBeFalse();
  });

  it('ends at the chapter scope', () => {
    const walker = new ScrollPathWalker(source(linear(), { inScope: (id) => id === 'c1' }), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'p2#1', 'p3#1', 'end']);
  });

  it('simulates edge mutations on the copy and keeps them on the item for the commit', () => {
    const chapters = [
      chapter('c1', panels('p1', 'p2', 'yes', 'no'), 'p1', [
        { from: 'p1', to: 'p2', action: [{ op: 'set', var: 'flag', value: true }] },
        { from: 'p2', to: 'yes', condition: { '==': [{ var: 'flag' }, true] }, priority: 1 },
        { from: 'p2', to: 'no' },
      ]),
    ];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'p2#1', 'yes#1', 'end']);
    expect(walker.items[1].effects).toEqual([{ op: 'set', var: 'flag', value: true }]);
    expect(walker.items[1].effectsChapterId).toBe('c1');
    expect(walker.items[2].effects).toBeUndefined();
    // The live store is untouched until the shell commits.
    expect(live.createContext('c1')['flag']).toBeUndefined();
  });

  it('resolves panel variants on the simulated store', () => {
    const chapters = [
      chapter(
        'c1',
        {
          p1: panel('p1'),
          p2: panel('p2', {
            title: { 'en-US': 'base' },
            variants: [{ id: 'v-flag', when: { '==': [{ var: 'flag' }, true] }, overrides: { title: { 'en-US': 'variant' } } }],
          } as Partial<Panel>),
        },
        'p1',
        [{ from: 'p1', to: 'p2', action: [{ op: 'set', var: 'flag', value: true }] }]
      ),
    ];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.step();
    expect(walker.items[1].variantId).toBe('v-flag');
    expect(walker.items[1].panel?.title).toEqual({ 'en-US': 'variant' });
  });

  describe('decisions', () => {
    const branching = (): Chapter[] => [
      chapter('c1', panels('p1', 'a', 'b', 'end'), 'p1', [
        { from: 'p1', to: 'a', label: { 'en-US': 'Left' } },
        { from: 'p1', to: 'b', label: { 'en-US': 'Right' } },
        { from: 'a', to: 'end' },
        { from: 'b', to: 'end' },
      ]),
    ];

    it('a decision ends the strip with a choice card', () => {
      const walker = new ScrollPathWalker(source(branching()), live.clone());
      walker.begin('c1', 'p1');
      walker.extend(() => false);
      expect(keys(walker.items)).toEqual(['p1#1', 'decision:p1#1']);
      expect(walker.terminal?.kind).toBe('decision');
      expect(walker.items[1].panelId).toBe('p1');
    });

    it('choose() appends the branch below the card and simulates the choice', () => {
      const walker = new ScrollPathWalker(source(branching()), live.clone());
      walker.begin('c1', 'p1');
      walker.step();
      const added = walker.choose('b', [{ op: 'set', var: 'side', value: 'right' }]);
      expect(keys(added)).toEqual(['b#1']);
      expect(added[0].effects).toBeUndefined();
      expect(walker.items[1].chosen).toBe('b');
      walker.extend(() => false);
      expect(keys(walker.items)).toEqual(['p1#1', 'decision:p1#1', 'b#1', 'end#1', 'end']);
    });

    it('choose() does nothing without a pending decision', () => {
      const walker = new ScrollPathWalker(source(linear()), live.clone());
      walker.begin('c1', 'p1');
      expect(walker.choose('p3')).toEqual([]);
    });

    it('the card carries the options of the source, evaluated where the reader decides', () => {
      const src = source(branching(), {
        choices: (c, id, ctx) =>
          (c.graph?.edges ?? [])
            .filter((e) => e.from === id && !!e.label && (!e.condition || evaluateJsonLogic(e.condition, ctx)))
            .map((edge) => ({ to: edge.to, edge })),
      });
      const walker = new ScrollPathWalker(src, live.clone());
      walker.begin('c1', 'p1');
      walker.step();
      expect(walker.items[1].options?.map((o) => o.to)).toEqual(['a', 'b']);
      expect(walker.items[1].options?.[0].edge?.label).toEqual({ 'en-US': 'Left' });
    });

    it('choose() replaces the card with a new object (views compare by identity)', () => {
      const walker = new ScrollPathWalker(source(branching()), live.clone());
      walker.begin('c1', 'p1');
      walker.step();
      const card = walker.items[1];
      walker.choose('a');
      expect(walker.items[1]).not.toBe(card);
      expect(walker.items[1].key).toBe(card.key);
      expect(card.chosen).toBeUndefined();
    });
  });

  describe('jumpTo()', () => {
    it('continues the strip at the target after its last panel', () => {
      const walker = new ScrollPathWalker(source(linear()), live.clone());
      walker.begin('c1', 'p1');
      const added = walker.jumpTo('p3');
      expect(keys(added)).toEqual(['p3#1']);
      walker.extend(() => false);
      expect(keys(walker.items)).toEqual(['p1#1', 'p3#1', 'chapter:c2#1', 'q1#1', 'q2#1', 'end']);
    });

    it('into another chapter with a divider', () => {
      const walker = new ScrollPathWalker(source(linear()), live.clone());
      walker.begin('c1', 'p1');
      expect(keys(walker.jumpTo('q2'))).toEqual(['chapter:c2#1', 'q2#1']);
    });

    it('nothing after a terminal item', () => {
      const walker = new ScrollPathWalker(source(linear()), live.clone());
      walker.begin('c1', 'p1');
      walker.extend(() => false);
      expect(walker.jumpTo('p2')).toEqual([]);
    });
  });

  it('the loop guard stops the strip after the third visit to a panel', () => {
    const chapters = [chapter('c1', panels('p1', 'p2'), 'p1', [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p1' }])];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'p2#1', 'p1#2', 'p2#2', 'p1#3', 'p2#3', 'stop:p1']);
    expect(SCROLL_LOOP_LIMIT).toBe(3);
  });

  it('a locked panel and an age gate end the strip', () => {
    const locked = new ScrollPathWalker(source(linear(), { isLocked: (_c, id) => id === 'p3' }), live.clone());
    locked.begin('c1', 'p1');
    locked.extend(() => false);
    expect(keys(locked.items)).toEqual(['p1#1', 'p2#1', 'lock:p3#1']);
    expect(locked.terminal?.panelId).toBe('p3');

    const gated = new ScrollPathWalker(source(linear(), { needsAgeGate: (_c, id) => id === 'q1' }), live.clone());
    gated.begin('c1', 'p1');
    gated.extend(() => false);
    expect(keys(gated.items)).toEqual(['p1#1', 'p2#1', 'p3#1', 'chapter:c2#1', 'gate:q1#1']);
  });

  it('a locked start panel is a lock card at once', () => {
    const walker = new ScrollPathWalker(source(linear(), { isLocked: () => true }), live.clone());
    walker.begin('c1', 'p1');
    expect(keys(walker.items)).toEqual(['lock:p1#1']);
    expect(walker.done).toBeTrue();
  });

  it('follows edges into other chapters with a divider', () => {
    const chapters = [
      chapter('c1', panels('p1'), 'p1', [{ from: 'p1', to: 'q2' }]),
      chapter('c2', panels('q1', 'q2'), 'q1', [{ from: 'q1', to: 'q2' }]),
    ];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'chapter:c2#1', 'q2#1', 'end']);
    expect(walker.items[2].chapterId).toBe('c2');
  });

  it('an edge to an unknown panel ends the strip', () => {
    const chapters = [chapter('c1', panels('p1'), 'p1', [{ from: 'p1', to: 'ghost' }])];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'end']);
  });

  it('a chapter without edges follows its reading order', () => {
    const chapters = [chapter('c1', panels('p1', 'p2', 'p3'), 'p1', [])];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    expect(keys(walker.items)).toEqual(['p1#1', 'p2#1', 'p3#1', 'end']);
  });

  describe('starting in the middle', () => {
    it('plans from the entry up to the panel; the prefix carries no effects and is not simulated', () => {
      const chapters = [
        chapter('c1', panels('p1', 'p2', 'p3'), 'p1', [
          { from: 'p1', to: 'p2', action: [{ op: 'increment', var: 'count', value: 1 }] },
          { from: 'p2', to: 'p3' },
        ]),
      ];
      live.applyMutations([{ op: 'set', var: 'count', value: 1 }]); // already read in another view
      const sim = live.clone();
      const walker = new ScrollPathWalker(source(chapters), sim);
      expect(walker.begin('c1', 'p3', { fromEntry: true, divider: true })).toEqual({ onPath: true });
      expect(keys(walker.items)).toEqual(['chapter:c1#1', 'p1#1', 'p2#1', 'p3#1']);
      expect(walker.items.every((item) => !item.effects)).toBeTrue();
      expect(sim.createContext('c1')['count']).toBe(1);
    });

    it('a panel off the path from the entry starts the strip on its own', () => {
      const chapters = [
        chapter('c1', panels('p1', 'a', 'b'), 'p1', [
          { from: 'p1', to: 'a', label: { 'en-US': 'A' } },
          { from: 'p1', to: 'b', label: { 'en-US': 'B' } },
        ]),
      ];
      const walker = new ScrollPathWalker(source(chapters), live.clone());
      expect(walker.begin('c1', 'b', { fromEntry: true })).toEqual({ onPath: false });
      expect(keys(walker.items)).toEqual(['b#1']);
    });

    it('the prefix follows choices the reader already made', () => {
      const chapters = [
        chapter('c1', panels('p1', 'a', 'b'), 'p1', [
          { from: 'p1', to: 'a', label: { 'en-US': 'A' } },
          { from: 'p1', to: 'b', label: { 'en-US': 'B' } },
        ]),
      ];
      const walker = new ScrollPathWalker(source(chapters, { chosen: (id) => (id === 'p1' ? 'b' : undefined) }), live.clone());
      expect(walker.begin('c1', 'b', { fromEntry: true })).toEqual({ onPath: true });
      expect(keys(walker.items)).toEqual(['p1#1', 'b#1']);
    });
  });

  it('resume() continues a kept prefix with a fresh simulation', () => {
    const walker = new ScrollPathWalker(source(linear()), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    const prefix = walker.items.slice(0, 2); // p1, p2: cut below p2
    const resumed = ScrollPathWalker.resume(source(linear()), live.clone(), prefix);
    resumed.extend(() => false);
    expect(keys(resumed.items)).toEqual(['p1#1', 'p2#1', 'p3#1', 'chapter:c2#1', 'q1#1', 'q2#1', 'end']);
  });

  it('resume() keeps occurrence counts, so a loop still stops', () => {
    const chapters = [chapter('c1', panels('p1', 'p2'), 'p1', [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p1' }])];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c1', 'p1');
    walker.extend(() => false);
    const resumed = ScrollPathWalker.resume(source(chapters), live.clone(), walker.items.slice(0, 5));
    resumed.extend(() => false);
    expect(keys(resumed.items)).toEqual(['p1#1', 'p2#1', 'p1#2', 'p2#2', 'p1#3', 'p2#3', 'stop:p1']);
  });

  it('previousChapter() gives the chapter before the strip, from its entry, without terminals', () => {
    const walker = new ScrollPathWalker(source(linear()), live.clone());
    walker.begin('c2', 'q1', { divider: true });
    const before = walker.previousChapter();
    expect(keys(before!)).toEqual(['chapter:c1#2', 'p1#1', 'p2#1', 'p3#1']);
    expect(before!.every((item) => item.chapterId === 'c1' && !item.effects)).toBeTrue();
    // No chapter before the first one.
    const first = new ScrollPathWalker(source(linear()), live.clone());
    first.begin('c1', 'p1');
    expect(first.previousChapter()).toBeNull();
  });

  it('previousChapter() stops at a decision whose branch is unknown', () => {
    const chapters = [
      chapter('c1', panels('p1', 'a', 'b'), 'p1', [
        { from: 'p1', to: 'a', label: { 'en-US': 'A' } },
        { from: 'p1', to: 'b', label: { 'en-US': 'B' } },
      ]),
      chapter('c2', panels('q1'), 'q1', []),
    ];
    const walker = new ScrollPathWalker(source(chapters), live.clone());
    walker.begin('c2', 'q1');
    expect(keys(walker.previousChapter()!)).toEqual(['chapter:c1#1', 'p1#1']);
  });
});
