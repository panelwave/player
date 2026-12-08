/**
 * Sound credits (format 1.18 `AssetCommon.attribution`).
 *
 * An audio catalog item may say where its sound comes from: title, author,
 * source, licence, what was changed, and whether the licence demands the
 * credit (`required`, e.g. CC BY). Whoever plays such a sound must make the
 * credit reachable for the audience — the player's "Sound credits" sheet.
 *
 * The sheet and what builds its list are a chunk of their own
 * (`components/modals/sound-credits/sound-credits-sheet.ts`): a work without
 * attributions never downloads it. What every host loads is this file: the
 * question whether a work has credits at all, and the loader.
 *
 * As with the sound-effect lettering (`sfx-loader.ts`), the chunk may import
 * from the rest of the library only what the public API exports.
 */
import type { PanelWaveManifest } from '../types';
import type { SoundCreditsComponent, licenseLabel, soundCredits } from '../components/modals/sound-credits/sound-credits-sheet';

/**
 * What `loadSoundCredits()` gives: the list the sheet shows, for hosts that
 * print the credits themselves, and the sheet for hosts with a shell of
 * their own.
 */
export interface SoundCreditsKit {
  /** The credits of a manifest: its audio catalog items with an attribution, required ones first. */
  readonly soundCredits: typeof soundCredits;
  /** "CC-BY-4.0" → "CC BY 4.0"; anything that is no such identifier as written. */
  readonly licenseLabel: typeof licenseLabel;
  /** The sheet (`pw-sound-credits`): input `credits`, output `close`. */
  readonly SoundCreditsComponent: typeof SoundCreditsComponent;
}

const said = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/**
 * Is this catalog item a sound with something to credit: an `audio` item
 * whose `attribution` names a title, an author, a source or a licence?
 */
export function isCreditedSound(item: unknown): boolean {
  const { category, attribution: a } = (item ?? {}) as { category?: unknown; attribution?: Record<string, unknown> | null };
  return category === 'audio' && !!a && typeof a === 'object' && (said(a['title']) || said(a['author']) || said(a['source']) || said(a['license']));
}

/**
 * Does the manifest have a sound with something to credit, or a library voice to credit (`meta.voice_credits`,
 * format 1.19)? Then the player offers "Sound credits".
 */
export function manifestHasSoundCredits(manifest: Pick<PanelWaveManifest, 'assets' | 'meta'> | null | undefined): boolean {
  const catalog: unknown = manifest?.assets?.catalog;
  return (Array.isArray(catalog) && catalog.some(isCreditedSound)) || !!manifest?.meta?.voice_credits?.length;
}

let pending: Promise<SoundCreditsKit> | null = null;

/**
 * The sound credits (see `SoundCreditsKit`); fetches their chunk on first
 * use. One request, shared by every caller; a failed one is tried again by
 * the next call.
 */
export function loadSoundCredits(): Promise<SoundCreditsKit> {
  return (pending ??= import('../components/modals/sound-credits/sound-credits-sheet').catch((error: unknown) => {
    pending = null;
    console.warn('[PanelWave] The sound credits could not be loaded.', error);
    throw error;
  }));
}
