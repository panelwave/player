import { TestBed } from '@angular/core/testing';
import { FlowEngineService } from './flow-engine.service';
import { VariableStoreService } from './variable-store.service';
import type { Chapter, Edge, Panel } from '../types';
import { evaluateJsonLogic } from '../utils/json-logic-utils';
import type { ScrollPathItem, ScrollPathSource } from '../utils/scroll-path';
import {
  ScrollViewController,
  SCROLL_CHROME_DISTANCE,
  SCROLL_SEEN_MS,
  type ScrollStripContext,
} from './scroll-view.controller';

/** Square artwork (1000 × 1000): in a 400 px strip a panel is 400 px high, the gap 20 px. */
const SQUARE = { variants: [{ src: 'sq.jpg', w: 1000, h: 1000 }] };
const W = 400;
const VH = 800;

const panel = (id: string, sized = true): Panel =>
  ({ id, layers: sized ? [{ id: 'bg', kind: 'image', assetId: 'sq', z: 0 }] : [] }) as unknown as Panel;
const chapter = (id: string, ids: string[], edges: Edge[], sized = true): Chapter =>
  ({
    id,
    title: { 'en-US': id },
    panels: Object.fromEntries(ids.map((p) => [p, panel(p, sized)])),
    graph: { entry: ids[0], edges },
  }) as unknown as Chapter;
/** A linear chapter whose every edge sets `n` to the target's number. */
const linear = (id: string, prefix: string, count: number, sized = true): Chapter => {
  const ids = Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
  const edges = ids.slice(1).map((to, i) => ({ from: ids[i], to, action: [{ op: 'set', var: 'n', value: i + 2 }] }) as Edge);
  return chapter(id, ids, edges, sized);
};
const keys = (items: readonly ScrollPathItem[]): string[] => items.map((item) => item.key);

describe('ScrollViewController', () => {
  let flow: FlowEngineService;
  let live: VariableStoreService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    flow = TestBed.inject(FlowEngineService);
    live = TestBed.inject(VariableStoreService);
    live.resetAll();
  });

  function source(chapters: Chapter[]): ScrollPathSource {
    const owner = new Map<string, string>();
    for (const c of chapters) for (const id of Object.keys(c.panels ?? {})) owner.set(id, c.id);
    return {
      chapters,
      inScope: () => true,
      chapterOf: (id) => owner.get(id),
      next: (c, id, ctx) => flow.getNextInChapter(c, id, ctx),
      isDecision: (c, id, ctx) =>
        (c.graph?.edges ?? []).filter((e) => e.from === id && !!e.label && (!e.condition || evaluateJsonLogic(e.condition, ctx)))
          .length > 1,
      isLocked: () => false,
      needsAgeGate: () => false,
    };
  }

  const context: ScrollStripContext = {
    homeFormat: 'mobile-portrait',
    preset: { scrollView: true, scrollGap: 0.05 } as never,
    getAsset: (id) => (id === 'sq' ? SQUARE : null),
  };

  function create(chapters: Chapter[], start: [string, string] = [chapters[0].id, chapters[0].graph!.entry as string]): ScrollViewController {
    const controller = new ScrollViewController(source(chapters), () => live.clone(), context);
    controller.start(start[0], start[1]);
    controller.setContainerWidth(W);
    return controller;
  }

  it('lays out panels at the strip width with the work gap', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    expect(controller.width).toBe(W);
    expect(controller.layout.heightOf(0)).toBe(400);
    expect(controller.layout.topOf(1)).toBe(420);
    expect(controller.geometryOf(0)?.estimated).toBeFalse();
    expect(controller.geometryOf(0)?.panel?.boxWidth).toBe(W);
  });

  it('appends until four viewport heights lie below the viewport', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    // 420 n − 20 ≥ 800 + 4 × 800 → n = 10
    expect(controller.items().length).toBe(10);
    expect(controller.layout.totalHeight - VH).toBeGreaterThanOrEqual(4 * VH);
    // Scrolling down plans further.
    controller.fill(2000, VH);
    expect(controller.items().length).toBe(15);
  });

  it('adjacentIndex() steps to the next or previous panel, from the current item or a given one (J / K)', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const at = (key: string) => controller.indexOfKey(key);
    expect(controller.adjacentIndex(1)).toBe(at('p2#1'));
    expect(controller.adjacentIndex(1, at('p4#1'))).toBe(at('p5#1'));
    expect(controller.adjacentIndex(-1, at('p4#1'))).toBe(at('p3#1'));
    expect(controller.adjacentIndex(-1)).toBe(-1);
  });

  it('also appends until enough panels lie below the current one', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH, 12);
    expect(controller.items().length).toBe(13);
  });

  it('follows the reading line and commits the effects up to the new current item once', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const commits: string[][] = [];
    const current: string[] = [];
    controller.commits$.subscribe((items) => commits.push(keys(items)));
    controller.currentChange$.subscribe((item) => current.push(item.key));

    controller.update(0, VH, 0);
    expect(controller.current()).toBe(0);
    expect(commits).toEqual([]);

    // Reading line at 420 + 320: p2.
    controller.update(420, VH, 1000);
    expect(controller.current()).toBe(1);
    expect(commits).toEqual([['p2#1']]);

    // Jump past p3: both effects in order.
    controller.update(3 * 420, VH, 2000);
    expect(controller.current()).toBe(3);
    expect(commits).toEqual([['p2#1'], ['p3#1', 'p4#1']]);

    // Back up and down again: nothing is committed twice.
    controller.update(0, VH, 3000);
    controller.update(3 * 420, VH, 4000);
    expect(commits.length).toBe(2);
    expect(current).toEqual(['p2#1', 'p4#1', 'p1#1', 'p4#1']);
  });

  it('counts a panel as seen after 700 ms on screen', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const seen: string[] = [];
    controller.seen$.subscribe((item) => seen.push(item.key));
    expect(controller.update(0, VH, 0)).toBe(SCROLL_SEEN_MS);
    controller.update(0, VH, SCROLL_SEEN_MS - 1);
    expect(seen).toEqual([]);
    controller.update(0, VH, SCROLL_SEEN_MS);
    // p1 fully, p2 with 380 of 400 px.
    expect(seen).toEqual(['p1#1', 'p2#1']);
    controller.update(0, VH, 5000);
    expect(seen.length).toBe(2);
  });

  it('restarts the seen clock when a panel leaves the screen', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const seen: string[] = [];
    controller.seen$.subscribe((item) => seen.push(item.key));
    controller.update(840, VH, 0); // p3, p4 on screen
    controller.update(4000, VH, 500); // gone
    controller.update(840, VH, 600);
    controller.update(840, VH, 1200);
    expect(seen).toEqual([]);
    controller.update(840, VH, 1300);
    expect(seen).toContain('p3#1');
  });

  it('settles on slow movement and after idle, not while flinging', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    controller.update(0, VH, 0);
    controller.update(300, VH, 10); // 30 px/ms
    expect(controller.settled()).toBeFalse();
    controller.markSettled();
    expect(controller.settled()).toBeTrue();
    controller.update(600, VH, 20);
    expect(controller.settled()).toBeFalse();
    controller.update(601, VH, 1000); // 0.001 px/ms
    expect(controller.settled()).toBeTrue();
  });

  describe('the playing item (§9.2, §9.3)', () => {
    it('is the start item at once', () => {
      const controller = create([linear('c1', 'p', 30)], ['c1', 'p4']);
      expect(controller.activeItem()?.key).toBe('p4#1');
      expect(controller.active()).toBe(controller.current());
    });

    it('follows the current item while settled, and none while a fling passes panels', () => {
      const controller = create([linear('c1', 'p', 30)]);
      controller.fill(0, VH * 10);
      const active: (string | null)[] = [];
      controller.activeChange$.subscribe((item) => active.push(item?.key ?? null));
      controller.update(0, VH, 0);
      // Slow reading: each new current item plays.
      controller.update(420, VH, 5000);
      expect(controller.activeItem()?.key).toBe('p2#1');
      // A fling past ten panels: nothing plays on the way.
      controller.update(420 * 5, VH, 5010);
      controller.update(420 * 12, VH, 5020);
      expect(controller.active()).toBe(-1);
      expect(controller.current()).toBe(12);
      // It settles: the panel it stopped at plays.
      controller.markSettled();
      expect(controller.activeItem()?.key).toBe('p13#1');
      expect(active).toEqual(['p2#1', null, 'p13#1']);
    });

    it('keeps playing through a fast stretch inside the same panel', () => {
      const controller = create([linear('c1', 'p', 30)]);
      controller.fill(0, VH);
      controller.update(0, VH, 0);
      const before = controller.activeItem();
      expect(before?.key).toBe('p1#1');
      controller.update(30, VH, 1); // 30 px/ms, the reading line still on p1
      expect(controller.settled()).toBeFalse();
      expect(controller.currentItem()?.key).toBe('p1#1');
      expect(controller.activeItem()).toBe(before);
    });

    it('moves along when the previous chapter is prepended, without a change', () => {
      const controller = create([linear('c0', 'a', 2), linear('c1', 'p', 20)], ['c1', 'p1']);
      controller.fill(0, VH);
      const changes: unknown[] = [];
      controller.activeChange$.subscribe((item) => changes.push(item));
      controller.prependPrevious();
      expect(controller.activeItem()?.key).toBe('p1#1');
      expect(changes).toEqual([]);
    });
  });

  it('hides the toolbar after scrolling down and shows it after scrolling up or at the top', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    controller.update(500, VH, 0);
    controller.update(500 + SCROLL_CHROME_DISTANCE - 1, VH, 100);
    expect(controller.chromeHidden()).toBeFalse();
    controller.update(500 + SCROLL_CHROME_DISTANCE, VH, 200);
    expect(controller.chromeHidden()).toBeTrue();
    controller.update(500 + SCROLL_CHROME_DISTANCE - 10, VH, 300);
    expect(controller.chromeHidden()).toBeTrue();
    controller.update(500, VH, 400);
    expect(controller.chromeHidden()).toBeFalse();
    controller.update(900, VH, 500);
    expect(controller.chromeHidden()).toBeTrue();
    controller.update(0, VH, 600);
    expect(controller.chromeHidden()).toBeFalse();
    controller.toggleChrome();
    expect(controller.chromeHidden()).toBeTrue();
  });

  it('mounts at most 14 panels and preloads further down', () => {
    const controller = create([linear('c1', 'p', 60)]);
    controller.fill(0, 4000);
    const range = controller.mountRange(0, 4000);
    expect(range.end - range.start).toBe(14);
    const controller2 = create([linear('c1', 'p', 60)]);
    controller2.fill(0, VH);
    const mount = controller2.mountRange(0, VH);
    // 0 .. 800 + 2.5 × 800 = 2800 → p1..p7
    expect(mount).toEqual({ start: 0, end: 7 });
    const preload = controller2.preloadIndices(0, VH);
    expect(preload[0]).toBe(1);
    expect(preload.every((i, n) => n === 0 || i > preload[n - 1])).toBeTrue();
    expect(controller2.mounted(mount, [9]).map((m) => m.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 9]);
  });

  it('keeps the reading line on its item across a width change', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const anchor = controller.anchor(1000, VH)!;
    expect(anchor.key).toBe('p4#1');
    expect(controller.setContainerWidth(300)).toBeTrue();
    expect(controller.setContainerWidth(300)).toBeFalse();
    expect(controller.layout.heightOf(0)).toBe(300);
    const top = controller.scrollTopFor(anchor, VH)!;
    expect(controller.anchor(top, VH)).toEqual(anchor);
    // Wider than 800: the strip stays 800 wide.
    controller.setContainerWidth(1200);
    expect(controller.width).toBe(800);
  });

  it('lays out a text panel (format 1.22) at the strip width × its stripHeight, not estimated', () => {
    const text = (id: string, stripHeight?: number): Panel =>
      ({ id, layers: [{ id: `${id}-tb`, kind: 'displayText', texts: { title: { 'en-US': 'Snow' } }, ...(stripHeight ? { stripHeight } : {}) }] }) as unknown as Panel;
    const c = {
      id: 'c1',
      title: { 'en-US': 'c1' },
      panels: { t1: text('t1', 1.5), t2: text('t2'), p1: panel('p1') },
      graph: { entry: 't1', edges: [{ from: 't1', to: 't2' }, { from: 't2', to: 'p1' }] },
    } as unknown as Chapter;
    const controller = create([c]);
    controller.fill(0, VH);
    expect(controller.layout.heightOf(0)).toBeCloseTo(W * 1.5);
    expect(controller.geometryOf(0)?.estimated).toBeFalse();
    expect(controller.geometryOf(0)?.panel?.boxWidth).toBe(W);
    expect(controller.geometryOf(0)?.panel?.windowX).toBe(0);
    expect(controller.layout.heightOf(1)).toBeCloseTo(W);
  });

  it('lays out a panel without dimensions at 16:9 and corrects it from the loaded image', () => {
    const controller = create([linear('c1', 'p', 30, false)]);
    controller.fill(0, VH);
    expect(controller.geometryOf(0)?.estimated).toBeTrue();
    expect(controller.layout.heightOf(0)).toBeCloseTo(W / (16 / 9));
    const expected = controller.aspectDelta(0, 1);
    expect(expected).toBeCloseTo(W - W / (16 / 9));
    const top1 = controller.layout.topOf(1);
    expect(controller.correctAspect(0, 1)).toBeCloseTo(expected);
    expect(controller.layout.topOf(1)).toBeCloseTo(top1 + expected);
    expect(controller.geometryOf(0)?.estimated).toBeFalse();
    // Once is enough.
    expect(controller.aspectDelta(0, 2)).toBe(0);
    expect(controller.correctAspect(0, 2)).toBe(0);
  });

  it('takes measured card heights and drops them on a width change', () => {
    const controller = create([linear('c1', 'p', 2), linear('c2', 'q', 2)]);
    controller.fill(0, VH);
    const divider = controller.indexOfKey('chapter:c2#1');
    expect(divider).toBeGreaterThan(0);
    expect(controller.layout.heightOf(divider)).toBe(200);
    expect(controller.measureDelta(divider, 260)).toBe(60);
    expect(controller.measure(divider, 260)).toBe(60);
    expect(controller.measureDelta(divider, 260)).toBe(0);
    expect(controller.measure(divider, 260)).toBe(0);
    // Panels are never measured.
    expect(controller.measure(0, 999)).toBe(0);
    controller.setContainerWidth(500);
    expect(controller.layout.heightOf(divider)).toBe(250);
  });

  it('prepends the previous chapter and moves current and commits along', () => {
    const controller = create([linear('c0', 'a', 2), linear('c1', 'p', 30)], ['c1', 'p1']);
    controller.fill(0, VH);
    controller.update(420, VH, 0);
    expect(controller.current()).toBe(1);
    const commits: string[][] = [];
    controller.commits$.subscribe((items) => commits.push(keys(items)));
    const moved = controller.prependPrevious();
    expect(keys(controller.items()).slice(0, 4)).toEqual(['chapter:c0#1', 'a1#1', 'a2#1', 'p1#1']);
    expect(moved).toBe(controller.layout.topOf(3));
    expect(controller.current()).toBe(4);
    // Scrolling back into the prepended chapter commits nothing.
    controller.update(0, VH, 1000);
    expect(commits).toEqual([]);
    // No chapter before c0.
    expect(controller.prependPrevious()).toBe(0);
  });

  it('stops at a decision, continues after a choice and cuts back for Change choice', () => {
    const c1 = chapter('c1', ['p1', 'y1', 'n1'], [
      { from: 'p1', to: 'y1', label: { 'en-US': 'Yes' } } as Edge,
      { from: 'p1', to: 'n1', label: { 'en-US': 'No' } } as Edge,
    ]);
    const controller = create([c1]);
    controller.fill(0, VH);
    expect(keys(controller.items())).toEqual(['p1#1', 'decision:p1#1']);
    expect(controller.done).toBeTrue();
    const before = controller.items()[1];
    controller.choose('y1');
    expect(keys(controller.items())).toEqual(['p1#1', 'decision:p1#1', 'y1#1']);
    // A new decision object, so the card sees the choice.
    expect(controller.items()[1]).not.toBe(before);
    expect(controller.items()[1].chosen).toBe('y1');
    controller.fill(0, VH);
    expect(keys(controller.items())).toEqual(['p1#1', 'decision:p1#1', 'y1#1', 'end']);
    expect(controller.layout.length).toBe(4);

    controller.cutAfter(1);
    expect(keys(controller.items())).toEqual(['p1#1', 'decision:p1#1']);
    expect(controller.items()[1].chosen).toBeUndefined();
    expect(controller.layout.length).toBe(2);
    expect(controller.done).toBeTrue();
    controller.choose('n1');
    expect(keys(controller.items())).toEqual(['p1#1', 'decision:p1#1', 'n1#1']);
  });

  it('re-plans below the current item and keeps unchanged items', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    controller.update(420, VH, 0);
    const below = controller.items()[3];
    controller.replanBelowCurrent(420, VH);
    expect(controller.items()[3]).toBe(below);
    expect(controller.items().length).toBeGreaterThan(4);
  });

  it('commitThrough() commits the effects up to an item once, in reading order', () => {
    const controller = create([linear('c1', 'p', 30)]);
    controller.fill(0, VH);
    const commits: string[][] = [];
    controller.commits$.subscribe((items) => commits.push(keys(items)));
    controller.commitThrough(2);
    expect(commits).toEqual([['p2#1', 'p3#1']]);
    expect(controller.committedIndex).toBe(2);
    controller.commitThrough(1);
    controller.commitThrough(2);
    expect(commits.length).toBe(1);
    // The reading line passing them commits nothing again.
    controller.update(2 * 420, VH, 0);
    expect(commits.length).toBe(1);
  });

  describe('choices on the live store', () => {
    // p1 -(n = 1)-> p2, the decision at p2; branch a sets `side`.
    const branching = (): Chapter =>
      chapter('c1', ['p1', 'p2', 'a', 'a2', 'b'], [
        { from: 'p1', to: 'p2', action: [{ op: 'set', var: 'n', value: 1 }] } as Edge,
        { from: 'p2', to: 'a', label: { 'en-US': 'A' } } as Edge,
        { from: 'p2', to: 'b', label: { 'en-US': 'B' } } as Edge,
        { from: 'a', to: 'a2' } as Edge,
      ]);

    it('chooseOnLive() plans the branch on the live store and counts the card as committed', () => {
      const controller = create([branching()]);
      controller.fill(0, VH);
      expect(keys(controller.items())).toEqual(['p1#1', 'p2#1', 'decision:p2#1']);
      controller.commitThrough(2);
      const added = controller.chooseOnLive('a');
      expect(keys(added)).toEqual(['a#1']);
      expect(controller.committedIndex).toBe(2);
      expect(controller.items()[2].chosen).toBe('a');
      // Not on an open decision: nothing.
      expect(controller.chooseOnLive('b')).toEqual([]);
    });

    it('a re-plan keeps the choice, the card and the branch, and commits nothing twice', () => {
      const controller = create([branching()]);
      controller.fill(0, VH);
      const commits: string[][] = [];
      controller.commits$.subscribe((items) => commits.push(keys(items)));
      controller.commitThrough(2);
      controller.chooseOnLive('a');
      controller.fill(0, VH);
      const card = controller.items()[2];
      const branch = controller.items()[3];
      controller.replanBelowCurrent(0, VH);
      expect(keys(controller.items())).toEqual(['p1#1', 'p2#1', 'decision:p2#1', 'a#1', 'a2#1', 'end']);
      expect(controller.items()[2]).toBe(card);
      expect(controller.items()[3]).toBe(branch);
      controller.update(controller.layout.topOf(4), VH, 0);
      expect(commits).toEqual([['p2#1']]);
    });
  });

  describe('jumpAfter()', () => {
    it('cuts below the item and continues at the target; returns its index', () => {
      const controller = create([linear('c1', 'p', 30)]);
      controller.fill(0, VH);
      const target = controller.jumpAfter(1, 'p20');
      expect(keys(controller.items())).toEqual(['p1#1', 'p2#1', 'p20#1']);
      expect(target).toBe(2);
      // The view fills below (refresh) from the reader's place.
      controller.fill(0, VH);
      expect(keys(controller.items()).slice(0, 4)).toEqual(['p1#1', 'p2#1', 'p20#1', 'p21#1']);
      // The jump's own target carries no edge effects (the shell applied the jump).
      expect(controller.items()[2].effects).toBeUndefined();
    });

    it('a jump into another chapter returns the panel, not the divider', () => {
      const controller = create([linear('c1', 'p', 5), linear('c2', 'q', 5)]);
      controller.fill(0, VH);
      expect(controller.jumpAfter(0, 'q3')).toBe(2);
      expect(keys(controller.items()).slice(0, 3)).toEqual(['p1#1', 'chapter:c2#1', 'q3#1']);
    });

    it('out of range: nothing', () => {
      const controller = create([linear('c1', 'p', 5)]);
      expect(controller.jumpAfter(99, 'p3')).toBe(-1);
    });
  });

  it('a re-plan that reaches a panel over another edge takes the new item (its effects differ)', () => {
    const c1 = chapter('c1', ['p1', 'p2', 'p3'], [
      { from: 'p1', to: 'p2', condition: { '!': { var: 'alt' } }, priority: 2, action: [{ op: 'set', var: 'via', value: 'main' }] } as Edge,
      { from: 'p1', to: 'p2', priority: 1, action: [{ op: 'set', var: 'via', value: 'alt' }] } as Edge,
      { from: 'p2', to: 'p3' } as Edge,
    ]);
    const controller = create([c1]);
    controller.fill(0, VH);
    const before = controller.items()[1];
    expect(before.effects?.[0]).toEqual(jasmine.objectContaining({ value: 'main' }));
    live.applyMutations([{ op: 'set', var: 'alt', value: true }], { chapterId: 'c1' });
    controller.replanBelowCurrent(0, VH);
    expect(controller.items()[1]).not.toBe(before);
    expect(controller.items()[1].effects?.[0]).toEqual(jasmine.objectContaining({ value: 'alt' }));
  });

  it('keeps a jump target current while the strip rests there, even when it is shorter than the reading line', () => {
    // A 2000 px viewport puts the reading line 800 px down: two panels below a panel's top.
    const tall = 2000;
    const controller = create([linear('c1', 'p', 30)], ['c1', 'p5']);
    controller.fill(0, tall);
    const top = controller.startTop();
    controller.update(top, tall, 0);
    expect(controller.currentItem()?.panelId).toBe('p5');
    // Leaving the position hands back to the reading line, and coming back does not pin again.
    controller.update(top + 10, tall, 100);
    expect(controller.currentItem()?.panelId).toBe('p6');
    controller.update(top, tall, 200);
    expect(controller.currentItem()?.panelId).toBe('p6');

    // A jump: on the way the reading line decides, at the target the target is current.
    const target = controller.layout.topOf(10);
    controller.fill(target, tall);
    controller.pin(10);
    controller.update(target / 2, tall, 300);
    expect(controller.current()).not.toBe(10);
    controller.update(target, tall, 400);
    expect(controller.current()).toBe(10);
  });

  it('keeps the pin on its item when the previous chapter is prepended', () => {
    const controller = create([linear('c0', 'a', 3), linear('c1', 'p', 20)], ['c1', 'p3']);
    controller.fill(0, 2000);
    controller.prependPrevious();
    const index = controller.indexOfKey('p3#1');
    expect(index).toBeGreaterThan(0);
    controller.update(controller.layout.topOf(index), 2000, 0);
    expect(controller.currentItem()?.key).toBe('p3#1');
  });

  it('bumps the generation on start', () => {
    const controller = create([linear('c1', 'p', 3)]);
    const generation = controller.generation();
    controller.start('c1', 'p2');
    expect(controller.generation()).toBe(generation + 1);
    expect(keys(controller.items())).toEqual(['p2#1']);
    expect(controller.startIndex()).toBe(0);
  });
});
