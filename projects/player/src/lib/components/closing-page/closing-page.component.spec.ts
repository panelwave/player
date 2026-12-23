import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { ClosingPageComponent } from './closing-page.component';
import { TrackingService } from '../../services/tracking.service';
import type { ClosingActionEvent } from '../../utils/closing-page';
import type { Closing, PanelWaveManifest } from '../../types';

const en = (text: string) => ({ 'en-US': text });

/** A work with a closing page: support in link mode with two steps, share, newsletter, feedback, a link. */
function manifest(closing: Closing, extra: Partial<PanelWaveManifest> = {}): PanelWaveManifest {
  return {
    panelwave: { version: '1.24.0' },
    meta: { id: 'w1', title: { 'en-US': 'The Last Ferry', 'de-DE': 'Die letzte Fähre' }, locales: ['en-US', 'de-DE'], default_locale: 'en-US' },
    chapters: [],
    closing,
    ...extra,
  } as unknown as PanelWaveManifest;
}

const FULL: Closing = {
  headline: { 'en-US': 'Did you enjoy it?', 'de-DE': 'Hat es euch gefallen?' },
  body: en('The story is free.'),
  support: {
    url: 'https://pay.example/any',
    currency: 'EUR',
    suggested: 6,
    note: en('Payment through Stripe.'),
    tiers: [
      { from: 0, perks: [{ text: en('Lasting access') }] },
      { from: 6, url: 'https://pay.example/6', perks: [{ text: en('Sound edition'), state: 'in_production', expected: en('Spring') }] },
    ],
  },
  share: { headline: en('Pass it on'), text: en('Read it free:'), targets: ['twitter', 'copy', 'qr'] },
  newsletter: { url: 'https://news.example/signup' },
  feedback: { url: 'mailto:creator@example.org' },
  links: [{ label: en('Shop'), url: 'https://shop.example' }],
};

describe('ClosingPageComponent', () => {
  let fixture: ComponentFixture<ClosingPageComponent>;
  let page: ClosingPageComponent;
  let root: HTMLElement;
  let track: jasmine.Spy;
  let actions: ClosingActionEvent[];

  const text = (sel: string, el: ParentNode = root): string | undefined => el.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
  const all = (sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
  /** Lets the share handlers' promises settle (not `whenStable`: it would wait out the 2 s "copied" timer). */
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  function create(inputs: Partial<Record<keyof ClosingPageComponent, unknown>>): void {
    fixture = TestBed.createComponent(ClosingPageComponent);
    page = fixture.componentInstance;
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    actions = [];
    page.action.subscribe((a) => actions.push(a));
    fixture.detectChanges();
    root = fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    track = jasmine.createSpy('track');
    TestBed.configureTestingModule({ providers: [{ provide: TrackingService, useValue: { track } }] });
  });

  it('a layer over the last panel: Back, the cover, the headline in the reader\'s language, focus on it', () => {
    let shown = 0;
    let back = 0;
    fixture = TestBed.createComponent(ClosingPageComponent);
    fixture.componentInstance.shown.subscribe(() => shown++);
    fixture.componentInstance.back.subscribe(() => back++);
    fixture.componentRef.setInput('manifest', manifest(FULL));
    fixture.componentRef.setInput('locale', 'de-DE');
    fixture.componentRef.setInput('coverUrl', 'https://cdn.example/cover.jpg');
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    root = fixture.nativeElement as HTMLElement;

    expect(root.classList).toContain('pw-closing-layer');
    expect(text('h2')).toBe('Hat es euch gefallen?');
    expect(text('.body')).toBe('The story is free.');
    expect(root.querySelector<HTMLImageElement>('img.cover')?.getAttribute('src')).toBe('https://cdn.example/cover.jpg');
    expect(shown).toBe(1);
    expect(document.activeElement).toBe(root.querySelector('h2'));
    root.querySelector<HTMLButtonElement>('button.back')!.click();
    expect(back).toBe(1);
    fixture.nativeElement.remove();
  });

  it('inline in the scroll view: no Back, no cover; "Thank you for reading" without a headline', () => {
    create({ manifest: manifest({ body: en('Bye.') }), inline: true, coverUrl: 'https://cdn.example/cover.jpg' });
    expect(root.classList).toContain('pw-closing-inline');
    expect(root.querySelector('button.back')).toBeNull();
    expect(root.querySelector('img.cover')).toBeNull();
    expect(text('h2')).toBe('Thank you for reading');
    expect(root.querySelector('.grid')?.classList).toContain('one');
  });

  it('shows the sections in the format\'s order, links in a new tab', () => {
    create({ manifest: manifest(FULL), shareUrl: 'https://comics.example/ferry' });
    expect(all('[data-section]').map((el) => el.dataset['section'])).toEqual(['support', 'share', 'newsletter', 'feedback', 'links', 'made-with']);
    for (const a of all('a')) {
      expect(a.getAttribute('target')).withContext(a.outerHTML).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(text('.sr', a)).toBe('(opens in a new tab)');
    }
    expect(all('.tier .tier-title').map((el) => el.textContent?.trim())).toEqual(['Any amount', 'From €6']);
    expect(text('.tier[data-from="6"] .chip')).toBe('In production · Spring');
    expect(text('.support .hint')).toBe('Suggested: €6');
    expect(text('.support .note')).toBe('Payment through Stripe.');
    expect(text('[data-section="newsletter"] a')).toContain('Subscribe');
    expect(text('[data-section="feedback"] a')).toContain('Write feedback');
    expect(root.querySelector('[data-section="feedback"] a')?.getAttribute('href')).toBe('mailto:creator@example.org');
    expect(text('.made-with p')).toBe('Want to build a work like this? See panelwave.org.');
    expect(root.querySelector('.made-with a')?.getAttribute('href')).toBe('https://panelwave.org/?utm_source=reader&utm_medium=closing-page');
  });

  it('tracks every action without an address or text and hands it on', () => {
    create({ manifest: manifest(FULL), shareUrl: 'https://comics.example/ferry' });
    const stop = (e: Event) => e.preventDefault();
    root.addEventListener('click', stop);
    root.querySelector<HTMLAnchorElement>('.tier[data-from="6"] a')!.click();
    root.querySelector<HTMLAnchorElement>('.support > a.primary')!.click();
    root.querySelector<HTMLAnchorElement>('[data-section="newsletter"] a')!.click();
    root.querySelector<HTMLAnchorElement>('[data-section="links"] a')!.click();
    root.querySelector<HTMLAnchorElement>('.made-with a')!.click();
    root.removeEventListener('click', stop);

    expect(actions).toEqual([
      { action: 'support', url: 'https://pay.example/6', tierFrom: 6 },
      { action: 'support', url: 'https://pay.example/any' },
      { action: 'newsletter', url: 'https://news.example/signup' },
      { action: 'link', url: 'https://shop.example/' },
      { action: 'made_with', url: 'https://panelwave.org/?utm_source=reader&utm_medium=closing-page' },
    ]);
    expect(track.calls.allArgs()).toEqual([
      ['closing_action', { action: 'support', tierFrom: 6 }],
      ['closing_action', { action: 'support' }],
      ['closing_action', { action: 'newsletter' }],
      ['closing_action', { action: 'link' }],
      ['closing_action', { action: 'made_with' }],
    ]);
  });

  it('shares the host\'s address with the reader\'s language: a service, the copy button, the QR code', async () => {
    create({ manifest: manifest(FULL), shareUrl: 'https://comics.example/ferry', locale: 'en-US' });
    const open = spyOn(window, 'open');
    const writeText = spyOn(navigator.clipboard, 'writeText').and.returnValue(Promise.resolve());
    const button = (target: string) => root.querySelector<HTMLButtonElement>(`[data-target="${target}"]`)!;
    expect(all('.targets button').map((b) => b.dataset['target'])).toEqual(['twitter', 'copy', 'qr']);
    expect(text('.share h3')).toBe('Pass it on');

    button('twitter').click();
    await settle();
    expect(open.calls.mostRecent().args[0]).toContain(encodeURIComponent('https://comics.example/ferry?lang=en-US'));

    button('copy').click();
    await settle();
    fixture.detectChanges();
    expect(writeText).toHaveBeenCalledWith('https://comics.example/ferry?lang=en-US');
    expect(text('[data-target="copy"]')).toBe('Link copied');

    button('qr').click();
    await settle();
    fixture.detectChanges();
    expect(root.querySelector('svg.qr')?.getAttribute('aria-label')).toBe('QR code of the link to this work');
    expect(button('qr').getAttribute('aria-pressed')).toBe('true');
    button('qr').click(); // hiding it again is no share
    await settle();
    fixture.detectChanges();
    expect(root.querySelector('svg.qr')).toBeNull();

    expect(actions).toEqual([
      { action: 'share', target: 'twitter' },
      { action: 'share', target: 'copy' },
      { action: 'share', target: 'qr' },
    ]);
  });

  it('falls back to distribution.canonical, and checkout mode to the work\'s checkout page', () => {
    create({
      manifest: manifest(
        { support: { mode: 'checkout', url: 'https://pay.example/own' }, share: { targets: ['copy'] } },
        { distribution: { canonical: 'https://read.panelwave.org/team/ferry', checkout: { url: 'https://read.panelwave.org/checkout/w1' } } } as Partial<PanelWaveManifest>
      ),
    });
    expect(page.shareLink).toBe('https://read.panelwave.org/team/ferry?lang=en-US');
    expect(root.querySelector('.support a.primary')?.getAttribute('href')).toBe('https://read.panelwave.org/checkout/w1');
  });

  it('shows the host\'s answer for its section: its message, else the player\'s thanks or error', () => {
    create({ manifest: manifest(FULL), result: { action: 'newsletter', ok: true } });
    expect(text('[data-section="newsletter"] .result')).toBe('Thank you!');
    expect(text('[data-section="support"] .result')).toBe('');
    fixture.componentRef.setInput('result', { action: 'support', ok: false });
    fixture.detectChanges();
    expect(text('[data-section="support"] .result')).toBe('That did not work. Please try again.');
    fixture.componentRef.setInput('result', { action: 'support', ok: true, message: 'See you soon' });
    fixture.detectChanges();
    expect(text('[data-section="support"] .result')).toBe('See you soon');
  });

  describe('forms (stage 1b)', () => {
    const FORMS: Closing = {
      newsletter: { mode: 'form', consent: en('Yes, send me news.'), privacyUrl: 'https://panelwave.org/privacy' },
      feedback: { mode: 'form', rating: 'stars' },
    };
    const host = { newsletter: true, feedback: true };
    const input = (sel: string) => root.querySelector<HTMLInputElement>(sel)!;
    const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      el.value = value;
      el.dispatchEvent(new Event('input'));
    };
    const submit = (form: string) => {
      root.querySelector<HTMLFormElement>(`[data-form="${form}"] form`)!.dispatchEvent(new Event('submit', { cancelable: true }));
      fixture.detectChanges();
    };

    it('newsletter: needs an address and the (unticked) consent box, then hands the address to the host', () => {
      create({ manifest: manifest(FORMS), host });
      const box = input('[data-form="newsletter"] input[type="checkbox"]');
      expect(box.checked).toBeFalse();
      expect(root.querySelector('[data-form="newsletter"] .privacy')?.getAttribute('href')).toBe('https://panelwave.org/privacy');
      expect(text('[data-form="newsletter"] .consent')).toBe('Yes, send me news.');

      submit('newsletter');
      expect(text('[data-form="newsletter"] .problem')).toBe('Please enter a valid e-mail address.');
      type(input('[data-form="newsletter"] input[type="email"]'), ' reader@example.org ');
      submit('newsletter');
      expect(text('[data-form="newsletter"] .problem')).toBe('Please tick the box to agree.');
      expect(actions).toEqual([]);

      box.checked = true;
      box.dispatchEvent(new Event('change'));
      submit('newsletter');
      expect(actions).toEqual([{ action: 'newsletter', email: 'reader@example.org' }]);
      expect(track).toHaveBeenCalledWith('closing_action', { action: 'newsletter' });
      expect(text('[data-form="newsletter"] .result')).toBe('Sending…');
      expect(input('[data-form="newsletter"] button[type="submit"]').disabled).toBeTrue();

      fixture.componentRef.setInput('result', { action: 'newsletter', ok: true, confirm: true });
      fixture.detectChanges();
      expect(root.querySelector('[data-form="newsletter"] form')).toBeNull();
      expect(text('[data-form="newsletter"] .result')).toBe('Almost done: please confirm the link in the e-mail we have just sent you.');
    });

    it('feedback: stars and a text, an optional address; an error keeps the entry for another try', () => {
      create({ manifest: manifest(FORMS), host });
      submit('feedback');
      expect(text('[data-form="feedback"] .problem')).toBe('Give a rating or write a few words.');

      const stars = Array.from(root.querySelectorAll<HTMLInputElement>('[data-form="feedback"] .star input'));
      expect(stars.length).toBe(5);
      stars[3].checked = true;
      stars[3].dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(all('[data-form="feedback"] .star.on').length).toBe(4);
      type(root.querySelector<HTMLTextAreaElement>('[data-form="feedback"] textarea')!, '  Loved the ferry.  ');
      type(input('[data-form="feedback"] input[type="email"]'), 'nope');
      submit('feedback');
      expect(text('[data-form="feedback"] .problem')).toBe('Please enter a valid e-mail address.');
      type(input('[data-form="feedback"] input[type="email"]'), '');
      submit('feedback');
      expect(actions).toEqual([{ action: 'feedback', rating: 4, text: 'Loved the ferry.' }]);
      expect(track).toHaveBeenCalledWith('closing_action', { action: 'feedback' });

      fixture.componentRef.setInput('result', { action: 'feedback', ok: false });
      fixture.detectChanges();
      expect(text('[data-form="feedback"] .result')).toBe('That did not work. Please try again.');
      expect(root.querySelector<HTMLTextAreaElement>('[data-form="feedback"] textarea')!.value).toBe('  Loved the ferry.  ');
      submit('feedback');
      expect(actions.length).toBe(2);
      fixture.componentRef.setInput('result', { action: 'feedback', ok: true });
      fixture.detectChanges();
      expect(text('[data-form="feedback"] .result')).toBe('Thank you! Your message goes straight to the creator.');
    });

    it('a filled honeypot looks sent and goes nowhere', () => {
      create({ manifest: manifest(FORMS), host });
      type(root.querySelector<HTMLTextAreaElement>('[data-form="feedback"] textarea')!, 'Buy pills');
      type(input('[data-form="feedback"] .trap input'), 'https://spam.example');
      submit('feedback');
      expect(actions).toEqual([]);
      expect(track).not.toHaveBeenCalled();
      expect(text('[data-form="feedback"] .result')).toBe('Thank you! Your message goes straight to the creator.');
    });

    it('without a host that takes them there are no forms', () => {
      create({ manifest: manifest(FORMS) });
      expect(root.querySelector('[data-form]')).toBeNull();
      expect(root.querySelector('[data-section="feedback"]')).toBeNull();
    });
  });

  it('leaves out the invitation when the creator switched it off, and renders nothing without a closing page', () => {
    create({ manifest: manifest({ headline: en('Bye'), madeWith: { show: false } }) });
    expect(root.querySelector('.made-with')).toBeNull();
    create({ manifest: manifest({ madeWith: { show: true } }) });
    expect(root.querySelector('section')).toBeNull();
  });
});
