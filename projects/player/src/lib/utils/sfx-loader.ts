/**
 * Sound effects load on demand.
 *
 * The lettering engine (`utils/comic-sfx.ts`) and what draws it
 * (`components/layers/sfx-layer/sfx-lettering.ts`) are a chunk of their own:
 * a work without sound effects never downloads it. The chunk is asked for
 *
 * - as soon as a manifest with a sound effect is loaded (`ManifestService`),
 *   so it is there before the first one is shown;
 * - by the first `pw-sfx-layer` that is rendered, for hosts that render
 *   layers without loading a manifest through the service.
 *
 * Print renders wait for it (`sfxRuntimeSettled`) before they report ready.
 *
 * The chunk may import from the rest of the library only what the public API
 * exports — anything else makes the bundler move the whole library into a
 * shared chunk behind a re-exporting entry file (the size check fails then).
 */
import type { LocaleCode, Panel, PanelWaveManifest } from '../types';
import type {
  DEFAULT_SFX_STYLE, SFX_ENTERS, SFX_NOMINAL_SIZE, SFX_STYLE_NAMES, SFX_STYLE_RANGES, canvasSfxMeasure,
  clearSfxMeasureCache, diffSfxStyle, layoutSfx, resolveSfxStyle, sanitizeSfxStyle, sfxNaturalSize, sfxPaintToSvg,
  sfxPaintToSvgElement,
} from './comic-sfx';
import { isSfxLayer } from './sfx-utils';

/** The sound-effect chunk. */
export type SfxRuntime = typeof import('../components/layers/sfx-layer/sfx-lettering');

/**
 * The lettering engine of sound effects, for hosts that draw them on their
 * own: style cascade, layout fitted to a box, SVG. Get it with
 * `loadSfxEngine()`.
 */
export interface SfxEngine {
  readonly DEFAULT_SFX_STYLE: typeof DEFAULT_SFX_STYLE;
  readonly SFX_STYLE_NAMES: typeof SFX_STYLE_NAMES;
  readonly SFX_STYLE_RANGES: typeof SFX_STYLE_RANGES;
  readonly SFX_ENTERS: typeof SFX_ENTERS;
  readonly SFX_NOMINAL_SIZE: typeof SFX_NOMINAL_SIZE;
  readonly resolveSfxStyle: typeof resolveSfxStyle;
  readonly sanitizeSfxStyle: typeof sanitizeSfxStyle;
  readonly diffSfxStyle: typeof diffSfxStyle;
  readonly layoutSfx: typeof layoutSfx;
  readonly sfxNaturalSize: typeof sfxNaturalSize;
  readonly sfxPaintToSvg: typeof sfxPaintToSvg;
  readonly sfxPaintToSvgElement: typeof sfxPaintToSvgElement;
  readonly canvasSfxMeasure: typeof canvasSfxMeasure;
  readonly clearSfxMeasureCache: typeof clearSfxMeasureCache;
}

let pending: Promise<SfxRuntime> | null = null;
let runtime: SfxRuntime | null = null;

const ignore = (): void => undefined;

/**
 * Fetch the sound-effect chunk. One request, shared by every caller; a
 * failed one is tried again by the next call.
 */
export function loadSfxRuntime(): Promise<SfxRuntime> {
  return (pending ??= import('../components/layers/sfx-layer/sfx-lettering').then(
    (loaded) => (runtime = loaded),
    (error: unknown) => {
      pending = null;
      console.warn('[PanelWave] The sound-effect lettering could not be loaded; sound effects are not drawn.', error);
      throw error;
    },
  ));
}

/** The chunk when it is there already — a sound effect is then drawn at once — else null. */
export function sfxRuntime(): SfxRuntime | null {
  return runtime;
}

/** Ask for the chunk without waiting for it. */
export function preloadSfxRuntime(): void {
  loadSfxRuntime().catch(ignore);
}

/** Resolves once a request for the chunk that has been made is over; at once when none was made. */
export function sfxRuntimeSettled(): Promise<void> {
  return pending ? pending.then(ignore, ignore) : Promise.resolve();
}

/** The lettering engine of sound effects (see `SfxEngine`); loads its chunk on first use. */
export function loadSfxEngine(): Promise<SfxEngine> {
  return loadSfxRuntime();
}

/**
 * Ask the browser for the faces the sound effects of `panels` are lettered
 * in — the panels the reader sees next — so their entrance does not wait for
 * a font. Does nothing, and loads nothing, when none of them has a sound effect.
 */
export function warmSfxFonts(
  panels: readonly (Pick<Panel, 'layers'> | null | undefined)[],
  manifest: PanelWaveManifest | null | undefined,
  locale: LocaleCode,
): void {
  if (!panels.some((panel) => panel?.layers?.some(isSfxLayer))) return;
  loadSfxRuntime().then((loaded) => loaded.requestSfxFonts(panels, manifest, locale), ignore);
}
