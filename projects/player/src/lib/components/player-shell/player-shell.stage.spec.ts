/**
 * PlayerShellComponent in stage mode (live readings): what the stage hides,
 * that the reader's preferences are never touched, the mixer, tracking,
 * motion and the transition rule, and that the reader's own input handlers
 * stand down. First against REAL manifest / flow / state services with the
 * template stubbed, then once with the real template for what is rendered.
 */
import { TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { PlayerShellComponent } from './player-shell.component';
import { TranslationService } from '../../services/translation.service';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { PanelAudioService } from '../../services/panel-audio.service';
import { SequenceAudioService } from '../../services/sequence-audio.service';
import { BubbleVoiceService } from '../../services/bubble-voice.service';
import { PanelDescriptionService } from '../../services/panel-description.service';
import { PlayerStateService, PREFERENCES_STORAGE_KEY } from '../../services/player-state.service';
import type { PanelWaveManifest } from '../../types';
import type { StageOptions } from '../../types/stage.types';

/** p1 (balloon, hotspot, footnote, download widget, sound effect) → p2 → p3; a cover. */
const buildManifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-stage', title: { 'en-US': 'Stage' }, locales: ['en-US'], default_locale: 'en-US' },
    tracking: { consent: { required: false } },
    extras: { cover: { id: 'cov', contentType: 'image', url: 'https://cdn.example/cover.jpg' } },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'One' },
        panels: {
          p1: {
            layers: [
              { id: 'w1', kind: 'download', assetId: 'f1', x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
              { id: 's1', kind: 'sfx', text: { 'en-US': 'KRACH' }, x: 0.5, y: 0.5, width: 0.3, height: 0.2 },
            ],
            speechBubbles: [{ id: 'b1', text: { 'en-US': 'You are late.' }, x: 0.1, y: 0.1, w: 0.3, h: 0.2 }],
            hotspots: [
              { id: 'h1', shape: { type: 'rect', x: 0.6, y: 0.6, w: 0.2, h: 0.2 }, action: { type: 'goTo', to: 'p3' } },
            ],
            footnotes: [{ id: 'fn1', text: { 'en-US': 'A note.' } }],
          },
          p2: { layers: [] },
          p3: { layers: [] },
        },
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3', transition: { type: 'slide', dir: 'left', durationMs: 300 } }] },
      },
    ],
  }) as unknown as PanelWaveManifest;

/** p2 offers a hotspot choice (back to p1 / on to p3) next to a variable hotspot; p1 keeps its single jump. */
const hotspotChoiceManifest = (): PanelWaveManifest => {
  const manifest = buildManifest() as unknown as { chapters: { panels: Record<string, Record<string, unknown>> }[] };
  const rect = { type: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
  manifest.chapters[0].panels['p2'] = {
    layers: [],
    hotspots: [
      { id: 'back', shape: rect, label: { 'en-US': 'Go back' }, action: { type: 'goTo', to: 'p1' } },
      { id: 'lamp', shape: rect, label: { 'en-US': 'Lamp' }, action: { type: 'setVariables', mutations: [] } },
      { id: 'on', shape: rect, label: { 'en-US': 'Go on' }, action: { type: 'goTo', to: 'p3' } },
    ],
  };
  return manifest as unknown as PanelWaveManifest;
};

/** Tracking stand-in with the real suppression contract (held session_start). */
class FakeTracking {
  suppressed = false;
  held = false;
  sent: string[] = [];
  readonly configure = (): void => undefined;
  readonly setConsent = (): void => undefined;
  readonly setChapterUuids = (): void => undefined;
  readonly setSessionId = (): void => undefined;
  readonly flushSync = (): void => undefined;
  isSuppressed(): boolean {
    return this.suppressed;
  }
  setSuppressed(suppressed: boolean, options: { dropHeld?: boolean } = {}): void {
    this.suppressed = suppressed;
    if (suppressed) return;
    if (this.held && !options.dropHeld) this.sent.push('session_start');
    this.held = false;
  }
  track(type: string): void {
    if (this.suppressed) {
      if (type === 'session_start') this.held = true;
      return;
    }
    this.sent.push(type);
  }
}

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve));
  await new Promise((resolve) => setTimeout(resolve));
};

describe('PlayerShellComponent stage mode', () => {
  let shell: PlayerShellComponent;
  let tracking: FakeTracking;
  let engine: jasmine.SpyObj<AudioEngineService>;
  let bubbleVoice: jasmine.SpyObj<BubbleVoiceService>;
  let descriptions: jasmine.SpyObj<PanelDescriptionService>;
  let panelAudio: jasmine.SpyObj<PanelAudioService>;
  let sequenceAudio: jasmine.SpyObj<SequenceAudioService>;

  /** `mockSpeech`: stand-ins for the bubble-voice and description services (class tests only). */
  const providers = (mockSpeech = true) => [
    provideHttpClient(),
    provideHttpClientTesting(),
    { provide: TrackingService, useValue: tracking },
    { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
    {
      provide: VideoSequencerService,
      useValue: { queueComplete: new Subject(), start: () => undefined, reset: () => undefined, getStallTimeout: () => 10_000 },
    },
    { provide: AudioEngineService, useValue: engine },
    { provide: PanelAudioService, useValue: panelAudio },
    { provide: SequenceAudioService, useValue: sequenceAudio },
    ...(mockSpeech
      ? [
          { provide: BubbleVoiceService, useValue: bubbleVoice },
          { provide: PanelDescriptionService, useValue: descriptions },
        ]
      : []),
  ];

  /** The reader's own choices on this device: sound effects off, voices on, quiet. */
  const READER_PREFS = JSON.stringify({ sfx: false, voices: true, masterVolume: 0.3 });

  beforeEach(() => {
    localStorage.removeItem('pw-social');
    // Before any service reads it (PlayerStateService loads it once).
    localStorage.setItem(PREFERENCES_STORAGE_KEY, READER_PREFS);
    tracking = new FakeTracking();
    engine = jasmine.createSpyObj('AudioEngineService', [
      'setMasterVolume',
      'setRoleVolume',
      'setMasterMuted',
      'setMediaMuted',
      'setRoleMuted',
      'setRoleDuck',
      'stopAll',
    ]);
    bubbleVoice = jasmine.createSpyObj('BubbleVoiceService', ['setEnabled', 'stopAll', 'setCurrentPanel', 'syncPanel']);
    descriptions = jasmine.createSpyObj(
      'PanelDescriptionService',
      ['setEnabled', 'stopAll', 'setCurrentPanel', 'descriptionMs', 'isSpeaking'],
      { speaking$: new Subject<string | null>() }
    );
    descriptions.descriptionMs.and.returnValue(0);
    panelAudio = jasmine.createSpyObj('PanelAudioService', ['syncPanel', 'stopAll', 'warmPanels', 'fireSfx', 'stopRole']);
    sequenceAudio = jasmine.createSpyObj('SequenceAudioService', ['syncPanel', 'stopAll', 'prefetch']);
  });

  afterEach(() => {
    localStorage.removeItem('pw-social');
    localStorage.removeItem(PREFERENCES_STORAGE_KEY);
  });

  /** On stage past the start screen (the start screen has tests of its own). */
  const started = (stage: StageOptions | boolean | null): StageOptions | boolean | null =>
    stage === true ? { startScreen: false } : stage && typeof stage === 'object' && !('startScreen' in stage) ? { startScreen: false, ...stage } : stage;

  describe('rules (template stubbed)', () => {
    const init = async (stage: StageOptions | boolean | null): Promise<void> => {
      shell.stage = started(stage);
      shell.ngOnInit();
      await flush();
    };

    const change = async (name: string, value: unknown): Promise<void> => {
      (shell as unknown as Record<string, unknown>)[name] = value;
      shell.ngOnChanges({ [name]: new SimpleChange(undefined, value, false) });
      await flush();
    };

    /** The last call to `setRoleMuted` / `setRoleVolume` for a bus. */
    const lastMuted = (role: string) =>
      engine.setRoleMuted.calls.allArgs().filter((a) => a[0] === role).pop()?.[1];
    const lastVolume = (role: string) =>
      engine.setRoleVolume.calls.allArgs().filter((a) => a[0] === role).pop()?.[1];

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [...providers(), { provide: TranslationService, useValue: { setLanguage: () => undefined, instant: (k: string) => k } }],
      });
      TestBed.overrideComponent(PlayerShellComponent, { set: { template: '', imports: [] } });
      shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
      shell.manifest = buildManifest();
    });

    afterEach(() => {
      shell.autoplayEnabled = false;
      shell.ngOnDestroy();
    });

    it('off stage nothing changes', async () => {
      await init(null);
      expect(shell.stageActive).toBeFalse();
      expect(shell.shownSpeech).toBeTrue();
      expect(shell.footnoteMarksShown).toBeTrue();
      expect(shell.coverVisible).toBeTrue();
      expect(shell.stageSurround).toBeNull();
      expect(tracking.sent).toContain('session_start');
    });

    it('hides balloons and footnote marks without touching the reader toggles', async () => {
      await init(true);
      expect(shell.stageActive).toBeTrue();
      expect(shell.speechEnabled).toBeTrue();
      expect(shell.shownSpeech).toBeFalse();
      expect(shell.footnoteMarksShown).toBeFalse();
      expect(shell.stageSurround).toBe('#000');

      shell.stageContext.toggle('balloons'); // `L`
      expect(shell.shownSpeech).toBeTrue();
    });

    it('a hotspot choice is a decision on stage: the stage chooser offers it, choosing runs the hotspot', async () => {
      shell.manifest = hotspotChoiceManifest();
      await init(true);
      expect(shell.stageSkippedInteractions()).toBe(2); // p1's single jump, p2's variable hotspot
      await shell.navigateToPanel('c1', 'p2');
      expect(shell.peekNextPanel()).toBe('decision');
      shell.onShowBranches();
      expect(shell.branchChooserVisible).toBeTrue();
      expect(shell.branchChoices.map((c) => [c.label, c.edge.to, c.hotspot?.id])).toEqual([
        ['Go back', 'p1', 'back'],
        ['Go on', 'p3', 'on'],
      ]);
      await shell.onBranchChosen(shell.branchChoices[1]);
      expect(shell.branchChooserVisible).toBeFalse();
      expect(shell.stagePosition?.panelId).toBe('p3');
    });

    it('off stage the hotspots stay with the reader: no decision, the chooser lists edges', async () => {
      shell.manifest = hotspotChoiceManifest();
      await init(null);
      await shell.navigateToPanel('c1', 'p2');
      expect(shell.peekNextPanel()).toEqual(jasmine.objectContaining({ panelId: 'p3' }));
      shell.onShowBranches();
      expect(shell.branchChoices.map((c) => c.hotspot)).toEqual([undefined]);
    });

    it('never writes the reader preferences (pw-preferences)', async () => {
      await init({ descriptions: true });
      shell.stageContext.toggle('balloons');
      shell.stageContext.toggle('sfxLettering');
      shell.stageContext.toggle('descriptions');
      shell.stageContext.toggle('musicMuted');
      shell.stageContext.nudgeMusicVolume(-3);
      await change('stage', null);
      expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBe(READER_PREFS);
      expect(TestBed.inject(PlayerStateService).getPreferences().sfx).toBeFalse();
      expect(shell.sfxEnabled).toBeFalse();
    });

    it('mixes for the stage and gives the reader mix back when the stage ends', async () => {
      // The reader muted sound effects and has voices on — none of it may reach the stage.
      await init({ music: { volume: 0.6 } });
      expect(lastMuted('sfx')).toBeFalse();
      expect(lastMuted('voiceover')).toBeTrue();
      expect(lastMuted('description')).toBeTrue();
      expect(lastVolume('music')).toBe(0.6);
      expect(lastVolume('ambient')).toBe(0.6);
      expect(engine.setMasterVolume.calls.mostRecent().args[0]).toBe(1);
      expect(bubbleVoice.setEnabled.calls.mostRecent().args[0]).toBeFalse();
      expect(descriptions.setEnabled.calls.mostRecent().args[0]).toBeFalse();

      shell.stageContext.toggle('musicMuted'); // `M`
      expect(lastMuted('music')).toBeTrue();
      expect(lastMuted('ambient')).toBeTrue();
      shell.stageContext.toggle('allMuted'); // `Shift+M`
      expect(engine.setMasterMuted.calls.mostRecent().args[0]).toBeTrue();

      await change('stage', null);
      expect(lastMuted('sfx')).toBeTrue();
      expect(lastMuted('voiceover')).toBeFalse();
      expect(lastMuted('music')).toBeFalse();
      expect(lastVolume('music')).toBe(1);
      expect(engine.setMasterVolume.calls.mostRecent().args[0]).toBe(0.3);
      expect(engine.setMasterMuted.calls.mostRecent().args[0]).toBeFalse();
      expect(bubbleVoice.setEnabled.calls.mostRecent().args[0]).toBeTrue();
    });

    it('inclusive reading speaks the panel descriptions (`D`)', async () => {
      await init({ descriptions: true });
      expect(lastMuted('description')).toBeFalse();
      expect(descriptions.setEnabled.calls.mostRecent().args[0]).toBeTrue();
      shell.stageContext.toggle('descriptions');
      expect(lastMuted('description')).toBeTrue();
      expect(descriptions.setEnabled.calls.mostRecent().args[0]).toBeFalse();
    });

    it('a reading is never counted: tracking is held before the session opens and dropped after', async () => {
      await init(true);
      expect(tracking.suppressed).toBeTrue();
      expect(tracking.held).toBeTrue();
      expect(tracking.sent).toEqual([]);

      // Switched off mid-load: still not counted (the session opened on stage).
      await change('stage', null);
      expect(tracking.suppressed).toBeTrue();
      shell.ngOnDestroy();
      expect(tracking.suppressed).toBeFalse();
      expect(tracking.sent).toEqual([]);
    });

    it('leaves a host privacy mode alone', async () => {
      tracking.suppressed = true;
      await init(true);
      shell.ngOnDestroy();
      expect(tracking.suppressed).toBeTrue();
    });

    it('motion: the stage level is the only source, the OS preference only seeds it', async () => {
      await init({ motion: 'full' });
      (shell as unknown as { osReducedMotion: boolean }).osReducedMotion = true;
      shell.reducedMotion = true;
      expect(shell.motionReduced).toBeFalse();
      await change('stage', { motion: 'none' });
      expect(shell.motionReduced).toBeTrue();
      await change('stage', null);
      expect(shell.motionReduced).toBeTrue(); // reader rules again (host input + OS)
    });

    it('plays the stage transition where the edge has none; keeps authored ones; memoized', async () => {
      await init(true);
      shell.viewportTransition = null;
      const fallback = shell.displayTransition;
      expect(fallback).toEqual({ type: 'fade', durationMs: 600, easing: 'ease-in-out' });
      expect(shell.displayTransition).toBe(fallback);

      const authored = { type: 'slide' as const, dir: 'left' as const, durationMs: 300 };
      shell.viewportTransition = authored;
      expect(shell.displayTransition).toBe(authored);

      await change('stage', { motion: 'calm' });
      expect(shell.displayTransition).toEqual({ type: 'fade', durationMs: 300, easing: 'ease-in-out' });

      await change('stage', null);
      expect(shell.displayTransition).toBe(authored);
    });

    it("the reader's keys, clicks, swipes and double clicks stand down", async () => {
      await init(true);
      expect(shell.getCurrentPanelId()).toBe('p1');
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 't' }));
      shell.onSwipe('left');
      shell.onViewportNext();
      await flush();
      expect(shell.getCurrentPanelId()).toBe('p1');

      shell.onViewportClick();
      expect(shell.toolbarVisible).toBeFalse();
      const view = shell.viewMode;
      shell.onPanelDoubleClick('p1');
      expect(shell.viewMode).toBe(view);

      // The stage controller drives the public navigation API.
      await shell.navigateNext();
      expect(shell.getCurrentPanelId()).toBe('p2');
    });

    it('no cover, no bookmark resume, no previous-to-cover on stage', async () => {
      localStorage.setItem('pw-social', JSON.stringify({ 'work-stage': { bookmark: { chapterId: 'c1', panelId: 'p3' } } }));
      await init(true);
      expect(shell.coverVisible).toBeFalse();
      expect(shell.getCurrentPanelId()).toBe('p1');
      shell.showCoverPage();
      expect(shell.coverVisible).toBeFalse();
    });

    it('switched on mid-read: the cover and every reader overlay close, autoplay stops', async () => {
      await init(null);
      expect(shell.coverVisible).toBeTrue();
      shell.toolbarVisible = true;
      shell.thumbnailsVisible = true;
      shell.tocVisible = true;
      shell.settingsVisible = true;
      shell.autoplayEnabled = true;
      await change('stage', true);
      expect(shell.coverVisible).toBeFalse();
      expect(shell.toolbarVisible).toBeFalse();
      expect(shell.thumbnailsVisible).toBeFalse();
      expect(shell.tocVisible).toBeFalse();
      expect(shell.settingsVisible).toBeFalse();
      expect(shell.autoplayEnabled).toBeFalse();
      // A host's showToolbar does not bring the toolbar back on stage.
      await change('showToolbar', true);
      expect(shell.toolbarVisible).toBeFalse();
    });

    it('a booth loop steps with the stage autoplay: the reader autoplay stops', async () => {
      await init(null);
      shell.autoplayEnabled = true;
      await change('stage', { loop: true });
      expect(shell.autoplayEnabled).toBeFalse();
      expect(shell.stageContext.live.autoplay).toBeTrue();
      expect(shell.stageDwellMs()).toBeGreaterThan(0);
    });

    it('the start screen holds the story: nothing heard until Start, then the panel plays from its beginning', async () => {
      await init({ startScreen: true });
      expect(shell.stageWaiting).toBeTrue();
      expect(panelAudio.syncPanel.calls.mostRecent().args[1]).toBeUndefined();
      expect(sequenceAudio.syncPanel.calls.mostRecent().args[0]).toBeUndefined();

      shell.stageContext.set({ waiting: false });
      expect(shell.stageWaiting).toBeFalse();
      expect(panelAudio.syncPanel.calls.mostRecent().args[0]).toBe('p1');
      expect(panelAudio.syncPanel.calls.mostRecent().args[1]).toBeDefined();
      expect(sequenceAudio.syncPanel.calls.mostRecent().args[0]).toBe('p1');
    });

    it('the cover card ducks the music like the curtain', async () => {
      await init(true);
      shell.stageContext.set({ cover: true });
      expect(engine.setRoleDuck).toHaveBeenCalledWith('music', 0.2, 800, 'stage');
      shell.stageContext.set({ cover: false });
      expect(engine.setRoleDuck.calls.mostRecent().args).toEqual(['ambient', 1, 800, 'stage']);
    });

    it('the end card fades every sound out over 3 s; back in the story the panel plays again', async () => {
      await init(true);
      shell.stageEndAudio(true);
      expect(panelAudio.stopAll).toHaveBeenCalledWith(3000);
      expect(sequenceAudio.stopAll).toHaveBeenCalledWith(3000);
      expect(panelAudio.syncPanel.calls.mostRecent().args[1]).toBeUndefined();
      shell.stageEndAudio(false);
      expect(panelAudio.syncPanel.calls.mostRecent().args[0]).toBe('p1');
      expect(panelAudio.syncPanel.calls.mostRecent().args[1]).toBeDefined();
    });

    it('reports the range for the start screen: from the current panel to the end', async () => {
      await init(true);
      expect(shell.stageRangeReport()).toEqual(jasmine.objectContaining({ panels: 3, locked: 0, ageLocked: [], videos: 0 }));
      shell.stageContext.updateSettings({ range: { from: { panelId: 'p2' }, to: { panelId: 'p2' } } });
      expect(shell.stageRangeReport().panels).toBe(1);
    });

    /** p1's sound effect with a sound (the fixture's has none). */
    const withSfxSound = (): PanelWaveManifest => {
      const manifest = buildManifest() as unknown as { chapters: { panels: Record<string, { layers: Record<string, unknown>[] }> }[] };
      manifest.chapters[0].panels['p1'].layers[1]['assetId'] = 'snd';
      return manifest as unknown as PanelWaveManifest;
    };

    it('sound follows the stage: music by ranges, longer fades; off stage as the reader', async () => {
      await init({ music: { onEnd: 'silence' } });
      expect(panelAudio.syncPanel.calls.mostRecent().args[3]).toEqual({ live: true, holdSfx: false });
      expect(sequenceAudio.syncPanel.calls.mostRecent().args[2]).toEqual({ live: true, onEnd: 'silence' });
      expect(shell.stageContext.cue).toBeNull();

      await change('stage', null);
      expect(panelAudio.syncPanel.calls.mostRecent().args[3]).toEqual({ live: false, holdSfx: false });
      expect(sequenceAudio.syncPanel.calls.mostRecent().args[2]).toEqual({});
    });

    it('sound effects on cue: their sounds are held, the cue state follows the panel, a cue fires through the shell', async () => {
      shell.manifest = withSfxSound();
      await init({ sfxCue: 'click' });
      expect(panelAudio.syncPanel.calls.mostRecent().args[3]).toEqual({ live: true, holdSfx: true });
      expect(shell.stageContext.cue).toEqual({ panelId: 'p1', layers: ['s1'], shown: 0 });
      expect(shell.stageContext.sfxCueState('p1', 's1')).toBeFalse();

      panelAudio.fireSfx.and.returnValue(true);
      expect(shell.fireStageSfx('p1', 's1')).toBeTrue();
      expect(panelAudio.fireSfx).toHaveBeenCalledWith('p1', 's1');

      // Stepping back into a panel shows its cues as given.
      await shell.navigateToPanel('c1', 'p2');
      expect(shell.stageContext.cue).toEqual({ panelId: 'p2', layers: [], shown: 0 });
      shell.stageContext.setCueEntry('end');
      await shell.navigateToPanel('c1', 'p1');
      expect(shell.stageContext.cue).toEqual({ panelId: 'p1', layers: ['s1'], shown: 1 });

      // Switched to timed on the running stage: re-synced, no cues.
      shell.stageContext.updateSettings({ sfxCue: 'timed' });
      expect(panelAudio.syncPanel.calls.mostRecent().args[3]).toEqual({ live: true, holdSfx: false });
      expect(shell.stageContext.cue).toBeNull();
    });

    it('the curtain ducks music and ambience to 20 % and stops the sound effects; lifted or left, the music comes back', async () => {
      await init(true);
      shell.stageContext.set({ curtain: true });
      expect(engine.setRoleDuck).toHaveBeenCalledWith('music', 0.2, 800, 'stage');
      expect(engine.setRoleDuck).toHaveBeenCalledWith('ambient', 0.2, 800, 'stage');
      expect(panelAudio.stopRole).toHaveBeenCalledWith('sfx', 200);
      engine.setRoleDuck.calls.reset();
      shell.stageContext.nudgeMusicVolume(-1); // another live change: the duck is not ramped again
      expect(engine.setRoleDuck).not.toHaveBeenCalled();
      shell.stageContext.set({ curtain: false });
      expect(engine.setRoleDuck).toHaveBeenCalledWith('music', 1, 800, 'stage');

      shell.stageContext.set({ curtain: true });
      await change('stage', null);
      expect(engine.setRoleDuck.calls.mostRecent().args).toEqual(['ambient', 1, 800, 'stage']);
    });

    it('the sound test plays the first music of the reading, else a tone', async () => {
      const manifest = buildManifest() as unknown as { chapters: Record<string, unknown>[] };
      manifest.chapters[0]['sequenceAudioTracks'] = [
        { id: 't', friendlyId: 't', assetId: 'song', role: 'music', startTime: 0, duration: 0, volume: 0.5 },
      ];
      shell.manifest = manifest as unknown as PanelWaveManifest;
      await init(true);
      expect(shell.stageSoundTestSource()).toEqual({ kind: 'track', assetId: 'song', offsetMs: 0, volume: 0.5 });
      await change('manifest', buildManifest());
      expect(shell.stageSoundTestSource()).toEqual({ kind: 'tone' });
    });
  });

  describe('rendered (real template)', () => {
    let host: HTMLElement;

    beforeEach(async () => {
      await TestBed.configureTestingModule({
        imports: [PlayerShellComponent],
        providers: [...providers(false), provideTranslateService()],
      }).compileComponents();
    });

    const render = async (stage: StageOptions | boolean | null) => {
      const fixture = TestBed.createComponent(PlayerShellComponent);
      shell = fixture.componentInstance;
      host = fixture.nativeElement as HTMLElement;
      fixture.componentRef.setInput('manifest', buildManifest());
      fixture.componentRef.setInput('showCover', false);
      fixture.componentRef.setInput('stage', started(stage));
      fixture.detectChanges();
      await flush();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture;
    };

    afterEach(() => {
      shell.autoplayEnabled = false;
    });

    it('off stage: the reader chrome, balloons, hotspots, marks and widgets are there', async () => {
      const fixture = await render(null);
      expect(host.querySelector('pw-toolbar')).not.toBeNull();
      expect(host.querySelector('.floating-icon')).not.toBeNull();
      expect(host.querySelector('pw-speech-bubbles')).not.toBeNull();
      expect(host.querySelector('pw-hotspots-overlay')).not.toBeNull();
      expect(host.querySelector('[data-pw-widget]')).not.toBeNull();
      expect(host.querySelector('.player-shell.pw-on-stage')).toBeNull();
      fixture.destroy();
    });

    it('on stage: none of the reader UI, no balloons, hotspots, marks or widgets; black surround', async () => {
      const fixture = await render(true);
      expect(host.querySelector('.player-shell.pw-on-stage')).not.toBeNull();
      expect(host.querySelector('pw-toolbar')).toBeNull();
      expect(host.querySelector('pw-thumbnail-strip')).toBeNull();
      expect(host.querySelector('.floating-icon')).toBeNull();
      expect(host.querySelector('pw-speech-bubbles')).toBeNull();
      expect(host.querySelector('pw-hotspots-overlay')).toBeNull();
      expect(host.querySelector('pw-footnote-marks')).toBeNull();
      expect(host.querySelector('[data-pw-widget]')).toBeNull();
      expect(host.querySelector('.nav-arrow')).toBeNull();
      const viewport = host.querySelector('.viewport-container') as HTMLElement;
      expect(getComputedStyle(viewport).backgroundColor).toBe('rgb(0, 0, 0)');

      // Sound-effect lettering: shown, hidden live with `K` (its sound is not the renderer's).
      const sfx = () => host.querySelector('.layer-wrapper.layer-sfx') as HTMLElement | null;
      expect(sfx()).not.toBeNull();
      expect(sfx()!.classList).not.toContain('pw-stage-hidden');
      shell.stageContext.toggle('sfxLettering');
      fixture.detectChanges();
      expect(sfx()!.classList).toContain('pw-stage-hidden');

      // `L` brings the balloons back for this reading.
      shell.stageContext.toggle('balloons');
      fixture.detectChanges();
      expect(host.querySelector('pw-speech-bubbles')).not.toBeNull();
      fixture.destroy();
    });

    it('hides the resting pointer after two seconds', async () => {
      const fixture = await render(true);
      jasmine.clock().install();
      try {
        host.dispatchEvent(new PointerEvent('pointermove'));
        expect(host.classList).not.toContain('pw-stage-cursor-hidden');
        jasmine.clock().tick(2001);
        expect(host.classList).toContain('pw-stage-cursor-hidden');
        host.dispatchEvent(new PointerEvent('pointermove'));
        expect(host.classList).not.toContain('pw-stage-cursor-hidden');
        fixture.destroy();
      } finally {
        jasmine.clock().uninstall();
      }
    });
  });
});
