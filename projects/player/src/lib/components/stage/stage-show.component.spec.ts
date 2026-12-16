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
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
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
import { STAGE_LINK_WINDOW } from '../../services/stage-link.service';
import type { StageLinkState } from '../../utils/stage-link';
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
    'setMediaMuted',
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

/** The other window of a two-window reading, as the link sees it. */
class LinkPartner {
  closed = false;
  readonly sent: Record<string, unknown>[] = [];
  postMessage(message: Record<string, unknown>): void {
    this.sent.push(message);
  }
  readonly placed: string[] = [];
  moveTo(): void {
    this.placed.push('move');
  }
  resizeTo(): void {
    this.placed.push('resize');
  }
}

/** This window, as the link sees it: a window of its own that can open others. */
class FakeLinkWindow {
  readonly self = this;
  readonly top = this;
  opener: LinkPartner | null = null;
  readonly location = { href: 'https://read.test/work?stage=1', protocol: 'https:', origin: 'https://read.test' };
  /** What `open` returns (null: the pop-up blocker). */
  popup: LinkPartner | null = new LinkPartner();
  readonly opened: { url: string; name: string; features: string }[] = [];
  private readonly listeners = new Set<(event: MessageEvent) => void>();

  open(url: string, name: string, features: string): LinkPartner | null {
    this.opened.push({ url, name, features });
    return this.popup;
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    if (type === 'message') this.listeners.add(listener);
  }
  removeEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.delete(listener);
  }
  deliver(data: Record<string, unknown>, source: LinkPartner): void {
    for (const listener of [...this.listeners]) listener({ data, source, origin: this.location.origin } as unknown as MessageEvent);
  }
}

/** The window the stage link of the next mount gets (null: a frame, no second window). */
let linkWindow: FakeLinkWindow | null = null;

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
  const settle = async (onStage = true): Promise<void> => {
    await flush();
    fixture.detectChanges();
    if (onStage) shell().finishTransitionNow();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.removeItem(STAGE_MEMORY_PREFIX + 'work-stage');
    linkWindow = null;
    await TestBed.configureTestingModule({
      imports: [StageShowComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService(),
        { provide: STAGE_LINK_WINDOW, useFactory: () => linkWindow as unknown as Window | null },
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
    const onStage = fixture.debugElement.query(By.directive(PlayerShellComponent));
    if (onStage) (onStage.componentInstance as PlayerShellComponent).autoplayEnabled = false; // the console has no shell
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

    it('builds the Start at list again when the UI language arrives after the work', () => {
      const build = spyOn(stage as unknown as { buildStartOptions(): unknown[] }, 'buildStartOptions').and.callThrough();
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('de', { stage: { choice_start_here: 'Wohin der Link zeigt' } });
      translate.use('de');
      expect(build).toHaveBeenCalled();
      expect(stage.t('choice_start_here')).toBe('Wohin der Link zeigt');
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

  describe('two windows', () => {
    const workId = 'work-stage';
    let seq = 0;
    /** A message from the other window, as the link's protocol sends it. */
    const from = (win: FakeLinkWindow, source: LinkPartner, body: Record<string, unknown>): void => {
      win.deliver({ v: 1, from: 'other-window', seq: ++seq, workId, ...body }, source);
    };
    const commandsTo = (partner: LinkPartner): unknown[] =>
      partner.sent.filter((m) => m['t'] === 'cmd').map((m) => m['command']);
    const statesTo = (partner: LinkPartner): StageLinkState[] =>
      partner.sent.filter((m) => m['t'] === 'state').map((m) => m['state'] as StageLinkState);
    const lastState = (partner: LinkPartner): StageLinkState => statesTo(partner).slice(-1)[0];

    beforeEach(() => (seq = 0));

    it('Use two screens: the stage window opens in the stage role, this window becomes its console', async () => {
      const win = (linkWindow = new FakeLinkWindow());
      await mount(true);
      const button = host.querySelector('pw-stage-start [data-stage-presenter]') as HTMLButtonElement;
      expect(button).not.toBeNull();
      button.click();
      await settle(false);

      expect(win.opened.length).toBe(1);
      expect(win.opened[0].name).toBe('pw-stage');
      expect(win.opened[0].url).toContain('role=stage');
      expect(stage.role).toBe('presenter');
      expect(host.querySelector('pw-player-shell')).toBeNull(); // the console runs no player
      expect(host.querySelector('pw-stage-presenter')).not.toBeNull();
      expect(host.querySelector('[data-presenter-location]')?.textContent).toContain('Night Shift');
      const stageWindow = win.popup!;
      expect(stageWindow.sent[0]).toEqual(jasmine.objectContaining({ t: 'hello', role: 'presenter', workId }));

      // The stage window answers: the start screen's choices go over once.
      from(win, stageWindow, { t: 'hello', role: 'stage' });
      await settle(false);
      expect(commandsTo(stageWindow)).toEqual([jasmine.objectContaining({ cmd: 'configure', choices: jasmine.any(Object) })]);

      // Its state shows; Start on the console is a command for it.
      const step = { kind: 'panel', chapterId: 'c1', panelId: 'p1' };
      from(win, stageWindow, {
        t: 'state',
        state: {
          phase: 'waiting',
          steps: [step, { ...step, panelId: 'p2' }],
          mode: 'panels',
          index: 0,
          position: step,
          live: { ...stage.context.live },
          audio: 'armed',
          progress: null,
          choices: [],
          blocked: false,
          fullscreen: true,
          startedAt: null,
        },
      });
      await settle(false);
      expect(host.querySelector('[data-presenter-counter]')?.textContent?.trim()).toBe('1 / 2');
      (host.querySelector('[data-presenter-start]') as HTMLButtonElement).click();
      expect(commandsTo(stageWindow).slice(-1)).toEqual([{ cmd: 'start' }]);
    });

    it('a pop-up blocker keeps the window as it is and says so', async () => {
      const win = (linkWindow = new FakeLinkWindow());
      win.popup = null;
      await mount(true);
      (host.querySelector('pw-stage-start [data-stage-presenter]') as HTMLButtonElement).click();
      await settle();
      expect(stage.role).toBe('single');
      expect(host.querySelector('[data-stage-presenter-note]')?.textContent).toContain('blocked the stage window');
    });

    it('in a frame (the CMS preview) there is no presenter window, and the start screen says why', async () => {
      await mount(true); // no window to open others from
      expect(host.querySelector('pw-stage-start [data-stage-presenter]')).toBeNull();
      expect(host.querySelector('[data-stage-presenter-note]')?.textContent).toContain('browser window of its own');
    });

    describe('the stage window', () => {
      let win: FakeLinkWindow;
      let consoleWindow: LinkPartner;

      beforeEach(async () => {
        win = linkWindow = new FakeLinkWindow();
        consoleWindow = win.opener = new LinkPartner();
        await mount({ role: 'stage' });
        await flush();
      });

      it('says hello to its console, shows the cover until the console starts, and reports its state', async () => {
        expect(stage.role).toBe('stage');
        expect(consoleWindow.sent[0]).toEqual(jasmine.objectContaining({ t: 'hello', role: 'stage', workId }));
        expect(stage.context.live.cover).toBeTrue();
        expect(host.querySelector('.pw-stage-cover')).not.toBeNull();
        expect(host.querySelector('[data-stage-arm-hint]')).not.toBeNull();
        expect(lastState(consoleWindow)).toEqual(
          jasmine.objectContaining({ phase: 'waiting', index: 0, position: jasmine.objectContaining({ panelId: 'p1' }), startedAt: null })
        );
        expect(lastState(consoleWindow).steps.length).toBe(3);

        // A key on the stage window does not start it: the console does.
        await press('x');
        expect(stage.context.waiting).toBeTrue();
        expect(stage.context.live.cover).toBeTrue();
      });

      it('runs the console commands as its own input: nothing moves the story before Start', async () => {
        from(win, consoleWindow, { t: 'hello', role: 'presenter' });
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'next' } });
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'toggle', key: 'curtain' } });
        await settle();
        expect(stage.context.waiting).toBeTrue();
        expect(stage.context.live.curtain).toBeFalse();
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'volume', music: 0.3 } });
        expect(stage.context.live.musicVolume).toBe(0.3);

        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'start' } });
        await settle();
        expect(stage.context.waiting).toBeFalse();
        expect(shell().stagePosition?.panelId).toBe('p1');
        clock += 1000;
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'next' } });
        await settle();
        expect(shell().stagePosition?.panelId).toBe('p2');
        clock += 1000;
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'step', index: 2 } });
        await settle();
        expect(shell().stagePosition?.panelId).toBe('p3');
        from(win, consoleWindow, { t: 'cmd', command: { cmd: 'toggle', key: 'curtain' } });
        await settle();
        expect(stage.context.live.curtain).toBeTrue();

        const state = lastState(consoleWindow);
        expect(state).toEqual(jasmine.objectContaining({ phase: 'reading', index: 2, position: jasmine.objectContaining({ panelId: 'p3' }) }));
        expect(state.live.curtain).toBeTrue();
        expect(typeof state.startedAt).toBe('number');
      });

      it('a click on the cover arms the sound and goes fullscreen; it does not start the reading', async () => {
        const audio = TestBed.inject(AudioEngineService) as jasmine.SpyObj<AudioEngineService>;
        audio.resumeContext.calls.reset();
        const box = host.querySelector('.pw-stage') as HTMLElement;
        box.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3, pointerType: 'mouse', button: 0, bubbles: true }));
        await settle();
        expect(audio.resumeContext).toHaveBeenCalled();
        expect(stage.context.waiting).toBeTrue();
      });

      it('ignores messages from other windows and from other works', async () => {
        const stranger = new LinkPartner();
        from(win, stranger, { t: 'cmd', command: { cmd: 'start' } });
        win.deliver({ v: 1, from: 'other-window', seq: ++seq, workId: 'another-work', t: 'cmd', command: { cmd: 'start' } }, consoleWindow);
        await settle();
        expect(stage.context.waiting).toBeTrue();
      });
    });

    it('a host that rules out a second window (the CMS preview frame: presenter false) offers none', async () => {
      const win = (linkWindow = new FakeLinkWindow());
      await mount({ presenter: false });
      expect(host.querySelector('pw-stage-start [data-stage-presenter]')).toBeNull();
      expect(host.querySelector('[data-stage-presenter-note]')).toBeNull();
      await press('s');
      expect(win.opened).toEqual([]);
      from(win, new LinkPartner(), { t: 'ping', role: 'stage' }); // nor does it become some stage's console
      await settle();
      expect(stage.role).toBe('single');
    });

    it('a stage window without its console (a bookmark, the console closed) reads alone', async () => {
      linkWindow = new FakeLinkWindow(); // no opener
      await mount({ role: 'stage' });
      expect(stage.role).toBe('single');
      expect(host.querySelector('pw-stage-start')).not.toBeNull();
    });

    it('a reloaded console: the stage window that still speaks to it makes it the console again', async () => {
      const win = (linkWindow = new FakeLinkWindow());
      await mount(true);
      expect(stage.role).toBe('single');
      const stageWindow = new LinkPartner();
      from(win, stageWindow, { t: 'ping', role: 'stage' });
      await settle(false);
      expect(stage.role).toBe('presenter');
      expect(host.querySelector('pw-stage-presenter')).not.toBeNull();
      expect(stageWindow.sent).toEqual([jasmine.objectContaining({ t: 'hello', role: 'presenter' })]);
      expect(commandsTo(stageWindow)).toEqual([]); // the stage keeps its own choices
    });
  });
});
