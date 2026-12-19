import { backgroundLayerOf, knownArtworkAspect, layerBoxPercent, layerReferenceOf, panelArtworkAspect, textBlockBox } from './layer-reference';
import type { Layer } from '../types';

describe('layer-reference', () => {
  const assets: Record<string, unknown> = {
    wide: { variants: [{ w: 640, h: 360 }, { w: 2752, h: 1536 }] },
    square: { width: 1536, height: 1536 },
  };
  const getAsset = (id: string) => assets[id] ?? null;

  it('picks the first z-0 image as the background', () => {
    const layers = [
      { kind: 'text', id: 't', z: 0 },
      { kind: 'image', id: 'a', assetId: 'wide' },
      { kind: 'image', id: 'b', assetId: 'square', z: 0 },
    ] as unknown as Layer[];
    expect(backgroundLayerOf(layers)?.id).toBe('a');
  });

  it('derives the aspect from the largest variant, else the asset size, else 16:9', () => {
    expect(panelArtworkAspect([{ kind: 'image', id: 'a', assetId: 'wide', z: 0 }] as Layer[], getAsset)).toBeCloseTo(2752 / 1536, 6);
    expect(panelArtworkAspect([{ kind: 'image', id: 'a', assetId: 'square', z: 0 }] as Layer[], getAsset)).toBe(1);
    expect(panelArtworkAspect([], getAsset)).toBeCloseTo(16 / 9, 6);
  });

  it('reports an unknown aspect as null (the scroll strip corrects it on load)', () => {
    expect(knownArtworkAspect([{ kind: 'image', id: 'a', assetId: 'square', z: 0 }] as Layer[], getAsset)).toBe(1);
    expect(knownArtworkAspect([], getAsset)).toBeNull();
    expect(knownArtworkAspect([{ kind: 'image', id: 'a', assetId: 'missing', z: 0 }] as Layer[], getAsset)).toBeNull();
  });

  it('maps a reference-space rect to percent of the panel (Moby Dick inset)', () => {
    const background = { kind: 'image', id: 'bg', assetId: 'wide', z: 0, x: 0, y: 0, width: 2752, height: 1536 } as unknown as Layer;
    const inset = { kind: 'image', id: 'in', assetId: 'square', z: 1, x: 406.9, y: 475.3, width: 459.8, height: 524 } as unknown as Layer;
    const reference = layerReferenceOf([background, inset], getAsset);
    expect(reference.height).toBe(1024);
    expect(reference.width).toBeCloseTo(1024 * (2752 / 1536), 6);

    expect(layerBoxPercent(background, reference)).toEqual({ left: 0, top: 0, width: 100, height: 100 });
    const box = layerBoxPercent(inset, reference);
    expect(box.left).toBeCloseTo((406.9 / reference.width) * 100, 6);
    expect(box.top).toBeCloseTo((475.3 / 1024) * 100, 6);
    expect(box.width).toBeCloseTo((459.8 / reference.width) * 100, 6);
    expect(box.height).toBeCloseTo((524 / 1024) * 100, 6);
  });

  it('a text panel takes the aspect of the box the view gives it (format 1.22)', () => {
    const text = { kind: 'displayText', id: 'tb', texts: { title: { en: 'Storm' } } } as unknown as Layer;
    const sfx = { kind: 'sfx', id: 's', x: 100, y: 512, width: 200, height: 100 } as unknown as Layer;
    // A phone-portrait viewport: the reference is 1024 tall and 1024 × 0.5 wide, nothing is stretched.
    const reference = layerReferenceOf([text, sfx], getAsset, 0.5);
    expect(reference.width).toBe(512);
    expect(layerBoxPercent(text, reference)).toEqual({ left: 0, top: 0, width: 100, height: 100 });
    expect(layerBoxPercent(sfx, reference).left).toBeCloseTo((100 / 512) * 100, 6);
    // Without a box from the view: 16:9, as before.
    expect(panelArtworkAspect([text, sfx], getAsset)).toBeCloseTo(16 / 9, 6);
    expect(panelArtworkAspect([text, sfx], getAsset, 0)).toBeCloseTo(16 / 9, 6);
    // A panel with artwork keeps its artwork's aspect whatever the box.
    const art = { kind: 'image', id: 'a', assetId: 'square', z: 0 } as unknown as Layer;
    expect(panelArtworkAspect([art, text], getAsset, 0.5)).toBe(1);
    // A text block with a box does not make a text panel.
    const boxed = { ...text, x: 0, y: 0, width: 900, height: 300 } as unknown as Layer;
    expect(panelArtworkAspect([boxed], getAsset, 0.5)).toBeCloseTo(16 / 9, 6);
  });

  it('a text block keeps its place on the artwork in a frame of another shape, its letters their proportions (format 1.22)', () => {
    const artwork = { kind: 'image', id: 'a', assetId: 'square', z: 0 } as unknown as Layer;
    const block = { kind: 'displayText', id: 't', z: 1, x: 256, y: 768, width: 512, height: 256, texts: {} } as unknown as Layer;
    const reference = layerReferenceOf([artwork, block], getAsset);
    const set = { setWidth: 512, setHeight: 256 };
    expect(textBlockBox(block, reference, null)).toEqual({ left: 25, top: 75, width: 50, height: 25, ...set });
    expect(textBlockBox(block, reference, 1.004)).toEqual({ left: 25, top: 75, width: 50, height: 25, ...set });
    // A frame twice as wide: the square artwork takes its middle half.
    expect(textBlockBox(block, reference, 2)).toEqual({ left: 37.5, top: 75, width: 25, height: 25, ...set });
    // A frame twice as tall: the artwork takes the middle half of its height.
    expect(textBlockBox(block, reference, 0.5)).toEqual({ left: 25, top: 62.5, width: 50, height: 12.5, ...set });
  });

  it('without artwork a text block takes its share of the frame and is set for that box (format 1.22)', () => {
    const video = { kind: 'video', id: 'v', assetId: 'square', z: 0 } as unknown as Layer;
    const block = { kind: 'displayText', id: 't', z: 1, x: 256, y: 768, width: 512, height: 256, texts: {} } as unknown as Layer;
    const reference = layerReferenceOf([video, block], getAsset);
    expect(textBlockBox(block, reference, 2)).toEqual({ left: 25, top: 75, width: 50, height: 25, setWidth: 1024, setHeight: 256 });
  });

  it('defaults a missing rect to the full reference extent and accepts legacy w/h', () => {
    const reference = { width: 2048, height: 1024, background: null };
    expect(layerBoxPercent({ kind: 'text', id: 't' } as unknown as Layer, reference)).toEqual({ left: 0, top: 0, width: 100, height: 100 });
    expect(layerBoxPercent({ kind: 'image', id: 'i', w: 1024, h: 512 } as unknown as Layer, reference)).toEqual({ left: 0, top: 0, width: 50, height: 50 });
  });
});
