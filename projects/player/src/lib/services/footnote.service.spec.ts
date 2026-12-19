/**
 * Unit tests for FootnoteService (format 1.17).
 */
import { TestBed } from '@angular/core/testing';
import { FootnoteService } from './footnote.service';
import { ManifestService } from './manifest.service';
import type { PanelWaveManifest } from '../types';

function manifest(): PanelWaveManifest {
  return {
    panelwave: { version: '1.17.0', schema: 'x' },
    meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US', 'de-DE'], default_locale: 'en-US' },
    sources: [
      { id: 's1', name: 'Harbour 2019', citation: { 'en-US': 'M. Harbour: *Lights*. 2019.' }, url: 'https://example.org/l' },
      { id: 's2', citation: { 'de-DE': 'Nur deutsch.' }, url: 'javascript:x' },
      { id: 's3', citation: {} },
    ],
    chapters: [
      {
        id: 'ch1',
        title: { 'en-US': 'One', 'de-DE': 'Eins' },
        graph: { entry: 'a', edges: [] },
        panels: {
          a: { footnotes: [{ id: 'f1', sourceId: 's1', locator: { 'en-US': 'p. 4' } }] },
          b: { footnotes: [{ id: 'f2', text: { 'en-US': 'Note', 'de-DE': 'Notiz' } }] },
        },
        pages: [
          { id: 'pa', layout: { format: 'a4-portrait', placements: [{ panelId: 'a', x: 0, y: 0, w: 1, h: 0.5 }, { panelId: 'b', x: 0, y: 0.5, w: 1, h: 0.5 }] }, readingOrder: ['a', 'b'] },
          { id: 'pm', layout: { format: 'mobile-portrait', placements: [{ panelId: 'b', x: 0, y: 0, w: 1, h: 1 }] }, readingOrder: ['b'] },
        ],
      },
      { id: 'ch2', graph: { entry: 'c', edges: [] }, panels: { c: {} } },
    ],
  } as unknown as PanelWaveManifest;
}

describe('FootnoteService', () => {
  let service: FootnoteService;
  let current: PanelWaveManifest | null;

  beforeEach(() => {
    current = manifest();
    TestBed.configureTestingModule({
      providers: [FootnoteService, { provide: ManifestService, useValue: { getManifest: () => current } }],
    });
    service = TestBed.inject(FootnoteService);
  });

  it('numbers the chapter for the format shown', () => {
    const ch = current!.chapters[0];
    const a4 = service.chapterFootnotes(ch, 'a4-portrait', 'en-US')!;
    expect(a4.get('a')![0].number).toBe(1);
    expect(a4.get('b')![0].number).toBe(2);
    const phone = service.chapterFootnotes(ch, 'mobile-portrait', 'en-US')!;
    expect(phone.get('b')![0].number).toBe(1);
    expect(phone.get('a')![0].number).toBe(2);
  });

  it('memoizes per chapter, format and language and follows a new manifest', () => {
    const ch = current!.chapters[0];
    const first = service.chapterFootnotes(ch, 'a4-portrait', 'en-US');
    expect(service.chapterFootnotes(ch, 'a4-portrait', 'en-US')).toBe(first);
    const de = service.chapterFootnotes(ch, 'a4-portrait', 'de-DE');
    expect(de).not.toBe(first);
    expect(de!.get('b')![0].text).toBe('Notiz');
    current = manifest();
    expect(service.chapterFootnotes(current.chapters[0], 'a4-portrait', 'en-US')).not.toBe(first);
  });

  it('returns null for a chapter without footnotes', () => {
    expect(service.chapterFootnotes(current!.chapters[1], null, 'en-US')).toBeNull();
    expect(service.chapterFootnotes(null, null, 'en-US')).toBeNull();
  });

  it('builds the overview: chapters with notes and the resolved source list', () => {
    const overview = service.overview('a4-portrait', 'de-DE');
    expect(overview.chapters.map((c) => [c.chapterId, c.number, c.title])).toEqual([['ch1', 1, 'Eins']]);
    expect(overview.chapters[0].panels.map((p) => p.panelId)).toEqual(['a', 'b']);
    // s2 falls back to its only language; s3 has no citation and is left out; unsafe links are dropped.
    expect(overview.sources.map((s) => [s.id, s.name, s.url])).toEqual([
      ['s1', 'Harbour 2019', 'https://example.org/l'],
      ['s2', '', null],
    ]);
    expect(service.overview('a4-portrait', 'de-DE')).toBe(overview);
    // A prologue in front that is not numbered: the count starts after it.
    const ch1 = current!.chapters[0];
    current = { ...manifest(), chapters: [{ ...ch1, id: 'pro', numbered: false }, ch1] };
    expect(service.overview('a4-portrait', 'de-DE').chapters.map((c) => [c.chapterId, c.number])).toEqual([['pro', null], ['ch1', 1]]);
  });

  it('knows whether the work has footnotes or sources', () => {
    expect(service.hasFootnotes()).toBeTrue();
    current = { ...manifest(), sources: [], chapters: [{ id: 'x', graph: { entry: 'p', edges: [] }, panels: { p: {} } }] } as unknown as PanelWaveManifest;
    expect(service.hasFootnotes()).toBeFalse();
  });
});
