/**
 * PlayerShellComponent reading features against REAL manifest / flow /
 * variable / paywall services: page format per screen, page view jumps from
 * thumbnails, the cover, chapter crossing, author autoplay timing and the
 * preload look-ahead. The template is overridden — these tests drive the
 * component class.
 */

import { TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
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
import { PreloadService } from '../../services/preload.service';
import type { PanelWaveManifest } from '../../types';

const placements = (ids: string[]) => ids.map((panelId, i) => ({ panelId, x: i * 0.5, y: 0, w: 0.5, h: 1 }));
const page = (id: string, format: string, ids: string[]) => ({
  id,
  readingOrder: ids,
  layout: { format, placements: placements(ids) },
});
const art = (assetId: string) => ({ layers: [{ id: `l-${assetId}`, kind: 'image', z: 0, assetId }] });

/**
 * Two chapters (c1: p1 → p2 → p3, c2: q1 → q2). Desktop pages hold one or two
 * panels, big-screen pages a whole chapter; the cover comes as the CMS
 * exports it (extras.cover with a direct url, meta.cover not in the catalog).
 */
const buildManifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.7.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-reader', title: { 'en-US': 'Reader' }, locales: ['en-US'], default_locale: 'en-US', cover: 'sha256-missing' },
    assets: {
      catalog: ['a1', 'a2', 'a3', 'b1', 'b2'].map((id) => ({
        id,
        category: 'image',
        variants: [
          { src: `https://cdn/${id}-1920.webp`, w: 1920, h: 1080 },
          { src: `https://cdn/${id}-400.webp`, w: 400, h: 225 },
        ],
      })),
    },
    extras: { cover: { id: 'cov', contentType: 'image', url: 'https://cdn/cover.jpg' } },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'One' },
        panels: { p1: { ...art('a1'), durationMs: 1200 }, p2: { ...art('a2'), durationMs: 800 }, p3: art('a3') },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3' }] },
        pages: [
          page('D1', 'desktop-landscape', ['p1', 'p2']),
          page('D2', 'desktop-landscape', ['p3']),
          page('B1', 'bigscreen-landscape', ['p1', 'p2', 'p3']),
        ],
      },
      {
        id: 'c2',
        title: { 'en-US': 'Two' },
        panels: { q1: { ...art('b1'), durationMs: 2000 }, q2: art('b2') },
        graph: { entry: 'q1', edges: [{ from: 'q1', to: 'q2' }] },
        pages: [page('D3', 'desktop-landscape', ['q1', 'q2']), page('B2', 'bigscreen-landscape', ['q1', 'q2'])],
      },
    ],
  }) as unknown as PanelWaveManifest;

describe('PlayerShellComponent reading features (real services)', () => {
  let shell: PlayerShellComponent;
  let screen: { w: number; h: number; dpr: number };

  const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
  };

  const init = async (): Promise<void> => {
    shell.ngOnInit();
    await flush();
  };

  const priv = () =>
    shell as unknown as {
      currentDwellMs(): number;
      autoplayDuration: number;
      startAutoplay(): void;
      stopAutoplay(): void;
    };

  const toPageView = (): void => {
    shell.onToggleView();
    expect(shell.viewMode).toBe('page');
  };

  beforeEach(() => {
    screen = { w: 1920, h: 1080, dpr: 1 };
    spyOnProperty(window, 'innerWidth', 'get').and.callFake(() => screen.w);
    spyOnProperty(window, 'innerHeight', 'get').and.callFake(() => screen.h);
    spyOnProperty(window, 'devicePixelRatio', 'get').and.callFake(() => screen.dpr);
    localStorage.removeItem('pw-social');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TranslationService, useValue: { setLanguage: () => undefined, instant: (k: string) => k } },
        {
          provide: TrackingService,
          useValue: { configure: () => undefined, setConsent: () => undefined, track: () => undefined, flushSync: () => undefined },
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
    shell.manifest = buildManifest();
    // Most cases start in panel view and switch on purpose; the default
    // start (cover, then page view) has its own describe below.
    shell.initialViewMode = 'panel';
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    shell.ngOnDestroy();
  });

  describe('page format per screen', () => {
    it('shows the big-screen pages on a 4K screen (150 % scaling)', async () => {
      screen = { w: 2560, h: 1440, dpr: 1.5 };
      await init();
      shell.hideCover();
      toPageView();
      expect(shell.activePageFormat).toBe('bigscreen-landscape');
      expect(shell.currentPage?.id).toBe('B1');
    });

    it('shows the desktop pages on a desktop screen', async () => {
      await init();
      shell.hideCover();
      toPageView();
      expect(shell.activePageFormat).toBe('desktop-landscape');
      expect(shell.currentPage?.id).toBe('D1');
      expect(shell.chapterPages(shell.currentChapter).map((p) => p.id)).toEqual(['D1', 'D2']);
    });

    it('switches the page sequence when the window changes size', async () => {
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c1', 'p3');
      toPageView();
      expect(shell.currentPage?.id).toBe('D2');

      screen = { w: 3840, h: 2160, dpr: 1 };
      shell.onWindowResize();
      expect(shell.currentPage?.id).toBe('B1');
    });

    it('honors the host pageFormat input', async () => {
      shell.pageFormat = 'bigscreen-landscape';
      await init();
      expect(shell.activePageFormat).toBe('bigscreen-landscape');
      shell.pageFormat = 'auto';
      shell.ngOnChanges({ pageFormat: new SimpleChange('bigscreen-landscape', 'auto', false) });
      expect(shell.activePageFormat).toBe('desktop-landscape');
    });
  });

  describe('canvas view per page format', () => {
    /** Chapter c2 on the infinite canvas; canvas view switched on for the given formats only. */
    const withCanvas = (formats: string[], pages = true): PanelWaveManifest => {
      const m = buildManifest() as unknown as {
        settings?: unknown;
        chapters: { canvas?: unknown; pages?: unknown }[];
      };
      m.settings = { outputPresets: Object.fromEntries(formats.map((f) => [f, { canvasView: true }])) };
      m.chapters[1].canvas = {
        placements: { q1: { x: 0, y: 0, w: 1024, h: 576 }, q2: { x: 1200, y: 0, w: 1024, h: 576 } },
      };
      if (!pages) m.chapters.forEach((c) => delete c.pages);
      return m as unknown as PanelWaveManifest;
    };

    it('keeps a format without canvasView out of canvas view (pages / panels instead)', async () => {
      shell.manifest = withCanvas(['bigscreen-landscape']);
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q1');
      expect(shell.activePageFormat).toBe('desktop-landscape');
      expect(shell.canvasViewAvailable).toBeFalse();
      expect(shell.viewMode).not.toBe('canvas');
    });

    it('opens the canvas chapter in canvas view in a format whose preset enables it', async () => {
      screen = { w: 3840, h: 2160, dpr: 1 };
      shell.manifest = withCanvas(['bigscreen-landscape']);
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q1');
      expect(shell.activePageFormat).toBe('bigscreen-landscape');
      expect(shell.canvasViewAvailable).toBeTrue();
      expect(shell.viewMode).toBe('canvas');
    });

    it('leaves canvas view when the screen changes to a format without it', async () => {
      screen = { w: 3840, h: 2160, dpr: 1 };
      shell.manifest = withCanvas(['bigscreen-landscape']);
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q1');
      expect(shell.viewMode).toBe('canvas');

      screen = { w: 1920, h: 1080, dpr: 1 };
      shell.onWindowResize();
      expect(shell.activePageFormat).toBe('desktop-landscape');
      expect(shell.canvasViewAvailable).toBeFalse();
      expect(shell.viewMode).not.toBe('canvas');
    });

    it('with no page formats at all, any preset with canvasView turns it on', async () => {
      shell.manifest = withCanvas(['bigscreen-landscape'], false);
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q1');
      expect(shell.activePageFormat).toBeNull();
      expect(shell.canvasViewAvailable).toBeTrue();
    });
  });

  describe('page view navigation', () => {
    it('a thumbnail opens the page that shows the panel', async () => {
      await init();
      shell.hideCover();
      toPageView();
      expect(shell.currentPage?.id).toBe('D1');

      shell.onThumbnailNavigate({ chapterId: 'c1', panelId: 'p3' });
      await flush();
      expect(shell.currentPage?.id).toBe('D2');

      shell.onThumbnailNavigate({ chapterId: 'c2', panelId: 'q2' });
      await flush();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.id).toBe('D3');
    });

    it('a TOC entry opens the page that shows the panel', async () => {
      await init();
      shell.hideCover();
      toPageView();
      shell.onTocNavigate({ chapterId: 'c1', panelId: 'p3' });
      await flush();
      expect(shell.currentPage?.id).toBe('D2');
    });

    it('turns from the last page of a chapter to the next chapter and back', async () => {
      await init();
      shell.hideCover();
      toPageView();
      await shell.navigateToNextPage();
      expect(shell.currentPage?.id).toBe('D2');
      await shell.navigateToNextPage();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.id).toBe('D3');
      await shell.navigateToPreviousPage();
      expect(shell.currentChapter?.id).toBe('c1');
      expect(shell.currentPage?.id).toBe('D2');
    });

    it('turns into a chapter whose first page carries the id of the page left (CMS ids restart per chapter)', async () => {
      // The CMS counts pg-B1, pg-B2, … per chapter: c1's only big-screen page
      // and c2's are both "B1". The page must still change with the chapter.
      const m = buildManifest();
      m.chapters[1].pages = [page('D3', 'desktop-landscape', ['q1', 'q2']), page('B1', 'bigscreen-landscape', ['q1', 'q2'])] as never;
      shell.manifest = m;
      screen = { w: 3840, h: 2160, dpr: 1 };
      await init();
      shell.hideCover();
      toPageView();
      expect(shell.currentPage?.id).toBe('B1');

      await shell.navigateToNextPage();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.layout?.placements?.map((p) => p.panelId)).toEqual(['q1', 'q2']);
      expect(shell.currentLocation).toEqual({ view: 'page', chapterId: 'c2', panelId: 'q1', pageId: 'B1' });

      await shell.navigateToPreviousPage();
      expect(shell.currentChapter?.id).toBe('c1');
      expect(shell.currentPage?.layout?.placements?.map((p) => p.panelId)).toEqual(['p1', 'p2', 'p3']);
    });

    it('reports a chapter crossing to the host even when the page id stays the same', async () => {
      const m = buildManifest();
      m.chapters[1].pages = [page('B1', 'bigscreen-landscape', ['q1', 'q2'])] as never;
      shell.manifest = m;
      screen = { w: 3840, h: 2160, dpr: 1 };
      await init();
      shell.hideCover();
      toPageView();
      const reported: (string | undefined)[] = [];
      shell.locationChange.subscribe((location) => reported.push(location.chapterId));
      shell.ngAfterViewChecked();
      await shell.navigateToNextPage();
      shell.ngAfterViewChecked();
      await flush();
      expect(reported).toEqual(['c1', 'c2']);
    });
  });

  describe('cover', () => {
    it('opens on the cover (CMS extras.cover link) when reading starts at the beginning', async () => {
      await init();
      expect(shell.coverUrl).toBe('https://cdn/cover.jpg');
      expect(shell.coverThumbUrl).toBe('https://cdn/cover.jpg');
      expect(shell.coverVisible).toBeTrue();
      expect(shell.getCurrentPanelId()).toBe('p1');
    });

    it('next leaves the cover for the first panel; previous on the first panel returns to it', async () => {
      await init();
      await shell.navigateNext();
      expect(shell.coverVisible).toBeFalse();
      expect(shell.getCurrentPanelId()).toBe('p1');
      await shell.navigatePrevious();
      expect(shell.coverVisible).toBeTrue();
    });

    it('page view: the cover comes before the first page', async () => {
      await init();
      toPageView();
      await shell.navigateToNextPage();
      expect(shell.coverVisible).toBeFalse();
      expect(shell.currentPage?.id).toBe('D1');
      await shell.navigateToPreviousPage();
      expect(shell.coverVisible).toBeTrue();
    });

    it('the thumbnail strip / TOC cover entry shows it; a panel jump hides it', async () => {
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q1');
      shell.onThumbnailNavigate({ chapterId: '', panelId: '', cover: true });
      expect(shell.coverVisible).toBeTrue();
      shell.onTocNavigate({ chapterId: 'c1', panelId: 'p2' });
      await flush();
      expect(shell.coverVisible).toBeFalse();
      shell.onTocNavigate({ chapterId: '', cover: true });
      expect(shell.coverVisible).toBeTrue();
    });

    it('warms the first panel’s artwork while the cover is shown', async () => {
      const add = spyOn(TestBed.inject(PreloadService), 'add');
      await init();
      expect(shell.coverVisible).toBeTrue();
      expect(add.calls.allArgs().map(([item]) => item.url)).toContain('https://cdn/a1-1920.webp');
    });

    it('shows the cover’s own seconds in the autoplay controls', async () => {
      await init();
      expect(shell.autoplaySecondsDisplay).toBe(5);
      shell.hideCover();
      expect(shell.autoplaySecondsDisplay).toBe(1.2);
    });

    it('is skipped for a host start position and with showCover off', async () => {
      shell.initialChapterId = 'c1';
      shell.initialPanelId = 'p2';
      await init();
      expect(shell.coverVisible).toBeFalse();

      shell.initialChapterId = shell.initialPanelId = undefined;
      shell.showCover = false;
      shell.manifest = buildManifest();
      await shell.reload();
      expect(shell.coverVisible).toBeFalse();
    });
  });

  describe('start: cover, then page view', () => {
    beforeEach(() => {
      shell.initialViewMode = undefined;
    });

    it('opens on the cover with the first page behind it', async () => {
      await init();
      expect(shell.coverVisible).toBeTrue();
      expect(shell.viewMode).toBe('page');
      expect(shell.currentPage?.id).toBe('D1');
      expect(shell.currentLocation.view).toBe('cover');
      shell.hideCover();
      expect(shell.currentLocation).toEqual({ view: 'page', chapterId: 'c1', panelId: 'p1', pageId: 'D1' });
    });

    it('resumes a bookmark behind the cover, on its page', async () => {
      localStorage.setItem('pw-social', JSON.stringify({ 'work-reader': { bookmark: { chapterId: 'c2', panelId: 'q2' } } }));
      await init();
      expect(shell.coverVisible).toBeTrue();
      expect(shell.currentPage?.id).toBe('D3');
    });

    it('a page link opens that page, without the cover', async () => {
      shell.initialPageId = 'D2';
      await init();
      expect(shell.coverVisible).toBeFalse();
      expect(shell.viewMode).toBe('page');
      expect(shell.currentPage?.id).toBe('D2');
    });

    it('a page link of another format opens the page showing the same panels', async () => {
      shell.initialPageId = 'B2'; // a big-screen page, read on a desktop screen
      await init();
      expect(shell.currentPage?.id).toBe('D3');
    });

    it('a page link with a chapter opens that chapter’s page (page ids restart per chapter)', async () => {
      // CMS friendly page ids (pg-A1, …) count per chapter: c2's pages are also "D1", "D2".
      const m = buildManifest();
      m.chapters[1].pages = [page('D1', 'desktop-landscape', ['q1']), page('D2', 'desktop-landscape', ['q2'])] as never;
      shell.manifest = m;
      shell.initialPageId = 'D2';
      shell.chapterScope = 'c2';
      await init();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.layout?.placements?.map((p) => p.panelId)).toEqual(['q2']);
    });

    it('a page link with a start chapter prefers that chapter’s page', async () => {
      const m = buildManifest();
      m.chapters[1].pages = [page('D1', 'desktop-landscape', ['q1']), page('D2', 'desktop-landscape', ['q2'])] as never;
      shell.manifest = m;
      shell.initialPageId = 'D2';
      shell.initialChapterId = 'c2';
      await init();
      expect(shell.currentChapter?.id).toBe('c2');
    });

    it('an older page link (pg-…) opens the page whose id now carries the chapter (ch1-pg-…)', async () => {
      const m = buildManifest();
      m.chapters[0].pages = [page('ch1-pg-D1', 'desktop-landscape', ['p1', 'p2']), page('ch1-pg-D2', 'desktop-landscape', ['p3'])] as never;
      m.chapters[1].pages = [page('ch2-pg-D1', 'desktop-landscape', ['q1', 'q2'])] as never;
      shell.manifest = m;
      shell.initialPageId = 'pg-D2';
      await init();
      expect(shell.currentChapter?.id).toBe('c1');
      expect(shell.currentPage?.id).toBe('ch1-pg-D2');

      shell.initialPageId = 'pg-D1';
      shell.chapterScope = 'c2';
      shell.manifest = buildManifest();
      (shell.manifest as PanelWaveManifest).chapters[0].pages = m.chapters[0].pages;
      (shell.manifest as PanelWaveManifest).chapters[1].pages = m.chapters[1].pages;
      await shell.reload();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.id).toBe('ch2-pg-D1');
    });

    it('a chapter-qualified page link (ch2-pg-…) opens that chapter’s page on an older export', async () => {
      const m = buildManifest();
      m.chapters[0].pages = [page('pg-D1', 'desktop-landscape', ['p1', 'p2', 'p3'])] as never;
      m.chapters[1].pages = [page('pg-D1', 'desktop-landscape', ['q1', 'q2'])] as never;
      shell.manifest = m;
      shell.initialPageId = 'ch2-pg-D1';
      await init();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentPage?.layout?.placements?.map((p) => p.panelId)).toEqual(['q1', 'q2']);
    });

    it('a panel link opens the panel in panel view (chapter looked up)', async () => {
      shell.initialPanelId = 'q2';
      await init();
      expect(shell.coverVisible).toBeFalse();
      expect(shell.viewMode).toBe('panel');
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.currentLocation).toEqual({ view: 'panel', chapterId: 'c2', panelId: 'q2' });
    });

    it('an unknown link falls back to the cover', async () => {
      shell.initialPageId = 'nope';
      await init();
      expect(shell.coverVisible).toBeTrue();
      expect(shell.viewMode).toBe('page');
    });
  });

  describe('share link', () => {
    beforeEach(() => {
      shell.initialViewMode = undefined;
    });

    it('links the current page in page view and the panel in panel view', async () => {
      await init();
      shell.hideCover();
      shell.onShare();
      const pageLink = new URL(shell.shareLink);
      expect(pageLink.searchParams.get('page')).toBe('D1');
      expect(pageLink.searchParams.get('panel')).toBeNull();

      shell.onToggleView(); // page -> panel
      shell.onShare();
      const panelLink = new URL(shell.shareLink);
      expect(panelLink.searchParams.get('panel')).toBe('p1');
      expect(panelLink.searchParams.get('page')).toBeNull();
    });

    it('uses the host share URL when given', async () => {
      shell.shareUrl = 'https://example.org/work';
      await init();
      shell.onShare();
      expect(shell.shareLink).toBe('https://example.org/work');
    });
  });

  describe('autoplay timing', () => {
    it("plays each panel for its authored durationMs (CMS timeline), else secondsPerPanel", async () => {
      await init();
      shell.hideCover();
      expect(shell.autoplayTiming).toBe('author');
      expect(priv().currentDwellMs()).toBe(1200);
      await shell.navigateToPanel('c1', 'p3'); // no durationMs
      expect(priv().currentDwellMs()).toBe(5000);
    });

    it('page view sums the authored times of the page’s panels', async () => {
      await init();
      shell.hideCover();
      toPageView();
      expect(priv().currentDwellMs()).toBe(2000); // 1200 + 800
    });

    it('a speed the reader picks replaces the author timing until they switch back', async () => {
      await init();
      shell.hideCover();
      shell.onSecondsPerPanelChange(3);
      expect(shell.autoplayTiming).toBe('manual');
      expect(priv().currentDwellMs()).toBe(3000);
      expect(shell.autoplaySecondsDisplay).toBe(3);

      shell.onAutoplayTimingChange('author');
      expect(priv().currentDwellMs()).toBe(1200);
      expect(shell.autoplaySecondsDisplay).toBe(1.2);
    });

    it('arms the timer with the authored time', async () => {
      await init();
      shell.hideCover();
      shell.autoplayEnabled = true;
      priv().startAutoplay();
      expect(priv().autoplayDuration).toBe(1200);
      priv().stopAutoplay();
    });

    describe('timed balloons (showAtMs)', () => {
      const timeBalloons = (): void => {
        const p1 = (shell.manifest as unknown as { chapters: { panels: Record<string, Record<string, unknown>> }[] })
          .chapters[0].panels['p1'];
        p1['speechBubbles'] = [
          { id: 'b1', text: { 'en-US': 'First' }, shape: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } },
          { id: 'b2', text: { 'en-US': 'Answer' }, shape: { x: 0.5, y: 0.1, w: 0.3, h: 0.2 }, showAtMs: 2500 },
        ];
      };

      it('keeps the panel until the last timed balloon has been readable for 2 s', async () => {
        timeBalloons();
        await init();
        shell.hideCover();
        shell.autoplayEnabled = true;
        priv().startAutoplay();
        expect(priv().autoplayDuration).toBe(4500); // 2500 + BUBBLE_READ_MS, longer than the authored 1200
        priv().stopAutoplay();
      });

      it('does not wait with speech off or reduced motion', async () => {
        timeBalloons();
        await init();
        shell.hideCover();
        shell.autoplayEnabled = true;
        // Set the flag directly: setSpeechEnabled() would persist the
        // preference in localStorage and leak into later specs.
        shell.speechEnabled = false;
        priv().startAutoplay();
        expect(priv().autoplayDuration).toBe(1200);

        shell.speechEnabled = true;
        shell.reducedMotion = true;
        priv().startAutoplay();
        expect(priv().autoplayDuration).toBe(1200);
        priv().stopAutoplay();
      });

      it('page view keeps the plain page dwell', async () => {
        timeBalloons();
        await init();
        shell.hideCover();
        toPageView();
        shell.autoplayEnabled = true;
        priv().startAutoplay();
        expect(priv().autoplayDuration).toBe(2000);
        priv().stopAutoplay();
      });
    });

    it('stops at the end of the work', async () => {
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c2', 'q2');
      shell.autoplayEnabled = true;
      await (shell as unknown as { autoplayAdvance(): Promise<void> }).autoplayAdvance();
      expect(shell.autoplayEnabled).toBeFalse();
    });
  });

  describe('chapter crossing', () => {
    it('next on a chapter’s last panel continues with the next chapter', async () => {
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c1', 'p3');
      await shell.navigateNext();
      expect(shell.currentChapter?.id).toBe('c2');
      expect(shell.getCurrentPanelId()).toBe('q1');
    });
  });

  describe('preload look-ahead', () => {
    it('panel view: the next panels in reading order, into the next chapter', async () => {
      await init();
      shell.hideCover();
      await shell.navigateToPanel('c1', 'p2');
      expect(shell.preloadTargets.map((t) => t.panelId)).toEqual(['p3', 'q1', 'q2']);
    });

    it('page view: the panels of the next pages, each with its share of the page width', async () => {
      await init();
      shell.hideCover();
      toPageView();
      expect(shell.preloadTargets.map((t) => t.panelId)).toEqual(['p3', 'q1', 'q2']);
      expect(shell.preloadTargets.every((t) => t.widthFraction === 0.5)).toBeTrue();
    });
  });
});
