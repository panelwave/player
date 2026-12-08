import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { AudioEngineService } from './audio-engine.service';
import { ManifestService } from './manifest.service';
import {
  STAGE_SOUND_TEST_FADE_MS,
  STAGE_SOUND_TEST_ID,
  STAGE_SOUND_TEST_MS,
  StageSoundTestService,
} from './stage-sound-test.service';

describe('StageSoundTestService', () => {
  let service: StageSoundTestService;
  let active: Set<string>;
  let engine: jasmine.SpyObj<AudioEngineService>;

  beforeEach(() => {
    active = new Set();
    engine = jasmine.createSpyObj<AudioEngineService>('AudioEngineService', ['play', 'stop', 'isActive', 'resumeContext', 'outputLevel']);
    engine.play.and.callFake((track) => {
      active.add(track.id);
      return Promise.resolve();
    });
    engine.stop.and.callFake((id) => {
      active.delete(id);
      return Promise.resolve();
    });
    engine.isActive.and.callFake((id) => active.has(id));
    engine.resumeContext.and.resolveTo();
    engine.outputLevel.and.returnValue(0.42);
    const manifest = {
      getManifest: () => ({ assets: { base: { audioBase: 'https://cdn.example.com/a/' } } }),
      getAsset: (id: string) => (id === 'song' ? { id, category: 'audio', variants: [{ src: 'song.mp3', mime: 'audio/mpeg' }] } : null),
    };
    TestBed.configureTestingModule({
      providers: [StageSoundTestService, { provide: AudioEngineService, useValue: engine }, { provide: ManifestService, useValue: manifest }],
    });
    service = TestBed.inject(StageSoundTestService);
  });

  it('plays the music of the reading on the music bus from its offset, resuming the audio first, and stops after a while', fakeAsync(() => {
    let started = false;
    void service.start({ kind: 'track', assetId: 'song', offsetMs: 1500, volume: 0.6 }).then((ok) => (started = ok));
    flushMicrotasks();
    expect(started).toBeTrue();
    expect(engine.resumeContext).toHaveBeenCalled();
    const [track, offset] = engine.play.calls.mostRecent().args;
    expect(track).toEqual(jasmine.objectContaining({
      id: STAGE_SOUND_TEST_ID, url: 'https://cdn.example.com/a/song.mp3', role: 'music', loop: false, volume: 0.6, fadeIn: STAGE_SOUND_TEST_FADE_MS,
    }));
    expect(offset).toBe(1.5);
    expect(service.playing).toBeTrue();
    expect(service.level()).toBe(0.42);
    tick(STAGE_SOUND_TEST_MS);
    expect(engine.stop).toHaveBeenCalledWith(STAGE_SOUND_TEST_ID, STAGE_SOUND_TEST_FADE_MS);
    expect(service.playing).toBeFalse();
  }));

  it('plays the tone when the range has no music, or its asset is gone', fakeAsync(() => {
    void service.start({ kind: 'tone' });
    flushMicrotasks();
    expect(engine.play.calls.mostRecent().args[0].url).toMatch(/^blob:/);
    void service.start({ kind: 'track', assetId: 'gone', offsetMs: 0, volume: 1 });
    flushMicrotasks();
    expect(engine.play.calls.mostRecent().args[0].url).toMatch(/^blob:/);
    service.stop();
  }));

  it('reports a refused start', fakeAsync(() => {
    engine.play.and.rejectWith(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    let started: boolean | null = null;
    void service.start({ kind: 'tone' }).then((ok) => (started = ok));
    flushMicrotasks();
    expect(started).toBeFalse();
  }));
});
