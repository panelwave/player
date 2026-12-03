/**
 * Sound effects (schema 1.18 `SfxLayer`): reading the layer's fields.
 *
 * A sound effect is lettering fitted to its layer box, with an optional
 * sound. These helpers read the fields defensively — manifests come from
 * many tools, so a negative, fractional, string or oversized value must not
 * break rendering. The lettering itself is `utils/comic-sfx.ts` (synced from
 * the CMS).
 */
import type { Layer, LocaleCode, LocalizedString, Panel, SfxLayer } from '../types';
import { MAX_BUBBLE_SHOW_AT_MS } from './bubble-timing-utils';
import { resolveLocalizedString } from './locale-utils';

/** Range of `soundOffsetMs` (schema). */
export const SFX_SOUND_OFFSET_MIN_MS = -2000;
export const SFX_SOUND_OFFSET_MAX_MS = 10000;

/**
 * Autoplay stays on a panel until its last sound effect has appeared and had
 * this long to be read and heard.
 */
export const SFX_READ_MS = 1500;

/**
 * A sound-effect sound that could not start (the browser refuses sound before
 * the first tap) is not played late once its moment is this long past: a bang
 * ten seconds after its lettering is worse than no bang.
 */
export const SFX_LATE_SOUND_MS = 1000;

/** How long the lettering stays hidden while its web font loads; after that it is drawn in the fallback face. */
export const SFX_FONT_WAIT_MS = 1500;

export function isSfxLayer(layer: Pick<Layer, 'kind'> | null | undefined): layer is SfxLayer {
  return layer?.kind === 'sfx';
}

/** The panel's sound effects, in layer order. */
export function sfxLayersOf(panel: Pick<Panel, 'layers'> | null | undefined): SfxLayer[] {
  return (panel?.layers ?? []).filter(isSfxLayer);
}

/** When the sound effect appears, in ms on the panel's clock: a whole number in 0..120000 (0 = with the panel). */
export function sfxShowAtMs(layer: object | null | undefined): number {
  const raw = (layer as { showAtMs?: unknown } | null | undefined)?.showAtMs;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_BUBBLE_SHOW_AT_MS, Math.round(raw));
}

/** Whether any sound effect of the panel waits for its time. */
export function hasTimedSfx(panel: Pick<Panel, 'layers'> | null | undefined): boolean {
  return sfxLayersOf(panel).some((layer) => sfxShowAtMs(layer) > 0);
}

/** The latest appear time of the panel's sound effects in ms (0 when none is timed). */
export function lastSfxShowAtMs(panel: Pick<Panel, 'layers'> | null | undefined): number {
  let last = 0;
  for (const layer of sfxLayersOf(panel)) last = Math.max(last, sfxShowAtMs(layer));
  return last;
}

/** When the sound starts, in ms after the panel is entered: `showAtMs + soundOffsetMs`, never before 0. */
export function sfxSoundStartMs(layer: object | null | undefined): number {
  const raw = (layer as { soundOffsetMs?: unknown } | null | undefined)?.soundOffsetMs;
  const offset = typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(SFX_SOUND_OFFSET_MIN_MS, Math.min(SFX_SOUND_OFFSET_MAX_MS, Math.round(raw)))
    : 0;
  return Math.max(0, sfxShowAtMs(layer) + offset);
}

/**
 * The word to letter: the reader's language, else the work's default
 * language (a sound effect without its own word in a language is not a
 * missing translation), else the first entry. A plain string is taken as is.
 */
export function sfxText(text: unknown, locale: LocaleCode, defaultLocale: LocaleCode | undefined): string {
  if (typeof text === 'string') return text;
  if (!text || typeof text !== 'object') return '';
  const localized = text as LocalizedString;
  const found = resolveLocalizedString(localized, locale, defaultLocale ?? locale);
  if (found) return found;
  const first = Object.values(localized).find((value) => typeof value === 'string' && value.trim());
  return typeof first === 'string' ? first : '';
}

/** The accessible name: the layer's `alt` in the reader's language, else the word itself on one line. */
export function sfxAccessibleName(layer: Pick<SfxLayer, 'alt'>, word: string, locale: LocaleCode, defaultLocale: LocaleCode | undefined): string {
  return sfxText(layer.alt, locale, defaultLocale) || word.replace(/\s+/g, ' ').trim();
}

/** The layer's box in layout units, when the manifest gives one; 0 × 0 otherwise. */
export function sfxBoxOf(layer: object): { width: number; height: number } {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const box = layer as { width?: unknown; height?: unknown };
  return { width: num(box.width), height: num(box.height) };
}
