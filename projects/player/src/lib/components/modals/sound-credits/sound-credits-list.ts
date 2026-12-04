/**
 * The list of the "Sound credits" sheet: the audio catalog items of a
 * manifest that carry an `attribution` (format 1.18), required credits
 * first. Part of the sound-credits chunk (`sound-credits-sheet.ts`).
 *
 * The rules are those of the CMS exports (`worker-export`
 * `generators/soundCredits.ts`: `CREDITS-sounds.txt` of a package, the
 * credits card of a video), so a work lists its sounds in one order
 * everywhere. One difference: a source that is no web address is kept here
 * and shown as text; the exports drop it.
 */
import type { PanelWaveManifest } from '../../../types';
import { isCreditedSound } from '../../../utils/sound-credits';

/** One sound as the sheet lists it. Every text is trimmed and on one line; '' when the attribution does not say. */
export interface SoundCredit {
  /** Id of the audio catalog item. */
  id: string;
  title: string;
  author: string;
  /** Where the original is, as the attribution says it. */
  source: string;
  /** `source` when it is an http(s) address — the only kind that becomes a link — else null. */
  sourceUrl: string | null;
  /** Licence identifier as written, e.g. `CC-BY-4.0`. */
  license: string;
  /** The licence text's address when it is an http(s) address, else null. */
  licenseUrl: string | null;
  /** What was changed against the original. */
  changes: string;
  /** The licence demands this credit (CC BY). */
  required: boolean;
}

/** One line of text: control characters and runs of white space become one space. */
function line(value: unknown, max = 200): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max);
}

/** The value when it is an http(s) address, else null. Nothing else is ever linked. */
export function webAddress(value: unknown): string | null {
  const url = line(value, 2000);
  return /^https?:\/\/[^\s/]/i.test(url) ? url : null;
}

/** "CC-BY-4.0" → "CC BY 4.0", "CC0-1.0" → "CC0 1.0"; anything else as written. */
export function licenseLabel(license: string): string {
  const cc = /^(CC-BY|CC0)-(\d\.\d)$/i.exec(license);
  return cc ? `${cc[1].toUpperCase().replace('-', ' ')} ${cc[2]}` : license;
}

/** A web address as a reader reads it: no scheme, no trailing slash, at most 60 characters. */
export function addressLabel(url: string): string {
  const short = url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return short.length > 60 ? `${short.slice(0, 59)}…` : short;
}

/**
 * The credits of a manifest: one entry per audio catalog item that has
 * something to credit (`isCreditedSound`), required credits first, then by
 * title (else id).
 */
export function soundCredits(manifest: Pick<PanelWaveManifest, 'assets'> | null | undefined): SoundCredit[] {
  const catalog: unknown = manifest?.assets?.catalog;
  const credits = new Map<string, SoundCredit>();
  for (const item of (Array.isArray(catalog) ? catalog : []) as { id?: unknown; attribution: Record<string, unknown> }[]) {
    if (!isCreditedSound(item)) continue;
    const id = line(item.id);
    if (credits.has(id)) continue;
    const a = item.attribution;
    credits.set(id, {
      id,
      title: line(a['title']),
      author: line(a['author']),
      source: line(a['source'], 2000),
      sourceUrl: webAddress(a['source']),
      license: line(a['license'], 40),
      licenseUrl: webAddress(a['licenseUrl']),
      changes: line(a['changes']),
      required: a['required'] === true,
    });
  }
  const label = (c: SoundCredit): string => (c.title || c.id).toLowerCase();
  return [...credits.values()].sort((a, b) => {
    if (a.required !== b.required) return a.required ? -1 : 1;
    const la = label(a);
    const lb = label(b);
    return la < lb ? -1 : la > lb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
