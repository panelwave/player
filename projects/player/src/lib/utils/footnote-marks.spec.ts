// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/footnote-marks.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import {
  balloonMarkOutline,
  bubbleMarkCenter,
  bubbleMarkRow,
  clampFootnotePoint,
  collectChapterNotes,
  cornerMarkCenter,
  cornerMarkLabel,
  footnoteAnchor,
  footnoteCitationLine,
  footnoteMarkSize,
  footnoteMarkWidth,
  footnotePanelOrder,
  footnotePlainText,
  footnoteSlots,
  footnoteSourceIndex,
  footnoteStartNumbers,
  isSafeFootnoteUrl,
  joinCitation,
  localizedFootnoteText,
  manifestHasFootnotes,
  panelFootnotes,
  resolveFootnotes,
} from './footnote-marks';

/** Chapter 1 of format sample 21 (docs/technical/format/samples/21_panel_footnotes), reduced to what numbering reads. */
function sampleChapter(): any {
  const L = (en: string, de?: string) => (de ? { 'en-US': en, 'de-DE': de } : { 'en-US': en });
  return {
    id: 'ch1',
    panels: {
      'p1-1': {
        speechBubbles: [{ id: 'sb-range', text: L('In 1890 …') }],
        footnotes: [
          { id: 'fn-range', sourceId: 'src-harbour-2019', locator: L('p. 45', 'S. 45'), bubbleId: 'sb-range' },
          { id: 'fn-gallery', anchor: [0.71, 0.24], text: L('The keeper walked the **gallery**.', 'Der Wärter ging über die **Galerie**.') },
        ],
      },
      'p1-2': { footnotes: [{ id: 'fn-watch', text: L('The noon gun.') }] },
      'p1-3': {
        speechBubbles: [{ id: 'sb-oil' }],
        footnotes: [
          { id: 'fn-interview', kind: 'source', text: L('Interview, March 2025.') },
          { id: 'fn-oil', sourceId: 'src-harbour-2019', locator: L('pp. 61–63'), text: L('Winter average.'), url: 'https://example.org/ch4' },
        ],
      },
      'p1-4': {},
    },
    pages: [
      { id: 'ch1-a4', layout: { format: 'a4-portrait', placements: [{ panelId: 'p1-1' }, { panelId: 'p1-2' }, { panelId: 'p1-3' }, { panelId: 'p1-4' }] }, readingOrder: ['p1-1', 'p1-2', 'p1-3', 'p1-4'] },
      { id: 'ch1-m1', layout: { format: 'mobile-portrait', placements: [{ panelId: 'p1-1' }, { panelId: 'p1-3' }] }, readingOrder: ['p1-1', 'p1-3'] },
      { id: 'ch1-m2', layout: { format: 'mobile-portrait', placements: [{ panelId: 'p1-4' }] }, readingOrder: ['p1-4'] },
    ],
  };
}

const SOURCES = [
  { id: 'src-harbour-2019', name: 'Harbour 2019', citation: { 'en-US': 'M. Harbour: *Lights of the Northern Coast*. Example Press, 2019.' }, url: 'https://example.org/lights' },
  { id: 'src-gazette-1903', citation: { 'en-US': '*The Harbour Gazette*, 14 November 1903.' } },
];

/** number by "panel/footnote" for one format. */
function numbersFor(chapter: any, format: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, start] of footnoteStartNumbers(chapter, format)) {
    panelFootnotes(chapter.panels[key]).forEach((f, i) => (out[`${key}/${f.id}`] = start + i));
  }
  return out;
}

describe('footnote-marks', () => {
  describe('numbering', () => {
    it('follows the A4 pages (sample 21 x-expected-footnote-numbers)', () => {
      expect(numbersFor(sampleChapter(), 'a4-portrait')).toEqual({
        'p1-1/fn-range': 1, 'p1-1/fn-gallery': 2, 'p1-2/fn-watch': 3, 'p1-3/fn-interview': 4, 'p1-3/fn-oil': 5,
      });
    });

    it('follows the phone pages; a panel on no phone page counts last (sample 21)', () => {
      expect(numbersFor(sampleChapter(), 'mobile-portrait')).toEqual({
        'p1-1/fn-range': 1, 'p1-1/fn-gallery': 2, 'p1-3/fn-interview': 3, 'p1-3/fn-oil': 4, 'p1-2/fn-watch': 5,
      });
    });

    it('counts a panel once when it sits on several pages, and uses every page when no format is given', () => {
      const order = footnotePanelOrder(sampleChapter(), null);
      expect(order).toEqual(['p1-1', 'p1-2', 'p1-3', 'p1-4']);
    });

    it('counts pages without a format for every format', () => {
      const ch = sampleChapter();
      ch.pages = [{ layout: { placements: [{ panelId: 'p1-3' }] }, readingOrder: ['p1-3'] }, ...ch.pages];
      expect(numbersFor(ch, 'mobile-portrait')['p1-3/fn-interview']).toBe(1);
    });

    it('falls back to the placement order when a page has no readingOrder', () => {
      const ch = sampleChapter();
      ch.pages = [{ layout: { format: 'square', placements: [{ panelId: 'p1-3' }, { panelId: 'p1-1' }] } }];
      expect(footnotePanelOrder(ch, 'square').slice(0, 2)).toEqual(['p1-3', 'p1-1']);
    });

    it('accepts page refs by the panel\'s own id (editor manifests key panels by uuid)', () => {
      const ch = {
        panels: { 'uuid-a': { id: 'pa', footnotes: [{ id: 'f', text: 'a' }] }, 'uuid-b': { id: 'pb', footnotes: [{ id: 'f', text: 'b' }] } },
        pages: [{ layout: { format: 'a4-portrait' }, readingOrder: ['pb', 'pa'] }],
      };
      expect(footnotePanelOrder(ch, 'a4-portrait')).toEqual(['uuid-b', 'uuid-a']);
    });

    it('lets a withheld panel keep its numbers (x-footnote-count) so later numbers stay', () => {
      const ch = sampleChapter();
      ch.panels['p1-1'] = { 'x-locked': true, 'x-footnote-count': 2 };
      expect(footnoteSlots(ch.panels['p1-1'])).toBe(2);
      expect(numbersFor(ch, 'a4-portrait')['p1-2/fn-watch']).toBe(3);
    });

    it('ignores malformed entries and caps a panel at 20 footnotes', () => {
      const many = Array.from({ length: 25 }, (_, i) => ({ id: 'f' + i, text: 't' }));
      expect(panelFootnotes({ footnotes: [null, 'x', { text: 'no id' }, ...many] }).length).toBe(20);
      expect(footnoteSlots({ 'x-footnote-count': 'three' })).toBe(0);
    });

    it('does not number a draft without text or source (the manifest leaves it out)', () => {
      const panel = { footnotes: [{ id: 'draft', text: { 'en-US': ' ' } }, { id: 'empty' }, { id: 'a', text: { 'de-DE': 'nur deutsch' } }, { id: 'b', sourceId: 's' }] };
      expect(panelFootnotes(panel).map((f) => f.id)).toEqual(['a', 'b']);
      expect(footnoteSlots(panel)).toBe(2);
    });

    it('does not depend on the language', () => {
      const en = collectChapterNotes(sampleChapter(), 'a4-portrait', SOURCES, 'en-US');
      const de = collectChapterNotes(sampleChapter(), 'a4-portrait', SOURCES, 'de-DE');
      expect(de.map((p) => p.notes.map((n) => n.number))).toEqual(en.map((p) => p.notes.map((n) => n.number)));
    });
  });

  describe('resolveFootnotes', () => {
    const resolve = (panel: any, locale = 'en-US') => resolveFootnotes(panel, 1, SOURCES, locale, 'en-US');

    it('resolves a listed source: citation, place, kind, the source link, the bubble', () => {
      const [range] = resolve(sampleChapter().panels['p1-1']);
      expect(range.kind).toBe('source');
      expect(range.citation).toContain('Lights of the Northern Coast');
      expect(range.sourceName).toBe('Harbour 2019');
      expect(range.locator).toBe('p. 45');
      expect(range.url).toBe('https://example.org/lights');
      expect(range.place).toEqual({ type: 'bubble', bubbleId: 'sb-range' });
      expect(range.fallbackPlace).toEqual({ type: 'corner' });
    });

    it('resolves a note at a point, in the reader\'s language', () => {
      const [, gallery] = resolve(sampleChapter().panels['p1-1'], 'de-DE');
      expect(gallery.kind).toBe('note');
      expect(gallery.text).toContain('Galerie');
      expect(gallery.place).toEqual({ type: 'point', x: 0.71, y: 0.24 });
      expect(gallery.url).toBeNull();
    });

    it('resolves a free-text source and lets a footnote link win over the source link', () => {
      const [interview, oil] = resolve(sampleChapter().panels['p1-3']);
      expect(interview.kind).toBe('source');
      expect(interview.citation).toBe('');
      expect(interview.place).toEqual({ type: 'corner' });
      expect(oil.text).toBe('Winter average.');
      expect(oil.url).toBe('https://example.org/ch4');
    });

    it('falls back to the point / corner when the bubble does not exist', () => {
      const [f] = resolve({ footnotes: [{ id: 'a', text: 'x', bubbleId: 'gone', anchor: [0.2, 0.3] }] });
      expect(f.place).toEqual({ type: 'point', x: 0.2, y: 0.3 });
    });

    it('drops a footnote citing an unknown source without text but keeps its number taken', () => {
      const list = resolveFootnotes({ footnotes: [{ id: 'a', sourceId: 'unknown' }, { id: 'b', text: 'kept' }] }, 7, SOURCES, 'en-US');
      expect(list.map((n) => [n.id, n.number])).toEqual([['b', 8]]);
    });

    it('ignores the locator of an unknown source and unsafe links', () => {
      const [f] = resolve({ footnotes: [{ id: 'a', text: 'x', sourceId: 'unknown', locator: { 'en-US': 'p. 1' }, url: 'javascript:alert(1)' }] });
      expect(f.locator).toBe('');
      expect(f.url).toBeNull();
      expect(f.sourceId).toBeNull();
      expect(f.kind).toBe('source');
    });

    it('accepts a source index map', () => {
      const [range] = resolveFootnotes(sampleChapter().panels['p1-1'], 1, footnoteSourceIndex(SOURCES), 'en-US');
      expect(range.sourceId).toBe('src-harbour-2019');
    });
  });

  describe('localizedFootnoteText', () => {
    const text = { 'en-US': 'Hello', 'de-DE': 'Hallo', 'fr-FR': '' };
    it('picks exact, base language, fallback and first value; empty values never win', () => {
      expect(localizedFootnoteText(text, 'de-DE')).toBe('Hallo');
      expect(localizedFootnoteText(text, 'de-AT')).toBe('Hallo');
      expect(localizedFootnoteText(text, 'fr-FR')).toBe('Hello');
      expect(localizedFootnoteText({ 'it-IT': 'Ciao' }, 'de-DE')).toBe('Ciao');
      expect(localizedFootnoteText('plain', 'de-DE')).toBe('plain');
      expect(localizedFootnoteText(null, 'de-DE')).toBe('');
    });
  });

  describe('text helpers', () => {
    it('joins a citation and its place', () => {
      expect(joinCitation('A. Author: *Title*. Press, 2019.', 'p. 45')).toBe('A. Author: *Title*. Press, 2019, p. 45.');
      expect(joinCitation('Harbour 2019', 'p. 45')).toBe('Harbour 2019, p. 45');
      expect(joinCitation('Harbour 2019', '')).toBe('Harbour 2019');
      expect(joinCitation('', 'p. 4')).toBe('p. 4');
    });

    it('builds the citation line, short for print when the source has a short name', () => {
      const [range] = resolveFootnotes(sampleChapter().panels['p1-1'], 1, SOURCES, 'en-US');
      expect(footnoteCitationLine(range, true)).toBe('Harbour 2019, p. 45');
      expect(footnoteCitationLine(range)).toBe('M. Harbour: *Lights of the Northern Coast*. Example Press, 2019, p. 45.');
      const [gazette] = resolveFootnotes({ footnotes: [{ id: 'g', sourceId: 'src-gazette-1903' }] }, 1, SOURCES, 'en-US');
      expect(footnoteCitationLine(gazette, true)).toBe('*The Harbour Gazette*, 14 November 1903.');
    });

    it('makes a plain-text summary without Markdown markers', () => {
      const [, gallery] = resolveFootnotes(sampleChapter().panels['p1-1'], 1, SOURCES, 'en-US');
      expect(footnotePlainText(gallery)).toBe('The keeper walked the gallery.');
      const [range] = resolveFootnotes(sampleChapter().panels['p1-1'], 1, SOURCES, 'en-US');
      expect(footnotePlainText({ ...range, text: 'See [here](https://example.org).' })).toBe('Harbour 2019, p. 45 — See here.');
      expect(footnotePlainText({ ...gallery, text: 'x'.repeat(300) }, 20).length).toBe(20);
    });

    it('accepts only http(s) links', () => {
      expect(isSafeFootnoteUrl('https://example.org/a?b=c')).toBeTrue();
      expect(isSafeFootnoteUrl('HTTP://example.org')).toBeTrue();
      expect(isSafeFootnoteUrl('mailto:a@b.c')).toBeFalse();
      expect(isSafeFootnoteUrl('javascript:alert(1)')).toBeFalse();
      expect(isSafeFootnoteUrl('/relative')).toBeFalse();
      expect(isSafeFootnoteUrl(42)).toBeFalse();
    });

    it('reads anchors in 0–1 only', () => {
      expect(footnoteAnchor([0, 1])).toEqual({ x: 0, y: 1 });
      expect(footnoteAnchor([1.2, 0.5])).toBeNull();
      expect(footnoteAnchor([0.1])).toBeNull();
      expect(footnoteAnchor('0.1,0.2')).toBeNull();
    });
  });

  describe('marks', () => {
    it('labels a corner mark for several footnotes with the first number and a plus', () => {
      expect(cornerMarkLabel([4])).toBe('4');
      expect(cornerMarkLabel([5, 4])).toBe('4+');
      expect(cornerMarkLabel([])).toBe('');
    });

    it('sizes marks at 2.2 % of the page, clamped on screen', () => {
      expect(footnoteMarkSize(375)).toBe(16);
      expect(footnoteMarkSize(1000)).toBeCloseTo(22, 5);
      expect(footnoteMarkSize(2160)).toBe(26);
      expect(footnoteMarkSize(794, true)).toBeCloseTo(17.468, 2);
    });

    it('widens a mark for labels longer than two characters', () => {
      expect(footnoteMarkWidth('9', 20)).toBe(20);
      expect(footnoteMarkWidth('12', 20)).toBe(20);
      expect(footnoteMarkWidth('123', 20)).toBe(29);
    });

    it('clamps a point into the visible window', () => {
      const p = clampFootnotePoint(0.95, 0.05, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 0.02, 0.02);
      expect(p.x).toBeCloseTo(0.58, 9);
      expect(p.y).toBeCloseTo(0.12, 9);
      expect(clampFootnotePoint(0.3, 0.3)).toEqual({ x: 0.3, y: 0.3 });
    });

    it('puts the corner mark bottom-right, bottom-left for right-to-left works', () => {
      expect(cornerMarkCenter(400, 300, 20, 8)).toEqual({ x: 382, y: 282 });
      expect(cornerMarkCenter(400, 300, 20, 8, true)).toEqual({ x: 18, y: 282 });
    });

    it('knows the outline of each balloon type', () => {
      expect(balloonMarkOutline('narrator')).toEqual({ kind: 'rect' });
      expect(balloonMarkOutline('cutTop', 0.45)).toEqual({ kind: 'rect' });
      expect(balloonMarkOutline('normal', 0)).toEqual({ kind: 'rect' });
      expect(balloonMarkOutline('thought', 0.45)).toEqual({ kind: 'round', exponent: 2 });
      expect(balloonMarkOutline('shout')).toEqual({ kind: 'round', exponent: 2 });
      expect(balloonMarkOutline('normal', 1)).toEqual({ kind: 'round', exponent: 2 });
      const squircle = balloonMarkOutline('normal') as { kind: 'round'; exponent: number };
      expect(squircle.exponent).toBeCloseTo(3.65, 9);
    });

    // |x/rx|^n + |y/ry|^n of a point: 1 on the outline, more outside.
    const superellipse = (body: { x: number; y: number; width: number; height: number }, n: number, p: { x: number; y: number }) =>
      Math.pow(Math.abs((p.x - body.x - body.width / 2) / (body.width / 2)), n)
      + Math.pow(Math.abs((p.y - body.y - body.height / 2) / (body.height / 2)), n);
    // Distance from a point to a rectangle (0 inside).
    const toRect = (p: { x: number; y: number }, r: { x: number; y: number; width: number; height: number }) =>
      Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.width), Math.max(r.y - p.y, 0, p.y - r.y - r.height));

    it('sits the marks of a caption on its top edge, over the stroke, the last at the corner', () => {
      const body = { x: 100, y: 50, width: 200, height: 100 };
      // Radius 10, a quarter of it inside the box: the centre 7.5 px above the edge.
      expect(bubbleMarkCenter(body, { kind: 'rect' }, 0, 1, 20)).toEqual({ x: 300, y: 42.5 });
      const row = bubbleMarkRow(body, { kind: 'rect' }, 2, 20);
      expect(row[0].x).toBeCloseTo(278, 9);
      expect(row[1]).toEqual({ x: 300, y: 42.5 });
      expect(bubbleMarkRow(body, { kind: 'rect' }, 1, 20, true)).toEqual([{ x: 100, y: 42.5 }]);
      // Never past the edge by more than the stroke share: the lettering (padding 14 px) stays clear.
      for (const p of bubbleMarkRow(body, { kind: 'rect' }, 3, 26)) expect(p.y + 13 - body.y).toBeLessThan(14);
    });

    it('puts the marks of a round balloon just outside its outline, clear of the lettering', () => {
      // The NIEMAND case: a speech balloon (squircle, n 3.65), text block = body − padding 18/14.
      const body = { x: 0, y: 0, width: 200, height: 110 };
      const outline = balloonMarkOutline('normal');
      const n = (outline as { exponent: number }).exponent;
      const text = { x: 18, y: 14, width: 164, height: 82 };
      for (const size of [16, 20, 26]) {
        const row = bubbleMarkRow(body, outline, 3, size);
        for (const p of row) {
          expect(superellipse(body, n, p)).toBeGreaterThan(1);
          expect(toRect(p, text)).toBeGreaterThan(size / 2);
        }
      }
      // Touching: the mark's inner edge reaches just past the outline.
      const [p] = bubbleMarkRow(body, outline, 1, 20);
      const c = { x: 100, y: 55 };
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      const inner = { x: p.x + ((c.x - p.x) / d) * 10, y: p.y + ((c.y - p.y) / d) * 10 };
      expect(superellipse(body, n, inner)).toBeLessThan(1);
    });

    it('lets the numbers on one balloon read in the work direction, the row following the curve', () => {
      const body = { x: 100, y: 50, width: 200, height: 100 };
      const ellipse = { kind: 'round' as const, exponent: 2 };
      const ltr = bubbleMarkRow(body, ellipse, 3, 20);
      // Left to right: first footnote leftmost, the last one at the corner; higher towards the middle.
      expect(ltr[0].x).toBeLessThan(ltr[1].x);
      expect(ltr[1].x).toBeLessThan(ltr[2].x);
      expect(ltr[0].y).toBeLessThan(ltr[2].y);
      for (let i = 1; i < 3; i++) expect(Math.hypot(ltr[i].x - ltr[i - 1].x, ltr[i].y - ltr[i - 1].y)).toBeGreaterThanOrEqual(22 - 1e-9);
      expect(bubbleMarkCenter(body, ellipse, 2, 3, 20)).toEqual(ltr[2]);
      // Right to left: mirrored, the first footnote rightmost.
      const rtl = bubbleMarkRow(body, ellipse, 3, 20, true);
      expect(rtl[0].x).toBeGreaterThan(rtl[1].x);
      expect(rtl[1].x).toBeGreaterThan(rtl[2].x);
      expect(rtl[2].x).toBeCloseTo(400 - ltr[2].x, 6);
    });

    it('moves the row under a balloon hung from the top edge, if it fits there', () => {
      const body = { x: 100, y: 0, width: 200, height: 100 };
      expect(bubbleMarkRow(body, { kind: 'rect' }, 1, 20, false, { top: 0, bottom: 300 })).toEqual([{ x: 300, y: 107.5 }]);
      const round = bubbleMarkRow(body, { kind: 'round', exponent: 3.65 }, 2, 20, false, { top: 0, bottom: 300 });
      for (const p of round) expect(p.y).toBeGreaterThan(50);
      // No room below either: stays on top (the caller keeps it in view).
      expect(bubbleMarkRow(body, { kind: 'rect' }, 1, 20, false, { top: 0, bottom: 100 })).toEqual([{ x: 300, y: -7.5 }]);
      // Room above: on top.
      expect(bubbleMarkRow({ ...body, y: 40 }, { kind: 'rect' }, 1, 20, false, { top: 0, bottom: 300 })).toEqual([{ x: 300, y: 32.5 }]);
    });
  });

  describe('manifestHasFootnotes', () => {
    it('is true for a footnote on any panel or a source list entry', () => {
      expect(manifestHasFootnotes({ chapters: [sampleChapter()] })).toBeTrue();
      expect(manifestHasFootnotes({ chapters: [{ panels: { a: {} } }], sources: [SOURCES[0]] })).toBeTrue();
      expect(manifestHasFootnotes({ chapters: [{ panels: { a: {} } }] })).toBeFalse();
      expect(manifestHasFootnotes(null)).toBeFalse();
    });
  });
});
