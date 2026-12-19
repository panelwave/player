// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/display-text.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import { stripBalloonMarkup } from './balloon-markup';
import {
  DEFAULT_DISPLAY_STYLE,
  DisplayFace,
  DisplayMeasure,
  DisplayPaint,
  DisplayRole,
  DisplayStyle,
  DisplayTexts,
  DisplayWord,
  canvasDisplayMeasure,
  clearDisplayMeasureCache,
  diffDisplayStyle,
  displayBlocks,
  displayCoverRect,
  displayFontSpecs,
  displayPaintToSvg,
  displayPaintToSvgElement,
  displayPlaceholdersIn,
  displayPlainText,
  displayQuoteMarks,
  displayReadingMs,
  displaySpokenText,
  displayStackOrder,
  isDisplayPlaceholderOnly,
  layoutDisplayText,
  resolveDisplayPlaceholders,
  resolveDisplayBlockStyle,
  resolveDisplayStyle,
  sanitizeDisplayStyle,
  toRoman,
} from './display-text';

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

/** Fixed-pitch fake face: a letter 60, a space 30, a Chinese or Japanese character 100 (at 100 px); bold is 10 % wider. */
const fakeMeasure: DisplayMeasure = (text, face) => {
  let width = 0;
  for (const ch of Array.from(text)) width += ch === ' ' || ch === '\u00a0' || ch === '\u202f' ? 30 : CJK.test(ch) ? 100 : 60;
  return face.weight === 'bold' ? width * 1.1 : width;
};

interface LayOptions {
  width?: number;
  height?: number;
  style?: DisplayStyle;
  locale?: string;
}

function lay(texts: DisplayTexts, options: LayOptions = {}): DisplayPaint {
  const style = resolveDisplayStyle(options.style);
  return layoutDisplayText({
    blocks: displayBlocks(texts, style, {}),
    style,
    width: options.width ?? 1000,
    height: options.height ?? 1000,
    locale: options.locale ?? 'en-US',
    measure: fakeMeasure,
  });
}

/** Width of a placed word in px, as the fake face sets it. */
function wordWidth(w: DisplayWord): number {
  return (fakeMeasure(w.text, w.face) * w.size) / 100 + w.tracking * Array.from(w.text).length;
}

function wordsOf(paint: DisplayPaint, role: DisplayRole): DisplayWord[][] {
  const byLine = new Map<number, DisplayWord[]>();
  for (const w of paint.words) {
    if (w.role !== role) continue;
    byLine.set(w.line, [...(byLine.get(w.line) ?? []), w]);
  }
  return [...byLine.entries()].sort((a, b) => a[0] - b[0]).map(([, words]) => [...words].sort((a, b) => a.x - b.x));
}

/** The lines of a role as text: pieces that touch are joined, a gap becomes a space. */
function linesOf(paint: DisplayPaint, role: DisplayRole): string[] {
  return wordsOf(paint, role).map((words) => {
    let text = '';
    let end = -Infinity;
    for (const w of words) {
      if (text && w.x > end + 0.01) text += ' ';
      text += w.text;
      end = w.x + wordWidth(w);
    }
    return text;
  });
}

function extent(words: readonly DisplayWord[]): { left: number; right: number } {
  return { left: Math.min(...words.map((w) => w.x)), right: Math.max(...words.map((w) => w.x + wordWidth(w))) };
}

describe('display-text engine', () => {
  describe('style', () => {
    it('sanitize keeps the valid fields, clamps numbers and drops the rest', () => {
      const clean = sanitizeDisplayStyle({
        padding: 2, gap: -1, ink: 'red', ground: '#abc', headingFont: 'x; y', textFont: " 'EB Garamond', serif ",
        order: ['title', 'title', 'bogus', 'kicker'] as DisplayRole[], enterMs: 412.6, groundAssetId: 'img clouds',
        roles: { title: { size: 9, case: 'upper', color: 'accent', bogus: 1 } as never, nope: {} } as never,
        'x-foo': 1,
      } as DisplayStyle);
      expect(clean).toEqual({
        padding: 0.3, gap: 0, ground: '#abc', textFont: "'EB Garamond', serif", order: ['title', 'kicker'], enterMs: 413,
        roles: { title: { size: 4, case: 'upper', color: 'accent' } },
      });
      expect(sanitizeDisplayStyle(null)).toEqual({});
      expect(sanitizeDisplayStyle({ roles: { body: { font: 'heading', maxLines: 3.6, shadowColor: '#00000080' } } }).roles?.body)
        .toEqual({ font: 'heading', maxLines: 4, shadowColor: '#00000080' });
    });

    it('resolve starts from the format defaults of every role', () => {
      const style = resolveDisplayStyle();
      expect(style.roles.title).toEqual(jasmine.objectContaining({ font: 'heading', size: 1, lineHeight: 0.95, wrap: 'balance', maxLines: 4 }));
      expect(style.roles.kicker).toEqual(jasmine.objectContaining({ font: 'text', case: 'upper', letterSpacing: 0.18, color: 'accent' }));
      expect(style.roles.body.wrap).toBe('pretty');
      expect(style.roles.attribution.opacity).toBe(0.8);
      expect(style.order).toEqual(['kicker', 'title', 'subtitle', 'body', 'attribution', 'number']);
    });

    it('resolve: later levels win field by field, roles merge per role, the order is completed', () => {
      const style = resolveDisplayStyle(
        { ink: '#000000', roles: { title: { size: 0.8 } } },
        { roles: { title: { case: 'upper' } }, order: ['title'] },
        { ink: '#222222' },
      );
      expect(style.ink).toBe('#222222');
      expect(style.roles.title).toEqual(jasmine.objectContaining({ size: 0.8, case: 'upper', font: 'heading' }));
      expect(style.order).toEqual(['title', 'kicker', 'subtitle', 'body', 'attribution', 'number']);
      expect(DEFAULT_DISPLAY_STYLE.roles.title.size).toBe(1);
    });

    it('diff stores only what differs, per role and field', () => {
      const base = resolveDisplayStyle({ ink: '#111111' });
      const edited: DisplayStyle = { ink: '#111111', accent: '#00FF00', roles: { title: { size: 1, case: 'upper' } }, order: ['kicker', 'title'] };
      const diff = diffDisplayStyle(base, edited);
      expect(diff).toEqual({ accent: '#00FF00', roles: { title: { case: 'upper' } } });
      expect(resolveDisplayStyle({ ink: '#111111' }, diff)).toEqual(resolveDisplayStyle({ ink: '#111111' }, edited));
      expect(diffDisplayStyle(base, { order: ['title'] }).order).toEqual(['title', 'kicker', 'subtitle', 'body', 'attribution', 'number']);
    });

    it('a block with a box has no ground unless a level names its opacity, and its box is the size limit', () => {
      const base: DisplayStyle = { ground: '#F6F1E7', maxUnit: 0.16 };
      const panel = resolveDisplayBlockStyle(false, base, { accent: '#00FF00' }, null);
      expect(panel).toEqual(resolveDisplayStyle(base, { accent: '#00FF00' }));
      const box = resolveDisplayBlockStyle(true, base, { accent: '#00FF00' }, null);
      expect(box.groundOpacity).toBe(0);
      expect(box.maxUnit).toBe(1);
      expect(box.accent).toBe('#00FF00');
      // A design (or the block) that names the opacity keeps its ground; the block's own largest size counts.
      expect(resolveDisplayBlockStyle(true, base, { groundOpacity: 0.75 }, null).groundOpacity).toBe(0.75);
      expect(resolveDisplayBlockStyle(true, base, null, { maxUnit: 0.3, groundOpacity: 1 })).toEqual(jasmine.objectContaining({ maxUnit: 0.3, groundOpacity: 1 }));
      // An edit of another field stores neither of the two.
      expect(diffDisplayStyle(box, { ...box, ink: '#FFFFFF' })).toEqual({ ink: '#FFFFFF' });
      expect(diffDisplayStyle(box, { ...box, groundOpacity: 1 })).toEqual({ groundOpacity: 1 });
    });

    it('the title of a block with a box grows with the box: no ground in the paint, larger type than the design allows on a panel', () => {
      const own: DisplayStyle = { headingFont: 'sans-serif' };
      const at = (hasBox: boolean) => {
        const style = resolveDisplayBlockStyle(hasBox, { ground: '#000000' }, null, own);
        return layoutDisplayText({ blocks: displayBlocks({ title: 'Oh' }, style), style, width: 600, height: 250, locale: 'en-US', measure: fakeMeasure });
      };
      expect(at(false).ground).toBeTruthy();
      expect(at(true).ground).toBeNull();
      expect(at(true).report.sizes.title!).toBeGreaterThan(at(false).report.sizes.title! * 2);
    });

    it('the stack leaves out a number that stands behind', () => {
      expect(displayStackOrder(resolveDisplayStyle({ numberPlace: 'behind' }))).not.toContain('number');
      expect(displayStackOrder(resolveDisplayStyle())).toContain('number');
    });
  });

  describe('placeholders', () => {
    it('resolves the chapter number in three formats and the titles', () => {
      const values = { chapterNumber: 3, chapterTitle: 'The Storm', workTitle: 'The Storm Year' };
      expect(resolveDisplayPlaceholders('Chapter {chapter.number}', values)).toBe('Chapter 3');
      expect(resolveDisplayPlaceholders('{chapter.number:roman}', values)).toBe('III');
      expect(resolveDisplayPlaceholders('{chapter.number:00}', values)).toBe('03');
      expect(resolveDisplayPlaceholders('{chapter.number:00}', { chapterNumber: 12 })).toBe('12');
      expect(resolveDisplayPlaceholders('{chapter.title} — {work.title}', values)).toBe('The Storm — The Storm Year');
    });

    it('keeps escaped braces, unknown placeholders and unknown values as typed', () => {
      expect(resolveDisplayPlaceholders('\\{chapter.title} {foo}', { chapterTitle: 'X' })).toBe('{chapter.title} {foo}');
      expect(resolveDisplayPlaceholders('{chapter.title} {chapter.number}', {})).toBe('{chapter.title} {chapter.number}');
      expect(resolveDisplayPlaceholders('a {b\nc} d', {})).toBe('a {b\nc} d');
    });

    it('a chapter that is not numbered has no number; the narrator says a plain number', () => {
      expect(resolveDisplayPlaceholders('Chapter {chapter.number}', { chapterNumber: null })).toBe('Chapter ');
      expect(resolveDisplayPlaceholders('{chapter.number:roman}', { chapterNumber: 3 }, { spoken: true })).toBe('3');
      expect(resolveDisplayPlaceholders('{chapter.number:00}', { chapterNumber: 3 }, { spoken: true })).toBe('3');
    });

    it('inserted titles are literal: their asterisks never become marks', () => {
      const text = resolveDisplayPlaceholders('{chapter.title}', { chapterTitle: '5*3 *x*' });
      expect(stripBalloonMarkup(text)).toBe('5*3 *x*');
    });

    it('lists placeholders and tells strings that are nothing but placeholders', () => {
      expect(displayPlaceholdersIn('{chapter.title} {x} \\{y} {chapter.title}')).toEqual({ known: ['chapter.title'], unknown: ['x'] });
      expect(isDisplayPlaceholderOnly('{chapter.title}')).toBeTrue();
      expect(isDisplayPlaceholderOnly(' 3. ')).toBeTrue();
      expect(isDisplayPlaceholderOnly('Chapter {chapter.number}')).toBeFalse();
      expect(isDisplayPlaceholderOnly('{chapter.titel}')).toBeFalse();
    });

    it('Roman numerals', () => {
      expect(toRoman(1994)).toBe('MCMXCIV');
      expect(toRoman(4)).toBe('IV');
      expect(toRoman(0)).toBe('0');
    });

    it('displayBlocks: roles in stacking order; a kicker that only held a missing number is left out', () => {
      const style = resolveDisplayStyle({ order: ['title', 'kicker'] });
      const blocks = displayBlocks({ kicker: '{chapter.number:roman}', title: '{chapter.title}', body: '  ' }, style, { chapterNumber: null, chapterTitle: 'Prologue' });
      expect(blocks).toEqual([{ role: 'title', text: 'Prologue' }]);
      expect(displayBlocks({ kicker: 'Part\r\ntwo', title: 'X' }, resolveDisplayStyle()).map((b) => b.text)).toEqual(['Part\ntwo', 'X']);
    });

    it('a role with a number placeholder is left out whole in a chapter that is not numbered (no lonely "Chapter")', () => {
      const texts: DisplayTexts = { kicker: 'Chapter {chapter.number}', title: '{chapter.title}', number: '{chapter.number:00}' };
      const style = resolveDisplayStyle();
      expect(displayBlocks(texts, style, { chapterNumber: null, chapterTitle: 'Prologue' })).toEqual([{ role: 'title', text: 'Prologue' }]);
      expect(displaySpokenText(texts, style, { chapterNumber: null, chapterTitle: 'Prologue' })).toBe('Prologue.');
      // Numbered, or the number not known in this context: kept.
      expect(displayBlocks(texts, style, { chapterNumber: 2, chapterTitle: 'Storm' }).map((b) => b.text)).toEqual(['Chapter 2', 'Storm', '02']);
      expect(displayBlocks(texts, style, {}).map((b) => b.role)).toEqual(['kicker', 'title', 'number']);
      // An escaped brace is not a placeholder.
      expect(displayBlocks({ kicker: 'Chapter \\{chapter.number}' }, style, { chapterNumber: null }).map((b) => b.text)).toEqual(['Chapter {chapter.number}']);
    });
  });

  describe('spoken and plain text', () => {
    const texts: DisplayTexts = {
      kicker: 'Chapter {chapter.number:roman}',
      title: '**The** Storm',
      subtitle: 'Munich, winter 1987',
      number: '{chapter.number:roman}',
    };

    it('reads every role but the number, each as a sentence, chapter numbers plain', () => {
      expect(displaySpokenText(texts, resolveDisplayStyle(), { chapterNumber: 3 })).toBe('Chapter 3. The Storm. Munich, winter 1987.');
      expect(displaySpokenText({ title: 'Why?', attribution: '— Ann' }, resolveDisplayStyle())).toBe('Why? — Ann.');
      expect(displaySpokenText({ title: 'はじまり' }, resolveDisplayStyle())).toBe('はじまり。');
    });

    it('plain text: one line per role, marks and soft hyphens removed', () => {
      const style = resolveDisplayStyle();
      const blocks = displayBlocks({ ...texts, body: 'Long\u00adword\nhere' }, style, { chapterNumber: 3 });
      expect(displayPlainText(blocks)).toBe('Chapter III\nThe Storm\nMunich, winter 1987\nLongword here\nIII');
    });

    it('reading time: 2.5 s + 0.3 s per word, between 3 and 60 s', () => {
      expect(displayReadingMs('')).toBe(3000);
      expect(displayReadingMs(Array(100).fill('word').join(' '))).toBe(32500);
      expect(displayReadingMs(Array(1000).fill('word').join(' '))).toBe(60000);
      expect(displayReadingMs('あいうえ')).toBe(3100);
    });
  });

  describe('quotation marks', () => {
    it('in the marks of the language', () => {
      expect(displayQuoteMarks('en-US')).toEqual(['\u201c', '\u201d']);
      expect(displayQuoteMarks('de-DE')).toEqual(['\u201e', '\u201c']);
      expect(displayQuoteMarks('fr-FR')).toEqual(['\u00ab\u202f', '\u202f\u00bb']);
      expect(displayQuoteMarks('da')).toEqual(['\u00bb', '\u00ab']);
      expect(displayQuoteMarks('ja-JP')).toEqual(['\u300c', '\u300d']);
      expect(displayQuoteMarks('pt-BR')).toEqual(['\u201c', '\u201d']);
      expect(displayQuoteMarks(undefined)).toEqual(['\u201c', '\u201d']);
    });
  });

  describe('line breaking', () => {
    const tenth: DisplayStyle = { maxUnit: 0.1 };

    it('balance: the fewest lines, then lines of even length', () => {
      const paint = lay({ title: Array(9).fill('aaa').join(' ') }, { style: tenth });
      expect(paint.unit).toBe(100);
      expect(linesOf(paint, 'title')).toEqual(['aaa aaa aaa', 'aaa aaa aaa', 'aaa aaa aaa']);
    });

    it('pretty: running text without a lone last word', () => {
      const style: DisplayStyle = { maxUnit: 0.1, roles: { body: { size: 1, measure: 1 } } };
      expect(linesOf(lay({ body: Array(5).fill('aaa').join(' ') }, { style }), 'body')).toEqual(['aaa aaa aaa', 'aaa aaa']);
      expect(linesOf(lay({ body: Array(7).fill('aaa').join(' ') }, { style }), 'body')).toEqual(['aaa aaa aaa aaa', 'aaa aaa aaa']);
    });

    it('pretty moves only the words the last line needs: the line before keeps its length', () => {
      const style: DisplayStyle = { maxUnit: 0.1, roles: { body: { size: 1, measure: 1 } } };
      // First fit: five words, then one alone. Even lines (3 + 3) would leave a gap in the rag of a longer text.
      expect(linesOf(lay({ body: Array(6).fill('aa').join(' ') }, { style }), 'body')).toEqual(['aa aa aa aa', 'aa aa']);
      expect(linesOf(lay({ body: `aaaaaaaaaaaaa ${Array(6).fill('aa').join(' ')}` }, { style }), 'body')).toEqual(['aaaaaaaaaaaaa', 'aa aa aa aa', 'aa aa']);
    });

    it('fit: every line scaled to the full measure, within 0.6 – 2.2 of the role size', () => {
      const paint = lay({ title: 'aaaaaaaa\nbb' }, { style: { maxUnit: 0.1, roles: { title: { wrap: 'fit' } } } });
      const [first, second] = wordsOf(paint, 'title');
      expect(first[0].size).toBeCloseTo(175, 2);
      expect(second[0].size).toBeCloseTo(220, 2);
      const e = extent(first);
      expect(e.right - e.left).toBeCloseTo(840, 1);
    });

    it('breaks at a soft hyphen and draws the hyphen there', () => {
      const paint = lay({ title: 'Donau\u00addampf\u00adschiff' }, { style: tenth });
      expect(linesOf(paint, 'title')).toEqual(['Donaudampf-', 'schiff']);
    });

    it('breaks after a hyphen inside a word', () => {
      expect(linesOf(lay({ title: 'well-known' }), 'title')).toEqual(['well-', 'known']);
    });

    it('a no-break space holds its words together: the type gets smaller instead', () => {
      const paint = lay({ title: '100\u00a0000\u00a0km' });
      expect(linesOf(paint, 'title')).toEqual(['100\u00a0000\u00a0km']);
      expect(paint.unit).toBeLessThan(0.22 * 1000);
    });

    it('punctuation that stands alone joins its neighbour', () => {
      const paint = lay({ body: '\u00ab Bonjour \u00bb', attribution: '\u2014 Ann Smith' }, { locale: 'fr-FR' });
      expect(paint.words.filter((w) => w.role === 'body').map((w) => w.text)).toEqual(['\u00ab Bonjour \u00bb']);
      expect(linesOf(paint, 'attribution')[0].startsWith('\u2014 Ann')).toBeTrue();
    });

    it('breaks Japanese text without spaces', () => {
      const text = '今日はとても良い天気ですね明日も晴れるでしょう';
      const lines = linesOf(lay({ title: text }, { locale: 'ja-JP' }), 'title');
      expect(lines.length).toBeGreaterThan(1);
      expect(lines.join('')).toBe(text);
    });

    it('typed line breaks are kept', () => {
      expect(linesOf(lay({ title: 'One\nTwo' }), 'title')).toEqual(['One', 'Two']);
    });

    it('marked text is set in its emphasis face', () => {
      const words = lay({ body: '**Wow** said Al' }).words;
      expect(words[0].text).toBe('Wow');
      expect(words[0].face.weight).toBe('bold');
      expect(words[1].face.weight).toBe('normal');
    });

    it('case: capitals in the language shown', () => {
      expect(linesOf(lay({ kicker: 'straße' }, { locale: 'de-DE' }), 'kicker')).toEqual(['STRASSE']);
    });
  });

  describe('the fit', () => {
    const chapter: DisplayTexts = { kicker: 'Chapter 3', title: 'The Storm Year', subtitle: 'Munich, winter 1987' };

    it('a larger box never gets smaller type; longer text never gets larger type', () => {
      const small = lay(chapter, { width: 400, height: 400 }).unit;
      const large = lay(chapter, { width: 800, height: 800 }).unit;
      expect(large).toBeGreaterThanOrEqual(small);
      const longer = lay({ ...chapter, title: 'The Storm Year That Changed Everything In Our Town' }, { width: 800, height: 800 }).unit;
      expect(longer).toBeLessThanOrEqual(large);
    });

    it('maxUnit caps a one-word title', () => {
      expect(lay({ title: 'Hi' }, { width: 2000, height: 1000 }).unit).toBe(220);
    });

    it('fits in a phone, an A4 frame and a wide strip, in two languages', () => {
      const de: DisplayTexts = { kicker: 'Kapitel 3', title: 'Das Sturmjahr', subtitle: 'München, Winter 1987', body: 'Alles begann mit einem Brief, den niemand geschrieben haben wollte.' };
      const en: DisplayTexts = { ...chapter, body: 'It all began with a letter that nobody wanted to have written.' };
      for (const [width, height] of [[390, 844], [595, 842], [1000, 450]]) {
        for (const [locale, texts] of [['en-US', en], ['de-DE', de]] as const) {
          const paint = lay(texts, { width, height, locale });
          const pad = 0.08 * Math.min(width, height);
          expect(paint.report.fits).withContext(`${locale} ${width}×${height}`).toBeTrue();
          for (const w of paint.words) {
            expect(w.x).toBeGreaterThanOrEqual(pad - 0.01);
            expect(w.x + wordWidth(w)).toBeLessThanOrEqual(width - pad + 0.01);
          }
          for (const box of paint.roles) {
            expect(box.y).toBeGreaterThanOrEqual(pad - 0.01);
            expect(box.y + box.height).toBeLessThanOrEqual(height - pad + 0.01);
          }
        }
      }
    });

    it('a role never takes more than its maxLines', () => {
      const paint = lay({ kicker: 'one two three four five six seven eight nine ten eleven twelve', title: 'X' });
      expect(paint.report.lines.kicker).toBeLessThanOrEqual(2);
    });

    it('reports the smallest size of each role', () => {
      const paint = lay({ ...chapter, body: 'Some words.' });
      expect(paint.report.sizes.title).toBeCloseTo(paint.unit, 2);
      expect(paint.report.sizes.body).toBeCloseTo(0.42 * paint.unit, 2);
    });

    it('a long word makes the type smaller rather than breaking', () => {
      const paint = lay({ title: 'Donaudampfschifffahrtsgesellschaft' }, { width: 390, height: 844 });
      expect(linesOf(paint, 'title').length).toBe(1);
      expect(paint.report.brokeWord).toBeFalse();
      expect(paint.report.fits).toBeTrue();
    });

    it('never clips: a word that does not fit even at 1 px is broken and reported', () => {
      const paint = lay({ title: 'a'.repeat(300) }, { width: 40, height: 40 });
      expect(paint.report.fits).toBeFalse();
      expect(paint.report.brokeWord).toBeTrue();
      expect(paint.words.map((w) => w.text).join('')).toBe('a'.repeat(300));
    });
  });

  describe('lines that would touch', () => {
    /** Capitals 80 high; a comma hangs 30 below the baseline, the dots of an Ä stand 25 higher. */
    const inked: DisplayMeasure = Object.assign((text: string, face: DisplayFace) => fakeMeasure(text, face), {
      ink: (text: string) => ({ ascent: /[ÄÖÜ]/.test(text) ? 105 : /,/.test(text) ? 10 : 80, descent: text.includes(',') ? 30 : 0 }),
    });
    const set = (title: string, measure: DisplayMeasure, partial: DisplayStyle = {}) => {
      const style = resolveDisplayStyle({ align: 'start', maxUnit: 0.1, ...partial });
      return layoutDisplayText({ blocks: displayBlocks({ title }, style, {}), style, width: 1000, height: 1000, locale: 'de-DE', measure });
    };
    /** Line pitches of the title, in em. */
    const pitches = (paint: DisplayPaint) => {
      const y = wordsOf(paint, 'title').map((words) => words[0].y);
      return y.slice(1).map((v, i) => (v - y[i]) / paint.unit);
    };

    it('opens the lines of a text as far as needed, all alike', () => {
      // The comma is above the L: 0.30 + 0.80 + 0.04 em apart.
      const paint = set('AB,CD\nKLMNO\nPQRST', inked);
      expect(pitches(paint).length).toBe(2);
      for (const pitch of pitches(paint)) expect(pitch).toBeCloseTo(1.14, 2);
      // The dots need no comma to reach the line above.
      expect(pitches(set('ABC\nÄBC', inked))[0]).toBeCloseTo(1.09, 2);
      expect(paint.report.fits).toBeTrue();
    });

    it('leaves lines alone that do not touch, and any text without glyph heights', () => {
      expect(pitches(set('ABC\nDEF', inked))[0]).toBeCloseTo(0.95, 3);
      // Nothing stands below the comma.
      expect(pitches(set('ABCDEFGH,\nABC', inked))[0]).toBeCloseTo(0.95, 3);
      expect(pitches(set('AB,CD\nKLMNO', fakeMeasure))[0]).toBeCloseTo(0.95, 3);
      expect(set('ABC\nDEF', inked)).toEqual(set('ABC\nDEF', fakeMeasure));
    });

    it('a tight line height of the design is kept down to the letters', () => {
      const tight: DisplayStyle = { roles: { title: { lineHeight: 0.7 } } };
      expect(pitches(set('ABC\nDEF', inked, tight))[0]).toBeCloseTo(0.84, 2);
      expect(pitches(set('ABC\nDEF', fakeMeasure, tight))[0]).toBeCloseTo(0.7, 3);
    });

    it('a full box gets smaller type instead of text outside it', () => {
      const style = resolveDisplayStyle({ maxUnit: 1 });
      const layout = (measure: DisplayMeasure) =>
        layoutDisplayText({ blocks: displayBlocks({ title: 'A,A\nAAA\nA,A\nAAA' }, style, {}), style, width: 1000, height: 400, locale: 'en', measure });
      expect(layout(inked).unit).toBeLessThan(layout(fakeMeasure).unit);
      expect(layout(inked).report.fits).toBeTrue();
      const bottom = layout(inked).roles[0];
      expect(bottom.y + bottom.height).toBeLessThanOrEqual(400 - 0.08 * 400 + 0.1);
    });
  });

  describe('placement and ornaments', () => {
    const small: DisplayStyle = { maxUnit: 0.05 };

    it('valign places the stack, align places each line', () => {
      const top = lay({ title: 'Top' }, { style: { ...small, valign: 'top', align: 'start' } });
      expect(top.roles[0].y).toBeCloseTo(80, 2);
      expect(extent(top.words).left).toBeCloseTo(80, 2);
      const bottom = lay({ title: 'Bottom' }, { style: { ...small, valign: 'bottom', align: 'end' } });
      expect(bottom.roles[0].y + bottom.roles[0].height).toBeCloseTo(920, 2);
      expect(extent(bottom.words).right).toBeCloseTo(920, 1);
    });

    it('right-to-left text starts at the right', () => {
      const paint = lay({ title: '\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd' }, { style: { ...small, align: 'start' }, locale: 'he' });
      expect(extent(paint.words).right).toBeCloseTo(920, 1);
      const [first, second] = [...paint.words].sort((a, b) => b.x - a.x);
      expect(first.text).toBe('\u05e9\u05dc\u05d5\u05dd');
      expect(second.text).toBe('\u05e2\u05d5\u05dc\u05dd');
    });

    it('inline quotation marks in the language shown, never twice', () => {
      const inline: DisplayStyle = { quoteMarks: 'inline' };
      expect(linesOf(lay({ body: 'Hello' }, { style: inline }), 'body')).toEqual(['\u201cHello\u201d']);
      expect(linesOf(lay({ body: 'Hallo' }, { style: inline, locale: 'de-DE' }), 'body')).toEqual(['\u201eHallo\u201c']);
      expect(linesOf(lay({ body: '\u201cAlready\u201d' }, { style: inline }), 'body')).toEqual(['\u201cAlready\u201d']);
    });

    it('hang sets the opening mark outside the text edge', () => {
      const paint = lay({ body: 'Hello there' }, { style: { ...small, quoteMarks: 'hang', align: 'start' } });
      const [mark, word] = paint.words;
      expect(mark.text).toBe('\u201c');
      expect(mark.x).toBeLessThan(80);
      expect(word.x).toBeCloseTo(80, 2);
    });

    it('big draws one large opening mark in the accent colour above the body', () => {
      const paint = lay({ body: 'Hello there', attribution: 'Ann' }, { style: { quoteMarks: 'big' }, locale: 'de-DE' });
      expect(paint.marks.length).toBe(1);
      expect(paint.marks[0].text).toBe('\u201c');
      expect(paint.marks[0].fill).toBe(DEFAULT_DISPLAY_STYLE.accent);
      const body = paint.words.find((w) => w.role === 'body') as DisplayWord;
      expect(paint.marks[0].y).toBeLessThan(body.y);
      expect(paint.marks[0].size).toBeGreaterThan(body.size);
    });

    it('a number behind stands large behind the stack, faint', () => {
      const paint = lay({ title: 'The Storm', number: '3' }, { style: { numberPlace: 'behind' } });
      expect(paint.words.some((w) => w.role === 'number')).toBeFalse();
      expect(paint.behind.length).toBe(1);
      expect(paint.behind[0].opacity).toBeCloseTo(0.12, 4);
      expect(paint.behind[0].size).toBeCloseTo((0.7 * 1000) / 0.72, 1);
      expect(paint.report.sizes.number).toBe(paint.behind[0].size);
    });

    it('a rule after a role, in the accent colour', () => {
      const paint = lay({ title: 'Title', subtitle: 'Sub' }, { style: { rule: 'title' } });
      expect(paint.rules.length).toBe(1);
      const [title, subtitle] = paint.roles;
      const rule = paint.rules[0];
      expect(rule.y).toBeGreaterThan(title.y + title.height);
      expect(rule.y + rule.height).toBeLessThan(subtitle.y + 0.01);
      expect(rule.width).toBeCloseTo(0.12 * 840, 2);
      expect(rule.color).toBe(DEFAULT_DISPLAY_STYLE.accent);
    });

    it('a frame inside the margin; the text stays inside the frame', () => {
      const paint = lay({ title: 'Framed words here' }, { style: { frameWeight: 0.05, frameInset: 0.06 } });
      const frame = paint.frame;
      expect(frame).not.toBeNull();
      if (!frame) return;
      expect(frame.color).toBe(DEFAULT_DISPLAY_STYLE.accent);
      expect(frame.x).toBeGreaterThan(60);
      for (const box of paint.roles) {
        expect(box.x).toBeGreaterThan(frame.x + frame.strokeWidth / 2);
        expect(box.x + box.width).toBeLessThan(frame.x + frame.width - frame.strokeWidth / 2);
      }
    });

    it('the ground: colour, gradient, picture, none', () => {
      expect(lay({ title: 'X' }).ground).toEqual({ color: '#FFFFFF', opacity: 1 });
      const gradient = lay({ title: 'X' }, { style: { ground2: '#000000', groundAngle: 90 } }).ground;
      expect(gradient?.gradient).toEqual([500, 0, 500, 1000]);
      const picture = lay({ title: 'X' }, { style: { groundAssetId: 'img-clouds', groundFocusX: 0.2 } }).ground;
      expect(picture?.image).toEqual({ assetId: 'img-clouds', focusX: 0.2, focusY: 0.5, dim: 0.5 });
      expect(lay({ title: 'X' }, { style: { groundOpacity: 0 } }).ground).toBeNull();
    });

    it('outline and shadow of a role', () => {
      const paint = lay({ title: 'X' }, { style: { maxUnit: 0.1, roles: { title: { strokeWidth: 0.05, shadowColor: '#00000080', shadowX: 0.05 } } } });
      const word = paint.words[0];
      expect(word.stroke).toBe('#FFFFFF');
      expect(word.strokeWidth).toBeCloseTo(10, 3);
      expect(word.shadow).toEqual({ color: '#000000', opacity: 0.502, dx: 5, dy: 0, blur: 0 });
    });

    it('empty: no box, or neither ground nor text', () => {
      expect(lay({ title: 'X' }, { width: 0 }).empty).toBeTrue();
      const groundOnly = lay({});
      expect(groundOnly.empty).toBeFalse();
      expect(groundOnly.words.length).toBe(0);
      expect(lay({}, { style: { groundOpacity: 0 } }).empty).toBeTrue();
    });
  });

  describe('SVG painter', () => {
    it('one text element per word, lines as groups, escaped, hidden from assistive technology', () => {
      const paint = lay({ title: 'A & B <C>', subtitle: 'second' }, { style: { roles: { title: { case: 'none' } } } });
      const svg = displayPaintToSvgElement(paint, 'blk 1');
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain('&amp;');
      expect(svg).toContain('&lt;C&gt;');
      expect((svg.match(/<text /g) ?? []).length).toBe(paint.words.length);
      expect((svg.match(/class="pw-display-line"/g) ?? []).length).toBe(paint.lineCount);
      expect(svg).toContain('clip-path="url(#blk_1-clip)"');
    });

    it('gradient ground and picture', () => {
      const paint = lay({ title: 'X' }, { style: { ground2: '#000000', groundAssetId: 'img', groundFocusX: 0 } });
      const plain = displayPaintToSvg(paint, 'p');
      expect(plain).toContain('<linearGradient id="p-gr"');
      expect(plain).not.toContain('<image');
      const sliced = displayPaintToSvg(paint, 'p', { groundImageHref: 'https://x/a.jpg?a=1&b=2' });
      expect(sliced).toContain('href="https://x/a.jpg?a=1&amp;b=2"');
      expect(sliced).toContain('preserveAspectRatio="xMinYMid slice"');
      const exact = displayPaintToSvg(paint, 'p', { groundImageHref: 'a.jpg', groundImageSize: { width: 2000, height: 1000 } });
      expect(exact).toContain('x="0" y="0" width="2000" height="1000" preserveAspectRatio="none"');
    });

    it('outlines paint under the fill; shadows get a blur filter', () => {
      const paint = lay({ title: 'X' }, { style: { roles: { title: { strokeWidth: 0.05, shadowColor: '#000000', shadowY: 0.1, shadowBlur: 0.1 } } } });
      const svg = displayPaintToSvg(paint, 's');
      expect(svg).toContain('paint-order="stroke"');
      expect(svg).toContain('<feGaussianBlur');
      expect(svg).toContain('filter="url(#s-b0)"');
    });

    it('nothing for an empty paint', () => {
      expect(displayPaintToSvg(lay({ title: 'X' }, { width: 0 }), 'e')).toBe('');
    });
  });

  describe('fonts and measuring', () => {
    it('lists every face to load, the emphasis faces included', () => {
      const style = resolveDisplayStyle();
      const specs = displayFontSpecs(displayBlocks({ title: '**Big** day', body: 'plain' }, style), style);
      expect(specs).toEqual([`100px ${style.headingFont}`, `bold 100px ${style.headingFont}`, `100px ${style.textFont}`]);
    });

    it('the canvas measure measures and caches', () => {
      clearDisplayMeasureCache();
      const face = { family: 'sans-serif', weight: 'normal' as const, style: 'normal' as const };
      const width = canvasDisplayMeasure('Hello', face);
      expect(width).toBeGreaterThan(0);
      expect(canvasDisplayMeasure('Hello', face)).toBe(width);
      expect(canvasDisplayMeasure('Hello Hello', face)).toBeGreaterThan(width);
      const ink = canvasDisplayMeasure.ink!;
      expect(ink('H', face).ascent).toBeGreaterThan(ink('x', face).ascent);
      expect(ink(',', face).descent).toBeGreaterThan(ink('H', face).descent);
    });

    it('a ground picture covers the box around its focus point', () => {
      expect(displayCoverRect(2000, 1000, 500, 500, 0, 0.5)).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
      expect(displayCoverRect(2000, 1000, 500, 500, 1, 0.5)).toEqual({ x: -500, y: 0, width: 1000, height: 500 });
      expect(displayCoverRect(2000, 1000, 500, 500).x).toBe(-250);
    });
  });
});
