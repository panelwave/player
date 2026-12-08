/**
 * Stage mode (live readings): the player as a display for a creator reading
 * their work in front of an audience — click by click, panels without
 * balloons, with music and sound effects, no reader UI.
 *
 * Stage settings are a property of the showing, not of the work: nothing here
 * is part of the manifest format, and nothing is written to the reader's
 * preferences.
 * @packageDocumentation
 */
import type { LocalizedString, Transition } from './manifest.types';

/** What one click moves: a panel, a page, or first the page and then its panels. */
export type StageStepMode = 'panels' | 'pages' | 'page-then-panels';

/** Motion level on stage: authored motion, drift and transitions; calm = fades and gentle drift; none = cuts, no drift. */
export type StageMotionLevel = 'full' | 'calm' | 'none';

/** When a sound effect plays: with its panel (as in the reader) or on the presenter's click. */
export type StageSfxCue = 'timed' | 'click';

/** Colour around the picture (letterbox): black, or the page colour of the work. */
export type StageSurround = 'black' | 'page';

/** Which window this player is in a two-window reading. */
export type StageRole = 'stage' | 'presenter' | 'single';

/**
 * A start or end point of a reading. `{ id }` is a page or panel id of
 * unknown kind (the URL's `to=`), resolved against the manifest.
 */
export type StageRef = { pageId: string } | { panelId: string } | { chapterId: string } | { id: string };

export interface StageMusicOptions {
  /** Music and ambience volume, 0–1 (default 1). */
  volume?: number;
  /** A music or ambience track that runs out inside its range: loop it (default) or let it end. */
  onEnd?: 'loop' | 'silence';
}

export interface StageEndCardOptions {
  /** The work's reader (or shop) URL: shown as a QR code and a short link. */
  url?: string;
  /** Text next to the QR code. */
  label?: LocalizedString;
}

/** Stage mode options. Null / absent = the reader as it is. */
export interface StageOptions {
  /** What one click moves (default `panels`). */
  steps?: StageStepMode;
  /** Page format for page steps (default `auto` = the player's choice by screen shape). */
  pageFormat?: string;
  /** Show speech balloons and captions (default false). */
  balloons?: boolean;
  /** Show sound-effect lettering (default true); hidden lettering still plays its sound. */
  sfxLettering?: boolean;
  /** Sound effects with their panel or on cue (default `timed`). */
  sfxCue?: StageSfxCue;
  /** Inclusive reading: speak the recorded panel descriptions (default false). */
  descriptions?: boolean;
  /** Motion level (default `full`; `calm` when the OS asks for less motion). */
  motion?: StageMotionLevel;
  /** Automatic slow camera move on panels without an authored one (default true). */
  drift?: boolean;
  /** Fallback transition where neither the edge nor the format has one (default fade 600 ms ease-in-out). */
  transition?: Transition;
  /** Music behaviour. */
  music?: StageMusicOptions;
  /** Letterbox colour (default `black`). */
  surround?: StageSurround;
  /** First and last step of the reading. */
  range?: { from?: StageRef; to?: StageRef };
  /** Show the start screen (default true); false starts at once (rehearsal, tests). */
  startScreen?: boolean;
  /** End card after the last step (default on); false leaves it out. */
  endCard?: false | StageEndCardOptions;
  /** Booth loop: autoplay on, restart at the end, no end card. */
  loop?: boolean;
  /** Window role in a two-window reading (default `single`). */
  role?: StageRole;
  /**
   * Offer the presenter window (default true; only in a window of its own).
   * False where a second window could not load the work by itself, e.g. a
   * page that gets its manifest over the embed bridge.
   */
  presenter?: boolean;
}

/** Stage options with every default filled in. */
export interface StageSettings {
  steps: StageStepMode;
  pageFormat: string;
  balloons: boolean;
  sfxLettering: boolean;
  sfxCue: StageSfxCue;
  descriptions: boolean;
  motion: StageMotionLevel;
  /** True when `motion` was not given and the OS preference made it `calm`. */
  motionFromSystem: boolean;
  drift: boolean;
  transition: Required<Pick<Transition, 'type' | 'durationMs' | 'easing'>> & Pick<Transition, 'dir'>;
  music: Required<StageMusicOptions>;
  surround: StageSurround;
  range: { from?: StageRef; to?: StageRef };
  startScreen: boolean;
  endCard: false | StageEndCardOptions;
  loop: boolean;
  role: StageRole;
  presenter: boolean;
}

/** The toggles a presenter can switch during a reading. Never persisted. */
export interface StageLiveState {
  balloons: boolean;
  sfxLettering: boolean;
  descriptions: boolean;
  /** Music + ambience muted (`M`). */
  musicMuted: boolean;
  /** Every sound muted (`Shift+M`). */
  allMuted: boolean;
  /** Music + ambience volume, 0–1. */
  musicVolume: number;
  /** Sound-effect volume, 0–1. */
  sfxVolume: number;
  /** Curtain down: black stage, music ducked. */
  curtain: boolean;
  /** The cover card (`C`): the work's cover instead of the story, music ducked as under the curtain. */
  cover: boolean;
  /** The start screen is up: the story has not started (nothing drawn under it, no sound). */
  waiting: boolean;
  /** Steps advance on their own (`A`; the booth loop starts with it on). */
  autoplay: boolean;
}
