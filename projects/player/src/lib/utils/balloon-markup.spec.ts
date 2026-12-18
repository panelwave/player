// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/balloon-markup.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import {
  BalloonRun,
  balloonFontSpecs,
  balloonMarkPairs,
  clearRegisteredFontFamilies,
  emphasisFace,
  fillBalloonText,
  hasBalloonMarks,
  parseBalloonText,
  registerFontFamilies,
  stripBalloonMarkup,
} from './balloon-markup';

const plain = (text: string): BalloonRun => ({ text, bold: false, italic: false });
const bold = (text: string): BalloonRun => ({ text, bold: true, italic: false });
const italic = (text: string): BalloonRun => ({ text, bold: false, italic: true });
const both = (text: string): BalloonRun => ({ text, bold: true, italic: true });

const AMES = "'Ames Italic', 'Comic Neue', sans-serif";

describe('balloon-markup', () => {
  describe('parseBalloonText', () => {
    it('returns text without marks as one plain run, and nothing for no text', () => {
      expect(parseBalloonText('Schwesterherz! Lebst du noch?')).toEqual([plain('Schwesterherz! Lebst du noch?')]);
      expect(parseBalloonText('')).toEqual([]);
      expect(parseBalloonText(null)).toEqual([]);
      expect(parseBalloonText(undefined)).toEqual([]);
    });

    it('letters **bold**, *italic* and ***both*** without the marks', () => {
      expect(parseBalloonText('Ha **ha**!')).toEqual([plain('Ha '), bold('ha'), plain('!')]);
      expect(parseBalloonText('*sigh*')).toEqual([italic('sigh')]);
      expect(parseBalloonText('a ***big*** deal')).toEqual([plain('a '), both('big'), plain(' deal')]);
    });

    it('nests marks', () => {
      expect(parseBalloonText('**sehr *sehr* wichtig**')).toEqual([bold('sehr '), both('sehr'), bold(' wichtig')]);
      expect(parseBalloonText('*so **very** odd*')).toEqual([italic('so '), both('very'), italic(' odd')]);
    });

    it('pairs marks at word edges next to punctuation', () => {
      expect(parseBalloonText('**Wow**!')).toEqual([bold('Wow'), plain('!')]);
      expect(parseBalloonText('(*sigh*)')).toEqual([plain('('), italic('sigh'), plain(')')]);
      expect(parseBalloonText('„*nein*“, sagt sie')).toEqual([plain('„'), italic('nein'), plain('“, sagt sie')]);
      expect(parseBalloonText('**#@*!**')).toEqual([bold('#@*!')]);
    });

    it('never treats asterisks inside a word or between two symbols as marks', () => {
      expect(parseBalloonText('un*frigging*believable')).toEqual([plain('un*frigging*believable')]);
      expect(parseBalloonText('5*3*2')).toEqual([plain('5*3*2')]);
      expect(parseBalloonText('F*ck! Sh*t!')).toEqual([plain('F*ck! Sh*t!')]);
      expect(parseBalloonText('#@*! und $%*&!')).toEqual([plain('#@*! und $%*&!')]);
      expect(parseBalloonText('*Oh f*ck*')).toEqual([italic('Oh f*ck')]);
      expect(parseBalloonText('Größ*e*n')).toEqual([plain('Größ*e*n')]);
    });

    it('needs a non-space after an opening and before a closing mark', () => {
      expect(parseBalloonText('5 * 3 * 2')).toEqual([plain('5 * 3 * 2')]);
      expect(parseBalloonText('a ** b')).toEqual([plain('a ** b')]);
      expect(parseBalloonText('** **')).toEqual([plain('** **')]);
      expect(parseBalloonText('*end ')).toEqual([plain('*end ')]);
      expect(parseBalloonText('* not *')).toEqual([plain('* not *')]);
    });

    it('letters a mark without a partner as typed', () => {
      expect(parseBalloonText('#@*!')).toEqual([plain('#@*!')]);
      expect(parseBalloonText('Oh f*ck.')).toEqual([plain('Oh f*ck.')]);
      expect(parseBalloonText('wait**')).toEqual([plain('wait**')]);
      expect(parseBalloonText('*sigh')).toEqual([plain('*sigh')]);
      expect(parseBalloonText('**x*')).toEqual([plain('*'), italic('x')]);
      expect(parseBalloonText('*x**')).toEqual([italic('x'), plain('*')]);
    });

    it('resolves \\* to an asterisk and \\\\ to a backslash; other backslashes stay', () => {
      expect(parseBalloonText('\\*not\\*')).toEqual([plain('*not*')]);
      expect(parseBalloonText('**\\*star\\***')).toEqual([bold('*star*')]);
      expect(parseBalloonText('a\\\\b')).toEqual([plain('a\\b')]);
      expect(parseBalloonText('C:\\path')).toEqual([plain('C:\\path')]);
      expect(parseBalloonText('end\\')).toEqual([plain('end\\')]);
    });

    it('spans manual line breaks; a break is a space for the flanking rule', () => {
      expect(parseBalloonText('**one\ntwo**')).toEqual([bold('one\ntwo')]);
      expect(parseBalloonText('*a\n*')).toEqual([plain('*a\n*')]);
    });

    it('keeps text that looks like HTML as text', () => {
      expect(parseBalloonText('**<b>x</b>**')).toEqual([bold('<b>x</b>')]);
    });
  });

  describe('balloonMarkPairs', () => {
    it('gives the source positions of matched pairs, the inner asterisks bold', () => {
      expect(balloonMarkPairs('Ha **ha** *so*')).toEqual([
        { kind: 'bold', open: 3, close: 7, size: 2 },
        { kind: 'italic', open: 10, close: 13, size: 1 },
      ]);
      expect(balloonMarkPairs('***x***')).toEqual([
        { kind: 'bold', open: 1, close: 4, size: 2 },
        { kind: 'italic', open: 0, close: 6, size: 1 },
      ]);
      expect(balloonMarkPairs('**x*')).toEqual([{ kind: 'italic', open: 1, close: 3, size: 1 }]);
    });

    it('skips escaped and literal asterisks', () => {
      expect(balloonMarkPairs('\\*a\\* f*ck *b*')).toEqual([{ kind: 'italic', open: 11, close: 13, size: 1 }]);
      expect(balloonMarkPairs('plain')).toEqual([]);
      expect(balloonMarkPairs(null)).toEqual([]);
    });
  });

  describe('stripBalloonMarkup / hasBalloonMarks', () => {
    it('gives the text as lettered', () => {
      expect(stripBalloonMarkup('Ha **ha**, *sigh* \\* f*ck')).toBe('Ha ha, sigh * f*ck');
      expect(stripBalloonMarkup('no marks')).toBe('no marks');
      expect(stripBalloonMarkup(null)).toBe('');
    });

    it('tells whether a text has a mark pair', () => {
      expect(hasBalloonMarks('Ha **ha**')).toBeTrue();
      expect(hasBalloonMarks('*sigh*')).toBeTrue();
      expect(hasBalloonMarks('#@*! f*ck 5 * 3')).toBeFalse();
      expect(hasBalloonMarks('\\*x\\*')).toBeFalse();
      expect(hasBalloonMarks('')).toBeFalse();
      expect(hasBalloonMarks(undefined)).toBeFalse();
    });
  });

  describe('emphasisFace', () => {
    it('Ames Italic: bold letters in Ames Bold Italic, italic changes nothing', () => {
      expect(emphasisFace(AMES, true, false)).toEqual({ family: "'Ames Bold Italic', 'Comic Neue', sans-serif", weight: 'normal', style: 'normal' });
      expect(emphasisFace(AMES, true, true)).toEqual({ family: "'Ames Bold Italic', 'Comic Neue', sans-serif", weight: 'normal', style: 'normal' });
      expect(emphasisFace(AMES, false, true)).toEqual({ family: AMES, weight: 'normal', style: 'normal' });
    });

    it('Ames Regular: bold → Ames Bold Italic, italic → Ames Italic, both → Ames Bold Italic', () => {
      const regular = "'Ames Regular', sans-serif";
      expect(emphasisFace(regular, true, false).family).toBe("'Ames Bold Italic', sans-serif");
      expect(emphasisFace(regular, false, true)).toEqual({ family: "'Ames Italic', sans-serif", weight: 'normal', style: 'normal' });
      expect(emphasisFace(regular, true, true).family).toBe("'Ames Bold Italic', sans-serif");
    });

    it('Ames Bold Italic: unchanged, never faux-bolded', () => {
      const boldItalic = "'Ames Bold Italic', sans-serif";
      expect(emphasisFace(boldItalic, true, true)).toEqual({ family: boldItalic, weight: 'normal', style: 'normal' });
    });

    it('other families: weight and style, unless the family is italic or bold already', () => {
      const comic = "'Comic Neue', sans-serif";
      expect(emphasisFace(comic, true, false)).toEqual({ family: comic, weight: 'bold', style: 'normal' });
      expect(emphasisFace(comic, false, true)).toEqual({ family: comic, weight: 'normal', style: 'italic' });
      expect(emphasisFace(comic, true, true)).toEqual({ family: comic, weight: 'bold', style: 'italic' });
      expect(emphasisFace('"Hand Lettered Oblique", serif', false, true).style).toBe('normal');
      expect(emphasisFace('Badaboom Bold', true, true)).toEqual({ family: 'Badaboom Bold', weight: 'normal', style: 'italic' });
      expect(emphasisFace('Anton', true, false).weight).toBe('bold');
    });

    it('matches the Ames names without quotes and in any case', () => {
      expect(emphasisFace('ames italic', true, false).family).toBe("'Ames Bold Italic'");
      expect(emphasisFace('"Ames Regular"', false, true).family).toBe("'Ames Italic'");
    });

    describe('sibling cuts (registerFontFamilies)', () => {
      const BASKERVILLE = "'Libre Baskerville', Georgia, serif";
      afterEach(() => clearRegisteredFontFamilies());

      it('uses a registered cut family instead of synthesizing it, keeping the fallbacks', () => {
        registerFontFamilies(['Libre Baskerville', "'Libre Baskerville Italic', serif", 'Libre Baskerville Bold']);
        expect(emphasisFace(BASKERVILLE, false, true)).toEqual({ family: "'Libre Baskerville Italic', Georgia, serif", weight: 'normal', style: 'normal' });
        expect(emphasisFace(BASKERVILLE, true, false)).toEqual({ family: "'Libre Baskerville Bold', Georgia, serif", weight: 'normal', style: 'normal' });
      });

      it('bold italic: the exact cut, else the bold cut slanted, else the italic cut emboldened', () => {
        registerFontFamilies(['Libre Baskerville Bold']);
        expect(emphasisFace(BASKERVILLE, true, true)).toEqual({ family: "'Libre Baskerville Bold', Georgia, serif", weight: 'normal', style: 'italic' });
        registerFontFamilies(['Libre Baskerville Bold Italic']);
        expect(emphasisFace(BASKERVILLE, true, true).family).toBe("'Libre Baskerville Bold Italic', Georgia, serif");
        clearRegisteredFontFamilies();
        registerFontFamilies(['libre baskerville italic']);
        expect(emphasisFace(BASKERVILLE, true, true)).toEqual({ family: "'Libre Baskerville Italic', Georgia, serif", weight: 'bold', style: 'normal' });
      });

      it('starts from a cut: bold in an italic family takes the bold italic cut', () => {
        registerFontFamilies(['EB Garamond Bold Italic']);
        expect(emphasisFace("'EB Garamond Italic', serif", true, false)).toEqual({ family: "'EB Garamond Bold Italic', serif", weight: 'normal', style: 'normal' });
        expect(emphasisFace("'EB Garamond Regular'", true, true).family).toBe("'EB Garamond Bold Italic'");
      });

      it('without a registered sibling: synthesized as before; the Ames rules come first', () => {
        registerFontFamilies(['Comic Neue Light', 'Ames Italic Bold']);
        expect(emphasisFace("'Comic Neue', sans-serif", true, false)).toEqual({ family: "'Comic Neue', sans-serif", weight: 'bold', style: 'normal' });
        expect(emphasisFace(AMES, true, false).family).toBe("'Ames Bold Italic', 'Comic Neue', sans-serif");
      });
    });
  });

  describe('balloonFontSpecs', () => {
    it('lists the balloon face, then each emphasis face the text uses, once', () => {
      expect(balloonFontSpecs('plain', AMES, 12)).toEqual([`12px ${AMES}`]);
      expect(balloonFontSpecs('**a** *b* **c**', AMES, 12)).toEqual([`12px ${AMES}`, "12px 'Ames Bold Italic', 'Comic Neue', sans-serif"]);
      expect(balloonFontSpecs('*a* ***b***', "'Comic Neue', sans-serif", 14)).toEqual([
        "14px 'Comic Neue', sans-serif",
        "italic 14px 'Comic Neue', sans-serif",
        "italic bold 14px 'Comic Neue', sans-serif",
      ]);
    });
  });

  describe('fillBalloonText', () => {
    it('letters plain runs as one text node', () => {
      const el = document.createElement('div');
      fillBalloonText(el, parseBalloonText('<img src=x> & Tusche'), AMES);
      expect(el.childNodes.length).toBe(1);
      expect(el.children.length).toBe(0);
      expect(el.textContent).toBe('<img src=x> & Tusche');
    });

    it('letters emphasized runs in spans with their face, built as text', () => {
      const el = document.createElement('div');
      fillBalloonText(el, parseBalloonText('Ha **<img src=x onerror=1>** *ja*'), "'Comic Neue', sans-serif");
      expect(el.textContent).toBe('Ha <img src=x onerror=1> ja');
      expect(el.querySelector('img')).toBeNull();
      const spans = Array.from(el.children) as HTMLElement[];
      expect(spans.map((s) => s.tagName)).toEqual(['SPAN', 'SPAN']);
      expect(spans[0].textContent).toBe('<img src=x onerror=1>');
      expect(spans[0].style.fontWeight).toBe('bold');
      expect(spans[0].style.fontStyle).toBe('normal');
      expect(spans[1].style.fontStyle).toBe('italic');
      expect(spans[1].style.fontWeight).toBe('normal');
    });

    it('replaces what the element held', () => {
      const el = document.createElement('div');
      el.appendChild(document.createElement('b'));
      fillBalloonText(el, parseBalloonText('**x**'), AMES);
      expect(el.querySelector('b')).toBeNull();
      expect((el.firstElementChild as HTMLElement).style.fontFamily).toContain('Ames Bold Italic');
    });
  });
});
