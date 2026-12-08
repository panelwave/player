import { Injectable, OnDestroy, signal } from '@angular/core';
import type { AssetCatalogItem, AssetCatalogItemFont, PanelWaveManifest } from '../types';
import { resolveManifestAssetUrl } from '../utils/asset-utils';

/** How long a print render waits for the declared fonts (ms). */
export const PRINT_FONT_WAIT_MS = 8000;

/**
 * Registers the web fonts a manifest declares (format 1.17 `font` catalog
 * items) so balloons, text layers and themed widgets can use them.
 *
 * - Runs when the manifest is set, before anything renders: each item becomes
 *   a `FontFace` (normal weight, upright, `display: swap`) added to
 *   `document.fonts` WITHOUT `load()` — the browser downloads a face the
 *   first time text asks for its family, so an unused font costs nothing.
 * - A family the host page already declares wins (host override): the item
 *   is skipped.
 * - `src` resolves like other asset URLs (`assets.base.fontsBase`, then
 *   `mediaBase`, then the manifest URL); only http(s) and blob: URLs (and
 *   relative ones, resolved against the page) are used.
 * - Faces are removed again on the next manifest and on destroy.
 * - Print renders (`<html class="pw-print">`) load every declared face up
 *   front and wait for them, at most PRINT_FONT_WAIT_MS.
 *
 * Provided per player shell: several players on one page keep their own
 * faces. Family names are global to a document, so two players declaring
 * the same family with different files share whichever came first.
 */
@Injectable()
export class FontLoaderService implements OnDestroy {
  private faces: FontFace[] = [];

  /** Bumped whenever faces are registered or removed (overlays reset their font caches on it). */
  readonly generation = signal(0);

  /**
   * Register the manifest's fonts (replacing those of an earlier manifest).
   * @returns the families registered by this call
   */
  register(manifest: PanelWaveManifest | null | undefined, manifestUrl?: string | null): string[] {
    this.clear();
    const fontSet = documentFonts();
    if (!fontSet || typeof FontFace === 'undefined' || !manifest) return [];

    const registered: string[] = [];
    const seen = new Set<string>();
    for (const item of fontItems(manifest.assets?.catalog)) {
      const family = item.family.trim();
      const key = family.toLowerCase();
      if (!family || seen.has(key)) continue;
      seen.add(key);
      if (hostDeclares(fontSet, key)) continue;
      const source = fontSource(item, manifest, manifestUrl);
      if (!source) continue;
      try {
        const face = new FontFace(family, source, { weight: 'normal', style: 'normal', display: 'swap' });
        fontSet.add(face);
        this.faces.push(face);
        registered.push(family);
      } catch {
        // An unusable descriptor: the family falls back to the next one of the CSS list.
      }
    }
    if (registered.length) this.generation.update((n) => n + 1);
    return registered;
  }

  /** How many faces this service registered for the loaded manifest. */
  get faceCount(): number {
    return this.faces.length;
  }

  /**
   * Download every registered face now (a live reading, before Start);
   * `onSettled` hears of each one, loaded or not.
   */
  async loadEach(onSettled: (ok: boolean) => void): Promise<void> {
    await Promise.all(
      this.faces.map((face) =>
        face.load().then(
          () => onSettled(true),
          () => onSettled(false)
        )
      )
    );
  }

  /**
   * Download every registered face and wait for them (print renders), at
   * most `timeoutMs`. Failed downloads are ignored — the text falls back.
   */
  async loadAll(timeoutMs = PRINT_FONT_WAIT_MS): Promise<void> {
    if (!this.faces.length) return;
    const all = Promise.allSettled(this.faces.map((face) => face.load()));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([all.then(() => undefined), timeout]);
    if (timer) clearTimeout(timer);
  }

  /** Families currently registered by this loader. */
  families(): string[] {
    return this.faces.map((face) => unquote(face.family));
  }

  /** Remove this loader's faces from the document. */
  clear(): void {
    if (!this.faces.length) return;
    const fontSet = documentFonts();
    for (const face of this.faces) {
      try {
        fontSet?.delete(face);
      } catch {
        // already gone
      }
    }
    this.faces = [];
    this.generation.update((n) => n + 1);
  }

  ngOnDestroy(): void {
    this.clear();
  }
}

function documentFonts(): FontFaceSet | null {
  return typeof document !== 'undefined' && document.fonts ? document.fonts : null;
}

/** The manifest's `font` catalog items with a family and at least one variant. */
export function fontItems(catalog: AssetCatalogItem[] | undefined): AssetCatalogItemFont[] {
  return (catalog ?? []).filter(
    (item): item is AssetCatalogItemFont =>
      item?.category === 'font' &&
      typeof (item as AssetCatalogItemFont).family === 'string' &&
      Array.isArray((item as AssetCatalogItemFont).variants) &&
      (item as AssetCatalogItemFont).variants.length > 0
  );
}

/** Does the document already hold a face of this family (lower case)? */
function hostDeclares(fontSet: FontFaceSet, familyKey: string): boolean {
  let found = false;
  fontSet.forEach((face) => {
    if (!found && unquote(face.family).toLowerCase() === familyKey) found = true;
  });
  return found;
}

function unquote(family: string): string {
  return family.trim().replace(/^["']|["']$/g, '');
}

/**
 * The `src` descriptor for a font item: one `url("…") format("…")` per usable
 * variant, or '' when none is usable.
 */
export function fontSource(item: AssetCatalogItemFont, manifest: PanelWaveManifest, manifestUrl?: string | null): string {
  const parts: string[] = [];
  for (const variant of item.variants) {
    if (!variant || typeof variant.src !== 'string' || !variant.src.trim()) continue;
    const url = safeFontUrl(resolveManifestAssetUrl(variant.src.trim(), manifest.assets?.base, 'font', manifestUrl));
    if (!url) continue;
    const format = variant.format === 'woff' ? 'woff' : 'woff2';
    parts.push(`url("${cssEscape(url)}") format("${format}")`);
  }
  return parts.join(', ');
}

/** An absolute http(s) or blob: URL (relative ones resolve against the page), else ''. */
export function safeFontUrl(url: string): string {
  if (!url) return '';
  let parsed: URL;
  try {
    const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
    parsed = new URL(url, base);
  } catch {
    return '';
  }
  if (!['http:', 'https:', 'blob:'].includes(parsed.protocol)) return '';
  return parsed.protocol === 'blob:' ? url : parsed.toString();
}

/** Escape a value for a double-quoted CSS string. */
function cssEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r\f]/g, ' ');
}
