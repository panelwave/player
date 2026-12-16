/**
 * PlayerShellComponent and the balloon size for low-vision readers (format
 * 1.20, §22 of the scroll-view concept): which size applies where, the
 * switch, page view → panel view on pick, persistence, session_start.
 * Real manifest / state services; the template is overridden.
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
import type { PanelWaveManifest, PlayerViewChange } from '../../types';

const art = (assetId: string) => ({ layers: [{ id: `l-${assetId}`, kind: 'image', z: 0, assetId }] });

const buildManifest = (ui: Record<string, unknown> = {}): PanelWaveManifest =>
  ({
    panelwave: { version: '1.20.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-balloons', title: { 'en-US': 'Balloons' }, locales: ['en-US'], default_locale: 'en-US' },
    settings: { ui },
    assets: {
      catalog: ['a1', 'a2'].map((id) => ({ id, category: 'image', variants: [{ src: `https://cdn/${id}.webp`, w: 1000, h: 1000 }] })),
    },
    chapters: [
      {
        id: 'c1',
        panels: { p1: art('a1'), p2: art('a2') },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }] },
        pages: [
          {
            id: 'D1',
            readingOrder: ['p1', 'p2'],
            layout: {
              format: 'desktop-landscape',
              placements: [
                { panelId: 'p1', x: 0, y: 0, w: 0.5, h: 1 },
                { panelId: 'p2', x: 0.5, y: 0, w: 0.5, h: 1 },
              ],
            },
          },
        ],
      },
    ],
  }) as unknown as PanelWaveManifest;

describe('PlayerShellComponent balloon size (format 1.20)', () => {
  let shell: PlayerShellComponent;
  let width: jasmine.Spy;
  let height: jasmine.Spy;
  let tracked: { name: string; data: Record<string, unknown> }[];
  let viewChanges: PlayerViewChange[];

  const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
  };

  const init = async (manifest = buildManifest()): Promise<void> => {
    shell.manifest = manifest;
    shell.ngOnInit();
    await flush();
  };

  const store = (prefs: Record<string, unknown>): void => localStorage.setItem('pw-preferences', JSON.stringify(prefs));

  const inPanelView = (): void => {
    shell.changeView('panel', 'host');
    expect(shell.viewMode).toBe('panel');
  };

  beforeEach(() => {
    width = spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1366);
    height = spyOnProperty(window, 'innerHeight', 'get').and.returnValue(1024);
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
  });

  const create = (): void => {
    TestBed.overrideComponent(PlayerShellComponent, { set: { template: '', imports: [] } });
    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
    shell.showCover = false;
    viewChanges = [];
    shell.viewChange.subscribe((change) => viewChanges.push(change));
  };

  afterEach(() => {
    shell?.ngOnDestroy();
    localStorage.removeItem('pw-social');
    localStorage.removeItem('pw-preferences');
    localStorage.removeItem('pw-view-prompt');
  });

  it('normal by default: the renderer floor stays 9 px, the switch is offered off phones', async () => {
    create();
    await init();
    inPanelView();
    expect(shell.balloonSizeChosen).toBe('normal');
    expect(shell.panelMinLetteringPx).toBe(9);
    expect(shell.balloonSizeToggleOffered).toBeTrue();
  });

  it("the reader's stored size raises panel view's floor, only in panel view", async () => {
    store({ balloonSize: 'extra-large' });
    create();
    await init();
    inPanelView();
    expect(shell.panelMinLetteringPx).toBe(26);
    shell.changeView('page', 'host');
    expect(shell.panelMinLetteringPx).toBe(9);
  });

  it('phones keep normal balloons and get no switch', async () => {
    width.and.returnValue(390);
    height.and.returnValue(844);
    store({ balloonSize: 'extra-large' });
    create();
    await init();
    inPanelView();
    expect(shell.panelMinLetteringPx).toBe(9);
    expect(shell.balloonSizeToggleOffered).toBeFalse();
  });

  it("the work's default applies until the reader picks; a hidden switch ignores the stored choice", async () => {
    create();
    await init(buildManifest({ balloonSizeDefault: 'large' }));
    inPanelView();
    expect(shell.panelMinLetteringPx).toBe(18);
  });

  it('with the switch hidden the work default applies and the stored choice is ignored', async () => {
    store({ balloonSize: 'extra-large' });
    create();
    await init(buildManifest({ balloonSizeDefault: 'large', showBalloonSizeToggle: false }));
    inPanelView();
    expect(shell.balloonSizeChosen).toBe('large');
    expect(shell.panelMinLetteringPx).toBe(18);
    expect(shell.balloonSizeToggleOffered).toBeFalse();
  });

  it('a host size wins and hides the switch', async () => {
    store({ balloonSize: 'extra-large' });
    create();
    shell.balloonSize = 'large';
    await init();
    inPanelView();
    expect(shell.panelMinLetteringPx).toBe(18);
    expect(shell.balloonSizeToggleOffered).toBeFalse();
  });

  it('picking Large in page view opens panel view; the choice is stored and the Aa button cycles', async () => {
    create();
    await init();
    shell.changeView('page', 'host');
    viewChanges = [];
    shell.setBalloonSize('large');
    expect(shell.viewMode).toBe('panel');
    expect(viewChanges).toEqual([{ from: 'page', to: 'panel', source: 'menu' }]);
    expect(JSON.parse(localStorage.getItem('pw-preferences') ?? '{}').balloonSize).toBe('large');
    expect(shell.panelMinLetteringPx).toBe(18);

    shell.onCycleBalloonSize();
    expect(shell.balloonSizeChosen).toBe('extra-large');
    shell.onCycleBalloonSize();
    expect(shell.balloonSizeChosen).toBe('normal');

    // Normal picked in page view stays in page view.
    shell.changeView('page', 'host');
    shell.setBalloonSize('normal');
    expect(shell.viewMode).toBe('page');
  });

  it('the settings modal shows and saves the size', async () => {
    store({ balloonSize: 'large' });
    create();
    await init();
    inPanelView();
    shell.onOpenSettings();
    expect(shell.settingsPreferences.balloonSize).toBe('large');
    shell.onPreferencesChange({ ...shell.settingsPreferences, balloonSize: 'extra-large' });
    expect(shell.panelMinLetteringPx).toBe(26);
  });

  it('session_start reports the chosen size', async () => {
    store({ balloonSize: 'extra-large' });
    create();
    await init({ ...buildManifest(), tracking: {} } as unknown as PanelWaveManifest);
    const start = tracked.find((t) => t.name === 'session_start');
    expect(start?.data['balloonSize']).toBe('extra-large');
  });
});
