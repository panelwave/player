import { closingHasContent, manifestClosing } from './closing-page';
import type { Closing, PanelWaveManifest } from '../types';

describe('closing page (format 1.24) — main bundle helpers', () => {
  describe('closingHasContent', () => {
    it('is false without a block, for an empty block and for the invitation alone', () => {
      expect(closingHasContent(undefined)).toBeFalse();
      expect(closingHasContent(null)).toBeFalse();
      expect(closingHasContent({})).toBeFalse();
      expect(closingHasContent({ madeWith: { show: true, text: { 'en-US': 'Made with PanelWave' } } })).toBeFalse();
      expect(closingHasContent({ links: [] })).toBeFalse();
    });

    it('counts a headline or body only when a language has text', () => {
      expect(closingHasContent({ headline: { 'en-US': '  ' } })).toBeFalse();
      expect(closingHasContent({ headline: { 'en-US': '', 'de-DE': 'Danke' } })).toBeTrue();
      expect(closingHasContent({ body: { 'en-US': 'Thanks for reading.' } })).toBeTrue();
    });

    it('counts every section', () => {
      const sections: Closing[] = [
        { support: { url: 'https://pay.example/x' } },
        { share: {} },
        { newsletter: { url: 'https://news.example' } },
        { feedback: { url: 'mailto:me@example.org' } },
        { links: [{ label: { 'en-US': 'Shop' }, url: 'https://shop.example' }] },
      ];
      for (const closing of sections) expect(closingHasContent(closing)).withContext(JSON.stringify(closing)).toBeTrue();
    });
  });

  it('manifestClosing returns the block only when the work ends with a closing page', () => {
    const closing: Closing = { headline: { 'en-US': 'Thank you' } };
    expect(manifestClosing({ closing } as PanelWaveManifest)).toBe(closing);
    expect(manifestClosing({ closing: { madeWith: { show: true } } } as PanelWaveManifest)).toBeNull();
    expect(manifestClosing({} as PanelWaveManifest)).toBeNull();
    expect(manifestClosing(null)).toBeNull();
  });
});
