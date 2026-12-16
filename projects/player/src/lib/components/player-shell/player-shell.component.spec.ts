/**
 * PlayerShellComponent auto-advance tests (video-panels concept §4.5 / §4.3.6).
 *
 * The shell is created with an empty template override (the full shell pulls
 * in translation/toolbar/modal trees irrelevant here) to test the autoplay
 * decision logic:
 * - panel view, video panel  → advance on media pass completion, no wall clock
 * - panel view, other panels → wall-clock durationMs/secondsPerPanel timer
 * - page view with on-view videos → advance on sequencer queue completion
 * - autoplay off → no navigation from video signals
 */

import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject } from 'rxjs';
import { PlayerShellComponent } from './player-shell.component';
import { PlayerStateService } from '../../services/player-state.service';
import { ManifestService } from '../../services/manifest.service';
import { VariableStoreService } from '../../services/variable-store.service';
import { FlowEngineService } from '../../services/flow-engine.service';
import { TranslationService } from '../../services/translation.service';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { BubbleVoiceService } from '../../services/bubble-voice.service';
import { PanelDescriptionService } from '../../services/panel-description.service';
import { PlayerEvent } from '../../types';
import type { Chapter, Panel, PanelWaveManifest, PlayerPreferences } from '../../types';

describe('PlayerShellComponent auto-advance', () => {
  let shell: PlayerShellComponent;
  let passComplete$: Subject<string>;
  let queueComplete$: Subject<void>;
  let sequencerMock: {
    queueComplete: unknown;
    start: jasmine.Spy;
    reset: jasmine.Spy;
    getStallTimeout: jasmine.Spy;
  };
  let trackingMock: {
    configure: jasmine.Spy;
    setConsent: jasmine.Spy;
    track: jasmine.Spy;
    setSessionId: jasmine.Spy;
    flushSync: jasmine.Spy;
    setChapterUuids: jasmine.Spy;
  };
  let manifest: Partial<PanelWaveManifest> | null;
  /** Whether the loaded work has sound effects (ManifestService.usesSfx). */
  let sfxWork: boolean;

  /** Access to the shell's private members under test. */
  const priv = () =>
    shell as unknown as {
      startAutoplay(): void;
      stopAutoplay(): void;
      subscribeToVideoSignals(): void;
      configureTracking(m: Partial<PanelWaveManifest> | null): void;
      sendSessionStart(): void;
      trackPanelView(panel: Panel, chapter: Chapter): void;
      analyticsPanelOrder: Map<string, number>;
      autoplayTimer?: unknown;
      pendingVideoPasses: Set<string>;
      videoWatchdogTimer?: unknown;
      updatePreloadTargets(): void;
      warmBehindCover(): void;
    };

  const videoPanel = (startMode: string): Panel =>
    ({
      durationMs: 1000,
      layers: [
        { kind: 'video', id: 'v1', assetId: 'a1', startMode },
        { kind: 'video', id: 'v2', assetId: 'a2', startMode },
      ],
    }) as unknown as Panel;

  const imagePanel = (): Panel =>
    ({
      durationMs: 1000,
      layers: [{ kind: 'image', id: 'img1', assetId: 'a3' }],
    }) as unknown as Panel;

  beforeEach(() => {
    jasmine.clock().install();
    passComplete$ = new Subject<string>();
    queueComplete$ = new Subject<void>();
    manifest = null;

    sequencerMock = {
      queueComplete: queueComplete$.asObservable(),
      start: jasmine.createSpy('sequencer.start'),
      reset: jasmine.createSpy('sequencer.reset'),
      // Mirrors VideoSequencerService.DEFAULT_STALL_TIMEOUT_MS (10s) — the
      // panel-view watchdog reuses this configurable knob as its grace
      // margin instead of a hardcoded number.
      getStallTimeout: jasmine.createSpy('sequencer.getStallTimeout').and.returnValue(10_000),
    };
    trackingMock = {
      configure: jasmine.createSpy('tracking.configure'),
      setConsent: jasmine.createSpy('tracking.setConsent'),
      track: jasmine.createSpy('tracking.track'),
      setSessionId: jasmine.createSpy('tracking.setSessionId'),
      flushSync: jasmine.createSpy('tracking.flushSync'),
      setChapterUuids: jasmine.createSpy('tracking.setChapterUuids'),
    };
    sfxWork = false;
    const manifestServiceMock = {
      getManifest: () => manifest,
      getAsset: () => null,
      usesSfx: () => sfxWork,
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerStateService, useValue: { getPreferences: () => ({}) } },
        { provide: BubbleVoiceService, useValue: { setEnabled: () => undefined, stopAll: () => undefined } },
        { provide: ManifestService, useValue: manifestServiceMock },
        { provide: VariableStoreService, useValue: {} },
        { provide: FlowEngineService, useValue: {} },
        { provide: TranslationService, useValue: {} },
        { provide: TrackingService, useValue: trackingMock },
        {
          provide: VideoControllerService,
          useValue: { passComplete$: passComplete$.asObservable() },
        },
        { provide: VideoSequencerService, useValue: sequencerMock },
      ],
    });
    // The full template pulls in the entire toolbar/modal/viewport tree —
    // irrelevant for the autoplay decision logic under test.
    TestBed.overrideComponent(PlayerShellComponent, {
      set: { template: '', imports: [] },
    });

    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
    priv().subscribeToVideoSignals();
  });

  afterEach(() => {
    // Prevent stray async autoplay restarts (navigateNext().then chains).
    shell.autoplayEnabled = false;
    priv().stopAutoplay();
    shell.ngOnDestroy();
    jasmine.clock().uninstall();
  });

  describe('panel view — video panels (§4.5)', () => {
    beforeEach(() => {
      shell.viewMode = 'panel';
      shell.autoplayEnabled = true;
      shell.currentPanel = videoPanel('on-view');
    });

    it('waits for media pass completion instead of a wall-clock timer', () => {
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeUndefined();
      expect(priv().pendingVideoPasses.has('v1')).toBeTrue();
      expect(priv().pendingVideoPasses.has('v2')).toBeTrue();
    });

    it('advances only after ALL on-view videos completed a pass (longest wins)', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();

      passComplete$.next('v1');
      expect(nav).not.toHaveBeenCalled();

      passComplete$.next('v2');
      expect(nav).toHaveBeenCalledTimes(1);
    });

    it('ignores pass completions from unrelated videos', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      passComplete$.next('other-video');
      passComplete$.next('other-video');
      expect(nav).not.toHaveBeenCalled();
    });

    it('does not advance when autoplay is off', () => {
      shell.autoplayEnabled = false;
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      passComplete$.next('v1');
      passComplete$.next('v2');
      expect(nav).not.toHaveBeenCalled();
    });

    it('treats panels with only on-click videos as wall-clock panels', () => {
      shell.currentPanel = videoPanel('on-click');
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeDefined();
      expect(priv().pendingVideoPasses.size).toBe(0);
    });

    it('treats video panels as wall-clock panels under reduced motion', () => {
      shell.reducedMotion = true;
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeDefined();
    });

    it('honours settings.ui start-mode defaults when the layer omits startMode', () => {
      manifest = {
        settings: { ui: { videoStartModeDefault: 'on-view' } },
      } as unknown as PanelWaveManifest;
      shell.currentPanel = {
        durationMs: 1000,
        layers: [{ kind: 'video', id: 'v1', assetId: 'a1' }],
      } as unknown as Panel;
      priv().startAutoplay();
      expect(priv().pendingVideoPasses.has('v1')).toBeTrue();
      expect(priv().autoplayTimer).toBeUndefined();
    });
  });

  describe('panel view — video watchdog fallback (§4.5 stall guard)', () => {
    // durationMs 1000 (videoPanel) + getStallTimeout() 10_000 = 11_000ms bound.
    const WATCHDOG_BOUND_MS = 11_000;

    beforeEach(() => {
      shell.viewMode = 'panel';
      shell.autoplayEnabled = true;
      shell.currentPanel = videoPanel('on-view');
    });

    it('force-advances once when no pass ever arrives (stalled/corrupt video)', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      expect(priv().videoWatchdogTimer).toBeDefined();

      jasmine.clock().tick(WATCHDOG_BOUND_MS - 1);
      expect(nav).not.toHaveBeenCalled();

      jasmine.clock().tick(1);
      expect(nav).toHaveBeenCalledTimes(1);
      expect(priv().pendingVideoPasses.size).toBe(0);

      // One stall-skip tracking event per still-pending video (v1, v2).
      expect(trackingMock.track).toHaveBeenCalledTimes(2);
      expect(trackingMock.track).toHaveBeenCalledWith(
        PlayerEvent.VIDEO_ENDED,
        jasmine.objectContaining({ assetId: 'a1', reason: 'stall-skip', trigger: 'view' })
      );
      expect(trackingMock.track).toHaveBeenCalledWith(
        PlayerEvent.VIDEO_ENDED,
        jasmine.objectContaining({ assetId: 'a2', reason: 'stall-skip', trigger: 'view' })
      );
    });

    it('cancels the watchdog once every pending video completes its pass (no double advance)', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();

      passComplete$.next('v1');
      passComplete$.next('v2');
      expect(nav).toHaveBeenCalledTimes(1);
      expect(priv().videoWatchdogTimer).toBeUndefined();

      // Even though the watchdog's original bound has long elapsed, it must
      // not fire a second, stale advance.
      jasmine.clock().tick(WATCHDOG_BOUND_MS + 5000);
      expect(nav).toHaveBeenCalledTimes(1);
      expect(trackingMock.track).not.toHaveBeenCalled();
    });

    it('tears down the watchdog when autoplay is toggled off', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      expect(priv().videoWatchdogTimer).toBeDefined();

      shell.onToggleAutoplay(); // was enabled → turns off, stops autoplay
      expect(priv().videoWatchdogTimer).toBeUndefined();

      jasmine.clock().tick(WATCHDOG_BOUND_MS + 1);
      expect(nav).not.toHaveBeenCalled();
      expect(trackingMock.track).not.toHaveBeenCalled();
    });

    it('clears the watchdog on destroy', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      expect(priv().videoWatchdogTimer).toBeDefined();

      shell.ngOnDestroy();
      expect(priv().videoWatchdogTimer).toBeUndefined();

      jasmine.clock().tick(WATCHDOG_BOUND_MS + 1);
      expect(nav).not.toHaveBeenCalled();
    });
  });

  describe('panel view — non-video panels (wall clock)', () => {
    beforeEach(() => {
      shell.viewMode = 'panel';
      shell.autoplayEnabled = true;
      shell.currentPanel = imagePanel();
    });

    it('advances after durationMs via the timer', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeDefined();

      jasmine.clock().tick(999);
      expect(nav).not.toHaveBeenCalled();
      jasmine.clock().tick(2);
      expect(nav).toHaveBeenCalledTimes(1);
    });

    it('is unaffected by video pass completions', () => {
      const nav = spyOn(shell, 'navigateNext').and.resolveTo();
      priv().startAutoplay();
      passComplete$.next('v1');
      expect(nav).not.toHaveBeenCalled();
    });

    describe('spoken panel descriptions (format 1.19)', () => {
      let descriptions: PanelDescriptionService;
      const speaking = (key: string | null): void =>
        (descriptions as unknown as { host: { speaking(key: string | null): void } }).host.speaking(key);
      const holdOn = (panelId: string | null): void => {
        (shell as unknown as { autoplayHeldByDescription: string | null }).autoplayHeldByDescription = panelId;
      };

      beforeEach(() => {
        descriptions = TestBed.inject(PanelDescriptionService);
        (shell as unknown as { subscribeToWidgets(): void }).subscribeToWidgets();
      });

      it('adds the description to the panel time: the panel time starts after it', () => {
        spyOn(descriptions, 'descriptionMs').and.returnValue(2000);
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(2999);
        expect(nav).not.toHaveBeenCalled();
        jasmine.clock().tick(2);
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('holds the advance while a description still speaks and advances when it ends', async () => {
        const isSpeaking = spyOn(descriptions, 'isSpeaking').and.returnValue(true);
        spyOn(shell, 'getCurrentPanelId').and.returnValue('p1');
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(1001);
        expect(nav).not.toHaveBeenCalled();

        isSpeaking.and.returnValue(false);
        speaking(null);
        await Promise.resolve();
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('does not advance again when the description stopped because the reader moved on', async () => {
        spyOn(shell, 'getCurrentPanelId').and.returnValue('p2');
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        holdOn('p1');
        speaking(null);
        await Promise.resolve();
        expect(nav).not.toHaveBeenCalled();
      });
    });

    describe('panel animations', () => {
      const animated = (animations: Panel['animations']): Panel => ({ ...imagePanel(), animations });
      const fade = [
        { layerId: 'l1', property: 'opacity' as const, timeMs: 0, value: 0 },
        { layerId: 'l1', property: 'opacity' as const, timeMs: 3000, value: 1 },
      ];

      it('stays on the panel until a longer animation has played', () => {
        shell.currentPanel = animated({ durationMs: 3000, keyframes: fade });
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();

        jasmine.clock().tick(2999); // dwell time (1 s) is long over
        expect(nav).not.toHaveBeenCalled();
        jasmine.clock().tick(2);
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('waits for a camera move as well', () => {
        shell.currentPanel = animated({ durationMs: 2500, endViewportRect: { x: 0, y: 0, w: 0.5, h: 0.5 } });
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(2499);
        expect(nav).not.toHaveBeenCalled();
        jasmine.clock().tick(2);
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('keeps the dwell time for a looping animation (it never ends)', () => {
        shell.currentPanel = animated({ durationMs: 3000, loop: true, keyframes: fade });
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(1001);
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('keeps the dwell time under reduced motion (the end state shows at once)', () => {
        shell.currentPanel = animated({ durationMs: 3000, keyframes: fade });
        shell.reducedMotion = true;
        const nav = spyOn(shell, 'navigateNext').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(1001);
        expect(nav).toHaveBeenCalledTimes(1);
      });

      it('keeps the dwell time in page view (several panels share the page) and turns the page', () => {
        shell.currentPanel = animated({ durationMs: 3000, keyframes: fade });
        shell.viewMode = 'page';
        const nav = spyOn(shell, 'navigateToNextPage').and.resolveTo();
        priv().startAutoplay();
        jasmine.clock().tick(1001);
        expect(nav).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('page view — queue completion coupling (§4.3.6)', () => {
    beforeEach(() => {
      shell.viewMode = 'page';
      shell.autoplayEnabled = true;
      shell.currentChapter = {
        id: 'ch',
        panels: { p1: videoPanel('on-view'), p2: imagePanel() },
        pages: [],
        graph: { entry: 'p1', edges: [] },
      } as never;
      shell.currentPage = {
        id: 'pg-1',
        layout: {
          format: 'x',
          placements: [
            { panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5 },
            { panelId: 'p2', x: 0.5, y: 0, w: 0.5, h: 0.5 },
          ],
        },
        readingOrder: ['p1', 'p2'],
      } as never;
    });

    it('suppresses the wall-clock timer when the page has on-view videos', () => {
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeUndefined();
    });

    it('advances to the next page when the video queue completes', () => {
      const nav = spyOn(shell, 'navigateToNextPage');
      priv().startAutoplay();
      queueComplete$.next();
      expect(nav).toHaveBeenCalledTimes(1);
    });

    it('does not navigate on queue completion when autoplay is off', () => {
      shell.autoplayEnabled = false;
      const nav = spyOn(shell, 'navigateToNextPage');
      queueComplete$.next();
      expect(nav).not.toHaveBeenCalled();
    });

    it('does not navigate on queue completion in panel view', () => {
      shell.viewMode = 'panel';
      const nav = spyOn(shell, 'navigateToNextPage');
      queueComplete$.next();
      expect(nav).not.toHaveBeenCalled();
    });

    it('keeps the wall-clock timer for pages without on-view videos', () => {
      shell.currentPage = {
        id: 'pg-2',
        layout: {
          format: 'x',
          placements: [{ panelId: 'p2', x: 0, y: 0, w: 1, h: 1 }],
        },
        readingOrder: ['p2'],
      } as never;
      priv().startAutoplay();
      expect(priv().autoplayTimer).toBeDefined();
    });
  });

  describe('view/page transitions drive the sequencer lifecycle', () => {
    it('starts the sequencer when switching to page view and resets when leaving', () => {
      shell.viewMode = 'panel';
      const panel = imagePanel();
      shell.currentChapter = {
        id: 'ch',
        panels: { p1: panel },
        // findPageContainingPanel needs a page containing the current panel.
        pages: [
          {
            id: 'pg',
            layout: {
              format: 'x',
              placements: [{ panelId: 'p1', x: 0, y: 0, w: 1, h: 1 }],
            },
            readingOrder: ['p1'],
          },
        ],
        graph: { entry: 'p1', edges: [] },
      } as never;
      shell.currentPanel = panel;

      shell.onToggleView();
      expect(shell.viewMode).toBe('page');
      expect(sequencerMock.start).toHaveBeenCalled();

      shell.onToggleView();
      expect(shell.viewMode).toBe('panel');
      expect(sequencerMock.reset).toHaveBeenCalled();
    });

    it('passes the page timeline with each panel dwell time to the sequencer', () => {
      shell.viewMode = 'panel';
      const video = videoPanel('on-view');
      const image = { ...imagePanel(), durationMs: 4000 };
      shell.currentChapter = {
        id: 'ch',
        panels: { v: video, i: image },
        pages: [
          {
            id: 'pg',
            layout: {
              format: 'x',
              placements: [
                { panelId: 'v', x: 0, y: 0, w: 0.5, h: 1 },
                { panelId: 'i', x: 0.5, y: 0, w: 0.5, h: 1 },
              ],
            },
            readingOrder: ['v', 'i'],
          },
        ],
        graph: { entry: 'v', edges: [] },
      } as never;
      shell.currentPanel = video;
      shell.onToggleView();
      const timeline = sequencerMock.start.calls.mostRecent().args[0] as { panelId: string; holdMs: number }[];
      expect(timeline.map((entry) => entry.panelId)).toEqual(['v', 'i']);
      expect(timeline[1].holdMs).toBe(4000);
    });
  });

  describe('sound effects: the sounds of the panels ahead', () => {
    let warm: jasmine.Spy;
    let panels: Record<string, Panel>;

    beforeEach(() => {
      warm = spyOn(TestBed.inject(PanelAudioService), 'warmPanels');
      panels = { p1: imagePanel(), p2: imagePanel(), p3: imagePanel(), p4: imagePanel() };
      shell.currentChapter = {
        id: 'ch',
        panels,
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3' }, { from: 'p3', to: 'p4' }] },
      } as never;
      shell.currentPanel = panels['p1'];
      shell.viewMode = 'panel';
    });

    it('fetches the sounds of the next two panels in reading order', () => {
      sfxWork = true;
      priv().updatePreloadTargets();
      expect(warm).toHaveBeenCalledTimes(1);
      expect(warm.calls.mostRecent().args[0]).toEqual([panels['p2'], panels['p3']]);
    });

    it('includes the current panel while the cover is up (its sounds have not started)', () => {
      sfxWork = true;
      shell.coverVisible = true;
      priv().warmBehindCover();
      expect(warm.calls.mostRecent().args[0]).toEqual([panels['p1'], panels['p2']]);
    });

    it('does nothing for a work without sound effects, or when the work turns preloading off', () => {
      priv().updatePreloadTargets();
      expect(warm).not.toHaveBeenCalled();
      sfxWork = true;
      manifest = { settings: { preload: { strategy: 'none' } } } as never;
      priv().updatePreloadTargets();
      expect(warm).not.toHaveBeenCalled();
    });
  });

  describe('double-click switches between page and panel view', () => {
    const page = {
      id: 'pg',
      layout: {
        format: 'x',
        placements: [
          { panelId: 'p1', x: 0, y: 0, w: 0.5, h: 1 },
          { panelId: 'p2', x: 0.5, y: 0, w: 0.5, h: 1 },
        ],
      },
      readingOrder: ['p1', 'p2'],
    };

    beforeEach(() => {
      const p1 = imagePanel();
      shell.currentChapter = {
        id: 'ch',
        panels: { p1, p2: imagePanel() },
        pages: [page],
        graph: { entry: 'p1', edges: [] },
      } as never;
      shell.currentPanel = p1;
    });

    it('opens the double-clicked panel large in panel view', () => {
      shell.viewMode = 'page';
      shell.currentPage = page as never;
      const nav = spyOn(shell, 'navigateToPanel').and.resolveTo();
      shell.onPanelDoubleClick('p2');
      expect(shell.viewMode).toBe('panel');
      expect(nav).toHaveBeenCalledWith('ch', 'p2');
    });

    it('does not navigate when the double-clicked panel is already current', () => {
      shell.viewMode = 'page';
      shell.currentPage = page as never;
      const nav = spyOn(shell, 'navigateToPanel').and.resolveTo();
      shell.onPanelDoubleClick('p1');
      expect(shell.viewMode).toBe('panel');
      expect(nav).not.toHaveBeenCalled();
    });

    it('ignores a double-click on empty page space', () => {
      shell.viewMode = 'page';
      shell.onPanelDoubleClick(null);
      expect(shell.viewMode).toBe('page');
    });

    it('goes back to the page from panel view', () => {
      shell.viewMode = 'panel';
      shell.onPanelDoubleClick('p1');
      expect(shell.viewMode).toBe('page');
      expect(shell.currentPage?.id).toBe('pg');
    });
  });

  describe('viewport arrows', () => {
    it('turn pages in page view and move panels in panel view', () => {
      const nextPage = spyOn(shell, 'navigateToNextPage').and.resolveTo();
      const prevPage = spyOn(shell, 'navigateToPreviousPage').and.resolveTo();
      const next = spyOn(shell, 'navigateNext').and.resolveTo();
      const prev = spyOn(shell, 'navigatePrevious').and.resolveTo();
      shell.viewMode = 'page';
      shell.onViewportNext();
      shell.onViewportPrevious();
      expect(nextPage).toHaveBeenCalledTimes(1);
      expect(prevPage).toHaveBeenCalledTimes(1);
      shell.viewMode = 'panel';
      shell.onViewportNext();
      shell.onViewportPrevious();
      expect(next).toHaveBeenCalledTimes(1);
      expect(prev).toHaveBeenCalledTimes(1);
    });
  });

  describe('keyboard while a dialog is open', () => {
    const key = (k: string, target: EventTarget = document.body): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'target', { value: target });
      return event;
    };

    it('Escape closes the open dialog and keeps the toolbar', () => {
      shell.toolbarVisible = true;
      shell.languageModalVisible = true;
      shell.handleKeyboard(key('Escape'));
      expect(shell.languageModalVisible).toBeFalse();
      expect(shell.toolbarVisible).toBeTrue();
    });

    it('closes nested dialogs one Escape at a time (top first)', () => {
      shell.settingsVisible = true;
      shell.actionModalVisible = true;
      shell.handleKeyboard(key('Escape'));
      expect(shell.actionModalVisible).toBeFalse();
      expect(shell.settingsVisible).toBeTrue();
      shell.handleKeyboard(key('Escape'));
      expect(shell.settingsVisible).toBeFalse();
    });

    it('arrow keys do not navigate the story behind a dialog', () => {
      const next = spyOn(shell, 'navigateNext').and.resolveTo();
      shell.tocVisible = true;
      shell.handleKeyboard(key('ArrowRight'));
      expect(next).not.toHaveBeenCalled();
      shell.tocVisible = false;
      shell.handleKeyboard(key('ArrowRight'));
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('story keys do nothing while the paywall or the age gate is open', () => {
      const next = spyOn(shell, 'navigateNext').and.resolveTo();
      const prev = spyOn(shell, 'navigatePrevious').and.resolveTo();
      shell.toolbarVisible = false;
      for (const blocker of ['paywallVisible', 'ageGateVisible'] as const) {
        shell[blocker] = true;
        shell.handleKeyboard(key('ArrowRight'));
        shell.handleKeyboard(key('ArrowLeft'));
        shell.handleKeyboard(key('t'));
        shell.onSwipe('left');
        shell[blocker] = false;
      }
      expect(next).not.toHaveBeenCalled();
      expect(prev).not.toHaveBeenCalled();
      expect(shell.toolbarVisible).toBeFalse();
    });

    it('arrow keys inside a select (age gate birth date) never reach the story', () => {
      const next = spyOn(shell, 'navigateNext').and.resolveTo();
      shell.handleKeyboard(key('ArrowRight', document.createElement('select')));
      expect(next).not.toHaveBeenCalled();
    });

    it('an Escape that a dialog already handled does not hide the toolbar', () => {
      shell.toolbarVisible = true;
      const host = document.createElement('pw-toc-overlay');
      const event = key('Escape', host);
      spyOn(event, 'composedPath').and.returnValue([host, document.body, document, window]);
      shell.handleKeyboard(event);
      expect(shell.toolbarVisible).toBeTrue();

      shell.handleKeyboard(key('Escape'));
      expect(shell.toolbarVisible).toBeFalse();
    });
  });

  describe('tracking configuration from the manifest', () => {
    it('configures consent, whitelist and endpoint', () => {
      priv().configureTracking({
        tracking: {
          enabled: true,
          consent: { required: true, defaultOptIn: true },
          eventWhitelist: ['videoPlay'],
          endpoint: 'https://t.example/collect',
        },
      } as unknown as PanelWaveManifest);

      expect(trackingMock.configure).toHaveBeenCalledWith({
        consentRequired: true,
        eventWhitelist: ['videoPlay'],
        endpoint: 'https://t.example/collect',
      });
      expect(trackingMock.setConsent).toHaveBeenCalledWith(true);
    });

    it('does not grant consent without defaultOptIn', () => {
      priv().configureTracking({
        tracking: { enabled: true, consent: { required: true, defaultOptIn: false } },
      } as unknown as PanelWaveManifest);
      expect(trackingMock.setConsent).not.toHaveBeenCalled();
    });

    it('does nothing without a tracking section', () => {
      priv().configureTracking(null);
      expect(trackingMock.configure).not.toHaveBeenCalled();
    });
  });

  describe('analytics session instrumentation', () => {
    /** Two-chapter manifest: ch1 p1→p2, ch2 p3→p4 (p4 = end of work). */
    const analyticsManifest = (): PanelWaveManifest =>
      ({
        tracking: { enabled: true, consent: { required: false } },
        chapters: [
          {
            id: 'ch1',
            panels: { p1: { layers: [] }, p2: { layers: [] } },
            graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }] },
          },
          {
            id: 'ch2',
            panels: { p3: { layers: [] }, p4: { layers: [] } },
            graph: { entry: 'p3', edges: [{ from: 'p3', to: 'p4' }] },
          },
        ],
      }) as unknown as PanelWaveManifest;

    beforeEach(() => {
      TestBed.inject(FlowEngineService).getEntry = ((graph: { entry: string }) =>
        graph.entry) as never;
    });

    it('emits session_start with device, locale and the cross-chapter panel count', () => {
      manifest = analyticsManifest();
      priv().configureTracking(manifest);
      // Held until the opening view is known (format 1.20 `initialView`).
      expect(trackingMock.track).not.toHaveBeenCalledWith('session_start', jasmine.anything());
      priv().sendSessionStart();

      expect(trackingMock.track).toHaveBeenCalledWith(
        'session_start',
        jasmine.objectContaining({ totalPanels: 4, locale: shell.locale, initialView: shell.viewMode })
      );
      // BFS reading order across chapters: p1, p2, p3, p4
      expect(priv().analyticsPanelOrder.get('p1')).toBe(1);
      expect(priv().analyticsPanelOrder.get('p4')).toBe(4);
    });

    it('adds the host trackingContext (embedHost) to session_start', () => {
      manifest = analyticsManifest();
      shell.trackingContext = { embedHost: 'https://course.example' };
      priv().configureTracking(manifest);
      priv().sendSessionStart();
      expect(trackingMock.track).toHaveBeenCalledWith(
        'session_start',
        jasmine.objectContaining({ embedHost: 'https://course.example', totalPanels: 4 })
      );
    });

    it('hands the CMS chapter uuids to the tracking service', () => {
      manifest = analyticsManifest();
      (manifest!.chapters![1] as { chapterId?: string }).chapterId = '7c1e0000-0000-4000-8000-000000000002';
      priv().configureTracking(manifest);
      expect(trackingMock.setChapterUuids).toHaveBeenCalledWith({ ch2: '7c1e0000-0000-4000-8000-000000000002' });
    });

    it('tracks panel_view with panelOrder and work_complete only on the final panel', () => {
      manifest = analyticsManifest();
      priv().configureTracking(manifest);
      trackingMock.track.calls.reset();

      const ch1 = (manifest as never as { chapters: Chapter[] }).chapters[0];
      const ch2 = (manifest as never as { chapters: Chapter[] }).chapters[1];

      priv().trackPanelView(ch1.panels['p2'], ch1);
      expect(trackingMock.track).toHaveBeenCalledWith('panel_view', {
        panelId: 'p2',
        chapterId: 'ch1',
        panelOrder: 2,
        view: shell.viewMode,
      });
      // p2 has no outgoing edges but ch1 is not the last chapter
      expect(trackingMock.track).not.toHaveBeenCalledWith(
        'work_complete',
        jasmine.anything()
      );

      priv().trackPanelView(ch2.panels['p4'], ch2);
      expect(trackingMock.track).toHaveBeenCalledWith('work_complete', {
        panelId: 'p4',
        chapterId: 'ch2',
      });
    });

    it('deduplicates immediate re-emissions of the same panel', () => {
      manifest = analyticsManifest();
      priv().configureTracking(manifest);
      trackingMock.track.calls.reset();

      const ch1 = (manifest as never as { chapters: Chapter[] }).chapters[0];
      priv().trackPanelView(ch1.panels['p1'], ch1);
      priv().trackPanelView(ch1.panels['p1'], ch1);

      expect(trackingMock.track).toHaveBeenCalledTimes(1);
    });

    it('emits session_end and beacon-flushes exactly once on destroy', () => {
      manifest = analyticsManifest();
      priv().configureTracking(manifest);

      shell.ngOnDestroy();
      shell.ngOnDestroy();

      const endCalls = trackingMock.track.calls
        .allArgs()
        .filter((args) => args[0] === 'session_end');
      expect(endCalls.length).toBe(1);
      expect(trackingMock.flushSync).toHaveBeenCalledTimes(1);
    });
  });
});

describe('PlayerShellComponent audio / SFX / speech toggles', () => {
  let shell: PlayerShellComponent;
  let engine: jasmine.SpyObj<AudioEngineService>;
  let panelAudio: jasmine.SpyObj<PanelAudioService>;
  let bubbleVoice: jasmine.SpyObj<BubbleVoiceService>;
  let descriptions: jasmine.SpyObj<PanelDescriptionService>;
  let tracking: { track: jasmine.Spy };
  let manifest: Partial<PanelWaveManifest> | null;
  let prefs: PlayerPreferences;
  let explicit: Set<string>;
  let stateMock: {
    getPreferences: () => PlayerPreferences;
    hasPersistedPreference: (key: string) => boolean;
    updatePreference: jasmine.Spy;
    updatePreferences: jasmine.Spy;
    setCurrentPanel: jasmine.Spy;
    currentPanel$: unknown;
    locale$: unknown;
  };

  const priv = () =>
    shell as unknown as {
      initializeAudioPreferences(m: Partial<PanelWaveManifest> | null): void;
      refreshResolvedPanels(): void;
      stopAutoplay(): void;
    };

  beforeEach(() => {
    manifest = null;
    explicit = new Set<string>();
    prefs = {
      speech: true,
      audio: true,
      sfx: true,
      voices: true,
      autoplay: false,
      secondsPerPanel: 5,
      mangaMode: false,
      reducedMotion: false,
      highContrast: false,
      masterVolume: 0.7,
      sfxVolume: 0.4,
    };
    stateMock = {
      getPreferences: () => prefs,
      hasPersistedPreference: (key: string) => explicit.has(key),
      updatePreference: jasmine.createSpy('state.updatePreference').and.callFake(
        (key: keyof PlayerPreferences, value: unknown) => {
          prefs = { ...prefs, [key]: value };
          explicit.add(key);
        }
      ),
      updatePreferences: jasmine.createSpy('state.updatePreferences').and.callFake(
        (patch: Partial<PlayerPreferences>) => {
          prefs = { ...prefs, ...patch };
          Object.keys(patch).forEach((k) => explicit.add(k));
        }
      ),
      setCurrentPanel: jasmine.createSpy('state.setCurrentPanel'),
      currentPanel$: new Subject(),
      locale$: new Subject(),
    };
    engine = jasmine.createSpyObj<AudioEngineService>('AudioEngineService', [
      'setMasterVolume',
      'setRoleVolume',
      'setMasterMuted',
      'setMediaMuted',
      'setRoleMuted',
    ]);
    panelAudio = jasmine.createSpyObj<PanelAudioService>('PanelAudioService', [
      'syncPanel',
      'stopAll',
    ]);
    bubbleVoice = jasmine.createSpyObj<BubbleVoiceService>('BubbleVoiceService', ['setEnabled', 'stopAll', 'attach', 'replay']);
    descriptions = jasmine.createSpyObj<PanelDescriptionService>(
      'PanelDescriptionService',
      ['setEnabled', 'setCurrentPanel', 'stopAll', 'descriptionMs', 'isSpeaking'],
      { speaking$: new Subject<string | null>() }
    );
    tracking = { track: jasmine.createSpy('tracking.track') };

    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerStateService, useValue: stateMock },
        { provide: ManifestService, useValue: { getManifest: () => manifest } },
        { provide: VariableStoreService, useValue: {} },
        { provide: FlowEngineService, useValue: {} },
        { provide: TranslationService, useValue: {} },
        { provide: TrackingService, useValue: tracking },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
        {
          provide: VideoSequencerService,
          useValue: {
            queueComplete: new Subject(),
            start: jasmine.createSpy('start'),
            reset: jasmine.createSpy('reset'),
            getStallTimeout: () => 10_000,
          },
        },
        { provide: AudioEngineService, useValue: engine },
        { provide: PanelAudioService, useValue: panelAudio },
        { provide: BubbleVoiceService, useValue: bubbleVoice },
        { provide: PanelDescriptionService, useValue: descriptions },
      ],
    });
    TestBed.overrideComponent(PlayerShellComponent, {
      set: { template: '', imports: [] },
    });
    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    priv().stopAutoplay();
  });

  describe('initial state', () => {
    it('seeds the toggles from settings.ui defaults when the reader has not chosen', () => {
      manifest = {
        settings: { ui: { audioDefault: false, sfxDefault: false, speechDefault: true, voicesDefault: false } },
      } as Partial<PanelWaveManifest>;

      priv().initializeAudioPreferences(manifest);

      expect(shell.audioEnabled).toBe(false);
      expect(shell.sfxEnabled).toBe(false);
      expect(shell.speechEnabled).toBe(true);
      expect(shell.voicesEnabled).toBe(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('ambient', true);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(true);
      expect(engine.setMasterMuted).not.toHaveBeenCalledWith(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('sfx', true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', true);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(false);
      // Stored volumes reach the mixer independently of the mute flags.
      expect(engine.setMasterVolume).toHaveBeenCalledWith(0.7);
      expect(engine.setRoleVolume).toHaveBeenCalledWith('sfx', 0.4);
    });

    it('defaults every toggle to on without ui settings', () => {
      priv().initializeAudioPreferences(null);

      expect(shell.audioEnabled).toBe(true);
      expect(shell.sfxEnabled).toBe(true);
      expect(shell.speechEnabled).toBe(true);
      // Voices are the exception: off unless the work sets voicesDefault.
      expect(shell.voicesEnabled).toBe(false);
      expect(engine.setMasterMuted).toHaveBeenCalledWith(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', false);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', true);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(false);
    });

    it('a work with spoken lines turns the voices on through voicesDefault', () => {
      manifest = { settings: { ui: { voicesDefault: true } } } as Partial<PanelWaveManifest>;

      priv().initializeAudioPreferences(manifest);

      expect(shell.voicesEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', false);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(true);
    });

    it('spoken panel descriptions are off unless the work sets descriptionsDefault (format 1.19)', () => {
      priv().initializeAudioPreferences(null);
      expect(shell.descriptionsEnabled).toBe(false);
      expect(descriptions.setEnabled).toHaveBeenCalledWith(false);
      // Any audio of role description (a panel's, a timeline track's) is silent while off.
      expect(engine.setRoleMuted).toHaveBeenCalledWith('description', true);

      priv().initializeAudioPreferences({ settings: { ui: { descriptionsDefault: true } } } as Partial<PanelWaveManifest>);
      expect(shell.descriptionsEnabled).toBe(true);
      expect(descriptions.setEnabled).toHaveBeenCalledWith(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('description', false);
    });

    it('a Describe-panels choice the reader made wins over descriptionsDefault', () => {
      explicit.add('descriptions');
      prefs = { ...prefs, descriptions: false };
      priv().initializeAudioPreferences({ settings: { ui: { descriptionsDefault: true } } } as Partial<PanelWaveManifest>);
      expect(shell.descriptionsEnabled).toBe(false);
    });

    it('offers the Describe-panels toggle only when the work asks for it (ui.controls.showDescriptionsToggle)', () => {
      expect(shell.descriptionsToggleOffered).toBe(false);
      manifest = { ui: { controls: { showDescriptionsToggle: true } } } as Partial<PanelWaveManifest>;
      expect(shell.descriptionsToggleOffered).toBe(true);
    });

    it('a preference the reader set wins over the work default', () => {
      manifest = { settings: { ui: { audioDefault: false } } } as Partial<PanelWaveManifest>;
      explicit.add('audio');
      prefs = { ...prefs, audio: true };

      priv().initializeAudioPreferences(manifest);

      expect(shell.audioEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', false);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(false);
    });
  });

  describe('toolbar toggles', () => {
    it('Audio toggles music, ambience and the sound outside the buses, persists and tracks', () => {
      shell.onToggleAudio();

      expect(shell.audioEnabled).toBe(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('ambient', true);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(true);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('audio', false);
      expect(tracking.track).toHaveBeenCalledWith('audio_toggle', { enabled: false });

      shell.onToggleAudio();

      expect(shell.audioEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('ambient', false);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(false);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('audio', true);
    });

    it('Audio off leaves voices, sound effects and descriptions to their own toggles', () => {
      // Regression: Audio muted the master output, so with Audio off the
      // voices stayed silent although the Voices toggle showed on.
      shell.voicesEnabled = true;
      shell.descriptionsEnabled = true;
      shell.onToggleAudio();

      expect(engine.setMasterMuted).not.toHaveBeenCalledWith(true);
      expect(engine.setMasterMuted).toHaveBeenCalledWith(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('sfx', false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('description', false);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(true);
      expect(engine.setRoleMuted).not.toHaveBeenCalledWith('voiceover', true);
    });

    it('SFX toggles only the sfx bus', () => {
      shell.onToggleSfx();

      expect(shell.sfxEnabled).toBe(false);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('sfx', true);
      expect(engine.setMasterMuted).toHaveBeenCalledWith(false);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('sfx', false);
      expect(tracking.track).toHaveBeenCalledWith('sfx_toggle', { enabled: false });
    });

    it('Speech only hides the balloons; the voiceover bus follows Voices', () => {
      shell.voicesEnabled = true;
      shell.onToggleSpeech();

      expect(shell.speechEnabled).toBe(false);
      expect(shell.voicesEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', false);
      expect(engine.setRoleMuted).not.toHaveBeenCalledWith('voiceover', true);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('speech', false);
      expect(tracking.track).toHaveBeenCalledWith('speech_toggle', { enabled: false });
    });

    it('Voices gates the voiceover bus and the spoken lines, persists and tracks', () => {
      shell.voicesEnabled = true;
      shell.onToggleVoices();

      expect(shell.voicesEnabled).toBe(false);
      expect(shell.speechEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', true);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(false);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('voices', false);
      expect(tracking.track).toHaveBeenCalledWith('voices_toggle', { enabled: false });

      shell.onToggleVoices();

      expect(shell.voicesEnabled).toBe(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', false);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(true);
    });

    it('Describe panels switches the spoken descriptions, persists and tracks', () => {
      shell.onToggleDescriptions();

      expect(shell.descriptionsEnabled).toBe(true);
      expect(descriptions.setEnabled).toHaveBeenCalledWith(true);
      expect(stateMock.updatePreference).toHaveBeenCalledWith('descriptions', true);
      expect(tracking.track).toHaveBeenCalledWith('descriptions_toggle', { enabled: true });
      // The Voices toggle is not involved: voices stay off, the voiceover bus muted.
      expect(shell.voicesEnabled).toBe(false);
      expect(engine.setRoleMuted).not.toHaveBeenCalledWith('voiceover', false);

      shell.onToggleDescriptions();
      expect(descriptions.setEnabled).toHaveBeenCalledWith(false);
    });

    it('setting the same value again is a no-op', () => {
      shell.setAudioEnabled(true);

      expect(engine.setMasterMuted).not.toHaveBeenCalled();
      expect(stateMock.updatePreference).not.toHaveBeenCalled();
    });
  });

  describe('settings modal', () => {
    it('opening snapshots the current toggle states for the Preferences tab', () => {
      shell.variableDefinitions = [];
      shell.onToggleAudio();
      shell.secondsPerPanel = 7;

      shell.onOpenSettings();

      expect(shell.settingsPreferences).toEqual(
        jasmine.objectContaining({ audio: false, sfx: true, speech: true, voices: false, descriptions: false, secondsPerPanel: 7 })
      );
    });

    it('save applies Describe panels when the modal offers it', () => {
      shell.onPreferencesChange({
        speech: true,
        audio: true,
        sfx: true,
        voices: false,
        descriptions: true,
        autoplay: false,
        secondsPerPanel: 5,
        mangaMode: false,
        reducedMotion: false,
        highContrast: false,
      });
      expect(shell.descriptionsEnabled).toBe(true);
      expect(descriptions.setEnabled).toHaveBeenCalledWith(true);
    });

    it('save applies audio/sfx/speech/voices, timing and persists the rest', () => {
      shell.onPreferencesChange({
        speech: false,
        audio: false,
        sfx: true,
        voices: false,
        autoplay: false,
        secondsPerPanel: 9,
        mangaMode: true,
        reducedMotion: false,
        highContrast: true,
      });

      expect(shell.audioEnabled).toBe(false);
      expect(shell.speechEnabled).toBe(false);
      expect(shell.sfxEnabled).toBe(true);
      expect(shell.voicesEnabled).toBe(false);
      expect(shell.secondsPerPanel).toBe(9);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('music', true);
      expect(engine.setMediaMuted).toHaveBeenCalledWith(true);
      expect(engine.setRoleMuted).toHaveBeenCalledWith('voiceover', true);
      expect(bubbleVoice.setEnabled).toHaveBeenCalledWith(false);
      expect(stateMock.updatePreferences).toHaveBeenCalledWith(
        jasmine.objectContaining({ mangaMode: true, highContrast: true, secondsPerPanel: 9 })
      );
    });
  });

  describe('panel audio', () => {
    it('hands the effective panel and variable context to PanelAudioService', () => {
      const panel = { layers: [] } as unknown as Panel;
      shell.currentChapter = {
        id: 'c1',
        panels: { p1: panel },
        graph: { entry: 'p1', edges: [] },
      } as unknown as Chapter;
      shell.currentPanel = panel;

      priv().refreshResolvedPanels();

      expect(panelAudio.syncPanel).toHaveBeenCalled();
      const args = panelAudio.syncPanel.calls.mostRecent().args;
      expect(args[0]).toBe('p1');
      expect(args[1]).toBe(panel);
      // Only the current panel is described (format 1.19).
      expect(descriptions.setCurrentPanel).toHaveBeenCalledWith('p1');
    });

    it('describes no panel under the cover', () => {
      const panel = { layers: [] } as unknown as Panel;
      shell.currentChapter = { id: 'c1', panels: { p1: panel }, graph: { entry: 'p1', edges: [] } } as unknown as Chapter;
      shell.currentPanel = panel;
      shell.coverVisible = true;

      priv().refreshResolvedPanels();

      expect(descriptions.setCurrentPanel).toHaveBeenCalledWith(undefined);
    });

    it('stops panel audio on destroy', () => {
      shell.ngOnDestroy();

      expect(panelAudio.stopAll).toHaveBeenCalled();
      expect(descriptions.stopAll).toHaveBeenCalled();
    });
  });
});

describe('PlayerShellComponent reduced motion', () => {
  let shell: PlayerShellComponent;
  let prefs$: BehaviorSubject<Partial<PlayerPreferences>>;
  let mediaListener: ((e: MediaQueryListEvent) => void) | null;
  let mediaMatches: boolean;

  const watch = () => (shell as unknown as { watchReducedMotion(): void }).watchReducedMotion();

  beforeEach(() => {
    prefs$ = new BehaviorSubject<Partial<PlayerPreferences>>({ reducedMotion: false });
    mediaListener = null;
    mediaMatches = false;
    spyOn(window, 'matchMedia').and.callFake(
      (query: string) =>
        ({
          matches: mediaMatches,
          media: query,
          addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => (mediaListener = cb),
          removeEventListener: () => (mediaListener = null),
        }) as unknown as MediaQueryList
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerStateService, useValue: { preferences$: prefs$, getPreferences: () => prefs$.value } },
        { provide: BubbleVoiceService, useValue: { setEnabled: () => undefined, stopAll: () => undefined } },
        { provide: ManifestService, useValue: { getManifest: () => null } },
        { provide: VariableStoreService, useValue: {} },
        { provide: FlowEngineService, useValue: {} },
        { provide: TranslationService, useValue: {} },
        { provide: TrackingService, useValue: { track: () => undefined } },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
        { provide: VideoSequencerService, useValue: { queueComplete: new Subject(), reset: () => undefined } },
        { provide: AudioEngineService, useValue: {} },
        { provide: PanelAudioService, useValue: { stopAll: () => undefined } },
      ],
    });
    TestBed.overrideComponent(PlayerShellComponent, { set: { template: '', imports: [] } });
    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
  });

  it('is off by default', () => {
    watch();
    expect(shell.motionReduced).toBeFalse();
  });

  it('follows the host input', () => {
    shell.reducedMotion = true;
    expect(shell.motionReduced).toBeTrue();
  });

  it("follows the reader's Settings preference", () => {
    watch();
    prefs$.next({ reducedMotion: true });
    expect(shell.motionReduced).toBeTrue();
    prefs$.next({ reducedMotion: false });
    expect(shell.motionReduced).toBeFalse();
  });

  it('follows the OS prefers-reduced-motion setting, live', () => {
    mediaMatches = true;
    watch();
    expect(shell.motionReduced).toBeTrue();
    mediaListener?.({ matches: false } as MediaQueryListEvent);
    expect(shell.motionReduced).toBeFalse();
    mediaListener?.({ matches: true } as MediaQueryListEvent);
    expect(shell.motionReduced).toBeTrue();
  });
});
