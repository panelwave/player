/**
 * Panel descriptions (schema `Panel.accessibility`, spoken from 1.19.0).
 *
 * `alt` is the panel's accessible name: the `alt` of its main image (the
 * first image layer) and the label of its page-view tile, in the reader's
 * language, falling back to the image asset's own alt text.
 */
import type { Layer, LocalizedString, Panel } from '../types';
import { textPanelLayer } from './text-panel';

/** A panel as the description rules read it; `layers` tells a text panel. */
export type DescribablePanel = Pick<Panel, 'accessibility'> & Partial<Pick<Panel, 'layers'>>;

/** The catalog id of the panel's own spoken description ('' when it has none). */
export function ownDescriptionAssetId(panel: DescribablePanel | null | undefined): string {
  const id = panel?.accessibility?.audioAssetId;
  return typeof id === 'string' ? id.trim() : '';
}

/**
 * The catalog id of the panel's spoken description ('' when it has none). A
 * text panel without one (format 1.22) is described by its own words: the
 * take of its text block.
 */
export function panelDescriptionAssetId(panel: DescribablePanel | null | undefined): string {
  const own = ownDescriptionAssetId(panel);
  if (own || !panel?.layers) return own;
  const id = textPanelLayer({ layers: panel.layers })?.audioAssetId;
  return typeof id === 'string' ? id.trim() : '';
}

/**
 * Text of a LocalizedString in `locale`: exact, then the same base language,
 * then the first language that has one ('' when empty).
 */
export function localizedText(text: LocalizedString | null | undefined, locale: string | undefined): string {
  if (!text || typeof text !== 'object') return '';
  const pick = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
  if (locale && pick(text[locale])) return pick(text[locale]);
  const base = (locale ?? '').toLowerCase().split('-')[0];
  const same = base ? Object.keys(text).find((key) => key.toLowerCase().split('-')[0] === base && pick(text[key])) : undefined;
  if (same) return pick(text[same]);
  const first = Object.keys(text).find((key) => pick(text[key]));
  return first ? pick(text[first]) : '';
}

/** The panel's description in the reader's language ('' when it has none). */
export function panelDescriptionText(panel: Pick<Panel, 'accessibility'> | null | undefined, locale: string | undefined): string {
  return localizedText(panel?.accessibility?.alt, locale);
}

/** The id of the panel's main image: its first image layer. */
export function mainImageLayerId(panel: Pick<Panel, 'layers'> | null | undefined): string | undefined {
  return (panel?.layers ?? []).find((layer: Layer) => layer.kind === 'image')?.id;
}

/**
 * The `alt` of one of the panel's layers: the panel's description for its
 * main image, else (and for every other layer) the asset's own alt text.
 */
export function layerAltText(
  panel: Pick<Panel, 'layers' | 'accessibility'> | null | undefined,
  layer: Pick<Layer, 'id'>,
  locale: string | undefined,
  assetAlt: string
): string {
  if (layer.id === mainImageLayerId(panel)) {
    const description = panelDescriptionText(panel, locale);
    if (description) return description;
  }
  return assetAlt;
}
