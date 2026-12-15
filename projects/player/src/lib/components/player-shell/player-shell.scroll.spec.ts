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
import type { PanelWaveManifest, PlayerViewChange } from '../../types';
import type { ScrollViewController } from '../../services/scroll-view.controller';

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

  beforeEach(() => {
    width = spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1920);
    height = spyOnProperty(window, 'innerHeight', 'get').and.returnValue(1080);
    localStorage.removeItem('pw-social');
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
          useValue: jasmine.createSpyObj('AudioEngineService', ['setMasterVolume', 'setRoleVolume', 'setMasterMuted', 'setRoleMuted']),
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

    it('leaves scroll view when it is no longer offered (stage mode)', async () => {
      await init(buildManifest('scroll'));
      expect(shell.viewMode).toBe('scroll');
      shell.stage = true;
      shell.ngOnChanges({ stage: { currentValue: true, previousValue: null, firstChange: false, isFirstChange: () => false } });
      expect(shell.viewMode).not.toBe('scroll');
      expect(shell.scrollViewAvailable).toBeFalse();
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
});
