import { FootnoteViewCache, shownBubbleIds, splitFootnotesForView } from './footnote-view';
import { resolveFootnotes } from './footnote-marks';
import type { Panel } from '../types';

const PANEL = {
  speechBubbles: [
    { id: 'sb-1', text: { 'en-US': 'Hello' } },
    { id: 'sb-empty', text: { 'en-US': '' } },
  ],
  footnotes: [
    { id: 'a', bubbleId: 'sb-1', text: { 'en-US': 'On the balloon.' } },
    { id: 'b', bubbleId: 'sb-1', text: { 'en-US': 'Also on it.' } },
    { id: 'c', bubbleId: 'sb-empty', anchor: [0.5, 0.5], text: { 'en-US': 'Balloon not drawn.' } },
    { id: 'd', text: { 'en-US': 'Corner.' } },
  ],
} as unknown as Panel;

const label = (n: { number: number }) => `Footnote ${n.number}`;

describe('footnote-view', () => {
  const notes = resolveFootnotes(PANEL, 1, [], 'en-US');

  it('knows which balloons are drawn', () => {
    expect([...shownBubbleIds(PANEL, true)]).toEqual(['sb-1']);
    expect(shownBubbleIds(PANEL, false).size).toBe(0);
  });

  it('sends footnotes of a drawn balloon to the balloon, the rest to the point / corner overlay', () => {
    const view = splitFootnotesForView(notes, PANEL, true, label);
    expect(view.bubbles.get('sb-1')!.map((m) => [m.footnoteId, m.label, m.ariaLabel])).toEqual([
      ['a', '1', 'Footnote 1'],
      ['b', '2', 'Footnote 2'],
    ]);
    expect(view.others.map((n) => n.id)).toEqual(['c', 'd']);
  });

  it('falls back for every balloon footnote while speech is off', () => {
    const view = splitFootnotesForView(notes, PANEL, false, label);
    expect(view.bubbles.size).toBe(0);
    expect(view.others.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('falls back when a variant drops the balloon', () => {
    const variant = { ...PANEL, speechBubbles: [] } as unknown as Panel;
    expect(splitFootnotesForView(notes, variant, true, label).bubbles.size).toBe(0);
  });

  it('returns the same view until an input changes', () => {
    const cache = new FootnoteViewCache();
    const v1 = cache.get('p', notes, PANEL, true, 'en', label);
    expect(cache.get('p', notes, PANEL, true, 'en', label)).toBe(v1);
    expect(cache.get('p', notes, PANEL, false, 'en', label)).not.toBe(v1);
    expect(cache.get('p', notes, PANEL, false, 'de', label).others.length).toBe(4);
  });
});
