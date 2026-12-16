/**
 * `pw-stage`: loads the show (`pw-stage-show`) from its chunk, passes the
 * inputs on — later changes too — and the show's outputs back out.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { StageComponent } from './stage.component';
import { StageShowComponent } from './stage-show.component';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { loadStage } from '../../utils/stage-loader';
import type { PanelWaveManifest } from '../../types';
import type { PlayerLocation } from '../../utils/player-location';

const manifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-wrap', title: { 'en-US': 'Wrapped' }, locales: ['en-US', 'de-DE'], default_locale: 'en-US' },
    tracking: { consent: { required: false } },
    chapters: [
      {
        id: 'c1',
        panels: { p1: { layers: [] }, p2: { layers: [] } },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }] },
      },
    ],
  }) as unknown as PanelWaveManifest;

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve));
  await new Promise((resolve) => setTimeout(resolve));
};

describe('StageComponent (pw-stage)', () => {
  let fixture: ComponentFixture<StageComponent>;
  let stage: StageComponent;

  beforeEach(async () => {
    const engine = jasmine.createSpyObj<AudioEngineService>('AudioEngineService', [
      'setMasterVolume', 'setRoleVolume', 'setMasterMuted', 'setMediaMuted', 'setRoleMuted', 'setRoleDuck', 'stopAll',
      'resumeContext', 'play', 'stop', 'isActive', 'outputLevel',
    ]);
    engine.resumeContext.and.resolveTo();
    engine.play.and.resolveTo();
    engine.stop.and.resolveTo();
    await TestBed.configureTestingModule({
      imports: [StageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService(),
        {
          provide: TrackingService,
          useValue: jasmine.createSpyObj('TrackingService', ['configure', 'setConsent', 'setChapterUuids', 'setSessionId', 'flushSync', 'isSuppressed', 'setSuppressed', 'track']),
        },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
        {
          provide: VideoSequencerService,
          useValue: { queueComplete: new Subject(), start: () => undefined, reset: () => undefined, getStallTimeout: () => 10_000 },
        },
        { provide: AudioEngineService, useValue: engine },
        {
          provide: PanelAudioService,
          useValue: { syncPanel: () => undefined, stopAll: () => undefined, warmPanels: () => undefined, fireSfx: () => false, stopRole: () => undefined },
        },
        { provide: SequenceAudioService, useValue: { syncPanel: () => undefined, stopAll: () => undefined, prefetch: () => undefined } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(StageComponent);
    stage = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  const mount = async (): Promise<void> => {
    fixture.componentRef.setInput('manifest', manifest());
    fixture.componentRef.setInput('stage', { startScreen: false, endCard: { url: 'https://read.example/w' } });
    fixture.componentRef.setInput('initialPanelId', 'p2');
    fixture.detectChanges();
    await loadStage();
    await flush();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('loads the show from its chunk and renders it inside', async () => {
    expect(stage.show).toBeNull();
    await mount();
    expect(stage.show).toEqual(jasmine.any(StageShowComponent));
    expect((fixture.nativeElement as HTMLElement).querySelector('pw-stage-show .pw-stage')).not.toBeNull();
  });

  it('passes the inputs on, later changes too', async () => {
    await mount();
    const show = stage.show as StageShowComponent;
    expect(show.manifest?.meta.id).toBe('work-wrap');
    expect(show.initialPanelId).toBe('p2');
    expect(show.stage).toEqual({ startScreen: false, endCard: { url: 'https://read.example/w' } });
    expect(show.locale).toBe('en-US');
    fixture.componentRef.setInput('locale', 'de-DE');
    fixture.detectChanges();
    expect(show.locale).toBe('de-DE');
  });

  it("passes the show's outputs back out", async () => {
    const heard: string[] = [];
    stage.ready.subscribe(() => heard.push('ready'));
    stage.stageStart.subscribe(() => heard.push('start'));
    stage.stageStep.subscribe((step) => heard.push('step ' + step.panelId));
    stage.stageEnd.subscribe(() => heard.push('end'));
    stage.stageExit.subscribe(() => heard.push('exit'));
    stage.locationChange.subscribe((location) => heard.push('location ' + location.panelId));
    stage.error.subscribe((error) => heard.push('error ' + error.message));
    await mount();
    expect(heard).toContain('ready');
    const show = stage.show as StageShowComponent;
    show.stageStart.emit();
    show.stageEnd.emit();
    show.stageExit.emit();
    show.locationChange.emit({ view: 'panel', chapterId: 'c1', panelId: 'p1' } as PlayerLocation);
    show.error.emit(new Error('boom'));
    expect(heard).toEqual(jasmine.arrayContaining(['start', 'end', 'exit', 'location p1', 'error boom']));
  });

  it('reports where the shell moves', async () => {
    const locations: PlayerLocation[] = [];
    stage.locationChange.subscribe((location) => locations.push(location));
    await mount();
    expect(locations.length).toBeGreaterThan(0);
    expect(locations[locations.length - 1].panelId).toBe('p2');
  });
});
