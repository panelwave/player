import type { Chapter } from '../types';
import { chapterEntry, chapterReadingOrder, isChapterEndPanel, nextInReadingOrder, previousInReadingOrder } from './reading-order';

const chapter = (panels: string[], entry: string | string[], edges: [string, string][] = []): Chapter =>
  ({
    id: 'c',
    panels: Object.fromEntries(panels.map((id) => [id, { layers: [] }])),
    graph: { entry, edges: edges.map(([from, to]) => ({ from, to })) },
  }) as unknown as Chapter;

describe('chapterReadingOrder', () => {
  it('walks the graph breadth-first from the entry, then appends unreachable panels', () => {
    const c = chapter(['p1', 'p2', 'p3', 'p4', 'orphan'], 'p1', [
      ['p1', 'p3'],
      ['p1', 'p2'],
      ['p3', 'p4'],
    ]);
    expect(chapterReadingOrder(c, null)).toEqual(['p1', 'p3', 'p2', 'p4', 'orphan']);
  });

  it('follows the panel key order in an edge-less chapter, entry first', () => {
    expect(chapterReadingOrder(chapter(['p1', 'p2', 'p3'], 'p1'), null)).toEqual(['p1', 'p2', 'p3']);
    expect(chapterReadingOrder(chapter(['p1', 'p2', 'p3'], 'p2'), null)).toEqual(['p2', 'p1', 'p3']);
  });

  it('accepts several entries and a missing graph', () => {
    expect(chapterReadingOrder(chapter(['a', 'b', 'c'], ['b', 'c']), null)).toEqual(['b', 'c', 'a']);
    expect(chapterReadingOrder({ id: 'x', panels: { a: {}, b: {} } } as unknown as Chapter, null)).toEqual(['a', 'b']);
  });
});

describe('isChapterEndPanel', () => {
  it('is a panel without outgoing edges when the chapter has edges', () => {
    const c = chapter(['p1', 'p2', 'p3'], 'p1', [['p1', 'p2']]);
    expect(isChapterEndPanel(c, 'p1', null)).toBeFalse();
    expect(isChapterEndPanel(c, 'p2', null)).toBeTrue();
    expect(isChapterEndPanel(c, 'p3', null)).toBeTrue();
  });

  it('is only the last panel in reading order when the chapter has no edges', () => {
    const c = chapter(['p1', 'p2', 'p3'], 'p1');
    expect(isChapterEndPanel(c, 'p1', null)).toBeFalse();
    expect(isChapterEndPanel(c, 'p2', null)).toBeFalse();
    expect(isChapterEndPanel(c, 'p3', null)).toBeTrue();
  });
});

describe('a chapter without paths that has pages: the pages decide', () => {
  const page = (id: string, format: string, placed: string[], readingOrder?: string[]) => ({
    id,
    ...(readingOrder ? { readingOrder } : {}),
    layout: { format, placements: placed.map((panelId) => ({ panelId, x: 0, y: 0, w: 1, h: 1 })) },
  });
  /** Made in the order C, B, A, X; X is on no page. */
  const paged = (pages: unknown[], edges: [string, string][] = [], extra: object = {}): Chapter =>
    ({ ...chapter(['C', 'B', 'A', 'X'], 'C', edges), pages, ...extra }) as unknown as Chapter;
  const phone = [page('p1', 'mobile-portrait', ['B', 'A'], ['A', 'B']), page('p2', 'mobile-portrait', ['C'])];

  it('reads page by page, on each page in its reading order, and leaves out panels that are on no page', () => {
    expect(chapterReadingOrder(paged(phone), 'mobile-portrait')).toEqual(['A', 'B', 'C']);
  });

  it('starts at the first panel of the first page, not at the oldest panel', () => {
    expect(chapterEntry(paged(phone), 'mobile-portrait')).toBe('A');
  });

  it('follows the pages of the format that is shown', () => {
    const c = paged([...phone, page('t1', 'tablet-portrait', ['C', 'A', 'B'])]);
    expect(chapterReadingOrder(c, 'tablet-portrait')).toEqual(['C', 'A', 'B']);
    expect(chapterEntry(c, 'tablet-portrait')).toBe('C');
  });

  it('counts only what is placed: a listed panel without a place is left out, a placed one that is not listed comes last', () => {
    const c = paged([page('p1', 'mobile-portrait', ['B', 'A'], ['X', 'A', 'gone'])]);
    expect(chapterReadingOrder(c, 'mobile-portrait')).toEqual(['A', 'B']);
  });

  it('shows a panel that is on two pages once, where it comes first', () => {
    const c = paged([page('p1', 'mobile-portrait', ['A', 'B']), page('p2', 'mobile-portrait', ['B', 'C'])]);
    expect(chapterReadingOrder(c, 'mobile-portrait')).toEqual(['A', 'B', 'C']);
  });

  it('goes forward, back and to the end along the pages', () => {
    const c = paged(phone);
    expect(nextInReadingOrder(c, 'A', 'mobile-portrait')).toBe('B');
    expect(nextInReadingOrder(c, 'C', 'mobile-portrait')).toBeNull();
    expect(previousInReadingOrder(c, 'B', 'mobile-portrait')).toBe('A');
    expect(previousInReadingOrder(c, 'A', 'mobile-portrait')).toBeNull();
    expect(isChapterEndPanel(c, 'C', 'mobile-portrait')).toBeTrue();
    expect(isChapterEndPanel(c, 'B', 'mobile-portrait')).toBeFalse();
  });

  it('a panel on no page that a link or a hotspot opened goes on with its neighbour on a page', () => {
    const c = { ...paged(phone), panels: { C: {}, X: {}, B: {}, A: {} } } as unknown as Chapter;
    expect(nextInReadingOrder(c, 'X', 'mobile-portrait')).toBe('B');
    expect(previousInReadingOrder(c, 'X', 'mobile-portrait')).toBe('C');
    expect(isChapterEndPanel(c, 'X', 'mobile-portrait')).toBeFalse();
    // The last one made: nothing follows, so the chapter ends there and the reader is not stuck.
    expect(isChapterEndPanel(paged(phone), 'X', 'mobile-portrait')).toBeTrue();
    expect(isChapterEndPanel(paged(phone), 'unknown', 'mobile-portrait')).toBeFalse();
  });

  it('leaves chapters with paths, without pages of the format, with empty pages and on a canvas as they were', () => {
    const before = ['C', 'B', 'A', 'X'];
    const edges: [string, string][] = [['C', 'B'], ['B', 'A']];
    expect(chapterReadingOrder(paged(phone, edges), 'mobile-portrait')).toEqual(before);
    expect(chapterEntry(paged(phone, edges), 'mobile-portrait')).toBe('C');
    expect(chapterReadingOrder(paged(phone), 'print-a4')).toEqual(before);
    expect(chapterReadingOrder(paged([page('p1', 'mobile-portrait', [])]), 'mobile-portrait')).toEqual(before);
    expect(chapterReadingOrder(paged(phone, [], { canvas: { placements: { C: { x: 0, y: 0, w: 1, h: 1 } } } }), 'mobile-portrait')).toEqual(before);
    expect(chapterEntry(paged([]), 'mobile-portrait')).toBe('C');
  });
});
