import { TestBed } from '@angular/core/testing';
import type { PanelWaveManifest } from '../types';
import { FontLoaderService, fontItems, fontSource, safeFontUrl } from './font-loader.service';

function manifestWith(catalog: unknown[], base?: Record<string, string>): PanelWaveManifest {
  return {
    panelwave: { version: '1.17.0' },
    meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US'], default_locale: 'en-US' },
    chapters: [],
    assets: { base, catalog },
  } as unknown as PanelWaveManifest;
}

function facesOf(family: string): FontFace[] {
  const out: FontFace[] = [];
  document.fonts.forEach((face) => {
    if (face.family.replace(/^["']|["']$/g, '') === family) out.push(face);
  });
  return out;
}

describe('FontLoaderService', () => {
  let loader: FontLoaderService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [FontLoaderService] });
    loader = TestBed.inject(FontLoaderService);
  });

  afterEach(() => loader.clear());

  it('registers one face per font item without downloading it', () => {
    const before = loader.generation();
    const families = loader.register(manifestWith([
      { id: 'img-1', category: 'image', variants: [{ src: 'a.png', w: 1, h: 1 }] },
      { id: 'font-kh', category: 'font', family: 'Kopfkino Hand Test', variants: [{ src: 'https://cdn.example.org/kh.woff2' }] },
    ]));
    expect(families).toEqual(['Kopfkino Hand Test']);
    const faces = facesOf('Kopfkino Hand Test');
    expect(faces.length).toBe(1);
    expect(faces[0].status).toBe('unloaded');
    expect(faces[0].weight).toBe('normal');
    expect(faces[0].style).toBe('normal');
    expect(faces[0].display).toBe('swap');
    expect(loader.generation()).toBeGreaterThan(before);
  });

  it('registers a family once and skips one the host page already declares', () => {
    const host = new FontFace('Host Declared Test', 'url("https://host.example.org/h.woff2")');
    document.fonts.add(host);
    try {
      const families = loader.register(manifestWith([
        { id: 'font-a', category: 'font', family: 'Twice Test', variants: [{ src: 'https://x.example.org/a.woff2' }] },
        { id: 'font-b', category: 'font', family: 'twice test', variants: [{ src: 'https://x.example.org/b.woff2' }] },
        { id: 'font-h', category: 'font', family: 'Host Declared Test', variants: [{ src: 'https://x.example.org/h.woff2' }] },
      ]));
      expect(families).toEqual(['Twice Test']);
      expect(facesOf('Host Declared Test')).toEqual([host]);
    } finally {
      document.fonts.delete(host);
    }
  });

  it('removes its faces on the next manifest and on clear', () => {
    loader.register(manifestWith([{ id: 'f1', category: 'font', family: 'First Work Test', variants: [{ src: 'https://x.example.org/1.woff2' }] }]));
    loader.register(manifestWith([{ id: 'f2', category: 'font', family: 'Second Work Test', variants: [{ src: 'https://x.example.org/2.woff2' }] }]));
    expect(facesOf('First Work Test').length).toBe(0);
    expect(facesOf('Second Work Test').length).toBe(1);
    const before = loader.generation();
    loader.clear();
    expect(facesOf('Second Work Test').length).toBe(0);
    expect(loader.families()).toEqual([]);
    expect(loader.generation()).toBe(before + 1);
  });

  it('removes its faces when the player is destroyed', () => {
    loader.register(manifestWith([{ id: 'f', category: 'font', family: 'Destroyed Test', variants: [{ src: 'https://x.example.org/d.woff2' }] }]));
    loader.ngOnDestroy();
    expect(facesOf('Destroyed Test').length).toBe(0);
  });

  it('resolves relative src against fontsBase, then mediaBase, then the manifest URL', () => {
    const item = { id: 'f', category: 'font' as const, family: 'F', variants: [{ src: 'fonts/f.woff2' }] };
    expect(fontSource(item, manifestWith([], { fontsBase: 'https://fonts.example.org/lib/', mediaBase: 'https://media.example.org/' })))
      .toBe('url("https://fonts.example.org/lib/fonts/f.woff2") format("woff2")');
    expect(fontSource(item, manifestWith([], { mediaBase: 'https://media.example.org/' })))
      .toBe('url("https://media.example.org/fonts/f.woff2") format("woff2")');
    expect(fontSource(item, manifestWith([]), 'https://pkg.example.org/work/manifest.json'))
      .toBe('url("https://pkg.example.org/work/fonts/f.woff2") format("woff2")');
  });

  it('accepts http(s), relative and blob: URLs only, quoted and escaped', () => {
    expect(safeFontUrl('javascript:alert(1)')).toBe('');
    expect(safeFontUrl('data:font/woff2;base64,AAAA')).toBe('');
    expect(safeFontUrl('ftp://x.example.org/f.woff2')).toBe('');
    expect(safeFontUrl('blob:https://x.example.org/0b1c')).toBe('blob:https://x.example.org/0b1c');
    expect(safeFontUrl('/fonts/f.woff2')).toMatch(/^https?:\/\/[^/]+\/fonts\/f\.woff2$/);
    const tricky = { id: 'f', category: 'font' as const, family: 'F', variants: [
      { src: 'https://x.example.org/a"b\\c.woff', format: 'woff' as const },
      { src: 'javascript:alert(1)' },
    ] };
    expect(fontSource(tricky, manifestWith([]))).toBe('url("https://x.example.org/a%22b/c.woff") format("woff")');
  });

  it('skips items without a usable file', () => {
    const families = loader.register(manifestWith([
      { id: 'f1', category: 'font', family: 'No Variants Test', variants: [] },
      { id: 'f2', category: 'font', family: 'Data Only Test', variants: [{ src: 'data:font/woff2;base64,AAAA' }] },
      { id: 'f3', category: 'font', variants: [{ src: 'https://x.example.org/x.woff2' }] },
    ]));
    expect(families).toEqual([]);
    expect(fontItems(undefined)).toEqual([]);
  });

  it('loadAll waits for the faces and tolerates a failed download', async () => {
    loader.register(manifestWith([
      { id: 'f', category: 'font', family: 'Missing File Test', variants: [{ src: '/does-not-exist/missing-file.woff2' }] },
    ]));
    const started = Date.now();
    await loader.loadAll(3000);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(facesOf('Missing File Test')[0].status).toBe('error');
  });

  it('does nothing without a manifest', () => {
    expect(loader.register(null)).toEqual([]);
  });
});
