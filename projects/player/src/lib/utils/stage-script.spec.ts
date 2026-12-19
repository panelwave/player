import { stageBalloonType, stagePanelScript, stageStepDescriptions, stageStepScript, stageStepPanelIds } from './stage-script';
import type { PanelWaveManifest } from '../types';

const manifest = (): PanelWaveManifest =>
  ({
    meta: {
      id: 'w',
      default_locale: 'en-US',
      characters: [
        { id: 'anna', name: { 'en-US': 'Anna', 'de-DE': 'Anna' } },
        { id: 'kurt', name: { 'en-US': 'Kurt' }, balloonConfig: { balloonType: 'whisper' } },
      ],
    },
    settings: {
      typography: {
        balloon_config: { balloonType: 'normal' },
        balloonPresets: { box: { balloonType: 'narrator' }, loud: { balloonType: 'shout' } },
      },
    },
    chapters: [
      {
        id: 'c1',
        panels: {
          p1: {
            accessibility: { alt: { 'en-US': 'A station at night.', 'de-DE': 'Ein Bahnhof bei Nacht.' } },
            speechBubbles: [
              { id: 'b2', characterId: 'anna', text: { 'en-US': "You're <b>late</b>." }, showAtMs: 800 },
              { id: 'b1', text: { 'en-US': 'Berlin,\n1929.' }, styleRef: 'box' },
              { id: 'b3', characterId: 'kurt', text: { 'en-US': 'They **followed** *me*.' }, showAtMs: 800 },
              { id: 'b4', characterId: 'anna', text: { 'de-DE': 'Dann lauf!' }, styleRef: 'loud', showAtMs: 2000 },
              { id: 'b5', characterId: 'anna', text: { 'en-US': '   ' } },
            ],
            layers: [
              { id: 'art', kind: 'image', src: 'a.png' },
              { id: 'sfx-1', kind: 'sfx', text: 'KRACH', showAtMs: 800 },
            ],
          },
          p2: {
            speechBubbles: [
              { id: 'c1', characterId: 'anna', text: { 'en-US': 'Then run.' }, balloonConfig: { balloonType: 'thought' } },
            ],
          },
          p3: { accessibility: { alt: { 'en-US': 'Rails.' } } },
        },
        pages: [{ id: 'pg-1', layout: { placements: [{ panelId: 'p1' }, { panelId: 'p2' }] }, readingOrder: ['p2', 'p1', 'gone'] }],
        graph: { entry: 'p1', edges: [] },
      },
    ],
  }) as unknown as PanelWaveManifest;

describe('stage script (presenter console)', () => {
  it('reads a panel in speaking order: by time, then as listed; a sound effect before a line at its time', () => {
    const lines = stagePanelScript(manifest(), manifest().chapters[0].panels['p1'], 'p1', 'en-US');
    expect(lines.map((line) => [line.kind, line.speaker, line.manner, line.text])).toEqual([
      ['caption', '', null, 'Berlin, 1929.'],
      ['sfx', '', null, 'KRACH'],
      ['speech', 'Anna', null, "You're late."],
      ['speech', 'Kurt', 'whispers', 'They followed me.'],
      ['speech', 'Anna', 'shouts', 'Dann lauf!'], // no English: the first text written
    ]);
    expect(lines.every((line) => line.panelId === 'p1')).toBeTrue();
  });

  it('reads the words of a text block first, one line per role, without the numeral (format 1.22)', () => {
    const m = manifest();
    (m.meta as unknown as Record<string, unknown>)['title'] = { 'en-US': 'Night Train' };
    m.chapters.unshift({ id: 'pro', numbered: false, panels: {}, graph: { entry: '', edges: [] } } as never);
    const c1 = m.chapters[1] as unknown as { title: unknown; panels: Record<string, unknown> };
    // A title is inserted literally: its asterisks are not marks.
    c1.title = { 'en-US': 'The *Storm*', 'de-DE': 'Der Sturm' };
    c1.panels['h'] = {
      layers: [{
        id: 'tb', kind: 'displayText', purpose: 'chapter',
        texts: {
          kicker: { 'en-US': 'Chapter {chapter.number:roman}', 'de-DE': 'Kapitel {chapter.number:roman}' },
          title: { 'en-US': '{chapter.title}' },
          number: { 'en-US': '{chapter.number}' },
          attribution: { 'en-US': '*from* {work.title}' },
        },
      }],
      speechBubbles: [{ id: 'x', text: { 'en-US': 'Hush.' } }],
    };
    const lines = stagePanelScript(m, c1.panels['h'] as never, 'h', 'en-US');
    expect(lines.map((line) => [line.kind, line.text])).toEqual([
      ['text', 'Chapter 1'],
      ['text', 'The *Storm*'],
      ['text', 'from Night Train'],
      ['speech', 'Hush.'],
    ]);
    // German: the title falls back to the chapter's German title; the attribution to English.
    expect(stagePanelScript(m, c1.panels['h'] as never, 'h', 'de-DE').filter((l) => l.kind === 'text').map((l) => l.text))
      .toEqual(['Kapitel 1', 'Der Sturm', 'from Night Train']);
    // In a chapter that is not numbered, the kicker naming the number is left out whole.
    (m.chapters[1] as unknown as Record<string, unknown>)['numbered'] = false;
    expect(stagePanelScript(m, c1.panels['h'] as never, 'h', 'en-US').filter((l) => l.kind === 'text').map((l) => l.text))
      .toEqual(['The *Storm*', 'from Night Train']);
  });

  it('the balloon type follows the cascade: the bubble, its preset, its character, the work', () => {
    const m = manifest();
    const bubble = (patch: object) => ({ id: 'x', text: {}, shape: { x: 0, y: 0, w: 0, h: 0 }, ...patch });
    expect(stageBalloonType(m, bubble({ characterId: 'kurt', styleRef: 'loud', balloonConfig: { balloonType: 'thought' } }))).toBe('thought');
    expect(stageBalloonType(m, bubble({ characterId: 'kurt', styleRef: 'loud' }))).toBe('shout');
    expect(stageBalloonType(m, bubble({ characterId: 'kurt' }))).toBe('whisper');
    expect(stageBalloonType(m, bubble({ characterId: 'anna', styleRef: 'unknown' }))).toBe('normal');
    expect(stageBalloonType(null, bubble({}))).toBe('normal');
  });

  it('a page step reads the page in reading order; a panel step its panel', () => {
    const m = manifest();
    expect(stageStepPanelIds(m.chapters[0], { kind: 'page', chapterId: 'c1', panelId: 'p2', pageId: 'pg-1' })).toEqual(['p2', 'p1']);
    expect(stageStepPanelIds(m.chapters[0], { kind: 'panel', chapterId: 'c1', panelId: 'p1', pageId: 'pg-1' })).toEqual(['p1']);
    const page = stageStepScript(m, { kind: 'page', chapterId: 'c1', panelId: 'p2', pageId: 'pg-1' }, 'en-US');
    expect(page.map((line) => line.text)).toEqual(['Then run.', 'Berlin, 1929.', 'KRACH', "You're late.", 'They followed me.', 'Dann lauf!']);
    expect(page[0]).toEqual(jasmine.objectContaining({ manner: 'thinks', panelId: 'p2' }));
    expect(stageStepScript(m, null, 'en-US')).toEqual([]);
    expect(stageStepScript(m, { kind: 'panel', chapterId: 'nope', panelId: 'p1' }, 'en-US')).toEqual([]);
  });

  it('the written descriptions of a step, in the stage locale (panels without one left out)', () => {
    const m = manifest();
    expect(stageStepDescriptions(m, { kind: 'page', chapterId: 'c1', panelId: 'p2', pageId: 'pg-1' }, 'de-DE')).toEqual([
      'Ein Bahnhof bei Nacht.',
    ]);
    expect(stageStepDescriptions(m, { kind: 'panel', chapterId: 'c1', panelId: 'p3' }, 'en-US')).toEqual(['Rails.']);
  });
});
