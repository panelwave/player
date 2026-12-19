/**
 * DescriptionPlayer tests (the panel-description chunk, schema 1.19): the
 * current panel's description plays before its clock starts, under it music
 * and ambience are lowered and the balloons' lines wait; leaving the panel,
 * the toggle, another current panel, the language switch and the
 * autoplay-policy retry.
 */

import { BehaviorSubject } from 'rxjs';
import { DescriptionPlayer, DESCRIPTION_DUCK, DESCRIPTION_STOP_FADE_MS, type DescriptionHost } from './panel-description-player';
import type { AudioTrack } from './audio-engine.service';
import type { Panel } from '../types';

describe('DescriptionPlayer (panel descriptions)', () => {
  let played: AudioTrack[];
  let active: Set<string>;
  let refusal: Error | null;
  let engine: { play: jasmine.Spy; stop: jasmine.Spy; isActive: (id: string) => boolean; setRoleDuck: jasmine.Spy };
  let voices: { setHeld: jasmine.Spy; setDescribed: jasmine.Spy };
  let locale$: BehaviorSubject<string>;
  let gesture$: BehaviorSubject<boolean>;
  let speaking: (string | null)[];
  let player: DescriptionPlayer;

  const described = (id = 'desc-1'): Pick<Panel, 'accessibility'> => ({ accessibility: { audioAssetId: id } });
  const silent: Pick<Panel, 'accessibility'> = { accessibility: { alt: { 'en-US': 'A street at night.' } } };

  /** The engine fires the last track's onEnded. */
  const end = (): void => {
    const track = played[played.length - 1];
    active.delete(track.id);
    track.onEnded?.();
  };
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    played = [];
    active = new Set();
    refusal = null;
    speaking = [];
    locale$ = new BehaviorSubject('en-US');
    gesture$ = new BehaviorSubject(true);
    engine = {
      play: jasmine.createSpy('engine.play').and.callFake((track: AudioTrack) => {
        if (refusal) return Promise.reject(refusal);
        played.push(track);
        active.add(track.id);
        return Promise.resolve();
      }),
      stop: jasmine.createSpy('engine.stop').and.callFake((id: string) => {
        active.delete(id);
        return Promise.resolve();
      }),
      isActive: (id: string) => active.has(id),
      setRoleDuck: jasmine.createSpy('engine.setRoleDuck'),
    };
    voices = { setHeld: jasmine.createSpy('voices.setHeld'), setDescribed: jasmine.createSpy('voices.setDescribed') };
    const host = {
      engine,
      voices,
      playerState: { getLocale: () => locale$.value, locale$: locale$.asObservable() },
      gesture: { userHasInteracted$: gesture$.asObservable(), hasInteracted: () => gesture$.value },
      urlFor: (panel: Pick<Panel, 'accessibility'>, locale: string | undefined) => {
        const id = panel.accessibility?.audioAssetId;
        return id && locale !== 'fr-FR' ? `${id}.${locale}.mp3` : null;
      },
      assetId: (panel: Pick<Panel, 'accessibility'>) => panel.accessibility?.audioAssetId ?? '',
      durationMs: () => 2500,
      speaking: (key: string | null) => speaking.push(key),
    } as unknown as DescriptionHost;
    player = new DescriptionPlayer(host);
  });

  afterEach(() => player.dispose());

  const showCurrent = (key = 'p1', panel = described()): { release: jasmine.Spy; hide: () => void } => {
    player.setCurrentPanel(key);
    const release = jasmine.createSpy(`release ${key}`);
    const hide = player.shown(key, panel, release);
    return { release, hide };
  };

  it('describes the current panel when it is shown and starts its clock when the description ends', () => {
    player.setEnabled(true);
    const { release } = showCurrent();

    expect(played.length).toBe(1);
    expect(played[0]).toEqual(jasmine.objectContaining({ role: 'description', url: 'desc-1.en-US.mp3', loop: false }));
    expect(release).not.toHaveBeenCalled();
    expect(player.isSpeaking()).toBeTrue();
    expect(speaking).toEqual(['p1']);
    // Under it: the balloons' lines wait, music and ambience −6 dB.
    expect(voices.setHeld).toHaveBeenCalledWith(true);
    expect(engine.setRoleDuck).toHaveBeenCalledWith('music', DESCRIPTION_DUCK, 250, 'description');
    expect(engine.setRoleDuck).toHaveBeenCalledWith('ambient', DESCRIPTION_DUCK, 250, 'description');

    end();

    expect(release).toHaveBeenCalledTimes(1);
    expect(player.isSpeaking()).toBeFalse();
    expect(speaking).toEqual(['p1', null]);
    expect(voices.setHeld).toHaveBeenCalledWith(false);
    expect(engine.setRoleDuck).toHaveBeenCalledWith('music', 1, 400, 'description');
  });

  it('starts the clock at once while off, for a panel without a description and for a panel that is not current', () => {
    const off = showCurrent('p1');
    expect(off.release).toHaveBeenCalledTimes(1);
    off.hide();

    player.setEnabled(true);
    const none = showCurrent('p2', silent);
    expect(none.release).toHaveBeenCalledTimes(1);

    // Page view: p3 is shown but the reader is on p2.
    const other = jasmine.createSpy('release p3');
    player.shown('p3', described('desc-3'), other);
    expect(other).toHaveBeenCalledTimes(1);
    expect(played.length).toBe(0);
  });

  it('a description that ended is not repeated until the panel is entered anew', () => {
    player.setEnabled(true);
    const first = showCurrent();
    end();
    first.hide();

    const again = jasmine.createSpy('release again');
    player.shown('p1', described(), again);
    expect(played.length).toBe(1);
    expect(again).toHaveBeenCalledTimes(1);

    player.reset('p1');
    player.shown('p1', described(), jasmine.createSpy());
    expect(played.length).toBe(2);
  });

  it('leaving the panel stops its description without starting its clock', () => {
    player.setEnabled(true);
    const { release, hide } = showCurrent();
    const trackId = played[0].id;

    hide();

    expect(engine.stop).toHaveBeenCalledWith(trackId, DESCRIPTION_STOP_FADE_MS);
    expect(release).not.toHaveBeenCalled();
    expect(player.isSpeaking()).toBeFalse();
    expect(voices.setHeld).toHaveBeenCalledWith(false);
  });

  it('turning it off stops the description and lets the panel go on; on describes the current panel again', () => {
    player.setEnabled(true);
    const { release } = showCurrent();

    player.setEnabled(false);
    expect(engine.stop).toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);

    player.setEnabled(true);
    expect(played.length).toBe(2);
  });

  it('another current panel stops the description of the first (its clock goes on) and describes the new one', () => {
    player.setEnabled(true);
    const first = showCurrent('p1');
    const second = jasmine.createSpy('release p2');
    player.shown('p2', described('desc-2'), second);
    expect(second).toHaveBeenCalledTimes(1); // not current yet: its clock runs

    player.setCurrentPanel('p2');

    expect(first.release).toHaveBeenCalledTimes(1);
    expect(played.map((track) => track.url)).toEqual(['desc-1.en-US.mp3', 'desc-2.en-US.mp3']);
  });

  it('a take refused before the first gesture lets the panel go on and plays on the gesture', async () => {
    gesture$.next(false);
    refusal = Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
    player.setEnabled(true);
    const { release } = showCurrent();
    await settle();

    expect(release).toHaveBeenCalledTimes(1);
    expect(player.isSpeaking()).toBeFalse();

    refusal = null;
    gesture$.next(true);
    expect(played.length).toBe(1);
  });

  it('a language switch plays the description again in the new language; none in it lets the panel go on', () => {
    player.setEnabled(true);
    const { release } = showCurrent();

    locale$.next('de-DE');
    expect(played.map((track) => track.url)).toEqual(['desc-1.en-US.mp3', 'desc-1.de-DE.mp3']);
    expect(release).not.toHaveBeenCalled();

    locale$.next('fr-FR'); // no take in French
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('a language switch after the description ended re-reads it in the new language', () => {
    player.setEnabled(true);
    showCurrent();
    end();

    locale$.next('de-DE');

    expect(played.map((track) => track.url)).toEqual(['desc-1.en-US.mp3', 'desc-1.de-DE.mp3']);
  });

  it('tells the voices which take it speaks, and takes it back only when it was cut short (T23)', () => {
    player.setEnabled(true);
    showCurrent('p1');
    expect(voices.setDescribed.calls.allArgs()).toEqual([['p1', 'desc-1']]);
    end();
    expect(voices.setDescribed).toHaveBeenCalledTimes(1);

    const next = showCurrent('p2', described('desc-2'));
    voices.setDescribed.calls.reset();
    voices.setHeld.calls.reset();
    next.hide();
    // Before the hold ends, so the voices can speak the line.
    expect(voices.setDescribed).toHaveBeenCalledOnceWith('p2', '');
    expect(voices.setDescribed).toHaveBeenCalledBefore(voices.setHeld);
  });

  it('adopts the panels shown before the chunk arrived: the current one is described, the others go on', () => {
    const releaseCurrent = jasmine.createSpy('p1');
    const releaseOther = jasmine.createSpy('p2');

    player.adopt(
      [
        { key: 'p1', panel: described(), release: releaseCurrent },
        { key: 'p2', panel: described('desc-2'), release: releaseOther },
      ],
      'p1',
      true
    );

    expect(played.length).toBe(1);
    expect(releaseCurrent).not.toHaveBeenCalled();
    expect(releaseOther).toHaveBeenCalledTimes(1);
  });

  it('reports the description length for autoplay only while on and when a take exists', () => {
    expect(player.descriptionMs(described())).toBe(0);
    player.setEnabled(true);
    expect(player.descriptionMs(described())).toBe(2500);
    expect(player.descriptionMs(silent)).toBe(0);
  });
});
