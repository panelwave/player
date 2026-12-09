import { stagePreloadPlan, type StagePreloadSources } from './stage-preload';
import type { AssetCatalogItem, PanelWaveManifest } from '../types';

describe('stagePreloadPlan', () => {
  const catalog: Record<string, AssetCatalogItem> = {
    pic: {
      id: 'pic',
      category: 'image',
      variants: [
        { src: 'pic-orig.jpg', w: 4000, h: 3000 },
        { src: 'pic-640.webp', w: 640, h: 480 },
        { src: 'pic-1280.webp', w: 1280, h: 960 },
        { src: 'pic-1920.webp', w: 1920, h: 1440 },
        { src: 'pic-2560.webp', w: 2560, h: 1920 },
      ],
    } as unknown as AssetCatalogItem,
    plain: { id: 'plain', category: 'image', variants: [{ src: 'plain.png' }] } as unknown as AssetCatalogItem,
  };
  const sources: StagePreloadSources = {
    asset: (id) => catalog[id] ?? null,
    imageUrl: (src) => 'https://cdn/' + src,
    audioUrl: (id) => (id === 'missing' ? null : 'https://cdn/audio/' + id + '.mp3'),
  };
  const manifest = {
    chapters: [
      {
        id: 'c1',
        panels: {
          a: {
            layers: [
              { kind: 'image', id: 'a-bg', assetId: 'pic' },
              { kind: 'sfx', id: 'a-boom', assetId: 'boom' },
              { kind: 'sfx', id: 'a-word' },
            ],
            audio: [{ assetId: 'rain' }],
          },
          b: {
            layers: [
              { kind: 'image', id: 'b-bg', assetId: 'plain' },
              { kind: 'video', id: 'b-clip', poster: 'poster.jpg' },
              { kind: 'audio', id: 'b-snd', assetId: 'missing' },
            ],
            accessibility: { audioAssetId: 'desc-b' },
          },
          c: { layers: [{ kind: 'image', id: 'c-bg', assetId: 'pic' }, { kind: 'image', id: 'c-direct', src: 'direct.png' }] },
        },
        sequenceAudioTracks: [{ id: 't', assetId: 'theme' }],
      },
      { id: 'c2', panels: { z: { layers: [] } }, sequenceAudioTracks: [{ id: 'u', assetId: 'other' }] },
    ],
  } as unknown as PanelWaveManifest;

  it('lists every file of the range once, in the order the reading needs it', () => {
    const plan = stagePreloadPlan(manifest, ['a', 'b', 'c'], 1900, sources);
    expect(plan.items.map((i) => [i.kind, i.url.replace('https://cdn/', ''), i.step])).toEqual([
      ['image', 'pic-1920.webp', 0],
      ['audio', 'audio/boom.mp3', 0],
      ['audio', 'audio/rain.mp3', 0],
      ['audio', 'audio/theme.mp3', 0], // the timeline music of the chapter it touches
      ['image', 'plain.png', 1],
      ['image', 'poster.jpg', 1],
      ['audio', 'audio/desc-b.mp3', 1],
      ['image', 'direct.png', 2],
    ]);
    expect(plan.videos).toBe(1);
  });

  it('the copy at the stage width also serves the first variant and the smaller ones', () => {
    const [pic] = stagePreloadPlan(manifest, ['a'], 1900, sources).items;
    expect(pic.aliases.map((u) => u.replace('https://cdn/', '')).sort()).toEqual(['pic-1280.webp', 'pic-640.webp', 'pic-orig.jpg']);
  });

  it('picks the largest variant (here the original) for a stage wider than all of them; nothing for an empty range', () => {
    expect(stagePreloadPlan(manifest, ['c'], 8000, sources).items[0].url).toBe('https://cdn/pic-orig.jpg');
    expect(stagePreloadPlan(manifest, [], 1920, sources)).toEqual({ items: [], videos: 0 });
  });
});
