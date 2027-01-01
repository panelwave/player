/**
 * PlayerShellComponent and the vertical scroll view (format 1.20, Block F of
 * the scroll-view concept): when it is offered, which view opens, switching
 * keeps the place, the strip drives the current panel, edge effects are
 * committed on first current (T3), navigation goes through the strip,
 * autoplay is suspended, locations and bookmarks. Real manifest / flow /
 * variable / paywall services; the template is overridden, so a small fake
 * stands in for `pw-scroll-view`'s scrolling.
 */

import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { PlayerShellComponent } from './player-shell.component';
import { TranslationService } from '../../services/translation.service';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { VariableStoreService } from '../../services/variable-store.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { PanelDescriptionService } from '../../services/panel-description.service';
import type { PanelWaveManifest, PlayerViewChange } from '../../types';
import type { ScrollViewController } from '../../services/scroll-view.controller';
import { PlayerStateService } from '../../services/player-state.service';
import { loadScrollView } from '../../utils/scroll-loader';

const VH = 800;
const placements = (ids: string[]) => ids.map((panelId, i) => ({ panelId, x: i * 0.5, y: 0, w: 0.5, h: 1 }));
const page = (id: string, ids: string[]) => ({
  id,
  readingOrder: ids,
  layout: { format: 'desktop-landscape', placements: placements(ids) },
});
const art = (assetId: string) => ({ layers: [{ id: `l-${assetId}`, kind: 'image', z: 0, assetId }] });

/** c1 (p1 → p2, the edge sets `metP2`), c2 (q1 → q2 → q3), c3 (r1 → r2); square art. */
const buildManifest = (startView: 'ask' | 'page' | 'scroll' = 'ask'): PanelWaveManifest =>
  ({
    panelwave: { version: '1.20.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-scroll', title: { 'en-US': 'Scroll' }, locales: ['en-US'], default_locale: 'en-US' },
    settings: {
      outputPresets: {
        'mobile-portrait': { scrollView: true, scrollGap: 0.05, startView },
        'desktop-landscape': {},
      },
    },
    assets: {
      catalog: ['a1', 'a2', 'b1', 'b2', 'b3', 'c1', 'c2'].map((id) => ({
        id,
        category: 'image',
        variants: [{ src: `https://cdn/${id}.webp`, w: 1000, h: 1000 }],
      })),
    },
    chapters: [
      {
        id: 'c1',
        panels: { p1: art('a1'), p2: art('a2') },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2', action: [{ op: 'set', var: 'metP2', value: true }] }] },
        pages: [page('D1', ['p1', 'p2'])],
      },
      {
        id: 'c2',
        panels: { q1: art('b1'), q2: art('b2'), q3: art('b3') },
        graph: { entry: 'q1', edges: [{ from: 'q1', to: 'q2' }, { from: 'q2', to: 'q3' }] },
        pages: [page('D2', ['q1', 'q2']), page('D3', ['q3'])],
      },
      {
        id: 'c3',
        panels: { r1: art('c1'), r2: art('c2') },
        graph: { entry: 'r1', edges: [{ from: 'r1', to: 'r2' }] },
        pages: [page('D4', ['r1', 'r2'])],
      },
    ],
  }) as unknown as PanelWaveManifest;

describe('PlayerShellComponent vertical scroll view', () => {
  // The strip's chunk (T7) is here before the specs run; opening without it is covered in E2E.
  beforeAll(async () => {
    await loadScrollView();
  });
  let shell: PlayerShellComponent;
  let width: jasmine.Spy;
  let height: jasmine.Spy;
  let tracked: { name: string; data: Record<string, unknown> }[];
  let viewChanges: PlayerViewChange[];
  let scrolledTo: number[];

  const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
  };

  /** A phone (390 × 844). */
  const phone = (): void => {
    width.and.returnValue(390);
    height.and.returnValue(844);
  };

  const controller = (): ScrollViewController => shell.scrollController as ScrollViewController;

  /** Lay the strip out at 400 px (what pw-scroll-view does) and stand in for its scrolling. */
  const mountStrip = (): void => {
    const strip = controller();
    strip.setContainerWidth(400);
    strip.fill(0, VH);
    let now = 0;
    const fake = {
      scrollTop: 0,
      replans: 0,
      refresh() {
        strip.update(fake.scrollTop, VH, now);
        strip.fill(fake.scrollTop, VH);
      },
      replan() {
        fake.replans++;
        strip.replanBelowCurrent(fake.scrollTop, VH);
        fake.refresh();
      },
      scrollToIndex(index: number) {
        scrolledTo.push(index);
        fake.scrollTop = strip.layout.topOf(index);
        now += 1000;
        strip.update(fake.scrollTop, VH, now);
        strip.fill(fake.scrollTop, VH);
      },
    };
    (shell as unknown as { scrollViewComponent: unknown }).scrollViewComponent = fake;
  };

  const init = async (manifest = buildManifest()): Promise<void> => {
    shell.manifest = manifest;
    shell.ngOnInit();
    await flush();
  };

  const keys = (): string[] => controller().items().map((item) => item.key);
  const fakeStrip = () => (shell as unknown as { scrollViewComponent: { scrollTop: number; replans: number } }).scrollViewComponent;
  const item = (key: string) => {
    const index = controller().indexOfKey(key);
    return { index, item: controller().items()[index] };
  };

  beforeEach(() => {
    width = spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1920);
    height = spyOnProperty(window, 'innerHeight', 'get').and.returnValue(1080);
    localStorage.removeItem('pw-social');
    localStorage.removeItem('pw-preferences');
    localStorage.removeItem('pw-view-prompt');
    tracked = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TranslationService, useValue: { setLanguage: () => undefined, instant: (k: string) => k } },
        {
          provide: TrackingService,
          useValue: {
            configure: () => undefined,
            setConsent: () => undefined,
            track: (name: string, data: Record<string, unknown>) => tracked.push({ name, data }),
            flushSync: () => undefined,
            isSuppressed: () => false,
            setSuppressed: () => undefined,
            setChapterUuids: () => undefined,
          },
        },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
        {
          provide: VideoSequencerService,
          useValue: { queueComplete: new Subject(), start: () => undefined, reset: () => undefined, getStallTimeout: () => 10_000 },
        },
        {
          provide: AudioEngineService,
          useValue: jasmine.createSpyObj('AudioEngineService', ['setMasterVolume', 'setRoleVolume', 'setMasterMuted', 'setMediaMuted', 'setRoleMuted']),
        },
        { provide: PanelAudioService, useValue: { syncPanel: () => undefined, stopAll: () => undefined } },
      ],
    });
    TestBed.overrideComponent(PlayerShellComponent, { set: { template: '', imports: [] } });
    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
    shell.showCover = false;
    viewChanges = [];
    scrolledTo = [];
    shell.viewChange.subscribe((change) => viewChanges.push(change));
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    shell.ngOnDestroy();
    localStorage.removeItem('pw-social');
    localStorage.removeItem('pw-preferences');
    localStorage.removeItem('pw-view-prompt');
  });

  describe('offer and opening view (§10.1, §10.3)', () => {
    it('is not offered on desktop unless the host switches it on', async () => {
      await init();
      expect(shell.scrollViewAvailable).toBeFalse();
      expect(shell.availableViews).not.toContain('scroll');
      shell.scrollView = 'on';
      shell.ngOnChanges({ scrollView: { currentValue: 'on', previousValue: 'auto', firstChange: false, isFirstChange: () => false } });
      expect(shell.scrollViewAvailable).toBeTrue();
      expect(shell.availableViews).toEqual(['page', 'panel', 'scroll']);
    });

    it('is offered on a phone where the home preset switches it on, and asks by default', async () => {
      phone();
      await init();
      expect(shell.scrollViewAvailable).toBeTrue();
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptDue).toBeTrue();
    });

    it("does not ask in an embed that turns the sheet off, nor where the host turns scroll view off", async () => {
      phone();
      shell.viewPrompt = false;
      await init();
      expect(shell.viewPromptDue).toBeFalse();
    });

    it("opens scroll view on a phone when the creator's start view says so", async () => {
      phone();
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      expect(shell.viewPromptDue).toBeFalse();
      expect(keys().slice(0, 2)).toEqual(['chapter:c1#1', 'p1#1']);
      expect(shell.getCurrentPanelId()).toBe('p1');
      expect(shell.currentLocation).toEqual({ view: 'scroll', chapterId: 'c1', panelId: 'p1' });
    });

    it('opens a page link in page view even when the creator starts in scroll view', async () => {
      phone();
      shell.initialPageId = 'D3';
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('page');
    });

    it('opens scroll view when the host names it, and falls back where it is not offered', async () => {
      shell.initialViewMode = 'scroll';
      await init();
      expect(shell.viewMode).toBe('page');

      shell.ngOnDestroy();
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.showCover = false;
      shell.initialViewMode = 'scroll';
      shell.scrollView = 'on';
      await init();
      expect(shell.viewMode).toBe('scroll');
    });

    it('never opens scroll view where the host forces panel view or turns it off', async () => {
      phone();
      shell.viewModeOverride = 'panel';
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('panel');

      shell.ngOnDestroy();
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.showCover = false;
      shell.scrollView = 'off';
      phone();
      await init(buildManifest('scroll'));
      expect(shell.scrollViewAvailable).toBeFalse();
      expect(shell.viewMode).toBe('page');
    });

    it('enters scroll view when the host overrides the view mode with scroll', async () => {
      await init();
      shell.viewModeOverride = 'scroll';
      shell.ngOnChanges({ viewModeOverride: { currentValue: 'scroll', previousValue: 'auto', firstChange: false, isFirstChange: () => false } });
      expect(shell.viewMode).toBe('scroll');
      expect(viewChanges).toEqual([{ from: 'page', to: 'scroll', source: 'host' }]);
    });
  });

  describe('switching keeps the place (§10.4)', () => {
    beforeEach(() => phone());

    it('page → scroll starts at the page’s first panel; scroll → page opens the page of the current panel', async () => {
      shell.initialPageId = 'D2';
      await init();
      expect(shell.viewMode).toBe('page');
      shell.onSelectView('scroll');
      expect(shell.viewMode).toBe('scroll');
      expect(controller().currentItem()?.key).toBe('q1#1');
      // The strip begins at the chapter's start (§7.5).
      expect(keys()[0]).toBe('chapter:c2#1');
      mountStrip();
      shell.navigateNext();
      shell.navigateNext();
      expect(shell.getCurrentPanelId()).toBe('q3');
      shell.onSelectView('page');
      expect(shell.viewMode).toBe('page');
      expect(shell.currentPage?.id).toBe('D3');
      expect(viewChanges.map((c) => `${c.from}>${c.to}:${c.source}`)).toEqual(['page>scroll:menu', 'scroll>page:menu']);
      expect(shell.scrollController).toBeNull();
    });

    it('panel → scroll starts at that panel, and scroll → panel stays on the current one', async () => {
      shell.initialViewMode = 'panel';
      shell.initialPanelId = 'q2';
      await init();
      expect(shell.viewMode).toBe('panel');
      shell.onSelectView('scroll');
      expect(controller().currentItem()?.key).toBe('q2#1');
      expect(keys().slice(0, 3)).toEqual(['chapter:c2#1', 'q1#1', 'q2#1']);
      shell.onSelectView('panel');
      expect(shell.viewMode).toBe('panel');
      expect(shell.getCurrentPanelId()).toBe('q2');
    });

    it('the toolbar toggle cycles through scroll view too', async () => {
      await init();
      // Cycle: panel → page → scroll → panel.
      expect(shell.viewMode).toBe('page');
      shell.onToggleView();
      expect(shell.viewMode).toBe('scroll');
      shell.onToggleView();
      expect(shell.viewMode).toBe('panel');
    });

    it('suspends autoplay in scroll view and restores it after', async () => {
      await init();
      shell.onToggleAutoplay();
      expect(shell.autoplayEnabled).toBeTrue();
      shell.onSelectView('scroll');
      expect(shell.autoplayEnabled).toBeFalse();
      shell.onSelectView('page');
      expect(shell.autoplayEnabled).toBeTrue();
    });

    it('opens without autoplay in scroll view, even when the host asks for it, and starts it in the next view', async () => {
      phone();
      shell.autoplay = true;
      const arm = spyOn(shell as unknown as { armAutoplayTimer(ms: number): void }, 'armAutoplayTimer').and.callThrough();
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      expect(shell.autoplayEnabled).toBeFalse();
      expect(arm).not.toHaveBeenCalled();
      shell.onSelectView('panel');
      expect(shell.autoplayEnabled).toBeTrue();
      expect(arm).toHaveBeenCalled();
    });

    it('a host that switches autoplay on or off in scroll view changes only what the next view does', async () => {
      phone();
      await init(buildManifest('scroll'));
      const arm = spyOn(shell as unknown as { armAutoplayTimer(ms: number): void }, 'armAutoplayTimer').and.callThrough();
      const change = (value: boolean): void => {
        const previousValue = shell.autoplay;
        shell.autoplay = value;
        shell.ngOnChanges({ autoplay: { currentValue: value, previousValue, firstChange: false, isFirstChange: () => false } });
      };
      change(true);
      expect(shell.autoplayEnabled).toBeFalse();
      shell.secondsPerPanel = 2;
      shell.ngOnChanges({ secondsPerPanel: { currentValue: 2, previousValue: 5, firstChange: false, isFirstChange: () => false } });
      expect(arm).not.toHaveBeenCalled();
      change(false);
      shell.onSelectView('panel');
      expect(shell.autoplayEnabled).toBeFalse();
      expect(arm).not.toHaveBeenCalled();
    });

    it('leaves scroll view when it is no longer offered (stage mode)', async () => {
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      shell.stage = true;
      shell.ngOnChanges({ stage: { currentValue: true, previousValue: null, firstChange: false, isFirstChange: () => false } });
      expect(shell.viewMode).not.toBe('scroll');
      expect(shell.scrollViewAvailable).toBeFalse();
    });
  });

  describe('first-visit sheet and the remembered view (Block I, §10.2)', () => {
    beforeEach(() => phone());

    const prefs = (): Record<string, unknown> => JSON.parse(localStorage.getItem('pw-preferences') ?? '{}');
    const dismissals = (): number => JSON.parse(localStorage.getItem('pw-view-prompt') ?? '{"dismissals":0}').dismissals;
    const remember = (view: 'page' | 'scroll'): void => TestBed.inject(PlayerStateService).updatePreference('readingView', view);
    /** A new player on the same device (the next visit); `setup` sets its inputs. */
    const revisit = async (manifest = buildManifest(), setup: (next: PlayerShellComponent) => void = () => undefined): Promise<void> => {
      shell.ngOnDestroy();
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.showCover = false;
      setup(shell);
      viewChanges = [];
      shell.viewChange.subscribe((change) => viewChanges.push(change));
      await init(manifest);
    };

    it('asks on the first visit; Vertical scroll is remembered and opens the strip', async () => {
      await init();
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptVisible).toBeTrue();
      shell.onViewPromptPick('scroll');
      expect(shell.viewPromptVisible).toBeFalse();
      expect(shell.viewMode).toBe('scroll');
      expect(keys().slice(0, 2)).toEqual(['chapter:c1#1', 'p1#1']);
      expect(prefs()['readingView']).toBe('scroll');
      expect(viewChanges.map((c) => `${c.from}>${c.to}:${c.source}`)).toEqual(['page>scroll:prompt']);

      await revisit();
      expect(shell.viewMode).toBe('scroll');
      expect(shell.viewPromptDue).toBeFalse();
    });

    it('Page by page is remembered and keeps page view, also over the creator’s scroll start', async () => {
      await init();
      shell.onViewPromptPick('page');
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptVisible).toBeFalse();
      expect(prefs()['readingView']).toBe('page');
      expect(viewChanges).toEqual([]);

      await revisit(buildManifest('scroll'));
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptDue).toBeFalse();
    });

    it('a dismissal opens page view and asks again next time; after two it stops asking', async () => {
      await init();
      shell.onViewPromptDismiss();
      shell.onViewPromptDismiss();
      expect(dismissals()).toBe(1);
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptVisible).toBeFalse();
      expect(prefs()['readingView']).toBeUndefined();

      await revisit();
      expect(shell.viewPromptVisible).toBeTrue();
      shell.onViewPromptDismiss();
      expect(dismissals()).toBe(2);

      await revisit();
      expect(shell.viewPromptDue).toBeFalse();
      expect(shell.viewMode).toBe('page');

      // Picking a view in the menu stores it and clears the count.
      shell.onSelectView('scroll');
      expect(prefs()['readingView']).toBe('scroll');
      expect(localStorage.getItem('pw-view-prompt')).toBeNull();
    });

    it('a view named by the link or the host, a page link and an embed never show the sheet', async () => {
      shell.initialViewMode = 'page';
      await init();
      expect(shell.viewPromptDue).toBeFalse();

      await revisit();
      expect(shell.viewPromptDue).toBeTrue();

      await revisit(buildManifest(), (next) => (next.initialPageId = 'D3'));
      expect(shell.viewPromptDue).toBeFalse();
      expect(shell.currentPage?.id).toBe('D3');

      await revisit(buildManifest(), (next) => (next.viewPrompt = false));
      expect(shell.viewPromptDue).toBeFalse();
    });

    it('a ?view= link wins over the remembered choice and is not stored', async () => {
      remember('scroll');
      shell.initialViewMode = 'page';
      await init();
      expect(shell.viewMode).toBe('page');

      remember('page');
      await revisit(buildManifest(), (next) => (next.initialViewMode = 'scroll'));
      expect(shell.viewMode).toBe('scroll');
      expect(prefs()['readingView']).toBe('page');
    });

    it('the creator’s start view opens without asking', async () => {
      await init(buildManifest('page'));
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptDue).toBeFalse();
      await revisit(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      expect(shell.viewPromptDue).toBeFalse();
    });

    it('the menu remembers page ↔ scroll on a phone, but not panel view', async () => {
      await init();
      shell.onSelectView('scroll');
      expect(shell.viewPromptDue).toBeFalse();
      expect(prefs()['readingView']).toBe('scroll');
      shell.onSelectView('panel');
      expect(prefs()['readingView']).toBe('scroll');
      shell.onSelectView('page');
      expect(prefs()['readingView']).toBe('page');
    });

    it('the menu remembers nothing on a desktop where the host switches scroll view on', async () => {
      width.and.returnValue(1920);
      height.and.returnValue(1080);
      shell.scrollView = 'on';
      await init();
      expect(shell.viewPromptDue).toBeFalse();
      shell.onSelectView('scroll');
      expect(shell.viewMode).toBe('scroll');
      expect(prefs()['readingView']).toBeUndefined();
    });

    it('Escape dismisses the sheet; no other key reaches the story behind it', async () => {
      await init();
      const shown = shell.currentPage;
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      expect(shell.currentPage).toBe(shown);
      expect(shell.viewPromptVisible).toBeTrue();
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(shell.viewPromptVisible).toBeFalse();
      expect(dismissals()).toBe(1);
    });

    it('a remembered choice is ignored where scroll view is not offered (desktop)', async () => {
      remember('scroll');
      width.and.returnValue(1920);
      height.and.returnValue(1080);
      await init();
      expect(shell.viewMode).toBe('page');
      expect(shell.viewPromptDue).toBeFalse();
    });
  });

  describe('analytics (Block J, §13)', () => {
    beforeEach(() => phone());

    /** The work with a tracking section, so the shell opens an analytics session. */
    const tracked$ = (startView: 'ask' | 'page' | 'scroll' = 'ask'): PanelWaveManifest =>
      ({ ...buildManifest(startView), tracking: {} }) as unknown as PanelWaveManifest;
    const events = (name: string) => tracked.filter((t) => t.name === name).map((t) => t.data);

    it('session_start names the opening view and comes before the first panel_view', async () => {
      await init(tracked$('scroll'));
      expect(events('session_start')).toEqual([jasmine.objectContaining({ initialView: 'scroll', deviceType: jasmine.any(String) })]);
      const names = tracked.map((t) => t.name);
      expect(names.indexOf('session_start')).toBe(0);
    });

    it('session_start says page view, or cover when the work opens on its cover', async () => {
      await init(tracked$());
      expect(events('session_start')[0]['initialView']).toBe('page');
      shell.ngOnDestroy();
      tracked = [];
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.showCover = true;
      const manifest = tracked$() as unknown as Record<string, Record<string, unknown>>;
      manifest['meta']['cover'] = 'sha256-missing';
      manifest['extras'] = { cover: { id: 'cov', contentType: 'image', url: 'https://cdn/cover.jpg' } };
      await init(manifest as unknown as PanelWaveManifest);
      expect(shell.coverVisible).toBeTrue();
      expect(events('session_start')[0]['initialView']).toBe('cover');
    });

    it('panel_view carries the view; view_change reports every switch with its source', async () => {
      await init(tracked$());
      expect(events('panel_view').map((d) => d['view'])).toEqual(['page']);
      shell.onSelectView('scroll');
      mountStrip();
      shell.navigateNext();
      controller().seen$.next(controller().currentItem()!);
      shell.onSelectView('panel');
      expect(events('view_change')).toEqual([
        { from: 'page', to: 'scroll', source: 'menu' },
        { from: 'scroll', to: 'panel', source: 'menu' },
      ]);
      expect(events('panel_view').map((d) => `${d['panelId']}:${d['view']}`)).toEqual(['p1:page', 'p2:scroll']);
    });

    it('dwell_time: how long a panel was current in scroll view, from one second on', async () => {
      let clock = 10_000;
      spyOn(Date, 'now').and.callFake(() => clock);
      await init(tracked$('scroll'));
      mountStrip();
      clock += 4_000;
      shell.navigateNext(); // p1 → p2 after 4 s
      clock += 300;
      shell.navigateNext(); // p2 passed in 0.3 s: nothing
      clock += 2_500;
      shell.onSelectView('page'); // leaving scroll view closes the current panel
      expect(events('dwell_time')).toEqual([
        { panelId: 'p1', chapterId: 'c1', view: 'scroll', dwellMs: 4_000 },
        jasmine.objectContaining({ panelId: 'q1', view: 'scroll', dwellMs: 2_500 }),
      ]);
    });

    it('panel and page view send no dwell_time (the dashboard derives it from panel views)', async () => {
      await init(tracked$());
      shell.onSelectView('panel');
      shell.navigateNext();
      expect(events('dwell_time')).toEqual([]);
    });
  });

  describe('the strip drives the reading position', () => {
    beforeEach(() => phone());

    it('commits edge effects only when the panel becomes current (T3)', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      const store = TestBed.inject(VariableStoreService);
      expect(store.createContext('c1')['metP2']).toBeUndefined();
      shell.navigateNext();
      expect(shell.getCurrentPanelId()).toBe('p2');
      expect(store.createContext('c1')['metP2']).toBeTrue();
    });

    it('follows the strip across chapters and reports the chapter change', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      const chapters: string[] = [];
      shell.chapterChange.subscribe((chapter) => chapters.push(chapter.id));
      shell.navigateNext(); // p2
      shell.navigateNext(); // q1 (the divider is skipped)
      expect(shell.getCurrentPanelId()).toBe('q1');
      expect(shell.currentChapter?.id).toBe('c2');
      expect(chapters).toEqual(['c2']);
      shell.navigatePrevious();
      expect(shell.getCurrentPanelId()).toBe('p2');
    });

    it('a chapter jump scrolls to the chapter when the strip has it, else starts a new strip', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      // c2 is planned already: scroll there.
      await shell.navigateToChapter('c2');
      expect(controller().currentItem()?.key).toBe('q1#1');
      expect(scrolledTo.length).toBe(1);
      // Back to c1, also planned: scroll up.
      await shell.navigateToChapter('c1');
      expect(shell.getCurrentPanelId()).toBe('p1');
      expect(controller().currentItem()?.key).toBe('p1#1');
    });

    it('a jump to a panel the strip does not have starts a new strip there', async () => {
      await init(buildManifest('scroll'));
      const before = controller();
      // Not laid out (no pw-scroll-view): nothing planned ahead but the start.
      await shell.navigateToPanel('c3', 'r2');
      expect(shell.scrollController).not.toBe(before);
      expect(controller().currentItem()?.key).toBe('r2#1');
      expect(keys().slice(0, 3)).toEqual(['chapter:c3#1', 'r1#1', 'r2#1']);
    });

    it('J and K move to the next and previous panel', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'j' }));
      expect(shell.getCurrentPanelId()).toBe('p2');
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'K' }));
      expect(shell.getCurrentPanelId()).toBe('p1');
      // Arrow keys belong to the scroller.
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      expect(shell.getCurrentPanelId()).toBe('p1');
    });

    it('counts a panel view when the panel was seen, not when it passes the reading line', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      tracked = [];
      shell.navigateNext();
      expect(tracked.filter((t) => t.name === 'panel_view')).toEqual([]);
      controller().seen$.next(controller().currentItem()!);
      expect(tracked.filter((t) => t.name === 'panel_view').map((t) => t.data['panelId'])).toEqual(['p2']);
    });

    it('hides the toolbar while the reader scrolls down and brings its button back on a tap', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      const strip = controller();
      strip.update(500, VH, 0);
      strip.update(560, VH, 100);
      expect(shell.scrollChromeHidden).toBeTrue();
      shell.onStripTap();
      expect(shell.scrollChromeHidden).toBeFalse();
      shell.onStripTap();
      expect(shell.toolbarVisible).toBeTrue();
    });

    it('shows the place in the chapter as progress', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      expect(shell.scrollProgress).toBe(0.5);
      shell.navigateNext();
      expect(shell.scrollProgress).toBe(1);
    });
  });

  describe('sound follows the playing panel (Block H, §9.2)', () => {
    beforeEach(() => phone());

    it('plays the panel the reader settled on; a fling plays nothing and does not cut the music', async () => {
      const panelAudio = TestBed.inject(PanelAudioService);
      const sequence = TestBed.inject(SequenceAudioService);
      const description = TestBed.inject(PanelDescriptionService);
      const audio = spyOn(panelAudio, 'syncPanel').and.callThrough();
      const music = spyOn(sequence, 'syncPanel').and.callThrough();
      const described = spyOn(description, 'setCurrentPanel').and.callThrough();
      await init(buildManifest('scroll'));
      mountStrip();
      // The start panel plays at once.
      expect(audio.calls.mostRecent().args[0]).toBe('p1');
      expect(music.calls.mostRecent().args[0]).toBe('p1');
      expect(music.calls.mostRecent().args[2]).toEqual({ live: true });
      expect(described.calls.mostRecent().args[0]).toBe('p1');

      // A fling to q2: silent on the way; the music keeps the last played place.
      const strip = controller();
      strip.update(0, VH, 100_000);
      strip.update(strip.layout.topOf(strip.indexOfKey('q2#1')), VH, 100_010);
      expect(shell.getCurrentPanelId()).toBe('q2');
      expect(audio.calls.mostRecent().args.slice(0, 2)).toEqual([undefined, undefined]);
      expect(described.calls.mostRecent().args[0]).toBeUndefined();
      expect(music.calls.mostRecent().args[0]).toBe('p1');

      // Settled: q2 plays, the music follows.
      strip.markSettled();
      expect(audio.calls.mostRecent().args[0]).toBe('q2');
      expect(audio.calls.mostRecent().args[1]).toBeDefined();
      expect(music.calls.mostRecent().args[0]).toBe('q2');
      expect(described.calls.mostRecent().args[0]).toBe('q2');
    });

    it('leaving scroll view hands the sound back to panel view', async () => {
      const panelAudio = TestBed.inject(PanelAudioService);
      const audio = spyOn(panelAudio, 'syncPanel').and.callThrough();
      await init(buildManifest('scroll'));
      mountStrip();
      shell.navigateNext();
      shell.changeView('panel', 'menu');
      expect(shell.viewMode).toBe('panel');
      expect(audio.calls.mostRecent().args[0]).toBe('p2');
      expect(audio.calls.mostRecent().args[1]).toBeDefined();
    });
  });

  describe('bookmarks', () => {
    beforeEach(() => phone());

    it('keeps the place inside the panel and reopens there', async () => {
      await init(buildManifest('scroll'));
      mountStrip();
      shell.navigateNext(); // p2
      const fake = (shell as unknown as { scrollViewComponent: { scrollTop: number } }).scrollViewComponent;
      fake.scrollTop = controller().layout.topOf(controller().current()) + 100;
      shell.onBookmark();
      const stored = JSON.parse(localStorage.getItem('pw-social') ?? '{}')['work-scroll'].bookmark;
      expect(stored).toEqual(jasmine.objectContaining({ chapterId: 'c1', panelId: 'p2', view: 'scroll', offset: 0.25 }));

      shell.ngOnDestroy();
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.showCover = false;
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      expect(controller().currentItem()?.key).toBe('p2#1');
      controller().setContainerWidth(400);
      expect(controller().startTop()).toBe(controller().layout.topOf(controller().current()) + 100);
    });
  });

  describe('cards and the story state (Block G)', () => {
    const rect = { type: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 };
    const hotspot = (id: string, action: Record<string, unknown>) => ({ id, shape: rect, label: { 'en-US': id }, action });
    /**
     * s: s1 → s2 (sets `met`); at s2 the reader picks Left (sets `side`) or Right; both lead to x1.
     * s1 has a goTo to s2 (on the path) and a setVariables hotspot; s2 a goTo to x1 (off the path).
     * h: h1 has two goTo hotspots (a hotspot choice) to h2 and h3.
     */
    const story = (extra: Record<string, unknown> = {}): PanelWaveManifest =>
      ({
        ...buildManifest('scroll'),
        chapters: [
          {
            id: 's',
            title: { 'en-US': 'Start' },
            panels: {
              s1: { ...art('a1'), hotspots: [hotspot('ahead', { type: 'goTo', to: 's2' }), hotspot('note', { type: 'setVariables', mutations: [{ op: 'set', var: 'noted', value: true }] })] },
              s2: { ...art('a2'), hotspots: [hotspot('skip', { type: 'goTo', to: 'x1', mutations: [{ op: 'set', var: 'skipped', value: true }] })] },
              L1: { ...art('b1'), footnotes: [{ id: 'fn1', text: { 'en-US': 'A note.' } }] },
              R1: art('b2'),
              x1: art('b3'),
            },
            graph: {
              entry: 's1',
              edges: [
                { from: 's1', to: 's2', action: [{ op: 'set', var: 'met', value: true }] },
                { from: 's2', to: 'L1', label: { 'en-US': 'Left' }, action: [{ op: 'set', var: 'side', value: 'left' }] },
                { from: 's2', to: 'R1', label: { 'en-US': 'Right' } },
                { from: 'L1', to: 'x1' },
                { from: 'R1', to: 'x1' },
              ],
            },
            pages: [page('S1', ['s1', 's2']), page('S2', ['L1', 'R1', 'x1'])],
          },
          {
            id: 'h',
            title: { 'en-US': 'Hotspots' },
            panels: {
              h1: { ...art('c1'), hotspots: [hotspot('to-h2', { type: 'goTo', to: 'h2' }), hotspot('to-h3', { type: 'goTo', to: 'h3', mutations: [{ op: 'set', var: 'took', value: 'h3' }] })] },
              h2: art('c2'),
              h3: art('a1'),
            },
            graph: { entry: 'h1', edges: [] },
            pages: [page('H1', ['h1', 'h2', 'h3'])],
          },
        ],
        ...extra,
      }) as unknown as PanelWaveManifest;
    const vars = () => TestBed.inject(VariableStoreService).createContext('s');
    const tap = (key: string, hotspotId: string) => {
      const { item: it } = item(key);
      const spot = (shell.manifest!.chapters.find((c) => c.id === it.chapterId)!.panels[it.panelId!] as { hotspots: never[] }).hotspots
        .find((h: { id: string }) => h.id === hotspotId)!;
      shell.onStripHotspot({ item: it, hotspot: spot, x: 0.2, y: 0.2 });
    };

    beforeEach(() => phone());
    afterEach(() => localStorage.removeItem('pw-age-verified'));

    it('a decision is a choice card; picking an option commits up to it, applies the edge and appends the branch (P10)', async () => {
      await init(story());
      mountStrip();
      expect(keys()).toEqual(['chapter:s#1', 's1#1', 's2#1', 'decision:s2#1']);
      const card = item('decision:s2#1');
      expect(shell.stripChoiceRows(card.item).map((row) => row.label)).toEqual(['Left', 'Right']);
      expect(shell.stripChosenIndex(card.item)).toBeNull();
      shell.onStripChoose(card.index, card.item, 0);
      expect(keys().slice(3, 5)).toEqual(['decision:s2#1', 'L1#1']);
      expect(vars()['met']).toBeTrue();
      expect(vars()['side']).toBe('left');
      expect(shell.stripChosenIndex(controller().items()[card.index])).toBe(0);
      expect(tracked.find((t) => t.name === 'decision')?.data).toEqual(
        jasmine.objectContaining({ fromPanelId: 's2', toPanelId: 'L1', source: 'branch', choiceLabel: 'Left' })
      );
      // Reading on commits nothing twice: `met` came with the card.
      const commits: string[][] = [];
      controller().commits$.subscribe((items) => commits.push(items.map((i) => i.key)));
      controller().update(controller().layout.topOf(item('L1#1').index), VH, 10_000);
      expect(commits.flat()).not.toContain('s2#1');
    });

    it('Change choice cuts the strip below the card and restores the story state', async () => {
      await init(story());
      mountStrip();
      const card = item('decision:s2#1');
      shell.onStripChoose(card.index, card.item, 0);
      shell.onStripChangeChoice(card.index, controller().items()[card.index]);
      expect(keys()).toEqual(['chapter:s#1', 's1#1', 's2#1', 'decision:s2#1']);
      expect(vars()['side']).toBeUndefined();
      expect(vars()['met']).toBeTrue();
      expect(shell.stripChosenIndex(controller().items()[card.index])).toBeNull();
      shell.onStripChoose(card.index, controller().items()[card.index], 1);
      expect(keys()[4]).toBe('R1#1');
    });

    it('the branch button scrolls to the open choice card', async () => {
      await init(story());
      mountStrip();
      shell.onShowBranches();
      expect(shell.branchChooserVisible).toBeFalse();
      expect(scrolledTo).toEqual([item('decision:s2#1').index]);
    });

    it('a hotspot goTo to a panel further down scrolls there, the strip stays (§7.3)', async () => {
      await init(story());
      mountStrip();
      const before = controller().items();
      tap('s1#1', 'ahead');
      expect(scrolledTo).toEqual([item('s2#1').index]);
      expect(controller().items()[2]).toBe(before[2]);
    });

    it('a hotspot goTo off the path cuts below the reader and continues at its target (§7.3)', async () => {
      await init(story());
      mountStrip();
      tap('s2#1', 'skip');
      expect(keys().slice(0, 4)).toEqual(['chapter:s#1', 's1#1', 's2#1', 'x1#1']);
      expect(vars()['skipped']).toBeTrue();
      expect(vars()['met']).toBeTrue();
      expect(scrolledTo).toEqual([3]);
    });

    it('a store change that is not a commit re-plans below the reader, keeping unchanged items', async () => {
      await init(story());
      mountStrip();
      const before = controller().items();
      tap('s1#1', 'note');
      expect(vars()['noted']).toBeTrue();
      await flush();
      expect(fakeStrip().replans).toBe(1);
      expect(controller().items()[2]).toBe(before[2]);
      expect(controller().items()[3]).toBe(before[3]);
      // The shell's own commits do not re-plan.
      controller().update(controller().layout.topOf(2), VH, 50_000);
      await flush();
      expect(fakeStrip().replans).toBe(1);
    });

    it('goTo hotspots to two panels are a choice card; tapping one chooses it there (§7.2)', async () => {
      await init(story());
      await shell.navigateToChapter('h');
      mountStrip();
      const card = item('decision:h1#1');
      expect(card.index).toBeGreaterThan(0);
      expect(shell.stripChoiceRows(card.item).map((row) => row.label)).toEqual(['to-h2', 'to-h3']);
      tap('h1#1', 'to-h3');
      expect(keys()[card.index + 1]).toBe('h3#1');
      expect(TestBed.inject(VariableStoreService).createContext('h')['took']).toBe('h3');
      expect(tracked.find((t) => t.name === 'decision')?.data).toEqual(jasmine.objectContaining({ source: 'hotspot', toPanelId: 'h3', choiceId: 'to-h3' }));
    });

    it('a locked panel is an inline paywall card; an entitlement change unlocks the strip (P11)', async () => {
      await init(story({ paywall: { rules: [{ id: 'buy-s2', scope: 'panel', refId: 's2', entitlementType: 'purchase', requiredProductIds: ['book'] }] } }));
      mountStrip();
      expect(keys()).toEqual(['chapter:s#1', 's1#1', 'lock:s2#1']);
      const lock = item('lock:s2#1').item;
      expect(shell.stripGate(lock)).toEqual(jasmine.objectContaining({ scope: 'panel' }));
      const actions: unknown[] = [];
      shell.paywallAction.subscribe((a) => actions.push(a));
      shell.onStripPaywallAction(shell.stripGate(lock)!, 'login');
      expect(actions).toEqual([jasmine.objectContaining({ action: 'login' })]);
      const paywall = (shell as unknown as { paywallService: { setSnapshot(s: unknown): void; getSnapshot(): object } }).paywallService;
      paywall.setSnapshot({ ...paywall.getSnapshot(), purchasedProductIds: ['book'] });
      await flush();
      expect(keys().slice(0, 4)).toEqual(['chapter:s#1', 's1#1', 's2#1', 'decision:s2#1']);
    });

    it('an age-gated panel is an inline gate card; a pass unlocks the strip', async () => {
      await init(story({ paywall: { rules: [{ id: 'adult-s2', scope: 'panel', refId: 's2', entitlementType: 'age_gate', minimumAge: 16 }] } }));
      mountStrip();
      expect(keys()).toEqual(['chapter:s#1', 's1#1', 'gate:s2#1']);
      expect(shell.stripMinimumAge(item('gate:s2#1').item)).toBe(16);
      shell.onStripAgeVerify({ verified: false });
      await flush();
      expect(keys()[2]).toBe('gate:s2#1');
      shell.onStripAgeVerify({ verified: true, age: 30 });
      await flush();
      expect(keys().slice(0, 3)).toEqual(['chapter:s#1', 's1#1', 's2#1']);
      expect(localStorage.getItem('pw-age-verified')).toContain('30');
    });

    it('the end card goes back to the top; the stop card continues in panel view at its panel', async () => {
      await init(story());
      mountStrip();
      await shell.navigateToChapter('h');
      mountStrip();
      const card = item('decision:h1#1');
      shell.onStripChoose(card.index, card.item, 0);
      controller().fill(0, VH * 10);
      expect(keys()[card.index + 1]).toBe('h2#1');
      expect(keys()[keys().length - 1]).toBe('end');
      shell.onStripTop();
      expect(scrolledTo[scrolledTo.length - 1]).toBe(0);

      shell.onStripStop({ key: 'stop:x1', kind: 'stop', chapterId: 's', panelId: 'x1' });
      await flush();
      expect(shell.viewMode).toBe('panel');
      expect(shell.getCurrentPanelId()).toBe('x1');
    });

    it("a footnote mark on a strip panel opens the sheet for that panel, numbered in its chapter", async () => {
      await init(story());
      mountStrip();
      const notes = shell.stripFootnotes('s');
      expect(notes?.get('L1')?.map((n) => n.id)).toEqual(['fn1']);
      expect(shell.stripFootnotes('s')).toBe(notes);
      const card = item('decision:s2#1');
      shell.onStripChoose(card.index, card.item, 0);
      shell.onStripFootnote({ item: item('L1#1').item, footnoteId: 'fn1' });
      expect(shell.footnoteSheet).toEqual(jasmine.objectContaining({ panelId: 'L1', footnoteId: 'fn1', chapterId: 's' }));
      expect(shell.footnoteSheetOpen).toBeTrue();
      expect(tracked.find((t) => t.name === 'footnoteOpen')?.data).toEqual(jasmine.objectContaining({ panelId: 'L1', footnoteId: 'fn1' }));
      // An unknown note opens nothing new.
      shell.onStripFootnote({ item: item('L1#1').item, footnoteId: 'nope' });
      expect(shell.footnoteSheet?.footnoteId).toBe('fn1');
    });
  });

  describe('a chapter without paths (pages decide the order)', () => {
    /** One chapter, panels made in the order p4, p1, p3, p2; p4 is on no page. */
    const unlinked = (): PanelWaveManifest => {
      const manifest = buildManifest('scroll') as unknown as { chapters: unknown[]; settings: Record<string, unknown> };
      manifest.chapters = [
        {
          id: 'c1',
          panels: { p4: art('b1'), p1: art('a1'), p3: art('b2'), p2: art('a2') },
          graph: { entry: 'p4', edges: [] },
          pages: [page('D1', ['p1', 'p2']), page('D2', ['p3'])],
        },
      ];
      return manifest as unknown as PanelWaveManifest;
    };

    it('the strip shows the pages in their order and no panel that is on no page', async () => {
      phone();
      await init(unlinked());
      mountStrip();
      expect(shell.viewMode).toBe('scroll');
      expect(keys().filter((key) => /^p\d/.test(key))).toEqual(['p1#1', 'p2#1', 'p3#1']);
      expect(controller().items().some((entry) => entry.kind === 'end')).toBeTrue();
    });

    it('panel view starts, goes on, goes back and ends the same way', async () => {
      await init(unlinked());
      shell.onSelectView('panel');
      expect(shell.getCurrentPanelId()).toBe('p1');
      await shell.navigateNext();
      await shell.navigateNext();
      expect(shell.getCurrentPanelId()).toBe('p3');
      await shell.navigateNext();
      expect(shell.getCurrentPanelId()).toBe('p3');
      await shell.navigatePrevious();
      expect(shell.getCurrentPanelId()).toBe('p2');
    });
  });

  describe('background', () => {
    it("is the work's page colour, only in scroll view", async () => {
      phone();
      const manifest = buildManifest('scroll') as unknown as { settings: Record<string, unknown> };
      manifest.settings['typography'] = { default_page_bg_color: '#fdf6e3' };
      await init(manifest as unknown as PanelWaveManifest);
      expect(shell.stripBackground).toBe('#fdf6e3');
      shell.onSelectView('panel');
      expect(shell.stripBackground).toBeNull();
    });
  });
});
