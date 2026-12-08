/**
 * Stage mode context (live readings): the active stage settings, the
 * toggles the presenter switches during a reading (balloons, sound-effect
 * lettering, spoken descriptions, music, curtain) and, with sound effects on
 * cue, which of the shown panel's sound effects have had their click.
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
export type StageToggle =
  | 'balloons'
  | 'sfxLettering'
  | 'descriptions'
  | 'musicMuted'
  | 'allMuted'
  | 'curtain'
  | 'cover'
  | 'autoplay';

/** Step of the music volume keys (`-` / `+`). */
export const STAGE_VOLUME_STEP = 0.1;

/**
 * Sound effects on cue (`sfxCue: 'click'`, concept §8.3): the cued sound
 * effects of a panel shown full screen and how many have had their click.
 */
export interface StageCueState {
  panelId: string;
  /** Layer ids of the panel's cued sound effects, in cue order (`stageSfxCues`). */
  layers: readonly string[];
  /** The first `shown` of them are shown (their sound fired). */
  shown: number;
}

/** Where the presenter enters the next panel's cues: at the start (forward) or the end (stepping back). */
export type StageCueEntry = 'start' | 'end';

const OFF_STATE: StageLiveState = Object.freeze({
  balloons: true,
  sfxLettering: true,
  descriptions: false,
  musicMuted: false,
  allMuted: false,
  musicVolume: 1,
  sfxVolume: 1,
  curtain: false,
  cover: false,
  waiting: false,
  autoplay: false,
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
    cover: false,
    waiting: settings.startScreen,
    autoplay: settings.loop,
  };
}

@Injectable()
export class StageContextService {
  private current: StageSettings | null = null;
  private readonly state$ = new BehaviorSubject<StageLiveState>(OFF_STATE);
  /** Cue states: the shown panel's first, then the one before (its frame may still be leaving). */
  private cues: StageCueState[] = [];
  private readonly cue$ = new BehaviorSubject<StageCueState | null>(null);
  private nextCueEntry: StageCueEntry = 'start';

  /** Emits the live state on every change (and once on subscribe). */
  readonly changes$: Observable<StageLiveState> = this.state$.asObservable();

  /** Emits the shown panel's cue state on every change (cue steps, a new panel). */
  readonly cueChanges$: Observable<StageCueState | null> = this.cue$.asObservable();

  /**
   * Switch stage mode on (settings) or off (null). Changing the settings of a
   * running reading keeps the presenter's live toggles, except those whose
   * setting itself changed (a start-screen choice wins over a stale toggle).
   */
  configure(settings: StageSettings | null): void {
    const previous = this.current;
    this.current = settings;
    if (!settings || !this.cuesSfx) this.setCue(null);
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
    if (settings.loop !== previous.loop) live.autoplay = settings.loop;
    this.state$.next(live);
  }

  /**
   * Change settings of the running reading from the stage itself (the
   * presenter's `V` step-mode cycle). Live toggles stay as they are.
   */
  updateSettings(patch: Partial<StageSettings>): void {
    if (!this.current) return;
    this.current = { ...this.current, ...patch };
    if (!this.cuesSfx) this.setCue(null);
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

  /** The start screen is up: nothing of the story is drawn or heard yet. */
  get waiting(): boolean {
    return this.active && this.live.waiting;
  }

  /** The curtain or the cover card is down: the story is hidden, music ducked. */
  get curtained(): boolean {
    return this.active && (this.live.curtain || this.live.cover);
  }

  /** Motion level, or null off stage. */
  get motion(): StageMotionLevel | null {
    return this.current?.motion ?? null;
  }

  // ── Sound effects on cue ──────────────────────────────────────────────────

  /** Sound effects wait for the presenter's click (`sfxCue: 'click'`). */
  get cuesSfx(): boolean {
    return this.current?.sfxCue === 'click';
  }

  /** The cue state of the panel shown full screen, or null (no cue mode, page view, nothing cued yet). */
  get cue(): StageCueState | null {
    return this.cues[0] ?? null;
  }

  /**
   * Set the cue state of the panel shown (null: no cues — page view, cue mode
   * off). The state of the panel before is kept while a new panel takes over,
   * so the outgoing frame's lettering stays as it was during the transition.
   */
  setCue(cue: StageCueState | null): void {
    const first = this.cues[0];
    if (!cue) {
      if (this.cues.length === 0) return;
      this.cues = [];
    } else if (first?.panelId === cue.panelId) {
      if (first.shown === cue.shown && sameIds(first.layers, cue.layers)) return;
      this.cues = [cue, ...this.cues.slice(1)];
    } else {
      this.cues = first ? [cue, first] : [cue];
    }
    this.cue$.next(this.cues[0] ?? null);
  }

  /**
   * How a sound effect's lettering is shown: null = by the panel clock, as in
   * the reader (not on stage, cue mode off, a layer without a cue, a panel
   * without a cue state); false = it waits for its click; true = it had it.
   */
  sfxCueState(panelId: string, layerId: string | undefined): boolean | null {
    if (!this.cuesSfx || !layerId) return null;
    const cue = this.cues.find((candidate) => candidate.panelId === panelId);
    const index = cue ? cue.layers.indexOf(layerId) : -1;
    return index < 0 ? null : index < cue!.shown;
  }

  /** Where the panel entered next starts its cues: `end` when the presenter steps back (shown as given). */
  setCueEntry(entry: StageCueEntry): void {
    this.nextCueEntry = entry;
  }

  /** Where the panel entered now starts its cues; reset to `start` once read. */
  takeCueEntry(): StageCueEntry {
    const entry = this.nextCueEntry;
    this.nextCueEntry = 'start';
    return entry;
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

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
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
