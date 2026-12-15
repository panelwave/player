/**
 * Helpers a panel's body needs wherever it is drawn: the viewport (panel and
 * page view) and `pw-panel-body` (vertical scroll view). Moved out of the
 * viewport without behaviour change.
 */
import type { AssetCatalogItem, Layer, LocalizedString, Panel } from '../types';
import type { ResolvedPanelBorder } from './panel-border';
import { layerAltText } from './panel-description-utils';

/** A localized string for a locale: exact match, else the base language, else the first entry. */
export function pickLocalizedText(text: LocalizedString | null | undefined, locale: string): string {
  if (!text || typeof text !== 'object') return '';
  if (text[locale]) return text[locale];
  const base = locale.split('-')[0];
  const baseMatch = Object.keys(text).find((key) => key.startsWith(base));
  if (baseMatch && text[baseMatch]) return text[baseMatch];
  const first = Object.keys(text)[0];
  return first ? text[first] : '';
}

/**
 * Alt text of a layer: for the panel's main image its description
 * (`accessibility.alt`, format 1.19), else the asset's alt from the catalog.
 */
export function layerAltTextFor(
  catalog: readonly AssetCatalogItem[] | null | undefined,
  layer: Layer,
  panel: Pick<Panel, 'layers' | 'accessibility'> | null | undefined,
  locale: string
): string {
  const asset = layer.assetId ? catalog?.find((a) => a.id === layer.assetId) : undefined;
  const assetAlt = asset?.alt ? pickLocalizedText(asset.alt, locale) : '';
  return panel ? layerAltText(panel, layer, locale, assetAlt) : assetAlt;
}

/**
 * Corner footnote mark distance from the frame edge, CSS px: the panel's
 * border line (scaled from frame px to screen px) + 6 px.
 */
export function footnoteInsetPx(
  border: Pick<ResolvedPanelBorder, 'style' | 'thickness'> | null | undefined,
  frameWidthPx: number,
  framePx: number
): number {
  const line = !border || border.style === 'none' ? 0 : border.thickness;
  const scale = framePx > 0 && frameWidthPx > 0 ? frameWidthPx / framePx : 1;
  return 6 + line * scale;
}
