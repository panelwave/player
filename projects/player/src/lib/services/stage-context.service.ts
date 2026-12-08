/**
 * Stage mode context (live readings): the active stage settings and the
 * toggles the presenter switches during a reading (balloons, sound-effect
 * lettering, spoken descriptions, music, curtain).
 *
 * Provided per player: `pw-player-shell` reuses the instance of an enclosing
 * `pw-stage` and creates its own otherwise (see `provideStageContext`), so
 * two players on one page never share a stage. Components below the shell
 * (viewport, layer renderer, sfx layer) inject it optionally — outside a shell
 * (the CMS editor) there is none and nothing changes.
 *
 * Nothing here is ever written to the reader's preferences: a reading leaves
 * the reader exactly as it found it.
 */
import { Injectable, Provider, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import type { StageLiveState, StageMotionLevel, StageSettings } from '../types/stage.types';

/** The live toggles a presenter can switch by key or button. */
export type StageToggle = 'balloons' | 'sfxLettering' | 'descriptions' | 'musicMuted' | 'allMuted' | 'curtain';

/** Step of the music volume keys (`-` / `+`). */
export const STAGE_VOLUME_STEP = 0.1;

const OFF_STATE: StageLiveState = Object.freeze({
  balloons: true,
  sfxLettering: true,
  descriptions: false,
  musicMuted: false,
  allMuted: false,
  musicVolume: 1,
  sfxVolume: 1,
  curtain: false,
});

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1));
}

function liveFrom(settings: StageSettings): StageLiveState {
  return {
    balloons: settings.balloons,
    sfxLettering: settings.sfxLettering,
    descriptions: settings.descriptions,
    musicMuted: false,
    allMuted: false,
    musicVolume: settings.music.volume,
    sfxVolume: 1,
    curtain: false,
  };
}

@Injectable()
export class StageContextService {
  private current: StageSettings | null = null;
  private readonly state$ = new BehaviorSubject<StageLiveState>(OFF_STATE);

  /** Emits the live state on every change (and once on subscribe). */
  readonly changes$: Observable<StageLiveState> = this.state$.asObservable();

  /**
   * Switch stage mode on (settings) or off (null). Changing the settings of a
   * running reading keeps the presenter's live toggles, except those whose
   * setting itself changed (a start-screen choice wins over a stale toggle).
   */
  configure(settings: StageSettings | null): void {
    const previous = this.current;
    this.current = settings;
    if (!settings) {
      if (previous) this.state$.next(OFF_STATE);
      return;
    }
    if (!previous) {
      this.state$.next(liveFrom(settings));
      return;
    }
    const live = { ...this.state$.value };
    if (settings.balloons !== previous.balloons) live.balloons = settings.balloons;
    if (settings.sfxLettering !== previous.sfxLettering) live.sfxLettering = settings.sfxLettering;
    if (settings.descriptions !== previous.descriptions) live.descriptions = settings.descriptions;
    if (settings.music.volume !== previous.music.volume) live.musicVolume = settings.music.volume;
    this.state$.next(live);
  }

  /**
   * Change settings of the running reading from the stage itself (the
   * presenter's `V` step-mode cycle). Live toggles stay as they are.
   */
  updateSettings(patch: Partial<StageSettings>): void {
    if (!this.current) return;
    this.current = { ...this.current, ...patch };
    this.state$.next({ ...this.state$.value });
  }

  /** Stage mode is on. */
  get active(): boolean {
    return this.current !== null;
  }

  /** The active settings, or null off stage. */
  get settings(): StageSettings | null {
    return this.current;
  }

  /** The live toggles (off stage: everything shown, nothing muted). */
  get live(): StageLiveState {
    return this.state$.value;
  }

  /** Speech balloons and captions are drawn. */
  get showsBalloons(): boolean {
    return !this.active || this.live.balloons;
  }

  /** Sound-effect lettering is drawn (its sound plays either way). */
  get showsSfxLettering(): boolean {
    return !this.active || this.live.sfxLettering;
  }

  /** Content widgets (download, players, iframe, scroll text) are left out. */
  get hidesWidgets(): boolean {
    return this.active;
  }

  /** Footnote marks and the footnote sheet are left out. */
  get hidesFootnotes(): boolean {
    return this.active;
  }

  /** Hotspot shapes and hints are not drawn; choices go through the stage chooser. */
  get hidesHotspots(): boolean {
    return this.active;
  }

  /** Inclusive reading: recorded panel descriptions are spoken. */
  get speaksDescriptions(): boolean {
    return this.active && this.live.descriptions;
  }

  /** Motion level, or null off stage. */
  get motion(): StageMotionLevel | null {
    return this.current?.motion ?? null;
  }

  /** Flip one live toggle. No-op off stage. */
  toggle(key: StageToggle): void {
    if (!this.active) return;
    this.set({ [key]: !this.live[key] });
  }

  /** Change live toggles. No-op off stage. */
  set(patch: Partial<StageLiveState>): void {
    if (!this.active) return;
    const next = { ...this.live, ...patch };
    next.musicVolume = clampUnit(next.musicVolume);
    next.sfxVolume = clampUnit(next.sfxVolume);
    const changed = (Object.keys(next) as (keyof StageLiveState)[]).some((k) => next[k] !== this.live[k]);
    if (changed) this.state$.next(next);
  }

  /** Music volume up / down by `steps` steps of {@link STAGE_VOLUME_STEP}, rounded to the step. */
  nudgeMusicVolume(steps: number): void {
    const v = Math.round((this.live.musicVolume + steps * STAGE_VOLUME_STEP) * 10) / 10;
    this.set({ musicVolume: v });
  }
}

/**
 * Provider for a player shell: the enclosing `pw-stage`'s context when there
 * is one, else a context of its own.
 */
export function provideStageContext(): Provider {
  return {
    provide: StageContextService,
    useFactory: () =>
      inject(StageContextService, { skipSelf: true, optional: true }) ?? new StageContextService(),
  };
}
