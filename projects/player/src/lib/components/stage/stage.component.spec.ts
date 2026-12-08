/**
 * `pw-stage` rendered with the real shell: the controller is attached when
 * the work is loaded, keys on the window step the reading, the curtain and
 * the end card show, and the host hears about steps, the end and exit.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { StageComponent, type StageStepEvent } from './stage.component';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { PlayerShellComponent } from '../player-shell/player-shell.component';
import { STAGE_SOUND_TEST_ID } from '../../services/stage-sound-test.service';
import { STAGE_MEMORY_PREFIX, loadStageMemory } from '../../utils/stage-memory';
import type { PanelWaveManifest } from '../../types';

const buildManifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-stage', title: { 'en-US': 'Night Shift' }, locales: ['en-US'], default_locale: 'en-US' },
    tracking: { consent: { required: false } },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'One' },
        panels: { p1: { layers: [] }, p2: { layers: [] }, p3: { layers: [] } },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3' }] },
      },
    ],
  }) as unknown as PanelWaveManifest;

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve));
  await new Promise((resolve) => setTimeout(resolve));
};

/** The audio engine as the shell and the speech services use it (the first gesture unlocks audio). */
const engine = (): jasmine.SpyObj<AudioEngineService> => {
  const spy = jasmine.createSpyObj<AudioEngineService>('AudioEngineService', [
    'setMasterVolume',
    'setRoleVolume',
    'setMasterMuted',
    'setRoleMuted',
    'setRoleDuck',
    'stopAll',
    'resumeContext',
    'play',
    'stop',
    'isActive',
    'outputLevel',
  ]);
  spy.resumeContext.and.resolveTo();
  spy.play.and.resolveTo();
  spy.stop.and.resolveTo();
  return spy;
};

describe('StageComponent (pw-stage)', () => {
  let fixture: ComponentFixture<StageComponent>;
  let stage: StageComponent;
  let host: HTMLElement;
  let clock: number;

  const shell = (): PlayerShellComponent => fixture.debugElement.query(By.directive(PlayerShellComponent)).componentInstance;
  const press = async (key: string): Promise<void> => {
    clock += 1000; // past the bounce guard
    window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    await settle();
  };
  /** Let the step finish and render, then let its transition run out (a click would only finish it). */
  const settle = async (): Promise<void> => {
    await flush();
    fixture.detectChanges();
    shell().finishTransitionNow();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.removeItem(STAGE_MEMORY_PREFIX + 'work-stage');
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
        { provide: AudioEngineService, useValue: engine() },
        {
          provide: PanelAudioService,
          useValue: { syncPanel: () => undefined, stopAll: () => undefined, warmPanels: () => undefined, fireSfx: () => false, stopRole: () => undefined },
        },
        { provide: SequenceAudioService, useValue: { syncPanel: () => undefined, stopAll: () => undefined, prefetch: () => undefined } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(StageComponent);
    stage = fixture.componentInstance;
    host = fixture.nativeElement as HTMLElement;
    clock = 10_000;
    stage.controller.now = () => clock;
    fixture.componentRef.setInput('manifest', buildManifest());
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    shell().autoplayEnabled = false;
    fixture.destroy();
    localStorage.removeItem(STAGE_MEMORY_PREFIX + 'work-stage');
  });

  it('remembers the music volume for the work: the next reading of it starts where the last one ended', () => {
    stage.context.nudgeMusicVolume(-3); // `-` three times
    expect(loadStageMemory('work-stage')).toEqual({ musicVolume: 0.7 });
    localStorage.setItem(STAGE_MEMORY_PREFIX + 'work-stage', JSON.stringify({ musicVolume: 0.4 }));
    stage.onShellReady(); // the work loads again
    expect(stage.context.live.musicVolume).toBe(0.4);
  });

  it('the sound test plays on the music bus (a tone for a work without music)', async () => {
    const audio = TestBed.inject(AudioEngineService) as jasmine.SpyObj<AudioEngineService>;
    expect(await stage.testSound()).toBeTrue();
    expect(audio.play).toHaveBeenCalledWith(jasmine.objectContaining({ id: STAGE_SOUND_TEST_ID, role: 'music' }), 0);
  });

  it('puts the shell on stage and starts on the first panel, without a cover', () => {
    expect(stage.context.active).toBeTrue();
    expect(host.querySelector('.player-shell.pw-on-stage')).not.toBeNull();
    expect(shell().stagePosition).toEqual(jasmine.objectContaining({ kind: 'panel', panelId: 'p1' }));
  });

  it('steps with the clicker keys and reports each step', async () => {
    const steps: StageStepEvent[] = [];
    stage.stageStep.subscribe((step) => steps.push(step));
    await press('PageDown');
    expect(shell().stagePosition?.panelId).toBe('p2');
    expect(steps).toEqual([jasmine.objectContaining({ kind: 'panel', panelId: 'p2', index: 1, total: 3 })]);
    expect(host.querySelector('.pw-stage-live')?.textContent).toContain('Panel 2 of 3');
    await press('PageUp');
    expect(shell().stagePosition?.panelId).toBe('p1');
  });

  it('the curtain drops with B and the next key only lifts it', async () => {
    await press('b');
    expect(host.querySelector('.pw-stage-curtain.is-down')).not.toBeNull();
    await press('ArrowRight');
    expect(host.querySelector('.pw-stage-curtain.is-down')).toBeNull();
    expect(shell().stagePosition?.panelId).toBe('p1');
  });

  it('shows the end card after the last panel and goes back into the story', async () => {
    let ended = 0;
    stage.stageEnd.subscribe(() => ended++);
    await press('End');
    expect(shell().stagePosition?.panelId).toBe('p3');
    await press('ArrowRight');
    expect(ended).toBe(1);
    const card = host.querySelector('.pw-stage-end');
    expect(card?.textContent).toContain('The end');
    expect(card?.textContent).toContain('Night Shift');
    expect(card?.textContent).toContain('Made with PanelWave');
    await press('ArrowLeft');
    expect(host.querySelector('.pw-stage-end')).toBeNull();
    expect(shell().stagePosition?.panelId).toBe('p3');
  });

  it('Escape asks the host to leave the show', async () => {
    let exits = 0;
    stage.stageExit.subscribe(() => exits++);
    await press('Escape');
    expect(exits).toBe(1);
  });

  it('a mouse click on the stage is next, a right click previous', async () => {
    const box = host.querySelector('.pw-stage') as HTMLElement;
    const click = async (button: number) => {
      clock += 1000;
      box.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'mouse', button, bubbles: true }));
      box.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType: 'mouse', button, bubbles: true }));
      await settle();
    };
    await click(0);
    expect(shell().stagePosition?.panelId).toBe('p2');
    await click(2);
    expect(shell().stagePosition?.panelId).toBe('p1');
  });
});
