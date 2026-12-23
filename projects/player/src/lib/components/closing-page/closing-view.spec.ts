import type { Closing } from '../../types';
import {
  closingFeedbackUrl,
  closingHttpsUrl,
  closingShareUrl,
  closingView,
  formatAmount,
  panelwaveSiteUrl,
  type ClosingViewContext,
} from './closing-view';

const en = (text: string) => ({ 'en-US': text });

describe('closing page view (format 1.24)', () => {
  const context = (extra: Partial<ClosingViewContext> = {}): ClosingViewContext => ({
    locale: 'en-US',
    defaultLocale: 'en-US',
    shareUrl: 'https://read.panelwave.org/team/work?lang=en-US',
    nativeShare: false,
    ...extra,
  });

  describe('address checks', () => {
    it('opens https addresses only', () => {
      expect(closingHttpsUrl('https://pay.example/x?a=1')).toBe('https://pay.example/x?a=1');
      expect(closingHttpsUrl(' HTTPS://Pay.Example/x ')).toBe('https://pay.example/x');
      for (const bad of ['http://pay.example', 'javascript:alert(1)', 'data:text/html,x', '/relative', 'https://', '', null, 42]) {
        expect(closingHttpsUrl(bad)).withContext(String(bad)).toBeNull();
      }
    });

    it('feedback also takes a mailto: with an address', () => {
      expect(closingFeedbackUrl('mailto:me@example.org?subject=Ferry')).toBe('mailto:me@example.org?subject=Ferry');
      expect(closingFeedbackUrl('https://forms.example/f')).toBe('https://forms.example/f');
      expect(closingFeedbackUrl('mailto:')).toBeNull();
      expect(closingFeedbackUrl('mailto:nobody')).toBeNull();
    });
  });

  describe('closingShareUrl', () => {
    const page = 'https://read.panelwave.org/team/work?panel=p4&view=panel&embed=1&origin=https%3A%2F%2Fx.test&bridge=n1&x=1#top';

    it('shares the host\'s or the canonical address with the reader\'s language', () => {
      expect(closingShareUrl('https://comics.example/ferry', page, 'de-DE')).toBe('https://comics.example/ferry?lang=de-DE');
      expect(closingShareUrl('https://comics.example/ferry?lang=en-US', page, 'fr-FR')).toBe('https://comics.example/ferry?lang=fr-FR');
    });

    it('else the page\'s own address without the reading position and the frame parameters', () => {
      expect(closingShareUrl(undefined, page, 'en-US')).toBe('https://read.panelwave.org/team/work?x=1&lang=en-US');
      expect(closingShareUrl('not a url', page, 'en-US')).toBe('https://read.panelwave.org/team/work?x=1&lang=en-US');
    });

    it('is empty without any http(s) address', () => {
      expect(closingShareUrl(undefined, 'file:///C:/work/index.html', 'en-US')).toBe('');
      expect(closingShareUrl(undefined, '', 'en-US')).toBe('');
    });
  });

  it('links the invitation to panelwave.org in the reader\'s language, with the source marker', () => {
    expect(panelwaveSiteUrl('de-DE')).toBe('https://panelwave.org/de?utm_source=reader&utm_medium=closing-page');
    expect(panelwaveSiteUrl('en-US')).toBe('https://panelwave.org/?utm_source=reader&utm_medium=closing-page');
    expect(panelwaveSiteUrl('pl-PL')).toBe('https://panelwave.org/?utm_source=reader&utm_medium=closing-page');
  });

  it('resolves every text in the reader\'s language with the default language as fallback', () => {
    const view = closingView(
      { headline: { 'en-US': 'Thank you', 'de-DE': 'Danke' }, body: { 'en-US': 'Read on.' } },
      context({ locale: 'de-DE', defaultLocale: 'en-US' })
    );
    expect(view.headline).toBe('Danke');
    expect(view.body).toBe('Read on.');
    expect(view.support).toBeNull();
    expect(view.newsletter).toBeNull();
    expect(view.feedback).toBeNull();
    expect(view.links).toEqual([]);
  });

  describe('support', () => {
    it('link mode: steps ascending, one per amount, at most four, perks up to six, own payment pages', () => {
      const closing: Closing = {
        support: {
          url: 'https://pay.example/any',
          currency: 'EUR',
          suggested: 6,
          tiers: [
            { from: 6, title: en('Supporter'), url: 'https://pay.example/6', perks: [{ text: en('Sound edition'), state: 'in_production', expected: en('Spring') }] },
            { from: 0, perks: [{ text: en('Lasting access') }, { text: en('') }] },
            { from: 6, title: en('Duplicate') },
            { from: 20, url: 'http://insecure.example' },
            { from: 50 },
            { from: 100 },
            { from: -1 },
          ],
        },
      };
      const support = closingView(closing, context()).support!;
      expect(support.url).toBe('https://pay.example/any');
      expect(support.currency).toBe('EUR');
      expect(support.suggested).toBe(6);
      expect(support.tiers.map((t) => t.from)).toEqual([0, 6, 20, 50]);
      expect(support.tiers[0].perks).toEqual([{ text: 'Lasting access', inProduction: false, expected: '' }]);
      expect(support.tiers[1]).toEqual({
        from: 6,
        title: 'Supporter',
        url: 'https://pay.example/6',
        perks: [{ text: 'Sound edition', inProduction: true, expected: 'Spring' }],
      });
      expect(support.tiers[2].url).toBeNull();
    });

    it('checkout mode: the work\'s checkout page, else the section\'s own page; no step pages', () => {
      const closing: Closing = {
        support: { mode: 'checkout', url: 'https://pay.example/own', tiers: [{ from: 5, url: 'https://pay.example/5' }] },
      };
      const withCheckout = closingView(closing, context({ checkoutUrl: 'https://read.panelwave.org/checkout/w1' })).support!;
      expect(withCheckout.url).toBe('https://read.panelwave.org/checkout/w1');
      expect(withCheckout.tiers[0].url).toBeNull();
      expect(closingView(closing, context({ checkoutUrl: null })).support!.url).toBe('https://pay.example/own');
    });

    it('is left out with nothing to show; a bad currency or suggestion is dropped', () => {
      expect(closingView({ support: { url: 'javascript:alert(1)' } }, context()).support).toBeNull();
      const support = closingView({ support: { headline: en('Help'), currency: 'eur', suggested: 0 } }, context()).support!;
      expect(support.currency).toBe('');
      expect(support.suggested).toBeNull();
    });
  });

  describe('share', () => {
    it('needs an address to share; shows the chosen targets in the players\' order', () => {
      expect(closingView({ share: {} }, context({ shareUrl: '' })).share).toBeNull();
      expect(closingView({ share: { targets: ['qr', 'twitter'] } }, context()).share!.targets).toEqual(['twitter', 'qr']);
      expect(closingView({ share: {} }, context()).share!.targets).toEqual(['twitter', 'facebook', 'reddit', 'email', 'copy', 'qr']);
    });

    it('offers the device\'s share sheet only where there is one', () => {
      expect(closingView({ share: { targets: ['native', 'copy'] } }, context({ nativeShare: true })).share!.targets).toEqual(['native', 'copy']);
      expect(closingView({ share: { targets: ['native'] } }, context({ nativeShare: false })).share).toBeNull();
    });
  });

  it('newsletter and feedback show in link mode with a usable address only', () => {
    const view = closingView(
      {
        newsletter: { headline: en('Stay in touch'), url: 'https://news.example/signup', button: en('Sign up') },
        feedback: { url: 'mailto:creator@example.org' },
      },
      context()
    );
    expect(view.newsletter).toEqual({ headline: 'Stay in touch', body: '', button: 'Sign up', url: 'https://news.example/signup' });
    expect(view.feedback?.url).toBe('mailto:creator@example.org');
    const none = closingView({ newsletter: { url: 'mailto:x@example.org' }, feedback: { url: 'http://x.example' } }, context());
    expect(none.newsletter).toBeNull();
    expect(none.feedback).toBeNull();
  });

  describe('forms (stage 1b)', () => {
    const forms: Closing = {
      newsletter: {
        mode: 'form',
        url: 'https://news.example/signup',
        headline: en('Stay in touch'),
        consent: { 'en-US': 'Yes, send me news.', 'de-DE': 'Ja, schickt mir Neuigkeiten.' },
        privacyUrl: 'https://panelwave.org/privacy',
      },
      feedback: { mode: 'form', url: 'mailto:creator@example.org', rating: 'stars', button: en('Send it') },
    };

    it('shows the forms where the host takes them, instead of the links', () => {
      const view = closingView(forms, context({ locale: 'de-DE', host: { newsletter: true, feedback: true } }));
      expect(view.newsletterForm).toEqual({
        headline: 'Stay in touch',
        body: '',
        button: '',
        consent: 'Ja, schickt mir Neuigkeiten.',
        privacyUrl: 'https://panelwave.org/privacy',
      });
      expect(view.newsletter).toBeNull();
      expect(view.feedbackForm).toEqual({ headline: '', body: '', button: 'Send it', stars: true });
      expect(view.feedback).toBeNull();
    });

    it('falls back to the links without a host that takes the form', () => {
      const view = closingView(forms, context({ host: { support: true } }));
      expect(view.newsletterForm).toBeNull();
      expect(view.newsletter?.url).toBe('https://news.example/signup');
      expect(view.feedbackForm).toBeNull();
      expect(view.feedback?.url).toBe('mailto:creator@example.org');
    });

    it('needs a consent text and an https privacy address for the newsletter form', () => {
      const host = { newsletter: true, feedback: true };
      const noConsent = closingView({ newsletter: { ...forms.newsletter, consent: en('  ') } }, context({ host }));
      expect(noConsent.newsletterForm).toBeNull();
      expect(noConsent.newsletter?.url).toBe('https://news.example/signup');
      const insecure = closingView({ newsletter: { ...forms.newsletter, url: undefined, privacyUrl: 'http://x.example/p' } }, context({ host }));
      expect(insecure.newsletterForm).toBeNull();
      expect(insecure.newsletter).toBeNull();
    });

    it('link mode stays a link even where the host takes forms; no stars without rating', () => {
      const host = { newsletter: true, feedback: true };
      const view = closingView({ newsletter: { ...forms.newsletter, mode: 'link' }, feedback: { mode: 'form' } }, context({ host }));
      expect(view.newsletterForm).toBeNull();
      expect(view.newsletter).not.toBeNull();
      expect(view.feedbackForm?.stars).toBeFalse();
    });
  });

  it('keeps up to four links with a label and an https address', () => {
    const links = closingView(
      {
        links: [
          { label: en('Shop'), url: 'https://shop.example' },
          { label: en(''), url: 'https://empty.example' },
          { label: en('Bad'), url: 'ftp://x.example' },
          { label: en('B'), url: 'https://b.example' },
          { label: en('C'), url: 'https://c.example' },
          { label: en('D'), url: 'https://d.example' },
          { label: en('E'), url: 'https://e.example' },
        ],
      },
      context()
    ).links;
    expect(links.map((l) => l.label)).toEqual(['Shop', 'B', 'C', 'D']);
  });

  it('shows the invitation to build a work unless it is switched off; the creator\'s sentence replaces the player\'s', () => {
    expect(closingView({ headline: en('Hi') }, context()).madeWith).toEqual({ text: '', url: panelwaveSiteUrl('en-US') });
    expect(closingView({ madeWith: { text: en('Built with PanelWave.') } }, context()).madeWith?.text).toBe('Built with PanelWave.');
    expect(closingView({ madeWith: { show: false } }, context()).madeWith).toBeNull();
  });

  it('formats amounts in the reader\'s language', () => {
    expect(formatAmount(6, 'EUR', 'en-US')).toBe('€6');
    expect(formatAmount(6.5, 'EUR', 'de-DE')).toBe('6,50\u00a0€');
    expect(formatAmount(6, '', 'en-US')).toBe('6');
    expect(formatAmount(6, 'XX', 'en-US')).toBe('6 XX');
  });
});
