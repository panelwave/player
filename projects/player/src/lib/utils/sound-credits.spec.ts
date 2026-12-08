/**
 * Sound credits (format 1.18 `attribution`): which catalog items are sounds
 * with something to credit, whether a manifest has any, and the loader of
 * the chunk that holds the sheet and its list.
 */
import { isCreditedSound, loadSoundCredits, manifestHasSoundCredits } from './sound-credits';
import type { PanelWaveManifest } from '../types';

const manifestWith = (catalog: unknown): PanelWaveManifest => ({ assets: { catalog } }) as unknown as PanelWaveManifest;

describe('sound credits', () => {
  describe('isCreditedSound', () => {
    it('is an audio catalog item whose attribution names a title, an author, a source or a licence', () => {
      for (const field of ['title', 'author', 'source', 'license']) {
        expect(isCreditedSound({ id: 'a', category: 'audio', attribution: { [field]: 'x' } })).withContext(field).toBeTrue();
      }
    });

    it('is not a sound whose attribution says nothing to show', () => {
      const silent: unknown[] = [
        { id: 'a', category: 'audio' },
        { id: 'a', category: 'audio', attribution: null },
        { id: 'a', category: 'audio', attribution: {} },
        { id: 'a', category: 'audio', attribution: { required: true } },
        { id: 'a', category: 'audio', attribution: { title: '   ', author: '' } },
        { id: 'a', category: 'audio', attribution: { licenseUrl: 'https://example.org/licence', changes: 'louder' } },
        { id: 'a', category: 'audio', attribution: { title: 7 } },
        { id: 'a', category: 'audio', attribution: 'by someone' },
      ];
      for (const item of silent) {
        expect(isCreditedSound(item)).withContext(JSON.stringify(item)).toBeFalse();
      }
    });

    it('is no other kind of asset, and nothing that is not a catalog item', () => {
      expect(isCreditedSound({ id: 'i', category: 'image', attribution: { title: 'A picture' } })).toBeFalse();
      expect(isCreditedSound({ id: 'v', category: 'video', attribution: { author: 'Someone' } })).toBeFalse();
      for (const junk of [null, undefined, 'audio', 3, []]) {
        expect(isCreditedSound(junk)).toBeFalse();
      }
    });
  });

  describe('manifestHasSoundCredits', () => {
    it('is true as soon as one sound has something to credit', () => {
      expect(
        manifestHasSoundCredits(
          manifestWith([
            { id: 'img', category: 'image', attribution: { title: 'A picture' } },
            { id: 'quiet', category: 'audio' },
            { id: 'boom', category: 'audio', attribution: { title: 'Boom', license: 'CC0-1.0' } },
          ])
        )
      ).toBeTrue();
    });

    it('is false for a work without such a sound, and for a manifest without a catalog', () => {
      expect(manifestHasSoundCredits(manifestWith([{ id: 'quiet', category: 'audio' }, { id: 'img', category: 'image', attribution: { title: 'A picture' } }]))).toBeFalse();
      expect(manifestHasSoundCredits(manifestWith([]))).toBeFalse();
      expect(manifestHasSoundCredits(manifestWith('not a list'))).toBeFalse();
      expect(manifestHasSoundCredits({} as PanelWaveManifest)).toBeFalse();
      expect(manifestHasSoundCredits(null)).toBeFalse();
      expect(manifestHasSoundCredits(undefined)).toBeFalse();
    });

    it('is true for a work that credits a library voice (format 1.19 meta.voice_credits), and not for an empty list', () => {
      const withVoices = (voice_credits: unknown): PanelWaveManifest => ({ meta: { voice_credits } }) as unknown as PanelWaveManifest;
      expect(manifestHasSoundCredits(withVoices([{ name: 'Hamburg Harbour' }]))).toBeTrue();
      expect(manifestHasSoundCredits(withVoices([]))).toBeFalse();
    });
  });

  describe('loadSoundCredits', () => {
    it('gives the list builder, the licence label and the sheet', async () => {
      const kit = await loadSoundCredits();
      expect(kit.soundCredits(manifestWith([{ id: 'boom', category: 'audio', attribution: { title: 'Boom' } }])).map((c) => c.title)).toEqual(['Boom']);
      expect(kit.licenseLabel('CC-BY-4.0')).toBe('CC BY 4.0');
      expect(typeof kit.SoundCreditsComponent).toBe('function');
    });

    it('is one request for every caller', () => {
      expect(loadSoundCredits()).toBe(loadSoundCredits());
    });

    it('lists exactly the sounds isCreditedSound accepts: the entry is offered when, and only when, the sheet has a row', async () => {
      const { soundCredits } = await loadSoundCredits();
      const items: unknown[] = [
        { id: 'a', category: 'audio', attribution: { title: 'A' } },
        { id: 'b', category: 'audio', attribution: { source: 'somewhere' } },
        { id: 'c', category: 'audio', attribution: { title: '  ' } },
        { id: 'd', category: 'audio', attribution: { required: true } },
        { id: 'e', category: 'audio', attribution: { licenseUrl: 'https://example.org/l' } },
        { id: 'f', category: 'image', attribution: { title: 'F' } },
        { id: 'g', category: 'audio' },
        null,
      ];
      for (const item of items) {
        const manifest = manifestWith([item]);
        expect(soundCredits(manifest).length > 0).withContext(JSON.stringify(item)).toBe(manifestHasSoundCredits(manifest));
      }
    });
  });
});
