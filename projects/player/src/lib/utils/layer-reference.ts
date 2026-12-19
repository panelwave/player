/**
 * Layer reference space — the coordinate system layer `x`/`y`/`width`/`height`
 * are authored in (CMS editor, `CoordinateTransformer`): 1024 px tall and
 * `1024 × aspect` wide, where `aspect` is the panel's artwork aspect. The
 * background layer (first image at z 0) is pinned to the whole panel; every
 * other layer sits at its rect in this space, so the player places it in
 * percent of the panel box — independent of the size the box is shown at.
 *
 * A text panel (format 1.22: no artwork, a text block without a box) has no
 * artwork aspect: its reference takes the aspect of the box the view gives
 * the panel (`boxAspect`), so its other layers keep their place and are not
 * stretched.
 */
import type { Layer } from '../types';
import { textPanelLayerOf } from './text-panel';

export const LAYER_REFERENCE_HEIGHT = 1024;

export interface LayerReference {
  width: number;
  height: number;
  /** The panel's background layer (pinned full-panel), if any. */
  background: Layer | null;
}

type AssetDimensions = { variants?: { w?: number; h?: number }[]; width?: number; height?: number } | null | undefined;

/** The background layer: first image layer at z 0 (missing z = 0). */
export function backgroundLayerOf(layers: readonly Layer[]): Layer | null {
  return layers.find((l) => l.kind === 'image' && (l.z ?? 0) === 0) ?? null;
}

/**
 * Aspect ratio (w / h) of a panel's artwork: its background image's largest
 * variant, else the first image or video asset with known dimensions, else
 * 16:9 — the same reference the CMS editor sizes its panel-view content
 * rect from. A text panel takes `boxAspect`, the aspect of the box the view
 * gives it, when there is one.
 */
export function panelArtworkAspect(
  layers: readonly Layer[],
  getAsset: (assetId: string) => unknown,
  boxAspect?: number | null,
): number {
  if (typeof boxAspect === 'number' && boxAspect > 0 && Number.isFinite(boxAspect) && textPanelLayerOf(layers)) return boxAspect;
  return knownArtworkAspect(layers, getAsset) ?? 16 / 9;
}

/**
 * The artwork aspect when the catalog knows it (see panelArtworkAspect), else
 * null — a panel the vertical scroll strip lays out at 16:9 and corrects once
 * its image has loaded.
 */
export function knownArtworkAspect(layers: readonly Layer[], getAsset: (assetId: string) => unknown): number | null {
  const candidates = [
    ...layers.filter((l) => (l.z ?? 0) === 0 && l.kind === 'image'),
    ...layers.filter((l) => l.kind === 'image' || l.kind === 'video'),
  ];
  for (const layer of candidates) {
    const assetId = (layer as { assetId?: string }).assetId;
    if (!assetId) continue;
    const asset = getAsset(assetId) as AssetDimensions;
    let w = 0;
    let h = 0;
    for (const v of asset?.variants ?? []) {
      if ((v.w ?? 0) > w && (v.h ?? 0) > 0) { w = v.w ?? 0; h = v.h ?? 0; }
    }
    if (!(w > 0 && h > 0) && (asset?.width ?? 0) > 0 && (asset?.height ?? 0) > 0) {
      w = asset!.width!;
      h = asset!.height!;
    }
    if (w > 0 && h > 0) return w / h;
  }
  return null;
}

/** Reference space of a panel's layers (`boxAspect`: the box of a text panel, see panelArtworkAspect). */
export function layerReferenceOf(
  layers: readonly Layer[],
  getAsset: (assetId: string) => unknown,
  boxAspect?: number | null,
): LayerReference {
  const aspect = panelArtworkAspect(layers, getAsset, boxAspect);
  return {
    width: LAYER_REFERENCE_HEIGHT * aspect,
    height: LAYER_REFERENCE_HEIGHT,
    background: backgroundLayerOf(layers),
  };
}

/**
 * Box of a layer in percent of the panel box: the background fills it;
 * other layers use their reference-space rect (a missing size is the full
 * reference extent, as the editor draws it).
 */
export function layerBoxPercent(
  layer: Layer,
  reference: LayerReference
): { left: number; top: number; width: number; height: number } {
  if (layer === reference.background) {
    return { left: 0, top: 0, width: 100, height: 100 };
  }
  const l = layer as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const x = num(l['x']) ?? 0;
  const y = num(l['y']) ?? 0;
  // `w`/`h`: the spelling this renderer used to read; kept as a fallback.
  const width = num(l['width']) ?? num(l['w']) ?? reference.width;
  const height = num(l['height']) ?? num(l['h']) ?? reference.height;
  return {
    left: (x / reference.width) * 100,
    top: (y / reference.height) * 100,
    width: (width / reference.width) * 100,
    height: (height / reference.height) * 100,
  };
}

/**
 * Box of a text block (format 1.22) with a box of its own, in percent of the
 * panel box, and the size in reference units its type is set for.
 *
 * A page frame need not have the shape of the artwork (`boxAspect`): the
 * artwork then stands in the middle of it, whole. The block keeps its place
 * and size on the artwork, as in the CMS editor. Without artwork the block
 * takes its share of the frame and its type is set for that box. Either way
 * the letters keep their proportions.
 */
export function textBlockBox(
  layer: Layer,
  reference: LayerReference,
  boxAspect?: number | null,
): { left: number; top: number; width: number; height: number; setWidth: number; setHeight: number } {
  const box = layerBoxPercent(layer, reference);
  let setWidth = (box.width / 100) * reference.width;
  const setHeight = (box.height / 100) * reference.height;
  const stretch = boxAspect && boxAspect > 0 ? (boxAspect * reference.height) / reference.width : 1;
  if (Math.abs(stretch - 1) > 0.005) {
    if (!reference.background) {
      setWidth *= stretch;
    } else if (stretch > 1) {
      box.left = 50 + (box.left - 50) / stretch;
      box.width /= stretch;
    } else {
      box.top = 50 + (box.top - 50) * stretch;
      box.height *= stretch;
    }
  }
  return { ...box, setWidth, setHeight };
}
