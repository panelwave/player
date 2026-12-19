/**
 * PanelDescriptionService tests (schema 1.19): while Describe-panels is off
 * nothing is loaded and every clock starts at once; turned on, the playback
 * chunk is fetched and a described panel shown meanwhile waits for it; the
 * take of the reader's language is resolved against the audio base.
 */

import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { PanelDescriptionService } from './panel-description.service';
import { AudioEngineService, type AudioTrack } from './audio-engine.service';
import { BubbleVoiceService } from './bubble-voice.service';
import { ManifestService } from './manifest.service';
import { PlayerStateService } from './player-state.service';
import { UserGestureService } from './user-gesture.service';
import type { Panel } from '../types';

describe('PanelDescriptionService', () => {
  let service: PanelDescriptionService;
  let played: AudioTrack[];
  let engine: { play: jasmine.Spy; stop: jasmine.Spy; isActive: () => boolean; setRoleDuck: jasmine.Spy };
  let locale$: BehaviorSubject<string>;

  const catalog: Record<string, unknown> = {
    'desc-1': {
      id: 'desc-1',
      category: 'audio',
      role: 'description',
      durationMs: 2400,
      variants: [
        { src: 'desc-1.en.mp3', locale: 'en-US' },
        { src: 'desc-1.de.mp3', locale: 'de-DE' },
      ],
    },
  };
  const described: Pick<Panel, 'accessibility'> = { accessibility: { audioAssetId: 'desc-1' } };
  const silent: Pick<Panel, 'accessibility'> = {};
  const loaded = (): Promise<void> => (service as unknown as { loading: Promise<void> }).loading;

  beforeEach(() => {
    played = [];
    locale$ = new BehaviorSubject('en-US');
    engine = {
      play: jasmine.createSpy('engine.play').and.callFake((track: AudioTrack) => {
        played.push(track);
        return Promise.resolve();
      }),
      stop: jasmine.createSpy('engine.stop').and.returnValue(Promise.resolve()),
      isActive: () => true,
      setRoleDuck: jasmine.createSpy('engine.setRoleDuck'),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngineService, useValue: engine },
        { provide: BubbleVoiceService, useValue: { setHeld: jasmine.createSpy('setHeld'), setDescribed: jasmine.createSpy('setDescribed') } },
        {
          provide: ManifestService,
          useValue: {
            getAsset: (id: string) => catalog[id] ?? null,
            getManifest: () => ({ assets: { base: { audioBase: 'https://cdn.example.com/describe/' } } }),
          },
        },
        { provide: PlayerStateService, useValue: { getLocale: () => locale$.value, locale$: locale$.asObservable() } },
        {
          provide: UserGestureService,
          useValue: { userHasInteracted$: new BehaviorSubject(true).asObservable(), hasInteracted: () => true },
        },
      ],
    });
    service = TestBed.inject(PanelDescriptionService);
  });

  afterEach(() => service.stopAll());

  it('while off loads nothing and starts every clock at once', () => {
    service.setCurrentPanel('p1');
    const release = jasmine.createSpy('release');

    service.shown('p1', described, release);

    expect(release).toHaveBeenCalledTimes(1);
    expect(loaded()).toBeNull();
    expect(service.isSpeaking()).toBeFalse();
    expect(service.descriptionMs(described)).toBe(0);
  });

  it('turned on, a described panel shown while the chunk loads waits for it and is then described', async () => {
    service.setEnabled(true);
    service.setCurrentPanel('p1');
    const release = jasmine.createSpy('release');
    service.shown('p1', described, release);
    const withoutDescription = jasmine.createSpy('release p2');
    service.shown('p2', silent, withoutDescription);

    expect(release).not.toHaveBeenCalled();
    expect(withoutDescription).toHaveBeenCalledTimes(1); // nothing to wait for

    await loaded();

    expect(played.length).toBe(1);
    expect(played[0].url).toBe('https://cdn.example.com/describe/desc-1.en.mp3');
    expect(played[0].role).toBe('description');
    expect(service.isSpeaking()).toBeTrue();
    expect(service.descriptionMs(described)).toBe(2400);
    expect(release).not.toHaveBeenCalled();
  });

  it('a panel hidden before the chunk arrived is not described', async () => {
    service.setEnabled(true);
    service.setCurrentPanel('p1');
    const hide = service.shown('p1', described, jasmine.createSpy('release'));
    hide();

    await loaded();

    expect(played.length).toBe(0);
  });

  it('plays the take of the reader\'s language and none of another language', async () => {
    locale$.next('de-DE');
    service.setEnabled(true);
    await loaded();
    service.setCurrentPanel('p1');
    service.shown('p1', described, jasmine.createSpy('release'));
    expect(played[0].url).toBe('https://cdn.example.com/describe/desc-1.de.mp3');
    service.stopAll();

    locale$.next('fr-FR');
    service.setCurrentPanel('p2');
    const release = jasmine.createSpy('release fr');
    service.shown('p2', described, release);
    expect(played.length).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('describes a text panel by the take of its text block, which adds no time of its own (T22, T23)', async () => {
    const textPanel = { layers: [{ id: 'title', kind: 'displayText', texts: {}, audioAssetId: 'desc-1' }] } as unknown as Panel;
    service.setEnabled(true);
    service.setCurrentPanel('p1');
    const release = jasmine.createSpy('release');
    service.shown('p1', textPanel, release);
    expect(release).not.toHaveBeenCalled(); // waits for the chunk: it has something to say
    await loaded();
    expect(played[0].url).toBe('https://cdn.example.com/describe/desc-1.en.mp3');
    expect(TestBed.inject(BubbleVoiceService).setDescribed).toHaveBeenCalledOnceWith('p1', 'desc-1');
    expect(service.descriptionMs(textPanel)).toBe(0);

    // The same block on artwork is a voice line, not the panel's description.
    played[0].onEnded?.();
    const onArtwork = { layers: [{ id: 'art', kind: 'image' }, ...(textPanel.layers ?? [])] } as unknown as Panel;
    service.setCurrentPanel('p2');
    const other = jasmine.createSpy('other');
    service.shown('p2', onArtwork, other);
    expect(played.length).toBe(1);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('reports the speaking panel on speaking$', async () => {
    const keys: (string | null)[] = [];
    service.speaking$.subscribe((key) => keys.push(key));
    service.setEnabled(true);
    await loaded();
    service.setCurrentPanel('p1');
    service.shown('p1', described, jasmine.createSpy('release'));
    played[0].onEnded?.();
    expect(keys).toEqual([null, 'p1', null]);
  });
});
