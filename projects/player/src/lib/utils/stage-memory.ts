/**
 * Stage choices remembered per work on this device (concept §9.1), so the
 * venue run starts as the rehearsal ended. Kept apart from the reader's
 * preferences — a reading never changes how the reader plays.
 *
 * The music volume and the start screen's choices. Options a host gives
 * (URL, config) are the initial values the first time; after that the
 * remembered choices win. Storage that is missing or full (private mode, a
 * locked-down venue laptop) costs the memory, never the reading.
 */
import type {
  StageMotionLevel,
  StageSettings,
  StageSfxCue,
  StageStepMode,
  StageSurround,
} from '../types/stage.types';

/** Key prefix: one record per work, `pw-stage:v1:<work id>`. */
export const STAGE_MEMORY_PREFIX = 'pw-stage:v1:';

/** The transitions the start screen offers. */
export type StageTransitionChoice = 'fade' | 'cut' | 'slide';

/** The start screen's choices, as remembered. */
export interface StageChoices {
  steps?: StageStepMode;
  pageFormat?: string;
  motion?: StageMotionLevel;
  drift?: boolean;
  transition?: StageTransitionChoice;
  sfxCue?: StageSfxCue;
  descriptions?: boolean;
  musicOnEnd?: 'loop' | 'silence';
  surround?: StageSurround;
  loop?: boolean;
}

/** What a stage remembers of a work. */
export interface StageMemory {
  /** Music and ambience volume, 0–1. */
  musicVolume?: number;
  /** The start screen's choices. */
  choices?: StageChoices;
}

const STEP_MODES: readonly StageStepMode[] = ['panels', 'pages', 'page-then-panels'];
const MOTION_LEVELS: readonly StageMotionLevel[] = ['full', 'calm', 'none'];
const TRANSITIONS: readonly StageTransitionChoice[] = ['fade', 'cut', 'slide'];
const SFX_CUES: readonly StageSfxCue[] = ['timed', 'click'];
const SURROUNDS: readonly StageSurround[] = ['black', 'page'];
const MUSIC_ENDS: readonly ('loop' | 'silence')[] = ['loop', 'silence'];

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/** A remembered (or given) choices record with everything unknown dropped. */
export function sanitizeStageChoices(value: unknown): StageChoices | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const out: StageChoices = {};
  const steps = oneOf(v['steps'], STEP_MODES);
  if (steps) out.steps = steps;
  if (typeof v['pageFormat'] === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v['pageFormat'])) out.pageFormat = v['pageFormat'];
  const motion = oneOf(v['motion'], MOTION_LEVELS);
  if (motion) out.motion = motion;
  const transition = oneOf(v['transition'], TRANSITIONS);
  if (transition) out.transition = transition;
  const sfxCue = oneOf(v['sfxCue'], SFX_CUES);
  if (sfxCue) out.sfxCue = sfxCue;
  const musicOnEnd = oneOf(v['musicOnEnd'], MUSIC_ENDS);
  if (musicOnEnd) out.musicOnEnd = musicOnEnd;
  const surround = oneOf(v['surround'], SURROUNDS);
  if (surround) out.surround = surround;
  for (const key of ['drift', 'descriptions', 'loop'] as const) {
    if (typeof v[key] === 'boolean') out[key] = v[key] as boolean;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The choices a set of stage settings stands for (what the start screen shows). */
export function stageChoicesOf(settings: StageSettings): StageChoices {
  const transition = oneOf(settings.transition.type, TRANSITIONS);
  return {
    steps: settings.steps,
    pageFormat: settings.pageFormat,
    motion: settings.motion,
    drift: settings.drift,
    ...(transition ? { transition } : {}),
    sfxCue: settings.sfxCue,
    descriptions: settings.descriptions,
    musicOnEnd: settings.music.onEnd,
    surround: settings.surround,
    loop: settings.loop,
  };
}

/** The settings patch that applies remembered (or picked) choices. */
export function applyStageChoices(settings: StageSettings, choices: StageChoices): Partial<StageSettings> {
  const patch: Partial<StageSettings> = {};
  if (choices.steps) patch.steps = choices.steps;
  if (choices.pageFormat) patch.pageFormat = choices.pageFormat;
  if (choices.motion) {
    patch.motion = choices.motion;
    patch.motionFromSystem = false;
  }
  if (choices.drift !== undefined) patch.drift = choices.drift;
  if (choices.transition) {
    const { dir, ...rest } = settings.transition;
    patch.transition =
      choices.transition === 'slide' ? { ...rest, type: 'slide', dir: dir ?? 'left' } : { ...rest, type: choices.transition };
  }
  if (choices.sfxCue) patch.sfxCue = choices.sfxCue;
  if (choices.descriptions !== undefined) patch.descriptions = choices.descriptions;
  if (choices.musicOnEnd) patch.music = { ...settings.music, onEnd: choices.musicOnEnd };
  if (choices.surround) patch.surround = choices.surround;
  if (choices.loop !== undefined) patch.loop = choices.loop;
  return patch;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access denied (sandboxed frame, storage blocked)
  }
}

function unit(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
}

/** What the stage remembers of a work ({} when nothing, or no storage). */
export function loadStageMemory(workId: string | null | undefined, storage: StorageLike | null = defaultStorage()): StageMemory {
  if (!workId || !storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(STAGE_MEMORY_PREFIX + workId) ?? 'null') as Record<string, unknown> | null;
    const musicVolume = unit(raw?.['musicVolume']);
    const choices = sanitizeStageChoices(raw?.['choices']);
    return { ...(musicVolume === undefined ? {} : { musicVolume }), ...(choices ? { choices } : {}) };
  } catch {
    return {};
  }
}

/** Remember choices for a work (merged into what is there). */
export function saveStageMemory(
  workId: string | null | undefined,
  patch: StageMemory,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!workId || !storage) return;
  const next: StageMemory = { ...loadStageMemory(workId, storage) };
  const musicVolume = unit(patch.musicVolume);
  if (musicVolume !== undefined) next.musicVolume = musicVolume;
  const choices = sanitizeStageChoices(patch.choices);
  if (choices) next.choices = choices;
  try {
    storage.setItem(STAGE_MEMORY_PREFIX + workId, JSON.stringify(next));
  } catch {
    // full or blocked: the reading goes on without the memory
  }
}
