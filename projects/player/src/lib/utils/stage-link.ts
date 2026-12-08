/**
 * The two-window protocol of a live reading (concept §10.4): the presenter
 * console on the laptop and the stage on the projector — two windows of the
 * same page. The stage window is the only one that runs a player (sound,
 * motion); the console runs no shell: it sends commands and shows the state
 * the stage reports.
 *
 * Messages are versioned (`v: 1`) and carry the sender's random id and a
 * sequence number, so a message seen twice runs once. They travel by
 * `postMessage` on the window reference (`StageLink`): the console opened the
 * stage, the stage talks to `window.opener`. That works between two `file://`
 * windows in Chromium, Firefox and WebKit (measured 2026-12-08), and a reload
 * on either side keeps the opener relation — the reloaded console learns the
 * stage window again from the stage's next message.
 *
 * Pure: no window, no Angular. Part of the stage chunk.
 */
import type { StageLiveState, StageRef, StageStepMode } from '../types/stage.types';
import type { StageStep } from './stage-steps';
import { sanitizeStageChoices, type StageChoices } from './stage-memory';
import type { StageToggle } from '../services/stage-context.service';

export const STAGE_LINK_VERSION = 1;
/** The stage window's name: opening the presenter twice reuses the window. */
export const STAGE_WINDOW_NAME = 'pw-stage';
/** How often each side says it is still there. */
export const STAGE_LINK_HEARTBEAT_MS = 1000;
/** Silence after which the partner counts as lost. */
export const STAGE_LINK_LOST_MS = 4000;

export type StageLinkRole = 'stage' | 'presenter';
/** Whether the stage window may play sound: `blocked` = it waits for a click in that window. */
export type StageAudioState = 'armed' | 'blocked' | 'unknown';
export type StagePhase = 'loading' | 'waiting' | 'reading' | 'ended';
/** The console's view of the link. */
export type StageLinkStatus = 'off' | 'waiting' | 'connected' | 'lost';

const TOGGLES: readonly StageToggle[] = [
  'balloons',
  'sfxLettering',
  'descriptions',
  'musicMuted',
  'allMuted',
  'curtain',
  'cover',
  'autoplay',
];

/** What the console asks the stage to do. The stage is the single executor. */
export type StageCommand =
  | { cmd: 'start' }
  | { cmd: 'next' }
  | { cmd: 'previous' }
  | { cmd: 'home' }
  | { cmd: 'end' }
  /** Page `n` (1-based) of the reading. */
  | { cmd: 'page'; n: number }
  /** Step `index` of the stage's step list (the console's jump list). */
  | { cmd: 'step'; index: number }
  /** Option `n` (1-based) of the open chooser. */
  | { cmd: 'choose'; n: number }
  | { cmd: 'toggle'; key: StageToggle }
  /** Volumes, 0–1. */
  | { cmd: 'volume'; music?: number; sfx?: number }
  | { cmd: 'stepMode' }
  | { cmd: 'fullscreen' }
  /** Before Start: the console's start-screen choices and range start. */
  | { cmd: 'configure'; choices: StageChoices; from?: StageRef };

/** What the stage reports (on every change, and to a console that says hello). */
export interface StageLinkState {
  phase: StagePhase;
  /** The reading's steps in the current mode (the console's jump list and next picture). */
  steps: StageStep[];
  mode: StageStepMode;
  /** Index of the shown step in `steps`; -1 when nothing is shown or it is off the list. */
  index: number;
  /** The step shown (also one the list does not hold, e.g. on a branch); null before the work is loaded. */
  position: StageStep | null;
  live: StageLiveState;
  audio: StageAudioState;
  /** The preload before Start (null before the plan). */
  progress: StageLinkProgress | null;
  /** Labels of an open chooser's options (empty when none is open; an empty label is "Option n"). */
  choices: string[];
  /** Start is refused: the stage window shows why (locked panels, the age check, an empty range). */
  blocked: boolean;
  fullscreen: boolean;
  /** When Start was pressed, in ms since the epoch (both windows share the clock); null before. */
  startedAt: number | null;
}

/** The preload as the console shows it. */
export interface StageLinkProgress {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  /** Files loaded (pictures, sounds, fonts). */
  done: number;
  total: number;
  failed: number;
  /** The memory budget is reached: the rest loads as the reading advances. */
  rolling: boolean;
}

interface Envelope {
  v: typeof STAGE_LINK_VERSION;
  /** The sending window's random id (a reloaded window has a new one). */
  from: string;
  seq: number;
  /** Both windows show the same work. */
  workId: string;
}

export type StageLinkMessage =
  | (Envelope & { t: 'hello'; role: StageLinkRole })
  | (Envelope & { t: 'ping'; role: StageLinkRole })
  | (Envelope & { t: 'bye'; role: StageLinkRole })
  | (Envelope & { t: 'cmd'; command: StageCommand })
  | (Envelope & { t: 'state'; state: StageLinkState });

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isRole = (v: unknown): v is StageLinkRole => v === 'stage' || v === 'presenter';
const isUnit = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const isCount = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;

/** A range start as it arrived: exactly one id field. */
function parseStageRef(raw: unknown): StageRef | null {
  if (!isObject(raw)) return null;
  for (const key of ['pageId', 'panelId', 'chapterId', 'id'] as const) {
    if (isId(raw[key])) return { [key]: raw[key] } as StageRef;
  }
  return null;
}

/** A command as it arrived, or null when it is not one this version knows. */
export function parseStageCommand(raw: unknown): StageCommand | null {
  if (!isObject(raw) || typeof raw['cmd'] !== 'string') return null;
  switch (raw['cmd']) {
    case 'start':
    case 'next':
    case 'previous':
    case 'home':
    case 'end':
    case 'stepMode':
    case 'fullscreen':
      return { cmd: raw['cmd'] };
    case 'page':
    case 'choose':
      return isCount(raw['n']) && (raw['n'] as number) >= 1 ? { cmd: raw['cmd'], n: raw['n'] as number } : null;
    case 'step':
      return isCount(raw['index']) ? { cmd: 'step', index: raw['index'] as number } : null;
    case 'toggle':
      return TOGGLES.includes(raw['key'] as StageToggle) ? { cmd: 'toggle', key: raw['key'] as StageToggle } : null;
    case 'volume': {
      const out: { cmd: 'volume'; music?: number; sfx?: number } = { cmd: 'volume' };
      if (raw['music'] !== undefined) {
        if (!isUnit(raw['music'])) return null;
        out.music = raw['music'] as number;
      }
      if (raw['sfx'] !== undefined) {
        if (!isUnit(raw['sfx'])) return null;
        out.sfx = raw['sfx'] as number;
      }
      return out.music === undefined && out.sfx === undefined ? null : out;
    }
    case 'configure': {
      if (!isObject(raw['choices'])) return null;
      const from = parseStageRef(raw['from']);
      return { cmd: 'configure', choices: sanitizeStageChoices(raw['choices']) ?? {}, ...(from ? { from } : {}) };
    }
    default:
      return null;
  }
}

/**
 * A link message as it arrived (any `postMessage` reaches the window, so
 * everything is checked), or null when it is not one of ours.
 */
export function parseStageLinkMessage(raw: unknown): StageLinkMessage | null {
  if (!isObject(raw) || raw['v'] !== STAGE_LINK_VERSION) return null;
  const { from, seq, workId, t } = raw;
  if (typeof from !== 'string' || !from || !isCount(seq) || typeof workId !== 'string') return null;
  const envelope = { v: STAGE_LINK_VERSION, from, seq: seq as number, workId } as const;
  switch (t) {
    case 'hello':
    case 'ping':
    case 'bye':
      return isRole(raw['role']) ? { ...envelope, t, role: raw['role'] } : null;
    case 'cmd': {
      const command = parseStageCommand(raw['command']);
      return command ? { ...envelope, t: 'cmd', command } : null;
    }
    case 'state': {
      const state = raw['state'];
      if (!isObject(state) || !Array.isArray(state['steps']) || !isObject(state['live'])) return null;
      return { ...envelope, t: 'state', state: state as unknown as StageLinkState };
    }
    default:
      return null;
  }
}

/**
 * The stage window's address: the page as it is (the reader and the
 * standalone app keep the position in it), on stage, in the stage role.
 */
export function stageWindowUrl(href: string): string {
  try {
    const url = new URL(href);
    url.searchParams.set('stage', '1');
    url.searchParams.set('role', 'stage');
    return url.toString();
  } catch {
    return '';
  }
}

/**
 * The window features for the stage window: a popup filling `screen` when
 * one is given (the other screen, Window Management API), else a popup.
 */
export function stageWindowFeatures(screen?: { left: number; top: number; width: number; height: number } | null): string {
  if (!screen) return 'popup';
  const n = (v: number) => Math.round(Number.isFinite(v) ? v : 0);
  return `popup,left=${n(screen.left)},top=${n(screen.top)},width=${n(screen.width)},height=${n(screen.height)}`;
}
