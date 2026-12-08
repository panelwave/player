/**
 * `pw-stage-show` rendered with the real shell: the start screen holds the story
 * until Start, the controller is attached when the work is loaded, keys on
 * the window step the reading, the curtain, the cover and the end card show,
 * and the host hears about the start, steps, the end and exit.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { StageShowComponent, type StageStepEvent } from './stage-show.component';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { PlayerShellComponent } from '../player-shell/player-shell.component';
import { STAGE_SOUND_TEST_ID } from '../../services/stage-sound-test.service';
import { STAGE_MEMORY_PREFIX, loadStageMemory } from '../../utils/stage-memory';
import { STAGE_END_MUSIC_FADE_MS } from '../../utils/stage-options';
import type { PanelWaveManifest } from '../../types';
import type { StageOptions } from '../../types/stage.types';

const buildManifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: {
      id: 'work-stage',
      title: { 'en-US': 'Night Shift' },
      creators: [{ role: 'writer', name: 'Anna Berg' }, { role: 'artist', name: 'Anna Berg' }, { role: 'colorist', name: 'Kurt Lenz' }],
      locales: ['en-US'],
      default_locale: 'en-US',
    },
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

describe('StageShowComponent (pw-stage-show)', () => {
  let fixture: ComponentFixture<StageShowComponent>;
  let stage: StageShowComponent;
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
      imports: [StageShowComponent],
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
          useValue: {
            syncPanel: () => undefined,
            stopAll: jasmine.createSpy('stopAll'),
            warmPanels: () => undefined,
            fireSfx: () => false,
            stopRole: () => undefined,
          },
        },
        {
          provide: SequenceAudioService,
          useValue: { syncPanel: () => undefined, stopAll: jasmine.createSpy('stopAll'), prefetch: () => undefined },
        },
      ],
    }).compileComponents();
  });

  /** Render the stage with these options and let the work load. */
  const mount = async (options: StageOptions | true): Promise<void> => {
    fixture = TestBed.createComponent(StageShowComponent);
    stage = fixture.componentInstance;
    host = fixture.nativeElement as HTMLElement;
    clock = 10_000;
    stage.controller.now = () => clock;
    fixture.componentRef.setInput('stage', options);
    fixture.componentRef.setInput('manifest', buildManifest());
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  afterEach(() => {
    shell().autoplayEnabled = false;
    fixture.destroy();
    localStorage.removeItem(STAGE_MEMORY_PREFIX + 'work-stage');
  });

  describe('the start screen', () => {
    beforeEach(() => mount(true));

    it('holds the story: nothing is drawn, keys do not step; Start shows the first panel and reports it', async () => {
      const started: number[] = [];
      const steps: StageStepEvent[] = [];
      stage.stageStart.subscribe(() => started.push(1));
      stage.stageStep.subscribe((step) => steps.push(step));
      expect(stage.context.waiting).toBeTrue();
      expect(host.querySelector('pw-stage-start')).not.toBeNull();
      expect(host.querySelector('pw-viewport')).toBeNull();
      expect(host.querySelector('.pw-stage-start-title')?.textContent).toContain('Night Shift');
      expect(host.querySelector('.pw-stage-start-creators')?.textContent?.trim()).toBe('Anna Berg · Kurt Lenz');
      await press('ArrowRight');
      expect(steps).toEqual([]);

      (host.querySelector('[data-stage-start]') as HTMLButtonElement).click();
      await settle();
      expect(stage.context.waiting).toBeFalse();
      expect(host.querySelector('pw-stage-start')).toBeNull();
      expect(host.querySelector('pw-viewport')).not.toBeNull();
      expect(started.length).toBe(1);
      expect(steps).toEqual([jasmine.objectContaining({ kind: 'panel', panelId: 'p1', index: 0, total: 3 })]);
      await press('ArrowRight');
      expect(shell().stagePosition?.panelId).toBe('p2');
    });

    it('says the range is loaded (a work without files is ready at once)', async () => {
      await settle();
      expect(host.querySelector('.pw-stage-start-ready')?.getAttribute('data-state')).toBe('ready');
      expect(host.querySelector('.pw-stage-start-ready-line')?.textContent).toContain('does not need the network');
    });

    it('applies a choice at once and remembers it for the work; the next load starts with it', () => {
      const select = host.querySelector('select[data-choice="steps"]') as HTMLSelectElement;
      select.value = 'pages';
      select.dispatchEvent(new Event('change'));
      expect(stage.context.settings?.steps).toBe('pages');
      expect(loadStageMemory('work-stage').choices?.steps).toBe('pages');

      localStorage.setItem(STAGE_MEMORY_PREFIX + 'work-stage', JSON.stringify({ choices: { motion: 'none', loop: true } }));
      stage.onShellReady(); // the work loads again
      expect(stage.context.settings?.motion).toBe('none');
      expect(stage.context.settings?.motionFromSystem).toBeFalse();
      expect(stage.context.live.autoplay).toBeTrue(); // the booth loop runs on its own
    });

    it('C shows the cover only while the room fills; the next key starts the reading', async () => {
      await press('c');
      expect(stage.context.live.cover).toBeTrue();
      expect(host.querySelector('pw-stage-start')).toBeNull();
      expect(host.querySelector('.pw-stage-cover')?.textContent).toContain('Night Shift'); // no cover image: the title
      await press('ArrowRight');
      expect(stage.context.waiting).toBeFalse();
      expect(stage.context.live.cover).toBeFalse();
      expect(shell().stagePosition?.panelId).toBe('p1');
    });

    it('any other key takes the cover back to the start screen; Escape there leaves at once', async () => {
      let exits = 0;
      stage.stageExit.subscribe(() => exits++);
      await press('c');
      await press('x');
      expect(stage.context.live.cover).toBeFalse();
      expect(host.querySelector('pw-stage-start')).not.toBeNull();
      await press('Escape');
      expect(exits).toBe(1);
    });

    it('the sound test button plays the test and stops it', async () => {
      const audio = TestBed.inject(AudioEngineService) as jasmine.SpyObj<AudioEngineService>;
      audio.isActive.and.returnValue(true);
      (host.querySelector('[data-stage-sound-test]') as HTMLButtonElement).click();
      await settle();
      expect(audio.play).toHaveBeenCalledWith(jasmine.objectContaining({ id: STAGE_SOUND_TEST_ID }), 0);
      expect(stage.soundTesting).toBeTrue();
      expect(host.querySelector('[data-stage-sound-test]')?.textContent).toContain('Stop test');
      (host.querySelector('[data-stage-sound-test]') as HTMLButtonElement).click();
      await settle();
      expect(audio.stop).toHaveBeenCalledWith(STAGE_SOUND_TEST_ID, jasmine.any(Number));
      expect(stage.soundTesting).toBeFalse();
    });
  });

  describe('the reading', () => {
  beforeEach(() => mount({ startScreen: false }));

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

  it('Escape asks once: the second Escape leaves the show', async () => {
    let exits = 0;
    stage.stageExit.subscribe(() => exits++);
    await press('Escape');
    expect(exits).toBe(0);
    expect(host.querySelector('.pw-stage-hint')?.textContent).toContain('Press Esc again');
    await press('Escape');
    expect(exits).toBe(1);
  });

  it('the end card fades the music out over 3 s; back in the story it follows the panel again', async () => {
    const panelAudio = TestBed.inject(PanelAudioService) as unknown as { stopAll: jasmine.Spy };
    const sequenceAudio = TestBed.inject(SequenceAudioService) as unknown as { stopAll: jasmine.Spy };
    await press('End');
    await press('ArrowRight');
    expect(panelAudio.stopAll).toHaveBeenCalledWith(STAGE_END_MUSIC_FADE_MS);
    expect(sequenceAudio.stopAll).toHaveBeenCalledWith(STAGE_END_MUSIC_FADE_MS);
    expect(host.querySelector('.pw-stage-end-qr')).toBeNull(); // no link given, no code
    expect(host.querySelector('.pw-stage-end-creators')?.textContent).toContain('Anna Berg · Kurt Lenz');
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
});
