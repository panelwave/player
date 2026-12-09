/**
 * Stage drift (live readings, concept §7.2): a slow automatic camera move
 * (Ken Burns) for a panel without one of its own, so the picture breathes
 * while the artist reads. Pure: the viewport merges the result into the
 * panel's `animations`, and the panel-animation directive plays it like an
 * authored camera move.
 *
 * - A push-in from the whole panel to a rect of 92 % of its size (*Full*;
 *   *Calm*: 95 %), or the reverse pull-back. Which one, and where the rect
 *   sits, is seeded by the panel id: rehearsal and show look the same.
 * - The rect is centred on the panel's focus rect, else on one of five
 *   anchors (centre, the four thirds points); *Full* adds a pan of at most
 *   3 % of the panel size.
 * - 24 s, `ease-out`, then it holds: a reading's dwell is unknown, and an
 *   ease-out move never visibly arrives nor loops back.
 */
import type { NormalizedRect, Panel, PanelAnimations } from '../types';
import type { StageMotionLevel } from '../types/stage.types';
import { FULL_VIEWPORT_RECT, cameraMoveRects, normalizeViewportRect } from './camera-move';
import { keyframeAnimationDuration } from './keyframe-animation';
import { seedHash, seededRandom } from './seeded-noise';

/** Running time of the drift (then it holds). */
export const STAGE_DRIFT_MS = 24_000;

/** Size of the drift rect (fraction of the panel) and the largest pan, per motion level. */
const DRIFT_RECT_SIZE: Record<'full' | 'calm', number> = { full: 0.92, calm: 0.95 };
const DRIFT_MAX_PAN: Record<'full' | 'calm', number> = { full: 0.03, calm: 0 };

/** Centre and thirds points of the panel. */
const ANCHORS: readonly (readonly [number, number])[] = [
  [0.5, 0.5],
  [1 / 3, 1 / 3],
  [2 / 3, 1 / 3],
  [1 / 3, 2 / 3],
  [2 / 3, 2 / 3],
];

/** A drift as a camera move (the `PanelAnimations` fields it sets). */
export interface StageDrift {
  startViewportRect: NormalizedRect;
  endViewportRect: NormalizedRect;
  durationMs: number;
  easing: 'ease-out';
}

/**
 * The drift for a panel at a motion level, or null (level *None*, no id).
 * `focusRect`: the panel's focus rect (`formatViews[…].minimalFocusRect`), if any.
 */
export function stageDriftFor(
  panelId: string,
  focusRect: NormalizedRect | null | undefined,
  level: StageMotionLevel
): StageDrift | null {
  if (level === 'none' || !panelId) return null;
  const rnd = seededRandom(seedHash('pw-stage-drift:' + panelId));
  // Draw every value, in this order, whatever is used: the seed decides alike everywhere.
  const pushIn = rnd() < 0.5;
  const anchor = ANCHORS[Math.min(ANCHORS.length - 1, Math.floor(rnd() * ANCHORS.length))];
  const panX = rnd() * 2 - 1;
  const panY = rnd() * 2 - 1;

  const size = DRIFT_RECT_SIZE[level];
  const pan = DRIFT_MAX_PAN[level];
  const focus = normalizeViewportRect(focusRect);
  const centerX = (focus ? focus.x + focus.w / 2 : anchor[0]) + panX * pan;
  const centerY = (focus ? focus.y + focus.h / 2 : anchor[1]) + panY * pan;
  // normalizeViewportRect keeps the rect inside the panel (near an edge it sits off-centre).
  const target = normalizeViewportRect({ x: centerX - size / 2, y: centerY - size / 2, w: size, h: size })!;
  const whole = { ...FULL_VIEWPORT_RECT };
  return {
    startViewportRect: pushIn ? whole : target,
    endViewportRect: pushIn ? target : whole,
    durationMs: STAGE_DRIFT_MS,
    easing: 'ease-out',
  };
}

/**
 * Whether a panel takes the drift: not when it is flagged `x-stage-still`
 * ("Hold still on stage"), shows a video (the clip is the motion), has a
 * camera move of its own, or loops its animation (the drift would change the
 * loop's period). Authored keyframes without a camera move keep running
 * alongside the drift.
 */
export function stageDriftApplies(panel: Panel | null | undefined): boolean {
  if (!panel) return false;
  if (panel['x-stage-still'] === true) return false;
  if (panel.layers?.some((layer) => layer.kind === 'video')) return false;
  const animations = panel.animations;
  if (animations?.loop === true) return false;
  return !cameraMoveRects(animations);
}

/** The first focus rect a panel declares (formats in manifest order), for the drift's centre. */
export function stageDriftFocusRect(panel: Panel | null | undefined): NormalizedRect | null {
  for (const view of Object.values(panel?.formatViews ?? {})) {
    if (view?.minimalFocusRect) return view.minimalFocusRect;
  }
  return null;
}

/**
 * A panel's animations with the drift merged in: the camera move is the
 * drift's; the running time covers both the drift and any authored keyframes.
 */
export function withStageDrift(animations: PanelAnimations | null | undefined, drift: StageDrift): PanelAnimations {
  return {
    ...(animations ?? {}),
    startViewportRect: drift.startViewportRect,
    endViewportRect: drift.endViewportRect,
    durationMs: Math.max(keyframeAnimationDuration(animations), drift.durationMs),
    easing: drift.easing,
  };
}
