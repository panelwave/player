import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { PaywallService, PlayerShellComponent } from 'player';
import { READER_ADDRESS_THROTTLE_MS, ReaderComponent } from './reader.component';

const validManifest = (defaultLocale = 'en-US', extraPanel = {}, rules?: unknown[]) => ({
  panelwave: { version: '1.0.0' },
  meta: {
    id: 'w',
    title: { 'en-US': 'W' },
    locales: ['en-US', 'de-DE'],
    default_locale: defaultLocale,
  },
  chapters: [
    {
      id: 'c',
      panels: { a: { id: 'a' }, ...extraPanel },
      graph: { entry: 'a', edges: [] },
    },
  ],
  ...(rules ? { paywall: { rules } } : {}),
});

/** A public manifest: b is sold (stripped), c is age-gated (kept). */
const gatedRules = [
  {
    id: 'sale',
    scope: 'panel',
    refId: 'b',
    entitlementType: 'purchase',
    requiredProductIds: ['b-product'],
  },
  { id: 'adult', scope: 'panel', refId: 'c', entitlementType: 'age_gate', minimumAge: 18 },
  {
    id: 'club',
    scope: 'extras',
    refId: 'bonus',
    entitlementType: 'subscription',
    subscriptionTiers: ['gold'],
  },
];
const gatedPanels = { b: { id: 'b', 'x-locked': true }, c: { id: 'c' } };

describe('ReaderComponent', () => {
  let http: HttpTestingController;

  function setup(boot?: unknown) {
    (window as unknown as { __PW_READER__?: unknown }).__PW_READER__ = boot;
    TestBed.configureTestingModule({
      imports: [ReaderComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideTranslateService()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReaderComponent);
    fixture.detectChanges();
    return fixture;
  }

  // The browser's languages beat the boot/manifest locale (start-locale.ts):
  // pin them to one the test works don't have, so the result doesn't depend
  // on the machine's language (CI runs en-US, dev machines may run de-DE).
  beforeEach(() => {
    spyOnProperty(Object.getPrototypeOf(navigator), 'languages', 'get').and.returnValue(['fr-FR']);
  });

  afterEach(() => {
    delete (window as unknown as { __PW_READER__?: unknown }).__PW_READER__;
  });

  function shellOf(fixture: ReturnType<typeof setup>): PlayerShellComponent {
    const dbg = fixture.debugElement.children.find(
      (d) => d.componentInstance instanceof PlayerShellComponent
    );
    return dbg?.componentInstance as PlayerShellComponent;
  }

  it('shows a spinner, then mounts the shell', () => {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false, locale: 'de-DE' });
    expect(fixture.nativeElement.querySelector('.pwr-spinner')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('pw-player-shell')).toBeNull();

    http.expectOne('https://x/m.json').flush(validManifest());
    fixture.detectChanges();

    const shell = fixture.nativeElement.querySelector('pw-player-shell');
    expect(shell).toBeTruthy();
    expect(shell.classList).toContain('pw-reader-shell');
    expect(fixture.nativeElement.querySelector('.pwr-spinner')).toBeNull();
    expect(fixture.nativeElement.querySelector('a.pw-badge')).toBeNull(); // the shell's PanelWave icon replaced the badge

    const inst = shellOf(fixture);
    expect(inst.locale).toBe('de-DE'); // boot locale wins over manifest default
    expect(inst.showToolbar).toBeFalse();
  });

  it('leaves document.title to the server', () => {
    document.title = 'Server Title';
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false, title: 'Boot Title' });
    http.expectOne('https://x/m.json').flush(validManifest());
    fixture.detectChanges();
    expect(document.title).toBe('Server Title');
  });

  it('read mode: no adapter and no snapshot override, so the shell evaluates paywall and age gates', async () => {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
    http.expectOne('https://x/m.json').flush(validManifest('en-US', gatedPanels, gatedRules));
    fixture.detectChanges();
    // The shell initialises asynchronously (manifest, paywall, first panel).
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));

    const inst = shellOf(fixture);
    expect(inst.entitlementAdapter).toBeUndefined();
    expect(inst.entitlementSnapshot).toBeUndefined();
    // Nothing bypasses the shell's PaywallService, which loaded the rules:
    // the age gate is reachable.
    const paywall = TestBed.inject(PaywallService);
    expect(paywall.evaluate('c').reason).toBe('age_verification_required');
    expect(paywall.canAccess('b')).toBeFalse();
    expect(paywall.canAccess('a')).toBeTrue();
  });

  /** Load in review mode and let the shell initialise its PaywallService. */
  async function review(rules: unknown[]) {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false, mode: 'review' });
    http
      .expectOne('https://x/m.json')
      .flush(validManifest('en-US', { b: { id: 'b' }, c: { id: 'c' } }, rules));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
    return fixture;
  }

  it('review mode: purchase and subscription rules are dropped, everything is readable', async () => {
    const fixture = await review([
      {
        id: 'sale',
        scope: 'panel',
        refId: 'b',
        entitlementType: 'purchase',
        requiredProductIds: ['b-product'],
      },
      { id: 'club', scope: 'work', entitlementType: 'subscription', subscriptionTiers: ['gold'] },
    ]);
    const inst = shellOf(fixture);
    expect(inst.entitlementAdapter).toBeUndefined();
    expect(inst.entitlementSnapshot).toBeUndefined();
    expect(inst.manifest?.paywall?.rules).toEqual([]);
    const paywall = TestBed.inject(PaywallService);
    for (const id of ['a', 'b', 'c']) {
      expect(paywall.canAccess(id)).withContext(id).toBeTrue();
    }
  });

  it('review mode: a purchase rule with an age keeps only its age gate', async () => {
    await review([
      {
        id: 'adult-sale',
        scope: 'panel',
        refId: 'c',
        entitlementType: 'purchase',
        requiredProductIds: ['p'],
        minimumAge: 18,
      },
    ]);
    const paywall = TestBed.inject(PaywallService);
    expect(paywall.evaluate('c').reason).toBe('age_verification_required');
    paywall.setSnapshot({
      subscriptionTier: null,
      purchasedProductIds: [],
      ageVerified: true,
      age: 30,
    });
    expect(paywall.canAccess('c')).toBeTrue(); // nothing left to buy
  });

  it('shows an error with retry when the fetch fails', () => {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
    http.expectOne('https://x/m.json').flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('This work could not be loaded. Please try again later.');

    (el.querySelector('.pwr-retry') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.pwr-spinner')).toBeTruthy();
    http.expectOne('https://x/m.json').flush(validManifest());
  });

  it('falls back to the manifest default_locale', () => {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
    http.expectOne('https://x/m.json').flush(validManifest('de-DE'));
    fixture.detectChanges();
    expect(fixture.componentInstance.locale()).toBe('de-DE');
  });

  it('ignores retries while a load is in flight', () => {
    const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
    fixture.componentInstance.load();
    fixture.componentInstance.load();
    http.expectOne('https://x/m.json').flush(validManifest());
    fixture.detectChanges();
    expect(fixture.componentInstance.state()).toBe('ready');
  });

  describe('reading position in the URL', () => {
    let originalUrl: string;

    beforeEach(() => {
      originalUrl = window.location.href;
    });

    afterEach(() => {
      window.history.replaceState(window.history.state, '', originalUrl);
    });

    it('opens the page or panel the URL links to', () => {
      window.history.replaceState(null, '', '/team/work?page=pg-D3');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      expect(fixture.componentInstance.start).toEqual({ pageId: 'pg-D3' });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      expect(shellOf(fixture).initialPageId).toBe('pg-D3');
      expect(shellOf(fixture).initialPanelId).toBeUndefined();
    });

    it('writes the position into the address bar without adding history entries', () => {
      window.history.replaceState(null, '', '/team/work?embed=1');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true });
      const push = spyOn(window.history, 'pushState');

      fixture.componentInstance.onLocationChange({ view: 'panel', chapterId: 'c', panelId: 'ch1-p022' });
      expect(window.location.pathname + window.location.search).toBe('/team/work?embed=1&panel=ch1-p022');

      fixture.componentInstance.onLocationChange({ view: 'page', chapterId: 'c', panelId: 'a', pageId: 'pg-D1' });
      expect(window.location.search).toBe('?embed=1&page=pg-D1');

      fixture.componentInstance.onLocationChange({ view: 'cover', chapterId: 'c', panelId: 'a' });
      expect(window.location.search).toBe('?embed=1');
      expect(push).not.toHaveBeenCalled();
    });

    it('writes the scroll position at most once a second, and the last one lands', () => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(2026, 11, 16, 9));
      try {
        window.history.replaceState(null, '', '/team/work');
        const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
        const reader = fixture.componentInstance;
        const replace = spyOn(window.history, 'replaceState').and.callThrough();

        reader.onLocationChange({ view: 'scroll', chapterId: 'c', panelId: 'p1' });
        expect(window.location.search).toBe('?panel=p1&view=scroll');
        reader.onLocationChange({ view: 'scroll', chapterId: 'c', panelId: 'p2' });
        reader.onLocationChange({ view: 'scroll', chapterId: 'c', panelId: 'p3' });
        expect(window.location.search).toBe('?panel=p1&view=scroll');
        expect(replace).toHaveBeenCalledTimes(1);

        jasmine.clock().tick(READER_ADDRESS_THROTTLE_MS);
        expect(window.location.search).toBe('?panel=p3&view=scroll');
        expect(replace).toHaveBeenCalledTimes(2);

        // Leaving the strip writes at once and drops a pending scroll position.
        reader.onLocationChange({ view: 'scroll', chapterId: 'c', panelId: 'p4' });
        reader.onLocationChange({ view: 'page', chapterId: 'c', panelId: 'p4', pageId: 'pg-2' });
        expect(window.location.search).toBe('?page=pg-2');
        jasmine.clock().tick(READER_ADDRESS_THROTTLE_MS);
        expect(window.location.search).toBe('?page=pg-2');
        fixture.destroy();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('opens in the view the link names; a page link opens page view', () => {
      window.history.replaceState(null, '', '/team/work?panel=p1&view=scroll');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const shell = shellOf(fixture);
      expect(shell.initialViewMode).toBe('scroll');
      expect(shell.initialPanelId).toBe('p1');
      expect(shell.scrollView).toBe('auto');
      expect(shell.viewPrompt).toBeTrue();
      fixture.destroy();
      TestBed.resetTestingModule();

      window.history.replaceState(null, '', '/team/work?page=pg-2');
      const paged = setup({ manifestUrl: 'https://x/m.json', embed: false, view: 'scroll' });
      expect(paged.componentInstance.initialViewMode).toBeUndefined();
    });
  });

  describe('vertical scroll view in a frame (P15)', () => {
    it('is off without a view, and the first-visit sheet never shows', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const shell = shellOf(fixture);
      expect(shell.scrollView).toBe('off');
      expect(shell.viewPrompt).toBeFalse();
    });

    it('is offered when the reader server names view=scroll', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, view: 'scroll' });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const shell = shellOf(fixture);
      expect(shell.scrollView).toBe('auto');
      expect(shell.initialViewMode).toBe('scroll');
      expect(shell.viewPrompt).toBeFalse();
    });

    it('follows setOptions viewMode and scrollView', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, embedOrigin: window.location.origin });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const post = (data: unknown) => {
        window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data: { type: 'setOptions', data } }));
        fixture.detectChanges();
      };
      post({ viewMode: 'scroll' });
      expect(shellOf(fixture).viewModeOverride).toBe('scroll');
      expect(shellOf(fixture).scrollView).toBe('auto');
      post({ scrollView: 'off', viewMode: 'auto' });
      expect(shellOf(fixture).scrollView).toBe('off');
      post({ viewMode: 'scroll' });
      expect(shellOf(fixture).scrollView).toBe('off'); // the host's own `off` stays
      post({ scrollView: 'on', viewMode: 'wide' });
      expect(shellOf(fixture).scrollView).toBe('on');
      expect(shellOf(fixture).viewModeOverride).toBe('scroll');
    });

    it('follows setOptions balloonSize (format 1.20), ignoring unknown sizes', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, embedOrigin: window.location.origin });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const post = (data: unknown) => {
        window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data: { type: 'setOptions', data } }));
        fixture.detectChanges();
      };
      expect(shellOf(fixture).balloonSize).toBe('auto');
      post({ balloonSize: 'extra-large' });
      expect(shellOf(fixture).balloonSize).toBe('extra-large');
      post({ balloonSize: 'huge' });
      expect(shellOf(fixture).balloonSize).toBe('extra-large');
      post({ balloonSize: 'auto' });
      expect(shellOf(fixture).balloonSize).toBe('auto');
    });
  });

  describe('chapter embed', () => {
    it('binds the embed options to the shell', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, chapter: 'c', autoplay: false, showToolbar: true });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const shell = shellOf(fixture);
      expect(shell.chapterScope).toBe('c');
      expect(shell.showToolbar).toBeTrue();
      expect(shell.showCover).toBeFalse();
      expect(shell.autoplay).toBeFalse();
      expect(shell.imageCacheBudgetMb).toBe(32);
      expect(shell.trackingContext).toEqual({ embedHost: jasmine.any(String) });
    });

    it('applies setOptions from the framing page', async () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, chapter: 'c', embedOrigin: window.location.origin });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      window.dispatchEvent(
        new MessageEvent('message', { origin: window.location.origin, data: { type: 'setOptions', data: { autoplay: true } } })
      );
      fixture.detectChanges();
      expect(fixture.componentInstance.autoplay()).toBeTrue();
      expect(shellOf(fixture).autoplay).toBeTrue();
    });

    it('keeps the whole work and the cover without a chapter', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const shell = shellOf(fixture);
      expect(shell.chapterScope).toBeUndefined();
      expect(shell.showCover).toBeTrue();
      expect(shell.imageCacheBudgetMb).toBeUndefined();
    });

    it('reports the embedding origin to analytics', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, embedOrigin: 'https://course.example' });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      expect(shellOf(fixture).trackingContext).toEqual({ embedHost: 'https://course.example' });
    });

    describe('closing page forms (stage 1b)', () => {
      const MANIFEST = '/api/public/read/studio-x/night-city/manifest';
      const boot = (extra: Record<string, unknown> = {}) => ({
        manifestUrl: MANIFEST,
        embed: false,
        locale: 'de-DE',
        closingForms: { feedback: true, newsletter: true },
        ...extra,
      });

      it('offers the forms the API takes and posts them next to the manifest', () => {
        const fixture = setup(boot());
        http.expectOne(MANIFEST).flush(validManifest());
        fixture.detectChanges();
        const shell = shellOf(fixture);
        expect(shell.closingHost).toEqual({ newsletter: true, feedback: true });
        const results = spyOn(shell, 'closingResult');

        shell.closingAction.emit({ action: 'feedback', rating: 4, text: 'Loved it' });
        const fb = http.expectOne('/api/public/read/studio-x/night-city/feedback');
        expect(fb.request.method).toBe('POST');
        expect(fb.request.body).toEqual({ rating: 4, text: 'Loved it', locale: fixture.componentInstance.locale() });
        fb.flush({ ok: true }, { status: 201, statusText: 'Created' });
        expect(results).toHaveBeenCalledWith({ action: 'feedback', ok: true });

        shell.closingAction.emit({ action: 'newsletter', email: 'reader@example.org' });
        const nl = http.expectOne('/api/public/read/studio-x/night-city/newsletter');
        expect(nl.request.body).toEqual({ email: 'reader@example.org', consent: true, locale: fixture.componentInstance.locale() });
        nl.flush({ ok: true, mode: 'confirm' });
        expect(results).toHaveBeenCalledWith({ action: 'newsletter', ok: true, confirm: true });

        shell.closingAction.emit({ action: 'feedback', text: 'Again' });
        http
          .expectOne('/api/public/read/studio-x/night-city/feedback')
          .flush({ ok: false, error: 'Too many' }, { status: 429, statusText: 'Too Many Requests' });
        expect(results).toHaveBeenCalledWith({ action: 'feedback', ok: false });
      });

      it('leaves other actions and forms the API does not take alone', () => {
        const fixture = setup(boot({ closingForms: { feedback: true } }));
        http.expectOne(MANIFEST).flush(validManifest());
        fixture.detectChanges();
        const shell = shellOf(fixture);
        expect(shell.closingHost).toEqual({ feedback: true });
        shell.closingAction.emit({ action: 'newsletter', email: 'reader@example.org' });
        shell.closingAction.emit({ action: 'share', target: 'copy' });
        http.expectNone(() => true);
      });

      it('a framing page that takes a form gets it; the reader does not post it', () => {
        const fixture = setup(boot({ embed: true, embedOrigin: window.location.origin }));
        http.expectOne(MANIFEST).flush(validManifest());
        fixture.detectChanges();
        window.dispatchEvent(
          new MessageEvent('message', { origin: window.location.origin, data: { type: 'setOptions', data: { closingHost: { feedback: true } } } })
        );
        fixture.detectChanges();
        const shell = shellOf(fixture);
        expect(shell.closingHost).toEqual({ feedback: true, newsletter: true });
        shell.closingAction.emit({ action: 'feedback', rating: 2 });
        http.expectNone(() => true);
        shell.closingAction.emit({ action: 'newsletter', email: 'reader@example.org' });
        http.expectOne('/api/public/read/studio-x/night-city/newsletter').flush({ ok: true, mode: 'subscribed' });
      });
    });

    it('shares the work\'s public page in a frame, its own address outside one; takes closingHost (format 1.24)', () => {
      const link = document.createElement('link');
      link.rel = 'canonical';
      link.href = 'https://read.panelwave.org/team/work';
      document.head.appendChild(link);
      try {
        const fixture = setup({ manifestUrl: 'https://x/m.json', embed: true, embedOrigin: window.location.origin });
        http.expectOne('https://x/m.json').flush(validManifest());
        fixture.detectChanges();
        expect(shellOf(fixture).shareUrl).toBe('https://read.panelwave.org/team/work');
        window.dispatchEvent(
          new MessageEvent('message', { origin: window.location.origin, data: { type: 'setOptions', data: { closingHost: { feedback: true } } } })
        );
        fixture.detectChanges();
        expect(shellOf(fixture).closingHost).toEqual({ feedback: true });
        TestBed.resetTestingModule();
        const full = setup({ manifestUrl: 'https://x/m.json', embed: false });
        http.expectOne('https://x/m.json').flush(validManifest());
        full.detectChanges();
        expect(shellOf(full).shareUrl).toBeUndefined();
      } finally {
        link.remove();
      }
    });

    it('sends no tracking context outside an embed', () => {
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      expect(shellOf(fixture).trackingContext).toBeUndefined();
    });
  });

  describe('sound credits', () => {
    /** A work with one sound whose licence demands a credit (format 1.18 `attribution`). */
    const creditedManifest = () => ({
      ...validManifest(),
      assets: {
        catalog: [
          {
            id: 'aud-zap',
            category: 'audio',
            role: 'sfx',
            attribution: { title: 'Zap', author: 'Jane Doe', source: 'https://sounds.example.org/zap', license: 'CC-BY-4.0', required: true },
            variants: [{ src: 'zap.mp3', mime: 'audio/mpeg' }],
          },
        ],
      },
    });

    async function loaded(boot: Record<string, unknown>, manifest: object) {
      const fixture = setup({ manifestUrl: 'https://x/m.json', ...boot });
      http.expectOne('https://x/m.json').flush(manifest);
      fixture.detectChanges();
      // The shell initialises asynchronously (manifest, paywall, first panel).
      await new Promise((resolve) => setTimeout(resolve));
      await new Promise((resolve) => setTimeout(resolve));
      return shellOf(fixture);
    }

    // The page shows no creators or credits of its own: the player's sheet is the only place.
    it('leaves the "Sound credits" entries of the player on', async () => {
      const shell = await loaded({ embed: false }, creditedManifest());
      expect(shell.showSoundCredits).toBeTrue();
      expect(shell.soundCreditsOffered).toBeTrue();
    });

    it('leaves them on in an embed and in a chapter embed', async () => {
      const shell = await loaded({ embed: true, chapter: 'c', showToolbar: false }, creditedManifest());
      expect(shell.showSoundCredits).toBeTrue();
      expect(shell.soundCreditsOffered).toBeTrue();
    });

    it('offers nothing for a work whose sounds name no origin', async () => {
      const shell = await loaded({ embed: false }, validManifest());
      expect(shell.soundCreditsOffered).toBeFalse();
    });
  });

  describe('stage mode (live readings)', () => {
    let originalUrl: string;

    beforeEach(() => {
      originalUrl = window.location.href;
    });

    afterEach(() => {
      window.history.replaceState(window.history.state, '', originalUrl);
    });

    it('shows the work with pw-stage instead of the reader, the end card pointing at the work', () => {
      window.history.replaceState(null, '', '/team/work?stage=1&steps=pages&panel=a');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      expect(fixture.componentInstance.stage()).toEqual({ steps: 'pages', endCard: { url: `${window.location.origin}/team/work` } });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const stage = el.querySelector('pw-stage');
      expect(stage?.classList).toContain('pw-reader-shell');
      expect(el.querySelector(':scope > pw-player-shell')).toBeNull();
    });

    it('puts no link on the end card of a review link', () => {
      window.history.replaceState(null, '', '/s/token?stage=1');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false, mode: 'review' });
      expect(fixture.componentInstance.stage()).toEqual({ endCard: {} });
      http.expectOne('https://x/m.json').flush(validManifest());
    });

    it('turns into the reader where the reading was when the stage is left', () => {
      window.history.replaceState(null, '', '/team/work?stage=1&steps=pages&lang=de-DE');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.detectChanges();
      fixture.componentInstance.onLocationChange({ view: 'panel', chapterId: 'c', panelId: 'a' });
      expect(window.location.search).toBe('?stage=1&steps=pages&lang=de-DE&panel=a'); // the address follows the reading

      fixture.componentInstance.onStageExit();
      fixture.detectChanges();
      expect(window.location.search).toBe('?lang=de-DE&panel=a');
      expect(fixture.componentInstance.stage()).toBeNull();
      expect((fixture.nativeElement as HTMLElement).querySelector('pw-stage')).toBeNull();
      expect(shellOf(fixture).initialPanelId).toBe('a');
    });

    it('shows the error state when the stage cannot be loaded', () => {
      window.history.replaceState(null, '', '/team/work?stage=1');
      const fixture = setup({ manifestUrl: 'https://x/m.json', embed: false });
      http.expectOne('https://x/m.json').flush(validManifest());
      fixture.componentInstance.onStageError();
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('This work could not be loaded.');
    });
  });

  it('shows "Nothing to read here." without a manifest URL', () => {
    const fixture = setup(undefined);
    expect(fixture.nativeElement.textContent).toContain('Nothing to read here.');
    http.expectNone(() => true);
  });
});
