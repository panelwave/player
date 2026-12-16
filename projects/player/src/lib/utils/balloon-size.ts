/**
 * Balloon size for low-vision readers (format 1.20, concept §22).
 *
 * On screens that are not phones, in panel view, a reader can make the
 * speech balloons bigger: *Large* keeps lettering at least 18 CSS px on
 * screen, *Extra large* at least 26 px. The balloon renderer already has a
 * readability floor (`minLetteringPx`, 9 px): a balloon whose lettering is
 * below it grows about its tail tip, stays inside the visible panel and
 * re-wraps. A size only raises that floor; the renderer is unchanged.
 */

/** `settings.ui.balloonSizeDefault` and the reader's stored choice. */
export type BalloonSize = 'normal' | 'large' | 'extra-large';

/** Host override (`pw-player-shell` input `balloonSize`): `auto` = the reader's choice and the work's default. */
export type BalloonSizeHostMode = 'auto' | BalloonSize;

/** The sizes in switch order (Settings, the toolbar's Aa button cycles them). */
export const BALLOON_SIZES: readonly BalloonSize[] = ['normal', 'large', 'extra-large'];

/** The renderer's own floor (pw-speech-bubbles MIN_LETTERING_PX): what *Normal* keeps. */
export const NORMAL_MIN_LETTERING_PX = 9;

/** Minimum lettering (CSS px on screen) per size. */
export const BALLOON_SIZE_MIN_LETTERING_PX: Readonly<Record<BalloonSize, number>> = {
  normal: NORMAL_MIN_LETTERING_PX,
  large: 18,
  'extra-large': 26,
};

/** A valid size, else undefined (manifest values, stored preferences, host config). */
export function parseBalloonSize(value: unknown): BalloonSize | undefined {
  return value === 'normal' || value === 'large' || value === 'extra-large' ? value : undefined;
}

/** A valid host mode, else undefined. */
export function parseBalloonSizeHostMode(value: unknown): BalloonSizeHostMode | undefined {
  return value === 'auto' ? 'auto' : parseBalloonSize(value);
}

/** The next size for the toolbar's Aa button: Normal → Large → Extra large → Normal. */
export function nextBalloonSize(size: BalloonSize): BalloonSize {
  return BALLOON_SIZES[(BALLOON_SIZES.indexOf(size) + 1) % BALLOON_SIZES.length];
}

export interface BalloonSizeInputs {
  /** The host input; `auto` (or unset) leaves it to the reader and the work. */
  host?: BalloonSizeHostMode | null;
  /** `settings.ui.balloonSizeDefault` (unvalidated). */
  workDefault?: unknown;
  /** `settings.ui.showBalloonSizeToggle !== false`. */
  workOffersToggle: boolean;
  /** The reader's stored `PlayerPreferences.balloonSize` (unvalidated). */
  stored?: unknown;
}

/**
 * The size that is chosen for this work, before asking where the reader is
 * (§22.3, first match wins): the host input (not `auto`) → with the work's
 * switch hidden, the work's default → the reader's stored choice → the
 * work's default → `normal`. Settings shows it; `session_start` reports it.
 */
export function chosenBalloonSize(inputs: BalloonSizeInputs): BalloonSize {
  const host = parseBalloonSizeHostMode(inputs.host);
  if (host && host !== 'auto') return host;
  const workDefault = parseBalloonSize(inputs.workDefault) ?? 'normal';
  if (!inputs.workOffersToggle) return workDefault;
  return parseBalloonSize(inputs.stored) ?? workDefault;
}

export interface BalloonSizeWhere {
  /**
   * Panel view as the reader sees it. The shell passes false in page, scroll
   * and canvas view, in stage mode and in print renders.
   */
  panelView: boolean;
  /** A phone by the scroll-view device rule (short side under 600 CSS px). */
  phone: boolean;
}

/** The size the balloons get here: the chosen size in panel view off phones, else `normal`. */
export function effectiveBalloonSize(inputs: BalloonSizeInputs, where: BalloonSizeWhere): BalloonSize {
  if (!where.panelView || where.phone) return 'normal';
  return chosenBalloonSize(inputs);
}

/** The renderer floor (`minLetteringPx`) for a size. */
export function balloonSizeFloorPx(size: BalloonSize): number {
  return BALLOON_SIZE_MIN_LETTERING_PX[size] ?? NORMAL_MIN_LETTERING_PX;
}

/**
 * Whether the reader gets the switch (Settings and the Aa button): the work
 * offers it, the host leaves the size to the reader, and the screen is no
 * phone. Stage mode and print renders never show it.
 */
export function balloonSizeToggleOffered(opts: {
  workOffersToggle: boolean;
  host?: BalloonSizeHostMode | null;
  phone: boolean;
  excluded?: boolean;
}): boolean {
  const host = parseBalloonSizeHostMode(opts.host) ?? 'auto';
  return opts.workOffersToggle && host === 'auto' && !opts.phone && !opts.excluded;
}
