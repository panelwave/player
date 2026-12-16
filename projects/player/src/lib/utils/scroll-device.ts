/**
 * Vertical scroll view (format 1.20): which devices get it, and which output
 * format's settings they read.
 *
 * The device class goes by the screen's short side, not its orientation: a
 * phone turned sideways is still a phone, and a landscape tablet still a
 * tablet. Page view chooses its page sequence by orientation
 * (`screenClassFor`); scroll view does not follow it, so rotating a phone
 * keeps the strip, its crops and its gaps.
 */
import type { OutputPreset } from '../types';

/** Device classes that can offer scroll view; `none` never does (desktops, touch laptops, TVs). */
export type ScrollDeviceClass = 'phone' | 'tablet' | 'none';

/** A short side below this (CSS px) is a phone, whatever the pointer. */
export const SCROLL_PHONE_MAX_SHORT_SIDE = 600;
/** A short side below this with a coarse primary pointer is a tablet. */
export const SCROLL_TABLET_MAX_SHORT_SIDE = 1100;

/**
 * The device class for scroll view. `width` / `height` are the viewport's
 * CSS px; `coarsePointer` is `matchMedia('(pointer: coarse)')` — the primary
 * pointer, so a touch laptop (trackpad first) stays `none`.
 */
export function scrollDeviceClass(width: number, height: number, coarsePointer: boolean): ScrollDeviceClass {
  if (!(width > 0) || !(height > 0)) return 'none';
  const short = Math.min(width, height);
  if (short < SCROLL_PHONE_MAX_SHORT_SIDE) return 'phone';
  if (coarsePointer && short < SCROLL_TABLET_MAX_SHORT_SIDE) return 'tablet';
  return 'none';
}

/** The output format whose preset and phone crops a device class reads. */
export function homeFormatFor(device: ScrollDeviceClass): 'mobile-portrait' | 'tablet-portrait' | null {
  switch (device) {
    case 'phone':
      return 'mobile-portrait';
    case 'tablet':
      return 'tablet-portrait';
    default:
      return null;
  }
}

/** Host override of the device rule (`pw-player-shell` input `scrollView`). */
export type ScrollViewHostMode = 'auto' | 'on' | 'off';

/** A host's `scrollView` value (`auto`, `on`, `off`; config, embed options), else undefined. */
export function parseScrollViewHostMode(value: unknown): ScrollViewHostMode | undefined {
  return value === 'auto' || value === 'on' || value === 'off' ? value : undefined;
}

/** What scroll view uses on this screen: the format whose preset applies, and that preset. */
export interface ScrollViewOffer {
  homeFormat: 'mobile-portrait' | 'tablet-portrait';
  preset: OutputPreset;
}

/**
 * Whether scroll view is offered, and with which preset. `auto` applies the
 * device rule (§10.1 of the concept): the home format's preset must say
 * `scrollView: true`. `on` offers it on any screen with the home format's
 * values (mobile-portrait off phones and tablets) — the CMS preview and
 * demos use it. `off` never offers it.
 */
export function scrollViewOffer(
  presets: Record<string, OutputPreset> | null | undefined,
  device: ScrollDeviceClass,
  mode: ScrollViewHostMode = 'auto'
): ScrollViewOffer | null {
  if (mode === 'off') return null;
  const home = homeFormatFor(device);
  if (mode === 'on') {
    const homeFormat = home ?? 'mobile-portrait';
    return { homeFormat, preset: presets?.[homeFormat] ?? presets?.['mobile-portrait'] ?? {} };
  }
  if (!home) return null;
  const preset = presets?.[home];
  return preset?.scrollView === true ? { homeFormat: home, preset } : null;
}
