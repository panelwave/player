import type { Layer, Panel, PanelWaveManifest } from '../types';
import { DEFAULT_DISPLAY_STYLE, resolveDisplayPlaceholders, type DisplayPlaceholderValues } from './display-text';
import { stripBalloonMarkup } from './balloon-markup';
import {
  TEXT_PANEL_DEFAULT_GROUND,
  TEXT_PANEL_DEFAULT_INK,
  chapterNumberOf,
  displayPlaceholderValues,
  displayRoleText,
  displayTextsFor,
  hasDisplayText,
  hasLayerBox,
  isChapterHeadingPanel,
  resolveSpokenPlaceholders,
  textBlockLines,
  isTextPanel,
  textPanelLayer,
  textPanelStripHeight,
  textPanelTileColors,
} from './text-panel';

const block = (extra: Record<string, unknown> = {}): Layer =>
  ({ id: 'tb', kind: 'displayText', texts: { title: { 'en-US': 'The Storm' } }, ...extra }) as unknown as Layer;
const panel = (...layers: Layer[]): Panel => ({ layers }) as unknown as Panel;

describe('text-panel', () => {
  describe('textPanelLayer / isTextPanel', () => {
    it('is the first text block without a box on a panel without artwork', () => {
      const first = block({ id: 'a' });
      const second = block({ id: 'b' });
      expect(textPanelLayer(panel(first, second)) as unknown).toBe(first);
      expect(isTextPanel(panel(first))).toBeTrue();
    });

    it('is not a text panel with an image or a video layer', () => {
      const image = { id: 'img', kind: 'image', assetId: 'a1', z: 0 } as unknown as Layer;
      const video = { id: 'vid', kind: 'video', assetId: 'v1' } as unknown as Layer;
      expect(isTextPanel(panel(image, block()))).toBeFalse();
      expect(isTextPanel(panel(block(), video))).toBeFalse();
    });

    it('needs a text block without a box: one with x, y, width and height is a block on the panel', () => {
      const boxed = block({ x: 10, y: 10, width: 500, height: 200 });
      expect(hasLayerBox(boxed)).toBeTrue();
      expect(isTextPanel(panel(boxed))).toBeFalse();
      // Three of the four are not a box.
      expect(hasLayerBox(block({ x: 10, y: 10, width: 500 }))).toBeFalse();
      expect(isTextPanel(panel(boxed, block({ id: 'free' })))).toBeTrue();
    });

    it('a panel with other layers only (a sound effect) is not a text panel', () => {
      expect(isTextPanel(panel({ id: 's', kind: 'sfx' } as unknown as Layer))).toBeFalse();
      expect(isTextPanel(null)).toBeFalse();
      expect(isTextPanel(panel())).toBeFalse();
    });

    it('hasDisplayText finds a text block on any panel', () => {
      expect(hasDisplayText([null, panel(), panel(block({ x: 1, y: 1, width: 2, height: 2 }))])).toBeTrue();
      expect(hasDisplayText([panel({ id: 'i', kind: 'image' } as unknown as Layer)])).toBeFalse();
    });
  });

  describe('textPanelStripHeight', () => {
    it('reads stripHeight in 0.2–3, default 1', () => {
      expect(textPanelStripHeight(panel(block()))).toBe(1);
      expect(textPanelStripHeight(panel(block({ stripHeight: 1.4 })))).toBe(1.4);
      expect(textPanelStripHeight(panel(block({ stripHeight: 9 })))).toBe(3);
      expect(textPanelStripHeight(panel(block({ stripHeight: 0.05 })))).toBe(0.2);
      expect(textPanelStripHeight(panel(block({ stripHeight: '2' })))).toBe(1);
      expect(textPanelStripHeight(panel(block({ stripHeight: -1 })))).toBe(1);
    });
  });

  it('isChapterHeadingPanel: a text panel with purpose chapter', () => {
    expect(isChapterHeadingPanel(panel(block({ purpose: 'chapter' })))).toBeTrue();
    expect(isChapterHeadingPanel(panel(block({ purpose: 'quote' })))).toBeFalse();
    expect(isChapterHeadingPanel(panel(block({ purpose: 'chapter', x: 0, y: 0, width: 9, height: 9 })))).toBeFalse();
  });

  describe('displayRoleText / displayTextsFor', () => {
    it('takes the language shown, its base language, then the default language', () => {
      const value = { 'de-DE': 'Kapitel', 'en-US': 'Chapter', 'fr-FR': 'Chapitre' };
      expect(displayRoleText(value, 'de-DE', 'en-US')).toBe('Kapitel');
      expect(displayRoleText(value, 'de-AT', 'en-US')).toBe('Kapitel');
      expect(displayRoleText(value, 'ja-JP', 'en-US')).toBe('Chapter');
      expect(displayRoleText(value, 'ja-JP', 'en-GB')).toBe('Chapter');
    });

    it('leaves a role out that has no words in the shown or the default language', () => {
      expect(displayRoleText({ 'fr-FR': 'Chapitre' }, 'de-DE', 'en-US')).toBe('');
      expect(displayRoleText({ 'de-DE': '' }, 'de-DE', 'de-DE')).toBe('');
      expect(displayRoleText('plain', 'de-DE', 'en-US')).toBe('plain');
      expect(displayRoleText(undefined, 'de-DE', 'en-US')).toBe('');
    });

    it('collects the roles of a block', () => {
      const layer = {
        texts: {
          kicker: { 'en-US': 'Chapter {chapter.number}', 'de-DE': 'Kapitel {chapter.number}' },
          title: { 'en-US': '{chapter.title}' },
          subtitle: { 'fr-FR': 'Paris' },
        },
      };
      expect(displayTextsFor(layer as never, 'de-DE', 'en-US')).toEqual({ kicker: 'Kapitel {chapter.number}', title: '{chapter.title}' });
    });
  });

  describe('chapterNumberOf / displayPlaceholderValues', () => {
    const chapters = [
      { id: 'pro', numbered: false },
      { id: 'c1' },
      { id: 'c2', numbered: true },
      { id: 'inter', numbered: false },
      { id: 'c3' },
    ];

    it('counts the numbered chapters only, from 1', () => {
      expect(chapterNumberOf(chapters, 'c1')).toBe(1);
      expect(chapterNumberOf(chapters, 'c2')).toBe(2);
      expect(chapterNumberOf(chapters, 'c3')).toBe(3);
    });

    it('is null for a chapter that is not numbered and undefined for an unknown one', () => {
      expect(chapterNumberOf(chapters, 'pro')).toBeNull();
      expect(chapterNumberOf(chapters, 'inter')).toBeNull();
      expect(chapterNumberOf(chapters, 'nope')).toBeUndefined();
      expect(chapterNumberOf(chapters, null)).toBeUndefined();
    });

    it('gives the chapter title and the work title in the language shown', () => {
      const manifest = {
        meta: { title: { 'en-US': 'The Last Normal Year', 'de-DE': 'Das letzte normale Jahr' }, default_locale: 'en-US' },
        chapters: [{ id: 'c1', title: { 'en-US': 'Snow', 'de-DE': 'Schnee' } }, { id: 'c2' }],
      } as unknown as PanelWaveManifest;
      expect(displayPlaceholderValues(manifest, 'c1', 'de-DE')).toEqual({
        chapterNumber: 1, chapterTitle: 'Schnee', workTitle: 'Das letzte normale Jahr',
      });
      expect(displayPlaceholderValues(manifest, 'c2', 'de-DE')).toEqual({
        chapterNumber: 2, chapterTitle: '', workTitle: 'Das letzte normale Jahr',
      });
      // Unknown chapter: its placeholders stay as typed.
      expect(displayPlaceholderValues(manifest, 'zz', 'de-DE')).toEqual({ workTitle: 'Das letzte normale Jahr' });
      expect(displayPlaceholderValues(null, 'c1', 'de-DE')).toEqual({});
    });
  });

  describe('resolveSpokenPlaceholders / textBlockLines (without the engine)', () => {
    it('resolves exactly as the engine does for reading aloud', () => {
      const samples = [
        'Chapter {chapter.number}', 'Kapitel {chapter.number:roman}', '{chapter.number:00}', '{chapter.title}', '{work.title}',
        '\\{chapter.number} stays', '{unknown} stays', 'no placeholders', '{chapter.title', 'a {b\nc} d', '**{chapter.title}**',
      ];
      const values: DisplayPlaceholderValues[] = [
        { chapterNumber: 3, chapterTitle: 'The *Storm*', workTitle: 'Night \\ Train' },
        { chapterNumber: null, chapterTitle: '', workTitle: null },
        {},
        { chapterNumber: 12 },
      ];
      for (const v of values) {
        for (const s of samples) {
          expect(resolveSpokenPlaceholders(s, v)).withContext(`${s} ${JSON.stringify(v)}`).toBe(resolveDisplayPlaceholders(s, v, { spoken: true }));
        }
      }
    });

    it('lists the roles in the stacking order of the cascade, without the numeral', () => {
      const manifest = {
        meta: { title: { en: 'W' }, default_locale: 'en' },
        chapters: [{ id: 'c1', title: { en: 'Snow' } }],
        settings: { typography: { displayStyles: { flip: { order: ['title', 'kicker'] } } } },
      } as unknown as PanelWaveManifest;
      const layer = {
        id: 'tb', kind: 'displayText', styleRef: 'flip',
        texts: { kicker: { en: 'Chapter {chapter.number}' }, title: { en: '**{chapter.title}**' }, number: { en: '{chapter.number}' } },
      } as never;
      expect(textBlockLines(layer, manifest, 'c1', 'en', stripBalloonMarkup)).toEqual(['Snow', 'Chapter 1']);
    });
  });

  describe('textPanelTileColors', () => {
    it('defaults to the engine format default', () => {
      expect(TEXT_PANEL_DEFAULT_GROUND).toBe(DEFAULT_DISPLAY_STYLE.ground);
      expect(TEXT_PANEL_DEFAULT_INK).toBe(DEFAULT_DISPLAY_STYLE.ink);
      expect(textPanelTileColors({}, null)).toEqual({ ground: '#FFFFFF', ink: '#111111' });
    });

    it('follows the cascade: base style, design, the layer', () => {
      const typography = {
        display_style: { ground: '#000000', ink: '#EEEEEE' },
        displayStyles: { quote: { ground: '#F4EFE6' }, bad: { ground: 'red' } },
      };
      expect(textPanelTileColors({}, typography)).toEqual({ ground: '#000000', ink: '#EEEEEE' });
      expect(textPanelTileColors({ styleRef: 'quote' }, typography)).toEqual({ ground: '#F4EFE6', ink: '#EEEEEE' });
      expect(textPanelTileColors({ styleRef: 'quote', style: { ink: '#123456' } }, typography)).toEqual({ ground: '#F4EFE6', ink: '#123456' });
      expect(textPanelTileColors({ styleRef: 'bad' }, typography).ground).toBe('#000000');
      expect(textPanelTileColors({ styleRef: 'missing' }, typography).ground).toBe('#000000');
    });
  });
});
