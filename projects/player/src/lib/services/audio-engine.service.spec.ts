/**
 * Audio Engine Service Tests
 */

import { TestBed } from '@angular/core/testing';
import { AUDIO_PREPARED_MAX, AudioEngineService, AudioTrack, needsCorsMode } from './audio-engine.service';

describe('needsCorsMode', () => {
  it('is true for http(s) files on another origin than the page', () => {
    expect(needsCorsMode('https://cdn.example.com/a.mp3', 'https://read.panelwave.org/x')).toBeTrue();
    expect(needsCorsMode('http://localhost:9000/b/a.mp3', 'http://localhost:4200/player/')).toBeTrue();
  });

  it('is false for same-origin, relative, data/blob URLs and file: pages', () => {
    expect(needsCorsMode('https://read.panelwave.org/a.mp3', 'https://read.panelwave.org/x')).toBeFalse();
    expect(needsCorsMode('assets/a.mp3', 'https://read.panelwave.org/x')).toBeFalse();
    expect(needsCorsMode('data:audio/mpeg;base64,AAAA', 'https://read.panelwave.org/x')).toBeFalse();
    expect(needsCorsMode('assets/a.mp3', 'file:///C:/work/index.html')).toBeFalse();
    expect(needsCorsMode('https://cdn.example.com/a.mp3', 'file:///C:/work/index.html')).toBeFalse();
    expect(needsCorsMode('::not a url', 'nonsense')).toBeFalse();
  });
});

describe('AudioEngineService', () => {
  let service: AudioEngineService;
  let mockAudioContext: any;
  let mockGainNode: any;
  let mockAudio: any;

  beforeEach(() => {
    // Mock GainNode
    mockGainNode = {
      gain: {
        value: 1,
        setValueAtTime: jasmine.createSpy('setValueAtTime'),
        linearRampToValueAtTime: jasmine.createSpy('linearRampToValueAtTime'),
      },
      connect: jasmine.createSpy('connect'),
      disconnect: jasmine.createSpy('disconnect'),
    };

    // Mock AudioContext
    mockAudioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createGain: jasmine.createSpy('createGain').and.returnValue(mockGainNode),
      createMediaElementSource: jasmine.createSpy('createMediaElementSource').and.returnValue({
        connect: jasmine.createSpy('connect'),
        disconnect: jasmine.createSpy('disconnect'),
      }),
      resume: jasmine.createSpy('resume').and.returnValue(Promise.resolve()),
      close: jasmine.createSpy('close').and.returnValue(Promise.resolve()),
    };

    // Mock Audio constructor
    mockAudio = {
      play: jasmine.createSpy('play').and.returnValue(Promise.resolve()),
      pause: jasmine.createSpy('pause'),
      load: jasmine.createSpy('load'),
      volume: 1,
      currentTime: 0,
      duration: 100,
      paused: false,
      loop: false,
      src: '',
      crossOrigin: null,
      addEventListener: jasmine.createSpy('addEventListener'),
      removeEventListener: jasmine.createSpy('removeEventListener'),
    };

    // Mock window.Audio
    spyOn(window as any, 'Audio').and.returnValue(mockAudio);

    // Mock AudioContext constructor
    (window as any).AudioContext = jasmine.createSpy('AudioContext').and.returnValue(mockAudioContext);

    TestBed.configureTestingModule({});
    service = TestBed.inject(AudioEngineService);
  });

  afterEach(() => {
    service.destroy();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('initialize', () => {
    it('should create audio context and gain nodes', async () => {
      await service.initialize();

      expect((window as any).AudioContext).toHaveBeenCalled();
      expect(mockAudioContext.createGain).toHaveBeenCalledTimes(6); // 1 master + 5 roles (incl. description, schema 1.19)
    });

    it('should not reinitialize if already initialized', async () => {
      await service.initialize();
      const calls = (mockAudioContext.createGain as jasmine.Spy).calls.count();

      await service.initialize();

      expect((mockAudioContext.createGain as jasmine.Spy).calls.count()).toBe(calls);
    });
  });

  describe('outputLevel (the meter of the stage sound test)', () => {
    it('is 0 before there is audio; then the RMS of the output, a full-scale sine reading 1; one tap', async () => {
      expect(service.outputLevel()).toBe(0);
      const analyser = {
        fftSize: 0,
        getFloatTimeDomainData: jasmine.createSpy('getFloatTimeDomainData').and.callFake((samples: Float32Array) => {
          for (let i = 0; i < samples.length; i++) samples[i] = Math.sin((2 * Math.PI * i) / 32);
        }),
      };
      mockAudioContext.createAnalyser = jasmine.createSpy('createAnalyser').and.returnValue(analyser);
      await service.initialize();
      expect(service.outputLevel()).toBeCloseTo(1, 2);
      expect(mockGainNode.connect).toHaveBeenCalledWith(analyser);
      service.outputLevel();
      expect(mockAudioContext.createAnalyser).toHaveBeenCalledTimes(1);
    });
  });

  describe('play', () => {
    const mockTrack: AudioTrack = {
      id: 'test-audio',
      url: 'test.mp3',
      role: 'music',
      loop: false,
      volume: 0.8,
    };

    it('should play audio track', async () => {
      await service.play(mockTrack);

      expect((window as any).Audio).toHaveBeenCalled();
      expect(mockAudio.src).toBe(mockTrack.url);
      expect(mockAudio.crossOrigin).toBeNull(); // same-origin file: no CORS mode
      expect(mockAudio.play).toHaveBeenCalled();
    });

    it('loads a file from another origin in CORS mode (else Web Audio outputs silence)', async () => {
      const remote = { ...mockTrack, url: 'https://nbg1.your-objectstorage.com/bucket/ufo.mp3?X-Amz-Signature=x' };
      await service.play(remote);

      expect(mockAudio.crossOrigin).toBe('anonymous');
      expect(mockAudio.src).toBe(remote.url);
    });

    it('should set loop property', async () => {
      const loopingTrack = { ...mockTrack, loop: true };
      await service.play(loopingTrack);

      expect(mockAudio.loop).toBe(true);
    });

    it('setTrackLoop makes a playing one-shot loop (no release at its end) and back', async () => {
      await service.play(mockTrack);
      const ended = mockAudio.addEventListener.calls.allArgs().find((args: unknown[]) => args[0] === 'ended')?.[1];
      expect(ended).toBeDefined();
      service.setTrackLoop('test-audio', true);
      expect(mockAudio.loop).toBeTrue();
      expect(mockAudio.removeEventListener).toHaveBeenCalledWith('ended', ended);
      service.setTrackLoop('test-audio', false);
      expect(mockAudio.loop).toBeFalse();
      const again = mockAudio.addEventListener.calls.mostRecent().args;
      expect(again[0]).toBe('ended');
      // It runs out: the track is released.
      again[1]();
      expect(service.isActive('test-audio')).toBeFalse();
      // Unknown tracks are ignored.
      expect(() => service.setTrackLoop('nope', true)).not.toThrow();
    });

    it('should stop existing track with same ID', async () => {
      await service.play(mockTrack);
      const firstAudio = mockAudio;

      // Create new mock for second play
      const secondMockAudio = { ...mockAudio };
      (window as any).Audio.and.returnValue(secondMockAudio);

      await service.play(mockTrack);

      expect(firstAudio.pause).toHaveBeenCalled();
    });
  });

  describe('prepare (a file fetched ahead of its start)', () => {
    let elements: any[];

    beforeEach(() => {
      elements = [];
      // (a function, not an arrow: it is called with `new`)
      (window as any).Audio.and.callFake(function () {
        const element = { ...mockAudio, play: jasmine.createSpy('play').and.returnValue(Promise.resolve()), load: jasmine.createSpy('load') };
        elements.push(element);
        return element;
      });
    });

    it('makes an element that buffers the file, once per file, without an audio context', () => {
      service.prepare('door.mp3');
      service.prepare('door.mp3');
      service.prepare('');
      expect(elements.length).toBe(1);
      expect(elements[0].src).toBe('door.mp3');
      expect(elements[0].preload).toBe('auto');
      expect(service.isPrepared('door.mp3')).toBeTrue();
      expect((window as any).AudioContext).not.toHaveBeenCalled();
    });

    it('fetches a file from another origin in CORS mode', () => {
      service.prepare('https://cdn.example.com/door.mp3');
      expect(elements[0].crossOrigin).toBe('anonymous');
    });

    it('plays the prepared element instead of starting a download', async () => {
      service.prepare('door.mp3');
      await service.play({ id: 'sfx-door', url: 'door.mp3', role: 'sfx' });
      expect(elements.length).toBe(1);
      expect(elements[0].play).toHaveBeenCalledTimes(1);
      expect(service.isPrepared('door.mp3')).toBeFalse();

      // the next start of the same file has nothing waiting: a new element
      await service.play({ id: 'sfx-door-2', url: 'door.mp3', role: 'sfx' });
      expect(elements.length).toBe(2);
    });

    it('keeps a few files waiting and lets the oldest go', () => {
      for (let i = 0; i <= AUDIO_PREPARED_MAX; i++) service.prepare(`s${i}.mp3`);
      expect(service.isPrepared('s0.mp3')).toBeFalse();
      expect(elements[0].src).toBe('');
      expect(elements[0].load).toHaveBeenCalled();
      expect(service.isPrepared('s1.mp3')).toBeTrue();
      expect(service.isPrepared(`s${AUDIO_PREPARED_MAX}.mp3`)).toBeTrue();
    });

    it('drops what waits when the engine is destroyed', () => {
      service.prepare('door.mp3');
      service.destroy();
      expect(service.isPrepared('door.mp3')).toBeFalse();
      expect(elements[0].src).toBe('');
    });
  });

  describe('stop', () => {
    const mockTrack: AudioTrack = {
      id: 'test-audio',
      url: 'test.mp3',
      role: 'sfx',
    };

    it('should stop playing audio', async () => {
      await service.play(mockTrack);
      await service.stop(mockTrack.id);

      expect(mockAudio.pause).toHaveBeenCalled();
      expect(mockAudio.currentTime).toBe(0);
    });

    it('should handle stopping non-existent track', async () => {
      // Should not throw
      await service.stop('non-existent');
      expect(true).toBe(true);
    });
  });

  describe('pause', () => {
    const mockTrack: AudioTrack = {
      id: 'test-audio',
      url: 'test.mp3',
      role: 'ambient',
    };

    it('should pause playing audio', async () => {
      await service.play(mockTrack);
      service.pause(mockTrack.id);

      expect(mockAudio.pause).toHaveBeenCalled();
    });
  });

  describe('resume', () => {
    const mockTrack: AudioTrack = {
      id: 'test-audio',
      url: 'test.mp3',
      role: 'voiceover',
    };

    it('should resume paused audio', async () => {
      await service.play(mockTrack);
      mockAudio.paused = true;

      await service.resume(mockTrack.id);

      expect(mockAudio.play).toHaveBeenCalled();
    });
  });

  describe('setMasterVolume', () => {
    it('should set master volume', async () => {
      await service.initialize();

      service.setMasterVolume(0.5);

      expect(service.getMasterVolume()).toBe(0.5);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0.5, mockAudioContext.currentTime);
    });

    it('should clamp volume between 0 and 1', async () => {
      await service.initialize();

      service.setMasterVolume(1.5);
      expect(service.getMasterVolume()).toBe(1);

      service.setMasterVolume(-0.5);
      expect(service.getMasterVolume()).toBe(0);
    });
  });

  describe('setRoleVolume', () => {
    it('should set role volume', async () => {
      await service.initialize();

      service.setRoleVolume('music', 0.7);

      expect(service.getRoleVolume('music')).toBe(0.7);
    });

    it('should clamp volume between 0 and 1', async () => {
      await service.initialize();

      service.setRoleVolume('sfx', 2.0);
      expect(service.getRoleVolume('sfx')).toBe(1);

      service.setRoleVolume('sfx', -1.0);
      expect(service.getRoleVolume('sfx')).toBe(0);
    });
  });

  describe('setRoleDuck', () => {
    it('ramps the bus to volume × duck factor and back, keeping the reader volume', async () => {
      await service.initialize();
      service.setRoleVolume('music', 0.8);
      mockGainNode.gain.linearRampToValueAtTime.calls.reset();

      service.setRoleDuck('music', 0.2, 300);
      expect(service.getRoleDuck('music')).toBe(0.2);
      expect(mockGainNode.gain.linearRampToValueAtTime).toHaveBeenCalledWith(jasmine.any(Number), 0.3);
      const ducked = mockGainNode.gain.linearRampToValueAtTime.calls.mostRecent().args[0];
      expect(ducked).toBeCloseTo(0.16, 5);
      expect(service.getRoleVolume('music')).toBe(0.8);

      service.setRoleDuck('music', 1);
      expect(service.getRoleDuck('music')).toBe(1);
      expect(mockGainNode.gain.linearRampToValueAtTime.calls.mostRecent().args[0]).toBeCloseTo(0.8, 5);
    });

    it('a muted bus stays silent while ducked', async () => {
      await service.initialize();
      service.setRoleMuted('ambient', true);
      service.setRoleDuck('ambient', 0.5);
      expect(mockGainNode.gain.linearRampToValueAtTime.calls.mostRecent().args[0]).toBe(0);
    });

    it('works before the context exists (applied on initialize)', () => {
      expect(() => service.setRoleDuck('music', 0.3)).not.toThrow();
      expect(service.getRoleDuck('music')).toBe(0.3);
    });

    it('keeps the ducks of different sources apart: the deepest wins, lifting one keeps the other', () => {
      service.setRoleDuck('music', 0.2, 250, 'widget');
      service.setRoleDuck('music', 0.5, 250, 'description');
      expect(service.getRoleDuck('music')).toBe(0.2);

      service.setRoleDuck('music', 1, 400, 'widget');
      expect(service.getRoleDuck('music')).toBe(0.5);

      service.setRoleDuck('music', 1, 400, 'description');
      expect(service.getRoleDuck('music')).toBe(1);
    });
  });

  describe('getActiveTracks', () => {
    it('should return active track IDs', async () => {
      const track1: AudioTrack = { id: 'track1', url: 'test1.mp3', role: 'music' };
      const track2: AudioTrack = { id: 'track2', url: 'test2.mp3', role: 'sfx' };

      await service.play(track1);
      
      // Create new mock for second track
      const secondMockAudio = { ...mockAudio };
      (window as any).Audio.and.returnValue(secondMockAudio);
      await service.play(track2);

      const active = service.getActiveTracks();

      expect(active.length).toBe(2);
      expect(active).toContain('track1');
      expect(active).toContain('track2');
    });
  });

  describe('stopAll', () => {
    it('should stop all active tracks', async () => {
      const track1: AudioTrack = { id: 'track1', url: 'test1.mp3', role: 'music' };
      const track2: AudioTrack = { id: 'track2', url: 'test2.mp3', role: 'ambient' };

      await service.play(track1);
      const firstAudio = mockAudio;

      const secondMockAudio = { ...mockAudio };
      (window as any).Audio.and.returnValue(secondMockAudio);
      await service.play(track2);

      await service.stopAll();

      expect(firstAudio.pause).toHaveBeenCalled();
      expect(secondMockAudio.pause).toHaveBeenCalled();
      expect(service.getActiveTracks().length).toBe(0);
    });
  });

  describe('resumeContext', () => {
    it('should resume suspended audio context', async () => {
      mockAudioContext.state = 'suspended';
      await service.initialize();

      await service.resumeContext();

      expect(mockAudioContext.resume).toHaveBeenCalled();
    });

    it('should initialize if not initialized', async () => {
      await service.resumeContext();

      expect((window as any).AudioContext).toHaveBeenCalled();
    });
  });

  describe('isAutoplayAllowed', () => {
    it('should return false initially', () => {
      expect(service.isAutoplayAllowed()).toBe(false);
    });

    it('should return true after successful initialization', async () => {
      mockAudioContext.state = 'running';
      await service.initialize();

      expect(service.isAutoplayAllowed()).toBe(true);
    });
  });

  describe('destroy', () => {
    it('should close audio context and cleanup', async () => {
      await service.initialize();
      const track: AudioTrack = { id: 'test', url: 'test.mp3', role: 'music' };
      await service.play(track);

      service.destroy();

      expect(mockAudioContext.close).toHaveBeenCalled();
      expect(service.getActiveTracks().length).toBe(0);
    });
  });

  describe('mute flags (toolbar Audio / SFX toggles)', () => {
    it('master mute drives the master gain to 0 and back without losing the volume', async () => {
      await service.initialize();
      service.setMasterVolume(0.6);

      service.setMasterMuted(true);
      expect(service.isMasterMuted()).toBe(true);
      expect(service.getMasterVolume()).toBe(0.6);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0, mockAudioContext.currentTime);

      service.setMasterMuted(false);
      expect(service.isMasterMuted()).toBe(false);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0.6, mockAudioContext.currentTime);
    });

    it('emits masterMuted$ changes (distinct)', async () => {
      const seen: boolean[] = [];
      service.masterMuted$.subscribe((muted) => seen.push(muted));

      service.setMasterMuted(true);
      service.setMasterMuted(true);
      service.setMasterMuted(false);

      expect(seen).toEqual([false, true, false]);
    });

    it('media mute (sound outside the buses) leaves the master and the buses alone', async () => {
      await service.initialize();
      service.setMasterVolume(0.6);
      (mockGainNode.gain.setValueAtTime as jasmine.Spy).calls.reset();

      service.setMediaMuted(true);

      expect(service.isMediaMuted()).toBe(true);
      expect(service.isMasterMuted()).toBe(false);
      expect(mockGainNode.gain.setValueAtTime).not.toHaveBeenCalled();

      service.setMediaMuted(false);
      expect(service.isMediaMuted()).toBe(false);
    });

    it('mediaMuted$ follows the media flag and the master mute (distinct)', () => {
      const seen: boolean[] = [];
      service.mediaMuted$.subscribe((muted) => seen.push(muted));

      service.setMediaMuted(true);
      service.setMasterMuted(true); // already muted: no new value
      service.setMediaMuted(false); // the master still mutes
      expect(service.isMediaMuted()).toBe(true);
      service.setMasterMuted(false);

      expect(seen).toEqual([false, true, false]);
      expect(service.isMediaMuted()).toBe(false);
    });

    it('role mute silences one bus and keeps its volume', async () => {
      await service.initialize();
      service.setRoleVolume('sfx', 0.4);

      service.setRoleMuted('sfx', true);
      expect(service.isRoleMuted('sfx')).toBe(true);
      expect(service.getRoleVolume('sfx')).toBe(0.4);
      expect(service.isRoleMuted('music')).toBe(false);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0, mockAudioContext.currentTime);

      service.setRoleMuted('sfx', false);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0.4, mockAudioContext.currentTime);
    });

    it('mute flags set before initialization apply to the created gain nodes', async () => {
      service.setMasterMuted(true);
      service.setRoleMuted('sfx', true);

      await service.initialize();

      // The shared mock node ends up with the last written value (0).
      expect(mockGainNode.gain.value).toBe(0);
    });
  });

  describe('per-track gain', () => {
    it('creates a gain node per track and applies the track volume (0-2)', async () => {
      await service.initialize();
      const calls = mockAudioContext.createGain.calls.count();

      await service.play({ id: 't', url: 't.mp3', role: 'music', volume: 1.5 });

      expect(mockAudioContext.createGain.calls.count()).toBe(calls + 1);
      expect(mockGainNode.gain.value).toBe(1.5);
      expect(service.getPlaybackState('t')?.volume).toBe(1.5);
      expect(service.getPlaybackState('t')?.role).toBe('music');
    });

    it('setTrackVolume changes a playing track', async () => {
      await service.play({ id: 't', url: 't.mp3', role: 'ambient', volume: 0.5 });

      service.setTrackVolume('t', 0.9);

      expect(service.getPlaybackState('t')?.volume).toBe(0.9);
      expect(mockGainNode.gain.setValueAtTime).toHaveBeenCalledWith(0.9, mockAudioContext.currentTime);
    });

    it('releases a one-shot track when it ends', async () => {
      await service.play({ id: 'shot', url: 'shot.mp3', role: 'sfx' });
      expect(service.isActive('shot')).toBe(true);
      const ended = mockAudio.addEventListener.calls
        .allArgs()
        .find((args: unknown[]) => args[0] === 'ended')?.[1] as () => void;
      expect(ended).toBeDefined();

      ended();

      expect(service.isActive('shot')).toBe(false);
    });

    it('tells the track when it ended, after releasing it', async () => {
      const onEnded = jasmine.createSpy('onEnded').and.callFake(() => {
        expect(service.isActive('line')).toBe(false);
      });
      await service.play({ id: 'line', url: 'line.mp3', role: 'voiceover', onEnded });
      const ended = mockAudio.addEventListener.calls
        .allArgs()
        .find((args: unknown[]) => args[0] === 'ended')?.[1] as () => void;

      ended();

      expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it('does not attach an ended handler to looping tracks', async () => {
      await service.play({ id: 'loop', url: 'loop.mp3', role: 'ambient', loop: true });

      expect(mockAudio.addEventListener).not.toHaveBeenCalled();
    });
  });
});
