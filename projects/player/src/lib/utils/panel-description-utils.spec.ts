import type { Layer, Panel } from '../types';
import { layerAltText, localizedText, mainImageLayerId, panelDescriptionAssetId, panelDescriptionText } from './panel-description-utils';

describe('panel-description-utils (schema 1.19 Panel.accessibility)', () => {
  const panel = {
    layers: [
      { id: 'bg', kind: 'color' },
      { id: 'art', kind: 'image', assetId: 'img-1' },
      { id: 'inset', kind: 'image', assetId: 'img-2' },
    ],
    accessibility: {
      alt: { 'en-US': 'Mo looks up at the rain.', 'de-DE': 'Mo schaut in den Regen.' },
      audioAssetId: ' voice-panel:ch1-p001 ',
    },
  } as unknown as Pick<Panel, 'layers' | 'accessibility'>;

  it('reads the spoken description id (trimmed; empty when there is none)', () => {
    expect(panelDescriptionAssetId(panel)).toBe('voice-panel:ch1-p001');
    expect(panelDescriptionAssetId({})).toBe('');
    expect(panelDescriptionAssetId(null)).toBe('');
  });

  it('a text panel without a description of its own is described by its text block\'s take (format 1.22)', () => {
    const block = { id: 'title', kind: 'displayText', texts: {}, audioAssetId: 'voice-layer:ch1-p001:title' };
    expect(panelDescriptionAssetId({ layers: [block] } as never)).toBe('voice-layer:ch1-p001:title');
    expect(panelDescriptionAssetId({ layers: [block], accessibility: { audioAssetId: 'own' } } as never)).toBe('own');
    // A block on artwork, and one with a box, describe nothing.
    expect(panelDescriptionAssetId({ layers: [{ id: 'art', kind: 'image' }, block] } as never)).toBe('');
    expect(panelDescriptionAssetId({ layers: [{ ...block, x: 0, y: 0, width: 100, height: 50 }] } as never)).toBe('');
  });

  it('picks the text of the locale, then the same language, then the first one', () => {
    const text = { 'en-US': 'Hello', 'de-DE': 'Hallo' };
    expect(localizedText(text, 'de-DE')).toBe('Hallo');
    expect(localizedText(text, 'de-AT')).toBe('Hallo');
    expect(localizedText(text, 'fr-FR')).toBe('Hello');
    expect(localizedText({ 'en-US': '  ' }, 'en-US')).toBe('');
    expect(localizedText(undefined, 'en-US')).toBe('');
  });

  it('the description is the alt of the main image (the first image layer) only', () => {
    expect(mainImageLayerId(panel)).toBe('art');
    expect(panelDescriptionText(panel, 'de-DE')).toBe('Mo schaut in den Regen.');
    expect(layerAltText(panel, { id: 'art' } as Layer, 'en-US', 'asset alt')).toBe('Mo looks up at the rain.');
    expect(layerAltText(panel, { id: 'inset' } as Layer, 'en-US', 'inset alt')).toBe('inset alt');
  });

  it('falls back to the asset alt when the panel has no description', () => {
    const plain = { layers: panel.layers } as Pick<Panel, 'layers' | 'accessibility'>;
    expect(layerAltText(plain, { id: 'art' } as Layer, 'en-US', 'asset alt')).toBe('asset alt');
  });
});
