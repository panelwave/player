/**
 * Unit tests for SoundCreditsComponent (format 1.18): the sheet that names a
 * work's sounds — what it shows per credit, which of it is a link and how a
 * link is made, its texts in the reader's language, and its behaviour as a
 * dialog that lies over another sheet.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { SoundCreditsComponent, SOUND_CREDITS_TEXT_EN } from './sound-credits.component';
import { soundCredits } from './sound-credits-list';
import type { PanelWaveManifest } from '../../../types';

const CREDITS = soundCredits({
  assets: {
    catalog: [
      { id: 'aud-whoosh', category: 'audio', attribution: { title: 'Whoosh', author: 'PanelWave', license: 'CC0-1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' } },
      { id: 'aud-zap', category: 'audio', attribution: { title: 'Zap', author: 'Jane Doe', source: 'https://sounds.example.org/jane/zap/', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', changes: 'converted and normalised', required: true } },
      { id: 'aud-risky', category: 'audio', attribution: { source: 'javascript:alert(1)', license: 'Custom', licenseUrl: 'javascript:alert(2)' } },
      { id: 'aud-bare', category: 'audio', attribution: { title: 'Bare', licenseUrl: 'https://example.org/terms/' } },
    ],
  },
} as unknown as PanelWaveManifest);

describe('SoundCreditsComponent', () => {
  let fixture: ComponentFixture<SoundCreditsComponent>;
  let component: SoundCreditsComponent;
  /** What was focused before the sheet opened: its entry in Settings or Contents. */
  let entry: HTMLButtonElement;

  const el = (): HTMLElement => fixture.nativeElement;
  const box = (): HTMLElement => el().querySelector('[role="dialog"]') as HTMLElement;
  const row = (id: string): HTMLElement => el().querySelector(`li[data-sound="${id}"]`) as HTMLElement;
  const key = (name: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };

  async function create(providers: unknown[] = []): Promise<void> {
    await TestBed.configureTestingModule({ imports: [SoundCreditsComponent], providers: providers as never[] }).compileComponents();
    entry = document.createElement('button');
    document.body.appendChild(entry);
    entry.focus();
    fixture = TestBed.createComponent(SoundCreditsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('credits', CREDITS);
    fixture.detectChanges();
  }

  afterEach(() => {
    fixture?.destroy();
    entry?.remove();
  });

  describe('what it lists', () => {
    beforeEach(() => create());

    it('names each sound in the order given: the required credit first', () => {
      expect(Array.from(el().querySelectorAll('li')).map((li) => li.getAttribute('data-sound'))).toEqual(['aud-zap', 'aud-risky', 'aud-bare', 'aud-whoosh']);
      expect(row('aud-zap').hasAttribute('data-required')).toBeTrue();
      expect(row('aud-whoosh').hasAttribute('data-required')).toBeFalse();
    });

    it('shows title and author, the licence and the source as links, and the note on changes', () => {
      const zap = row('aud-zap');
      expect(zap.querySelector('.n')?.textContent).toBe('Zap');
      expect(zap.querySelector('.a')?.textContent).toBe('by Jane Doe');
      // read out or copied, the line has a real space between the two
      expect(zap.querySelector('p')?.textContent).toBe('Zap by Jane Doe');
      const [licence, source] = Array.from(zap.querySelectorAll('a'));
      expect(licence.textContent?.trim()).toBe('CC BY 4.0');
      expect(licence.getAttribute('href')).toBe('https://creativecommons.org/licenses/by/4.0/');
      expect(source.textContent?.trim()).toBe('sounds.example.org/jane/zap');
      expect(source.getAttribute('href')).toBe('https://sounds.example.org/jane/zap/');
      expect(Array.from(zap.querySelectorAll('.k')).map((k) => k.textContent)).toEqual(['Licence', 'Source', 'Changes']);
      expect(zap.querySelector('.d:last-child')?.textContent).toContain('converted and normalised');
    });

    it('leaves out what an attribution does not say', () => {
      const whoosh = row('aud-whoosh');
      expect(Array.from(whoosh.querySelectorAll('.k')).map((k) => k.textContent)).toEqual(['Licence']);
      expect(row('aud-risky').querySelector('.a')).toBeNull();
    });

    it('calls a sound without a title "Untitled sound"', () => {
      expect(row('aud-risky').querySelector('.n')?.textContent).toBe('Untitled sound');
    });

    it('names a licence that is only an address by that address', () => {
      const link = row('aud-bare').querySelector('a') as HTMLAnchorElement;
      expect(link.textContent?.trim()).toBe('example.org/terms');
      expect(link.getAttribute('href')).toBe('https://example.org/terms/');
    });

    it('opens every link in a new tab, without opener or referrer', () => {
      const links = Array.from(el().querySelectorAll('a'));
      expect(links.length).toBe(4);
      for (const link of links) {
        expect(link.getAttribute('href')).toMatch(/^https?:\/\//);
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
    });

    it('shows an address that is no web address as text, never as a link', () => {
      const risky = row('aud-risky');
      expect(risky.querySelector('a')).toBeNull();
      expect(risky.textContent).toContain('javascript:alert(1)');
      expect(risky.textContent).toContain('Custom');
      expect(risky.textContent).not.toContain('alert(2)');
    });

    it('names a library voice with who shared it, the library and their page (format 1.19)', () => {
      fixture.componentRef.setInput('credits', soundCredits({
        meta: { voice_credits: [{ name: 'Hamburg Harbour', owner: '@HarbourReads (YouTube)', url: 'https://www.youtube.com/@HarbourReads', library: 'ElevenLabs Voice Library' }] },
      } as unknown as PanelWaveManifest));
      fixture.detectChanges();
      const voice = row('voice#1');
      expect(voice.querySelector('p')?.textContent).toBe('Hamburg Harbour by @HarbourReads (YouTube)');
      expect(Array.from(voice.querySelectorAll('.k')).map((k) => k.textContent)).toEqual(['Voice', 'Source']);
      expect(voice.textContent).toContain('ElevenLabs Voice Library');
      expect(voice.querySelector('a')?.getAttribute('href')).toBe('https://www.youtube.com/@HarbourReads');
      expect(voice.querySelector('a')?.textContent?.trim()).toBe('www.youtube.com/@HarbourReads');
    });

    it('takes no list for an empty one', () => {
      fixture.componentRef.setInput('credits', null);
      fixture.detectChanges();
      expect(el().querySelectorAll('li').length).toBe(0);
    });
  });

  describe('its texts', () => {
    it('are English without ngx-translate, and when the host\'s translations lack them', async () => {
      await create();
      expect(el().querySelector('h2')?.textContent).toBe('Sound credits');
      expect(el().querySelector('.x')?.getAttribute('aria-label')).toBe('Close');
      for (const name of Object.keys(SOUND_CREDITS_TEXT_EN)) {
        expect(component.t(name, { author: 'A' })).not.toContain('sound_credits');
      }
    });

    it('follow the reader\'s language', async () => {
      await create([provideTranslateService()]);
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('de', {
        sound_credits: { title: 'Sound-Nachweise', close: 'Schließen', by: 'von {{author}}', license: 'Lizenz', source: 'Quelle', changes: 'Änderungen', untitled: 'Sound ohne Titel' },
      });
      translate.use('de');
      fixture.componentRef.setInput('credits', [...CREDITS]);
      fixture.detectChanges();
      expect(el().querySelector('h2')?.textContent).toBe('Sound-Nachweise');
      expect(el().querySelector('.x')?.getAttribute('aria-label')).toBe('Schließen');
      expect(row('aud-zap').querySelector('.a')?.textContent).toBe('von Jane Doe');
      expect(Array.from(row('aud-zap').querySelectorAll('.k')).map((k) => k.textContent)).toEqual(['Lizenz', 'Quelle', 'Änderungen']);
      expect(row('aud-risky').querySelector('.n')?.textContent).toBe('Sound ohne Titel');
    });
  });

  describe('as a dialog', () => {
    let closed: jasmine.Spy;

    beforeEach(async () => {
      await create();
      closed = jasmine.createSpy('close');
      component.close.subscribe(closed);
    });

    it('is a modal dialog named by its heading, and takes the focus', () => {
      expect(box().getAttribute('aria-modal')).toBe('true');
      const heading = document.getElementById(box().getAttribute('aria-labelledby') ?? '');
      expect(heading?.textContent).toBe('Sound credits');
      expect(document.activeElement).toBe(box());
    });

    it('closes on Escape, on the close button and on a press on the backdrop — not on one inside the sheet', () => {
      key('Escape');
      expect(closed).toHaveBeenCalledTimes(1);
      (el().querySelector('.x') as HTMLButtonElement).click();
      expect(closed).toHaveBeenCalledTimes(2);
      el().click();
      expect(closed).toHaveBeenCalledTimes(3);
      box().click();
      (el().querySelector('li') as HTMLElement).click();
      expect(closed).toHaveBeenCalledTimes(3);
    });

    it('keeps every key press from the sheet below and from the story', () => {
      const seen: string[] = [];
      const below = (event: KeyboardEvent): void => void seen.push(event.key);
      window.addEventListener('keydown', below);
      document.addEventListener('keydown', below);
      try {
        const escape = key('Escape');
        key('ArrowRight');
        key('Enter');
        key('t');
        expect(seen).toEqual([]);
        expect(escape.defaultPrevented).toBeTrue();
      } finally {
        window.removeEventListener('keydown', below);
        document.removeEventListener('keydown', below);
      }
    });

    it('keeps Tab inside: from the last control to the first, with Shift from the first to the last', () => {
      const stops = Array.from(box().querySelectorAll<HTMLElement>('a[href],button'));
      const first = stops[0];
      const last = stops[stops.length - 1];
      expect(first.classList).toContain('x');

      last.focus();
      expect(key('Tab').defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(first);

      expect(key('Tab', { shiftKey: true }).defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(last);

      // in between the browser moves the focus
      stops[1].focus();
      expect(key('Tab').defaultPrevented).toBeFalse();
      expect(key('Tab', { shiftKey: true }).defaultPrevented).toBeFalse();

      // from the sheet itself Shift+Tab would leave it
      box().focus();
      expect(key('Tab', { shiftKey: true }).defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(last);

      // a focus that got out is fetched back
      entry.focus();
      expect(key('Tab').defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(first);
    });

    it('gives the focus back to where it came from, and the keys to everyone else, when it closes', () => {
      fixture.destroy();
      expect(document.activeElement).toBe(entry);
      const seen: string[] = [];
      const below = (event: KeyboardEvent): void => void seen.push(event.key);
      window.addEventListener('keydown', below);
      try {
        key('ArrowRight');
        expect(seen).toEqual(['ArrowRight']);
      } finally {
        window.removeEventListener('keydown', below);
      }
    });
  });
});
