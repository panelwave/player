/**
 * Stage mode options (live readings): parsing from a URL or a host config,
 * defaults, and the transition rule of the stage.
 *
 * Pure functions — no Angular, no DOM. The URL keys are display options only
 * (`stage=1`, `steps=`, `to=`, `motion=`, `loop=`, `role=`), so a reader or a
 * package page can switch the mode without any server change.
 */
import type { Transition } from '../types/manifest.types';
import type {
  StageEndCardOptions,
  StageMotionLevel,
  StageOptions,
  StageRef,
  StageRole,
  StageSettings,
  StageSfxCue,
  StageStepMode,
  StageSurround,
} from '../types/stage.types';

/** The stage's own transition where neither the edge nor the format brings one. */
export const DEFAULT_STAGE_TRANSITION: StageSettings['transition'] = Object.freeze({
  type: 'fade',
  durationMs: 600,
  easing: 'ease-in-out',
}) as StageSettings['transition'];

/** Fade used for the curtain, the cover and the end card. */
export const STAGE_SCREEN_FADE_MS = 800;

/** Music and ambience under the curtain: ducked to this share of their level. */
export const STAGE_CURTAIN_DUCK = 0.2;

/** The end card: music and sounds fade out over this long. */
export const STAGE_END_MUSIC_FADE_MS = 3000;

const STEP_MODES: readonly StageStepMode[] = ['panels', 'pages', 'page-then-panels'];
const MOTION_LEVELS: readonly StageMotionLevel[] = ['full', 'calm', 'none'];
const SFX_CUES: readonly StageSfxCue[] = ['timed', 'click'];
const SURROUNDS: readonly StageSurround[] = ['black', 'page'];
const ROLES: readonly StageRole[] = ['stage', 'presenter', 'single'];
const TRANSITION_TYPES: readonly NonNullable<Transition['type']>[] = [
  'none',
  'cut',
  'fade',
  'slide',
  'zoom',
  'push',
  'cover',
];
const DIRS: readonly NonNullable<Transition['dir']>[] = ['left', 'right', 'up', 'down'];
const EASINGS: readonly NonNullable<Transition['easing']>[] = [
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
];
/** Transition types that move the picture; *Calm* turns them into fades. */
const MOVING_TRANSITIONS = new Set<Transition['type']>(['slide', 'zoom', 'push', 'cover']);
/** Manifest ids and CMS uuids, as accepted for `chapter=` / `panel=`. */
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
/** Longest transition the stage accepts (a stage transition is a gesture, not a scene). */
const MAX_TRANSITION_MS = 5000;

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function flag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false;
  return undefined;
}

function parseId(value: unknown): string | undefined {
  return typeof value === 'string' && ID_PATTERN.test(value) ? value : undefined;
}

function parseRef(value: unknown): StageRef | undefined {
  if (typeof value === 'string') {
    const id = parseId(value);
    return id ? { id } : undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const pageId = parseId(v['pageId']);
  if (pageId) return { pageId };
  const panelId = parseId(v['panelId']);
  if (panelId) return { panelId };
  const chapterId = parseId(v['chapterId']);
  if (chapterId) return { chapterId };
  const id = parseId(v['id']);
  return id ? { id } : undefined;
}

function parseTransition(value: unknown): Transition | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const type = oneOf(v['type'], TRANSITION_TYPES);
  if (!type) return undefined;
  const out: Transition = { type };
  const dir = oneOf(v['dir'], DIRS);
  if (dir) out.dir = dir;
  const easing = oneOf(v['easing'], EASINGS);
  if (easing) out.easing = easing;
  const ms = v['durationMs'];
  if (typeof ms === 'number' && Number.isFinite(ms)) {
    out.durationMs = Math.round(Math.min(MAX_TRANSITION_MS, Math.max(0, ms)));
  }
  return out;
}

function clampVolume(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : undefined;
}

function parseEndCard(value: unknown): false | StageEndCardOptions | undefined {
  if (value === false) return false;
  if (value === true) return {};
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const out: StageEndCardOptions = {};
  if (typeof v['url'] === 'string' && /^https?:\/\//i.test(v['url'])) out.url = v['url'];
  const label = v['label'];
  if (label && typeof label === 'object') {
    const entries = Object.entries(label as Record<string, unknown>).filter(
      (e): e is [string, string] => typeof e[1] === 'string'
    );
    if (entries.length) out.label = Object.fromEntries(entries);
  }
  return out;
}

/** Sanitise a host-given options object: unknown keys and bad values are dropped. */
function sanitizeOptions(v: Record<string, unknown>): StageOptions {
  const out: StageOptions = {};
  const steps = oneOf(v['steps'], STEP_MODES);
  if (steps) out.steps = steps;
  if (typeof v['pageFormat'] === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v['pageFormat'])) {
    out.pageFormat = v['pageFormat'];
  }
  for (const key of ['balloons', 'sfxLettering', 'descriptions', 'drift', 'startScreen', 'loop', 'presenter'] as const) {
    const b = flag(v[key]);
    if (b !== undefined) out[key] = b;
  }
  const sfxCue = oneOf(v['sfxCue'], SFX_CUES);
  if (sfxCue) out.sfxCue = sfxCue;
  const motion = oneOf(v['motion'], MOTION_LEVELS);
  if (motion) out.motion = motion;
  const transition = parseTransition(v['transition']);
  if (transition) out.transition = transition;
  const music = v['music'];
  if (music && typeof music === 'object') {
    const m = music as Record<string, unknown>;
    const parsed: NonNullable<StageOptions['music']> = {};
    const volume = clampVolume(m['volume']);
    if (volume !== undefined) parsed.volume = volume;
    const onEnd = oneOf(m['onEnd'], ['loop', 'silence'] as const);
    if (onEnd) parsed.onEnd = onEnd;
    if (Object.keys(parsed).length) out.music = parsed;
  }
  const surround = oneOf(v['surround'], SURROUNDS);
  if (surround) out.surround = surround;
  const range = v['range'];
  if (range && typeof range === 'object') {
    const r = range as Record<string, unknown>;
    const from = parseRef(r['from']);
    const to = parseRef(r['to']);
    if (from || to) out.range = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  }
  const endCard = parseEndCard(v['endCard']);
  if (endCard !== undefined) out.endCard = endCard;
  const role = oneOf(v['role'], ROLES);
  if (role) out.role = role;
  return out;
}

/** Read stage options from URL parameters; null unless `stage` is switched on. */
function fromParams(params: URLSearchParams): StageOptions | null {
  if (flag(params.get('stage')) !== true) return null;
  const out: StageOptions = {};
  const steps = oneOf(params.get('steps'), STEP_MODES);
  if (steps) out.steps = steps;
  const to = parseRef(params.get('to'));
  if (to) out.range = { to };
  const motion = oneOf(params.get('motion'), MOTION_LEVELS);
  if (motion) out.motion = motion;
  const loop = flag(params.get('loop'));
  if (loop !== undefined) out.loop = loop;
  const role = oneOf(params.get('role'), ROLES);
  if (role) out.role = role;
  return out;
}

/**
 * Stage options from a URL query (`?stage=1&steps=pages&to=p12`), a
 * `URLSearchParams`, a host config value (`true` or an options object), or
 * nothing. Returns null when stage mode is not asked for; bad values are
 * dropped, never thrown.
 */
export function parseStageOptions(
  input: string | URLSearchParams | StageOptions | boolean | null | undefined
): StageOptions | null {
  if (input == null || input === false) return null;
  if (input === true) return {};
  if (typeof input === 'string') {
    return fromParams(new URLSearchParams(input.startsWith('?') ? input.slice(1) : input));
  }
  if (input instanceof URLSearchParams) return fromParams(input);
  if (typeof input === 'object') return sanitizeOptions(input as Record<string, unknown>);
  return null;
}

/**
 * Fill every default. `osReducedMotion` seeds the motion level with `calm`
 * when the options do not name one (the start screen says so and lets the
 * presenter change it knowingly). Returns null for "not on stage".
 */
export function normalizeStageOptions(
  input: StageOptions | boolean | null | undefined,
  env: { osReducedMotion?: boolean } = {}
): StageSettings | null {
  const options = parseStageOptions(input);
  if (!options) return null;
  const motionFromSystem = !options.motion && !!env.osReducedMotion;
  const transition = options.transition;
  return {
    steps: options.steps ?? 'panels',
    pageFormat: options.pageFormat ?? 'auto',
    balloons: options.balloons ?? false,
    sfxLettering: options.sfxLettering ?? true,
    sfxCue: options.sfxCue ?? 'timed',
    descriptions: options.descriptions ?? false,
    motion: options.motion ?? (motionFromSystem ? 'calm' : 'full'),
    motionFromSystem,
    drift: options.drift ?? true,
    transition: {
      type: transition?.type ?? DEFAULT_STAGE_TRANSITION.type,
      durationMs: transition?.durationMs ?? DEFAULT_STAGE_TRANSITION.durationMs,
      easing: transition?.easing ?? DEFAULT_STAGE_TRANSITION.easing,
      ...(transition?.dir ? { dir: transition.dir } : {}),
    },
    music: {
      volume: options.music?.volume ?? 1,
      onEnd: options.music?.onEnd ?? 'loop',
    },
    surround: options.surround ?? 'black',
    range: options.range ?? {},
    startScreen: options.startScreen ?? true,
    endCard: options.loop ? false : (options.endCard ?? {}),
    loop: options.loop ?? false,
    role: options.role ?? 'single',
    presenter: options.presenter ?? true,
  };
}

/**
 * The transition the stage plays for a panel change: the authored one (edge,
 * else the format default — already resolved by the flow engine) unless it is
 * absent, `none` or `cut`; then the stage transition. *Calm* turns moving
 * transitions into a fade of the same length; *None* cuts.
 */
export function stageTransitionFor(
  authored: Transition | null | undefined,
  settings: Pick<StageSettings, 'motion' | 'transition'>
): Transition {
  if (settings.motion === 'none') return { type: 'cut' };
  const own = authored?.type && authored.type !== 'none' && authored.type !== 'cut' ? authored : null;
  const base: Transition = own ?? settings.transition;
  if (settings.motion === 'calm' && MOVING_TRANSITIONS.has(base.type)) {
    return {
      type: 'fade',
      durationMs: base.durationMs ?? settings.transition.durationMs,
      easing: base.easing ?? 'ease-in-out',
    };
  }
  return base;
}
