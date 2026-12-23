/**
 * PlayerShellComponent closing page (format 1.24): after the work's last
 * panel (panel view) or page (page view) Next opens the closing page; Back,
 * Esc, a jump or another view close it; a chapter embed shows it only when
 * its chapter is the work's last; `closing_view` goes out once per session.
 * Real manifest / flow / variable services; the template is overridden.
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
import type { Closing, PanelWaveManifest } from '../../types';

const placements = (ids: string[]) => ids.map((panelId, i) => ({ panelId, x: i * 0.5, y: 0, w: 0.5, h: 1 }));
const page = (id: string, ids: string[]) => ({ id, readingOrder: ids, layout: { format: 'desktop-landscape', placements: placements(ids) } });
const art = (assetId: string) => ({ layers: [{ id: `l-${assetId}`, kind: 'image', z: 0, assetId }] });

const CLOSING: Closing = { headline: { 'en-US': 'Thank you' }, share: {} };

/** Two chapters: c1 (p1 → p2, one page), c2 (q1 → q2, two pages). */
const buildManifest = (closing: Closing | null = CLOSING): PanelWaveManifest =>
  ({
    panelwave: { version: '1.24.0' },
    meta: { id: 'work-closing', title: { 'en-US': 'Closing' }, locales: ['en-US'], default_locale: 'en-US' },
    assets: {
      catalog: ['a1', 'a2', 'b1', 'b2'].map((id) => ({ id, category: 'image', variants: [{ src: `https://cdn/${id}.webp`, w: 1920, h: 1080 }] })),
    },
    extras: { cover: { id: 'cov', contentType: 'image', url: 'https://cdn/cover.jpg' } },
    chapters: [
      {
        id: 'c1',
        panels: { p1: art('a1'), p2: art('a2') },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }] },
        pages: [page('D1', ['p1', 'p2'])],
      },
      {
        id: 'c2',
        panels: { q1: art('b1'), q2: art('b2') },
        graph: { entry: 'q1', edges: [{ from: 'q1', to: 'q2' }] },
        pages: [page('D2', ['q1']), page('D3', ['q2'])],
      },
    ],
    ...(closing ? { closing } : {}),
  }) as unknown as PanelWaveManifest;

describe('PlayerShellComponent closing page (format 1.24)', () => {
  let shell: PlayerShellComponent;
  let track: jasmine.Spy;

  const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
  };

  const init = async (manifest = buildManifest()): Promise<void> => {
    shell.manifest = manifest;
    shell.ngOnInit();
    await flush();
  };

  /** Panel view: Next until the work's last panel (q2). */
  const toLastPanel = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) await shell.navigateNext();
    expect(shell.getCurrentPanelId()).toBe('q2');
  };

  const key = (name: string) => shell.handleKeyboard(new KeyboardEvent('keydown', { key: name }));

  beforeEach(() => {
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1920);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(1080);
    localStorage.removeItem('pw-social');
    track = jasmine.createSpy('track');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TranslationService, useValue: { setLanguage: () => undefined, instant: (k: string) => k } },
        {
          provide: TrackingService,
          useValue: { configure: () => undefined, setConsent: () => undefined, track, flushSync: () => undefined },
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
    shell.initialViewMode = 'panel';
    shell.showCover = false;
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    shell.ngOnDestroy();
    localStorage.removeItem('pw-social');
  });

  it('panel view: Next after the work\'s last panel opens it, Next again stays, Back returns to the last panel', async () => {
    await init();
    expect(shell.closing).toEqual(CLOSING);
    await toLastPanel();
    expect(shell.closingOpen).toBeFalse();
    await shell.navigateNext();
    expect(shell.closingOpen).toBeTrue();
    await shell.navigateNext();
    expect(shell.closingOpen).toBeTrue();
    expect(shell.getCurrentPanelId()).toBe('q2');
    await shell.navigatePrevious();
    expect(shell.closingOpen).toBeFalse();
    expect(shell.getCurrentPanelId()).toBe('q2');
  });

  it('page view: the next page after the last page opens it, the previous page closes it', async () => {
    shell.initialViewMode = 'page';
    await init();
    expect(shell.viewMode).toBe('page');
    await shell.navigateToNextPage(); // D2 (chapter c2)
    await shell.navigateToNextPage(); // D3
    expect(shell.currentPage?.id).toBe('D3');
    expect(shell.closingOpen).toBeFalse();
    await shell.navigateToNextPage();
    expect(shell.closingOpen).toBeTrue();
    await shell.navigateToPreviousPage();
    expect(shell.closingOpen).toBeFalse();
    expect(shell.currentPage?.id).toBe('D3');
  });

  it('autoplay ends on it: the last step opens the page and switches autoplay off', async () => {
    await init();
    await toLastPanel();
    const changes: boolean[] = [];
    shell.autoplayChange.subscribe((on) => changes.push(on));
    shell.autoplayEnabled = true;
    await (shell as unknown as { autoplayAdvance(): Promise<void> }).autoplayAdvance();
    expect(shell.closingOpen).toBeTrue();
    expect(shell.getCurrentPanelId()).toBe('q2');
    expect(shell.autoplayEnabled).toBeFalse();
    expect(changes).toEqual([false]);
  });

  it('a work without a closing page ends as before', async () => {
    await init(buildManifest(null));
    expect(shell.closing).toBeNull();
    await toLastPanel();
    await shell.navigateNext();
    expect(shell.closingOpen).toBeFalse();
    expect(shell.openClosingPage()).toBeFalse();
  });

  it('a block with only the invitation is no closing page', async () => {
    await init(buildManifest({ madeWith: { show: true } }));
    expect(shell.closing).toBeNull();
  });

  it('keys: Esc and ArrowLeft close it, ArrowRight keeps it', async () => {
    await init();
    await toLastPanel();
    key('ArrowRight');
    await flush();
    expect(shell.closingOpen).toBeTrue();
    key('ArrowRight');
    await flush();
    expect(shell.closingOpen).toBeTrue();
    key('Escape');
    expect(shell.closingOpen).toBeFalse();
    expect(shell.openClosingPage()).toBeTrue();
    key('ArrowLeft');
    await flush();
    expect(shell.closingOpen).toBeFalse();
    expect(shell.getCurrentPanelId()).toBe('q2');
  });

  it('a jump elsewhere closes it', async () => {
    await init();
    await toLastPanel();
    expect(shell.openClosingPage()).toBeTrue();
    await shell.navigateToPanel('c1', 'p1');
    expect(shell.closingOpen).toBeFalse();
  });

  it('not on the cover, not in scroll view (the strip shows it below the end card)', async () => {
    shell.showCover = true;
    await init();
    expect(shell.coverVisible).toBeTrue();
    expect(shell.openClosingPage()).toBeFalse();
    expect(shell.closingOffered).toBeTrue();
    shell.hideCover();
    shell.viewMode = 'scroll';
    expect(shell.openClosingPage()).toBeFalse();
  });

  it('a chapter embed offers it only when its chapter is the work\'s last', async () => {
    shell.chapterScope = 'c1';
    await init();
    expect(shell.closingOffered).toBeFalse();
    await shell.navigateNext();
    await shell.navigateNext();
    expect(shell.getCurrentPanelId()).toBe('p2');
    expect(shell.closingOpen).toBeFalse();
  });

  it('a chapter embed of the last chapter ends with it', async () => {
    shell.chapterScope = 'c2';
    await init();
    expect(shell.closingOffered).toBeTrue();
    await shell.navigateNext();
    await shell.navigateNext();
    expect(shell.closingOpen).toBeTrue();
  });

  it('sends closing_view once per session, with the view', async () => {
    await init();
    shell.onClosingShown();
    shell.onClosingShown();
    expect(track.calls.allArgs().filter(([type]) => type === 'closing_view')).toEqual([['closing_view', { view: 'panel' }]]);
  });

  it('keeps the host\'s answer for the page (a copy)', async () => {
    await init();
    const result = { action: 'newsletter' as const, ok: true };
    shell.closingResult(result);
    expect(shell.closingResultState).toEqual(result);
    expect(shell.closingResultState).not.toBe(result);
  });

  it('a new work closes it and forgets the answer', async () => {
    await init();
    await toLastPanel();
    shell.openClosingPage();
    shell.closingResult({ action: 'support', ok: false });
    shell.manifest = buildManifest({ body: { 'en-US': 'Other' } });
    shell.ngOnChanges({ manifest: { currentValue: shell.manifest, previousValue: null, firstChange: false, isFirstChange: () => false } });
    await flush();
    expect(shell.closingOpen).toBeFalse();
    expect(shell.closingResultState).toBeNull();
    expect(shell.closing?.body).toEqual({ 'en-US': 'Other' });
  });
});
