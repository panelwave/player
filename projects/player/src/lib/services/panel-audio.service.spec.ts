/**
 * PanelAudioService tests: manifest → engine resolution, panel enter/leave
 * lifecycle, cross-panel continuity and the autoplay-policy retry.
 */

import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import {
  PanelAudioService,
  PANEL_AUDIO_LEAVE_FADE_MS,
  PANEL_AUDIO_STAGE_LEAVE_FADE_MS,
  PANEL_AUDIO_WARM_MAX,
  busForRole,
} from './panel-audio.service';
import { AudioEngineService } from './audio-engine.service';
import { ManifestService } from './manifest.service';
import { UserGestureService } from './user-gesture.service';
import type { Panel } from '../types';

class MockGesture {
  private readonly subject = new BehaviorSubject<boolean>(false);
  readonly userHasInteracted$ = this.subject.asObservable();
  hasInteracted(): boolean {
    return this.subject.value;
  }
  set(value: boolean): void {
    this.subject.next(value);
  }
}

describe('PanelAudioService', () => {
  let service: PanelAudioService;
  let gesture: MockGesture;
  let active: Set<string>;
  let engine: {
    play: jasmine.Spy;
    stop: jasmine.Spy;
    isActive: (id: string) => boolean;
    setTrackVolume: jasmine.Spy;
    resumeContext: jasmine.Spy;
    prepare: jasmine.Spy;
    isMasterMuted: () => boolean;
    isRoleMuted: (role: string) => boolean;
  };
  /** What the reader has switched off: 'master' or a bus. */
  let muted: Set<string>;
  let catalog: Record<string, unknown>;

  const audioAsset = (id: string, src: string, role?: string, loop?: boolean) => ({
    id,
    category: 'audio',
    role,
    variants: [{ src, mime: 'audio/mpeg', loop }],
  });

  beforeEach(() => {
    active = new Set<string>();
    muted = new Set<string>();
    gesture = new MockGesture();
    engine = {
      play: jasmine.createSpy('engine.play').and.callFake((track: { id: string }) => {
        active.add(track.id);
        return Promise.resolve();
      }),
      stop: jasmine.createSpy('engine.stop').and.callFake((id: string) => {
        active.delete(id);
        return Promise.resolve();
      }),
      isActive: (id: string) => active.has(id),
      setTrackVolume: jasmine.createSpy('engine.setTrackVolume'),
      resumeContext: jasmine.createSpy('engine.resumeContext').and.returnValue(Promise.resolve()),
      prepare: jasmine.createSpy('engine.prepare'),
      isMasterMuted: () => muted.has('master'),
      isRoleMuted: (role: string) => muted.has(role),
    };
    catalog = {
      'amb-street': audioAsset('amb-street', 'street.mp3', 'ambient', true),
      'sfx-door': audioAsset('sfx-door', 'door.mp3', 'sfx'),
      'ui-click': audioAsset('ui-click', 'click.mp3', 'ui'),
      'theme': audioAsset('theme', 'https://media.example.com/theme.mp3'),
      'not-audio': { id: 'not-audio', category: 'image', variants: [{ src: 'x.png' }] },
    };
    const manifestMock = {
      getAsset: (id: string) => catalog[id] ?? null,
      getManifest: () => ({ assets: { base: { audioBase: 'https://cdn.example.com/audio/' } } }),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngineService, useValue: engine },
        { provide: ManifestService, useValue: manifestMock },
        { provide: UserGestureService, useValue: gesture },
      ],
    });
    service = TestBed.inject(PanelAudioService);
  });

  afterEach(() => {
    service.stopAll();
  });

  const panelWith = (audio: Panel['audio'], layers?: Panel['layers']): Panel =>
    ({ audio, layers }) as unknown as Panel;

  describe('busForRole', () => {
    it('maps manifest roles onto engine buses', () => {
      expect(busForRole('ambient')).toBe('ambient');
      expect(busForRole('music')).toBe('music');
      expect(busForRole('voiceover')).toBe('voiceover');
      expect(busForRole('sfx')).toBe('sfx');
      expect(busForRole('ui')).toBe('sfx');
      // Schema 1.19: plays only with Describe panels on (the shell mutes the bus while off).
      expect(busForRole('description')).toBe('description');
      expect(busForRole('none')).toBe('music');
      expect(busForRole(undefined)).toBe('music');
    });
  });

  describe('resolution', () => {
    it('starts a panel audio track resolved against the catalog and audio base', () => {
      service.syncPanel(
        'p1',
        panelWith([{ assetId: 'amb-street', role: 'ambient', loop: true, gain: 0.5 }]),
        {}
      );

      expect(engine.play).toHaveBeenCalledWith({
        id: 'amb-street',
        url: 'https://cdn.example.com/audio/street.mp3',
        role: 'ambient',
        loop: true,
        volume: 0.5,
      });
    });

    it('keeps absolute variant URLs, defaults gain to 1 and the role to the music bus', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'theme' }]), {});

      expect(engine.play).toHaveBeenCalledWith(
        jasmine.objectContaining({
          id: 'theme',
          url: 'https://media.example.com/theme.mp3',
          role: 'music',
          loop: false,
          volume: 1,
        })
      );
    });

    it('falls back to the catalog role and puts ui sounds on the sfx bus', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'ui-click' }]), {});

      expect(engine.play).toHaveBeenCalledWith(jasmine.objectContaining({ id: 'ui-click', role: 'sfx' }));
    });

    it('clamps gain to 0-2', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'sfx-door', gain: 5 }]), {});

      expect(engine.play).toHaveBeenCalledWith(jasmine.objectContaining({ volume: 2 }));
    });

    it('resolves kind:audio layers too', () => {
      service.syncPanel(
        'p1',
        panelWith(undefined, [
          { kind: 'audio', id: 'l1', assetId: 'amb-street', loop: true } as never,
          { kind: 'image', id: 'l2', assetId: 'img' } as never,
        ]),
        {}
      );

      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.play).toHaveBeenCalledWith(
        jasmine.objectContaining({ id: 'amb-street', role: 'ambient', loop: true })
      );
    });

    it('skips tracks whose asset is missing or not audio (warning once)', () => {
      const warn = spyOn(console, 'warn');

      service.syncPanel('p1', panelWith([{ assetId: 'nope' }, { assetId: 'not-audio' }]), {});
      service.syncPanel('p2', panelWith([{ assetId: 'nope' }]), {});

      expect(engine.play).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(2);
    });

    it('gives a twice-referenced asset distinct engine ids', () => {
      service.syncPanel(
        'p1',
        panelWith([{ assetId: 'sfx-door' }, { assetId: 'sfx-door', startAtMs: 0 }]),
        {}
      );

      const ids = engine.play.calls.allArgs().map((args) => (args[0] as { id: string }).id);
      expect(ids).toEqual(['sfx-door', 'sfx-door#2']);
    });
  });

  describe('visibleIf', () => {
    it('does not start a track whose condition is false', () => {
      service.syncPanel(
        'p1',
        panelWith([{ assetId: 'sfx-door', visibleIf: { '==': [{ var: 'door' }, 'open'] } }]),
        { door: 'closed' }
      );

      expect(engine.play).not.toHaveBeenCalled();
    });

    it('starts it once the variable context satisfies the condition (same panel)', () => {
      const panel = panelWith([
        { assetId: 'amb-street', loop: true },
        { assetId: 'sfx-door', visibleIf: { '==': [{ var: 'door' }, 'open'] } },
      ]);
      service.syncPanel('p1', panel, { door: 'closed' });
      expect(engine.play).toHaveBeenCalledTimes(1);

      service.syncPanel('p1', panel, { door: 'open' });

      expect(engine.play).toHaveBeenCalledTimes(2);
      expect(engine.play.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ id: 'sfx-door' }));
      // The already-playing loop was not restarted.
      expect(engine.stop).not.toHaveBeenCalled();
    });
  });

  describe('panel lifecycle', () => {
    it('stops tracks the next panel does not reference (loops fade, one-shots cut)', () => {
      service.syncPanel(
        'p1',
        panelWith([{ assetId: 'amb-street', loop: true }, { assetId: 'sfx-door' }]),
        {}
      );

      service.syncPanel('p2', panelWith([]), {});

      expect(engine.stop).toHaveBeenCalledWith('amb-street', PANEL_AUDIO_LEAVE_FADE_MS);
      expect(engine.stop).toHaveBeenCalledWith('sfx-door', 0);
      expect(service.getDesiredTrackIds()).toEqual([]);
    });

    it('keeps a looping track playing across consecutive panels and follows its gain', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true, gain: 0.5 }]), {});

      service.syncPanel('p2', panelWith([{ assetId: 'amb-street', loop: true, gain: 0.8 }]), {});

      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(engine.stop).not.toHaveBeenCalled();
      expect(engine.setTrackVolume).toHaveBeenCalledWith('amb-street', 0.8);
    });

    it('restarts a one-shot track when the next panel references it again', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'sfx-door' }]), {});

      service.syncPanel('p2', panelWith([{ assetId: 'sfx-door' }]), {});

      expect(engine.play).toHaveBeenCalledTimes(2);
    });

    it('is idempotent for an unchanged panel', () => {
      const panel = panelWith([{ assetId: 'amb-street', loop: true }, { assetId: 'sfx-door' }]);
      service.syncPanel('p1', panel, {});

      service.syncPanel('p1', panel, {});

      expect(engine.play).toHaveBeenCalledTimes(2);
      expect(engine.stop).not.toHaveBeenCalled();
    });

    it('syncing to no panel stops everything', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }]), {});

      service.syncPanel(undefined, undefined, null);

      expect(engine.stop).toHaveBeenCalledWith('amb-street', PANEL_AUDIO_LEAVE_FADE_MS);
    });
  });

  describe('startAtMs', () => {
    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('delays the start and cancels it when the panel changes first', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'sfx-door', startAtMs: 2500 }]), {});
      expect(engine.play).not.toHaveBeenCalled();

      jasmine.clock().tick(2499);
      expect(engine.play).not.toHaveBeenCalled();
      jasmine.clock().tick(1);
      expect(engine.play).toHaveBeenCalledWith(jasmine.objectContaining({ id: 'sfx-door' }));
    });

    it('a pending start is dropped when the reader leaves before it fires', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'sfx-door', startAtMs: 2500 }]), {});

      service.syncPanel('p2', panelWith([]), {});
      jasmine.clock().tick(3000);

      expect(engine.play).not.toHaveBeenCalled();
    });
  });

  describe('autoplay policy', () => {
    it('retries a refused track (and resumes the context) on the first user gesture', async () => {
      const refusal = Object.assign(new Error('play() failed'), { name: 'NotAllowedError' });
      engine.play.and.returnValue(Promise.reject(refusal));

      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }]), {});
      await Promise.resolve();
      await Promise.resolve();
      expect(engine.play).toHaveBeenCalledTimes(1);

      engine.play.and.callFake((track: { id: string }) => {
        active.add(track.id);
        return Promise.resolve();
      });
      gesture.set(true);

      expect(engine.resumeContext).toHaveBeenCalled();
      expect(engine.play).toHaveBeenCalledTimes(2);
      expect(engine.play.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ id: 'amb-street' }));
    });

    it('does not retry a track the panel no longer wants', async () => {
      const refusal = Object.assign(new Error('play() failed'), { name: 'NotAllowedError' });
      engine.play.and.returnValue(Promise.reject(refusal));

      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }]), {});
      await Promise.resolve();
      await Promise.resolve();
      service.syncPanel('p2', panelWith([]), {});

      gesture.set(true);

      expect(engine.play).toHaveBeenCalledTimes(1);
    });

    it('swallows other playback errors', async () => {
      engine.play.and.returnValue(Promise.reject(new Error('decode')));

      service.syncPanel('p1', panelWith([{ assetId: 'amb-street' }]), {});
      await Promise.resolve();
      await Promise.resolve();
      gesture.set(true);

      expect(engine.play).toHaveBeenCalledTimes(1);
    });
  });

  describe('sound effects (schema 1.18 sfx layers)', () => {
    const sfx = (extra: Record<string, unknown> = {}) => ({ kind: 'sfx', id: 'sfx-1', text: { 'en-US': 'SLAM!' }, assetId: 'sfx-door', ...extra });

    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('plays the sound once on the SFX bus when the lettering appears', () => {
      service.syncPanel('p1', panelWith(undefined, [sfx({ showAtMs: 400, soundOffsetMs: -60, gain: 0.9 })] as any), {});
      expect(engine.play).not.toHaveBeenCalled();
      jasmine.clock().tick(339);
      expect(engine.play).not.toHaveBeenCalled();
      jasmine.clock().tick(2);
      expect(engine.play).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'sfx-door', role: 'sfx', loop: false, volume: 0.9 }));
    });

    it('plays an untimed sound effect at once, whatever role its asset has', () => {
      service.syncPanel('p1', panelWith(undefined, [sfx({ assetId: 'theme' })] as any), {});
      expect(engine.play).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'theme', role: 'sfx', loop: false }));
    });

    it('plays nothing for silent lettering or a sound effect its visibleIf hides', () => {
      const panel = panelWith(undefined, [sfx({ assetId: undefined }), sfx({ id: 'sfx-2', visibleIf: { var: 'heard' } })] as any);
      service.syncPanel('p1', panel, { heard: false });
      jasmine.clock().tick(1000);
      expect(engine.play).not.toHaveBeenCalled();
      service.syncPanel('p1', panel, { heard: true });
      expect(engine.play).toHaveBeenCalledTimes(1);
    });

    it('does not start the sound when the reader leaves the panel first', () => {
      service.syncPanel('p1', panelWith(undefined, [sfx({ showAtMs: 800 })] as any), {});
      service.syncPanel('p2', panelWith([]), {});
      jasmine.clock().tick(2000);
      expect(engine.play).not.toHaveBeenCalled();
    });

    it('replays the sound when the panel is entered again', () => {
      const panel = panelWith(undefined, [sfx()] as any);
      service.syncPanel('p1', panel, {});
      active.delete('sfx-door'); // the one-shot ended
      service.syncPanel('p2', panelWith([]), {});
      service.syncPanel('p1', panel, {});
      expect(engine.play).toHaveBeenCalledTimes(2);
    });

    it('retries a refused sound on the first tap only while its moment is close', async () => {
      const refuse = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
      jasmine.clock().mockDate(new Date(2026, 0, 1, 12, 0, 0));
      engine.play.and.callFake(refuse);
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }], [sfx()] as any), {});
      await Promise.resolve();
      await Promise.resolve();
      expect(engine.play).toHaveBeenCalledTimes(2);

      // The reader taps ten seconds later: the ambience starts, the bang is over.
      engine.play.calls.reset();
      engine.play.and.callFake((track: { id: string }) => { active.add(track.id); return Promise.resolve(); });
      jasmine.clock().tick(10000);
      gesture.set(true);
      expect(engine.play.calls.allArgs().map((args) => args[0].id)).toEqual(['amb-street']);
    });

    it('fetches a timed sound when the panel is entered, so it starts on time', () => {
      service.syncPanel('p1', panelWith(undefined, [sfx({ showAtMs: 3000 })] as any), {});
      expect(engine.prepare).toHaveBeenCalledOnceWith('https://cdn.example.com/audio/door.mp3');
      expect(engine.play).not.toHaveBeenCalled();
      jasmine.clock().tick(3000);
      expect(engine.play).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'sfx-door', url: 'https://cdn.example.com/audio/door.mp3' }));
    });

    it('fetches nothing ahead for a sound that starts with the panel', () => {
      service.syncPanel('p1', panelWith(undefined, [sfx()] as any), {});
      expect(engine.prepare).not.toHaveBeenCalled();
      expect(engine.play).toHaveBeenCalledTimes(1);
    });

    it('neither fetches nor starts the sound while the reader has sound effects or everything muted', () => {
      for (const off of ['sfx', 'master']) {
        muted = new Set([off]);
        service.syncPanel(`p-${off}`, panelWith(undefined, [sfx(), sfx({ id: 'sfx-2', showAtMs: 500 })] as any), {});
        jasmine.clock().tick(1000);
      }
      expect(engine.prepare).not.toHaveBeenCalled();
      expect(engine.play).not.toHaveBeenCalled();
    });

    it('starts a timed sound the reader unmuted before its moment', () => {
      muted.add('sfx');
      service.syncPanel('p1', panelWith(undefined, [sfx({ showAtMs: 800 })] as any), {});
      jasmine.clock().tick(300);
      muted.clear();
      jasmine.clock().tick(500);
      expect(engine.play).toHaveBeenCalledTimes(1);
    });

    it('keeps playing other tracks of a muted bus: a loop is heard again when the reader unmutes', () => {
      muted.add('sfx');
      catalog['sfx-rain'] = audioAsset('sfx-rain', 'rain.mp3', 'sfx', true);
      service.syncPanel('p1', panelWith([{ assetId: 'sfx-rain' }, { assetId: 'sfx-door', startAtMs: 200 }]), {});
      jasmine.clock().tick(200);
      expect(engine.play.calls.allArgs().map((args) => args[0].id)).toEqual(['sfx-rain', 'sfx-door']);
    });

    it('fetches the sounds of the sound effects on the panels ahead, a few and only theirs', () => {
      catalog['sfx-b'] = audioAsset('sfx-b', 'b.mp3', 'sfx');
      const next = panelWith([{ assetId: 'amb-street', loop: true }], [sfx(), sfx({ id: 'sfx-2', assetId: 'sfx-b', showAtMs: 900 }), sfx({ id: 'sfx-3', assetId: undefined })] as any);
      service.warmPanels([next, undefined, panelWith([{ assetId: 'theme' }])], {});
      expect(engine.prepare.calls.allArgs().map((args) => args[0])).toEqual([
        'https://cdn.example.com/audio/door.mp3',
        'https://cdn.example.com/audio/b.mp3',
      ]);
      expect(engine.play).not.toHaveBeenCalled();

      // not more than a few files ahead
      engine.prepare.calls.reset();
      const many = panelWith(undefined, Array.from({ length: 9 }, (_, i) => sfx({ id: `s${i}` })) as any);
      service.warmPanels([many], {});
      expect(engine.prepare).toHaveBeenCalledTimes(PANEL_AUDIO_WARM_MAX);
    });

    it('fetches nothing ahead while sound effects are muted, or for a sound effect its condition hides', () => {
      const next = panelWith(undefined, [sfx({ visibleIf: { var: 'heard' } })] as any);
      service.warmPanels([next], { heard: false });
      muted.add('sfx');
      service.warmPanels([next], { heard: true });
      muted = new Set(['master']);
      service.warmPanels([next], { heard: true });
      expect(engine.prepare).not.toHaveBeenCalled();
    });

    it('retries a refused sound that is only just past', async () => {
      const refuse = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
      jasmine.clock().mockDate(new Date(2026, 0, 1, 12, 0, 0));
      engine.play.and.callFake(refuse);
      service.syncPanel('p1', panelWith(undefined, [sfx()] as any), {});
      await Promise.resolve();
      await Promise.resolve();
      engine.play.calls.reset();
      engine.play.and.returnValue(Promise.resolve());
      jasmine.clock().tick(400);
      gesture.set(true);
      expect(engine.play).toHaveBeenCalledOnceWith(jasmine.objectContaining({ id: 'sfx-door' }));
    });
  });

  describe('live reading (stage mode)', () => {
    const sfx = (extra: Record<string, unknown> = {}) => ({ kind: 'sfx', id: 'sfx-1', text: { 'en-US': 'SLAM!' }, assetId: 'sfx-door', ...extra });
    const HOLD = { live: true, holdSfx: true } as const;

    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('fades a loop the next panel does not continue over 800 ms', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }]), {}, { live: true });
      service.syncPanel('p2', panelWith([]), {}, { live: true });
      expect(engine.stop).toHaveBeenCalledWith('amb-street', PANEL_AUDIO_STAGE_LEAVE_FADE_MS);
    });

    it('cue mode: the sounds of the sound effects wait for their click, fetched; the rest of the panel plays', () => {
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }], [sfx(), sfx({ id: 'sfx-2', showAtMs: 500 })] as any), {}, HOLD);
      jasmine.clock().tick(2000);
      expect(engine.play.calls.allArgs().map((args) => args[0].id)).toEqual(['amb-street']);
      expect(engine.prepare).toHaveBeenCalledWith('https://cdn.example.com/audio/door.mp3');

      expect(service.fireSfx('p1', 'sfx-2')).toBeTrue();
      expect(engine.play.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ id: 'sfx-door#2', role: 'sfx', loop: false }));
      // Its moment was the click: re-syncing the same panel does not replay or stop it.
      service.syncPanel('p1', panelWith([{ assetId: 'amb-street', loop: true }], [sfx(), sfx({ id: 'sfx-2', showAtMs: 500 })] as any), {}, HOLD);
      expect(engine.play).toHaveBeenCalledTimes(2);
      expect(engine.stop).not.toHaveBeenCalledWith('sfx-door#2', jasmine.anything());
    });

    it('fireSfx is refused for another panel, an unknown layer, silent lettering or a hidden one', () => {
      const panel = panelWith(undefined, [sfx(), sfx({ id: 'mute', assetId: undefined }), sfx({ id: 'hid', visibleIf: { var: 'x' } })] as any);
      service.syncPanel('p1', panel, { x: false }, HOLD);
      expect(service.fireSfx('p2', 'sfx-1')).toBeFalse();
      expect(service.fireSfx('p1', 'nope')).toBeFalse();
      expect(service.fireSfx('p1', 'mute')).toBeFalse();
      expect(service.fireSfx('p1', 'hid')).toBeFalse();
      expect(engine.play).not.toHaveBeenCalled();
    });

    it('a fired sound stops when the presenter leaves the panel, and a new panel starts with nothing fired', () => {
      const panel = panelWith(undefined, [sfx()] as any);
      service.syncPanel('p1', panel, {}, HOLD);
      service.fireSfx('p1', 'sfx-1');
      service.syncPanel('p2', panelWith([]), {}, HOLD);
      expect(engine.stop).toHaveBeenCalledWith('sfx-door', 0);
      service.syncPanel('p1', panel, {}, HOLD);
      expect(engine.play).toHaveBeenCalledTimes(1); // back on p1: waits for its click again
    });

    it('stopRole stops the playing sound effects without replaying them on the next sync', () => {
      const panel = panelWith([{ assetId: 'amb-street', loop: true }], [sfx()] as any);
      service.syncPanel('p1', panel, {}, { live: true });
      service.stopRole('sfx');
      expect(engine.stop).toHaveBeenCalledWith('sfx-door', 0);
      expect(engine.stop).not.toHaveBeenCalledWith('amb-street', jasmine.anything());
      service.syncPanel('p1', panel, {}, { live: true });
      expect(engine.play).toHaveBeenCalledTimes(2); // ambience + the first bang only
    });
  });

  describe('stopAll', () => {
    it('stops active tracks and clears pending ones', () => {
      jasmine.clock().install();
      service.syncPanel(
        'p1',
        panelWith([{ assetId: 'amb-street', loop: true }, { assetId: 'sfx-door', startAtMs: 500 }]),
        {}
      );

      service.stopAll();
      jasmine.clock().tick(1000);

      expect(engine.stop).toHaveBeenCalledWith('amb-street', 0);
      expect(engine.play).toHaveBeenCalledTimes(1);
      expect(service.getDesiredTrackIds()).toEqual([]);
      jasmine.clock().uninstall();
    });
  });
});
