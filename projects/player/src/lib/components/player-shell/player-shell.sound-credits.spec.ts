/**
 * PlayerShellComponent ↔ sound credits (format 1.18 `attribution`): the
 * entries are offered only for a work whose sounds carry an attribution and
 * only while the host leaves `showSoundCredits` on; the sheet is created
 * from its chunk when a reader opens it, lies over the sheet it was opened
 * from and closes first.
 *
 * Real manifest / flow / variable services as in the behaviour spec; the
 * template is reduced to the outlet the sheet is created in.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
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
import { BubbleVoiceService } from '../../services/bubble-voice.service';
import type { PanelWaveManifest } from '../../types';

const CREDITED = [
  { id: 'aud-whoosh', category: 'audio', role: 'sfx', attribution: { title: 'Whoosh', license: 'CC0-1.0' }, variants: [] },
  { id: 'aud-zap', category: 'audio', role: 'sfx', attribution: { title: 'Zap', author: 'Jane Doe', source: 'https://sounds.example.org/zap', license: 'CC-BY-4.0', required: true }, variants: [] },
];
const UNCREDITED = [{ id: 'aud-quiet', category: 'audio', role: 'sfx', variants: [] }];

const work = (catalog: unknown[]): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: { id: 'work-credits', title: { 'en-US': 'Credits' }, locales: ['en-US'], default_locale: 'en-US' },
    assets: { catalog },
    chapters: [{ id: 'c1', title: { 'en-US': 'One' }, panels: { p1: { layers: [] }, p2: { layers: [] } }, graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }] } }],
  }) as unknown as PanelWaveManifest;

describe('PlayerShellComponent sound credits', () => {
  let fixture: ComponentFixture<PlayerShellComponent>;
  let shell: PlayerShellComponent;

  const priv = () => shell as unknown as { closableDialogOpen(): boolean; closeTopDialog(): void };
  const sheet = (): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector('pw-sound-credits');
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };

  /** Create the shell with `manifest` and let it load. */
  async function start(manifest: PanelWaveManifest, inputs: Partial<PlayerShellComponent> = {}): Promise<void> {
    fixture = TestBed.createComponent(PlayerShellComponent);
    shell = fixture.componentInstance;
    Object.assign(shell, { manifest, ...inputs });
    fixture.detectChanges();
    await settle();
  }

  async function open(): Promise<void> {
    await shell.openSoundCredits();
    fixture.detectChanges();
  }

  beforeEach(() => {
    localStorage.removeItem('pw-social');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TranslationService, useValue: { setLanguage: () => undefined, instant: (k: string) => k } },
        { provide: TrackingService, useValue: { configure: () => undefined, setConsent: () => undefined, track: () => undefined, flushSync: () => undefined } },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject() } },
        { provide: VideoSequencerService, useValue: { queueComplete: new Subject(), start: () => undefined, reset: () => undefined, getStallTimeout: () => 10_000 } },
        { provide: AudioEngineService, useValue: jasmine.createSpyObj('AudioEngineService', ['setMasterVolume', 'setRoleVolume', 'setMasterMuted', 'setMediaMuted', 'setRoleMuted']) },
        { provide: PanelAudioService, useValue: { syncPanel: () => undefined, stopAll: () => undefined } },
        // The real one wakes the audio engine on the reader's first gesture — in these tests, a click on the sheet.
        { provide: BubbleVoiceService, useValue: { setEnabled: () => undefined, stopAll: () => undefined } },
      ],
    });
    // Only the place the sheet is created in: the rest of the template is not under test.
    TestBed.overrideComponent(PlayerShellComponent, { set: { template: '<ng-container #soundCreditsOutlet />', imports: [] } });
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    fixture.destroy();
  });

  describe('the entries', () => {
    it('are offered for a work whose sounds carry an attribution, unless the host says otherwise', async () => {
      await start(work(CREDITED));
      expect(shell.showSoundCredits).toBeTrue();
      expect(shell.hasSoundCredits).toBeTrue();
      expect(shell.soundCreditsOffered).toBeTrue();
    });

    it('are not offered for a work without such sounds', async () => {
      await start(work(UNCREDITED));
      expect(shell.hasSoundCredits).toBeFalse();
      expect(shell.soundCreditsOffered).toBeFalse();
    });

    it('are switched off by a host that prints the credits itself — the work still has them', async () => {
      await start(work(CREDITED), { showSoundCredits: false });
      expect(shell.hasSoundCredits).toBeTrue();
      expect(shell.soundCreditsOffered).toBeFalse();
    });

    it('follow the work when another one is loaded', async () => {
      await start(work(CREDITED));
      const next = work(UNCREDITED);
      shell.manifest = next;
      shell.ngOnChanges({ manifest: new SimpleChange(undefined, next, false) });
      await settle();
      expect(shell.soundCreditsOffered).toBeFalse();
    });
  });

  describe('the sheet', () => {
    it('is not there until a reader opens it; then it lists the work\'s credits, required first', async () => {
      await start(work(CREDITED));
      expect(sheet()).toBeNull();
      expect(shell.soundCreditsOpen).toBeFalse();

      await open();
      expect(shell.soundCreditsOpen).toBeTrue();
      expect(sheet()?.querySelector('[role="dialog"]')).not.toBeNull();
      expect(Array.from(sheet()?.querySelectorAll('li') ?? []).map((li) => li.getAttribute('data-sound'))).toEqual(['aud-zap', 'aud-whoosh']);
    });

    it('opens once, however often it is asked for', async () => {
      await start(work(CREDITED));
      await Promise.all([shell.openSoundCredits(), shell.openSoundCredits()]);
      await open();
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('pw-sound-credits').length).toBe(1);
    });

    it('does not open for a work without credits', async () => {
      await start(work(UNCREDITED));
      await open();
      expect(sheet()).toBeNull();
      expect(shell.soundCreditsOpen).toBeFalse();
    });

    it('opens for a host that hid the entries and offers the sheet from its own menu', async () => {
      await start(work(CREDITED), { showSoundCredits: false });
      await open();
      expect(sheet()).not.toBeNull();
    });

    it('closes on its own close request', async () => {
      await start(work(CREDITED));
      await open();
      (sheet()?.querySelector('.x') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(sheet()).toBeNull();
      expect(shell.soundCreditsOpen).toBeFalse();
    });

    it('does not appear when it was closed before its chunk arrived', async () => {
      await start(work(CREDITED));
      const opening = shell.openSoundCredits();
      shell.closeSoundCredits();
      await opening;
      fixture.detectChanges();
      expect(sheet()).toBeNull();
    });

    it('lies over the sheet it was opened from: it counts as an open dialog and closes first', async () => {
      await start(work(CREDITED));
      shell.settingsVisible = true;
      await open();
      expect(priv().closableDialogOpen()).toBeTrue();

      priv().closeTopDialog();
      fixture.detectChanges();
      expect(sheet()).toBeNull();
      expect(shell.settingsVisible).toBeTrue();

      priv().closeTopDialog();
      expect(shell.settingsVisible).toBeFalse();
      expect(priv().closableDialogOpen()).toBeFalse();
    });

    it('keeps the story still while it is open on its own', async () => {
      await start(work(CREDITED));
      await open();
      // Past the sheet's own key handling, as if the key had been pressed elsewhere on the page.
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await settle();
      expect(shell.getCurrentPanelId()).toBe('p1');
      shell.handleKeyboard(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(sheet()).toBeNull();
    });

    it('is closed when another work is loaded', async () => {
      await start(work(CREDITED));
      await open();
      const next = work(CREDITED);
      shell.manifest = next;
      shell.ngOnChanges({ manifest: new SimpleChange(undefined, next, false) });
      await settle();
      expect(sheet()).toBeNull();
      expect(shell.soundCreditsOpen).toBeFalse();
    });
  });
});
