/**
 * What a live reading fetches before Start (concept §10.5), in the order the
 * reading needs it: per panel of the range its pictures (at the variant for
 * the stage's width; the smaller variants of the same picture are served by
 * that copy too), the posters of its videos, its sounds (panel audio, sound
 * effects, the recorded description), and the timeline music of the
 * chapters it touches. Videos themselves stream (too large to hold).
 *
 * Pure: the catalog lookup and the URL rules come in through
 * {@link StagePreloadSources}, so the keys are exactly the URLs the renderers
 * and the audio services ask for.
 */
import type { AssetCatalogItem, ImageVariant, Panel, PanelWaveManifest } from '../types';
import { selectImageVariantForWidth } from './image-variant-utils';
import { panelDescriptionAssetId } from './panel-description-utils';

/** One file to hold. */
export interface StagePreloadItem {
  /** The resolved network URL the player asks for. */
  url: string;
  kind: 'image' | 'audio';
  /** Other resolved URLs this copy serves (smaller variants of the same picture). */
  aliases: string[];
  /** Index (in the range's panels) of the first panel that needs it: the rolling window's order. */
  step: number;
}

export interface StagePreloadPlan {
  items: StagePreloadItem[];
  /** Panels with a video layer (their clips stream during the reading). */
  videos: number;
}

export interface StagePreloadSources {
  /** The (localized) catalog item of an asset id. */
  asset(assetId: string): AssetCatalogItem | null | undefined;
  /** An image (or poster) reference resolved as the renderers do, before any held copy. */
  imageUrl(src: string): string;
  /** An audio asset resolved as the audio services do; null without a usable file. */
  audioUrl(assetId: string): string | null;
}

/**
 * The plan for the panels of a range (ids in reading order). `widthPx`: the
 * stage's width in device pixels (device pixel ratio capped by the caller).
 */
export function stagePreloadPlan(
  manifest: Pick<PanelWaveManifest, 'chapters'> | null | undefined,
  panelIds: readonly string[],
  widthPx: number,
  sources: StagePreloadSources
): StagePreloadPlan {
  const byUrl = new Map<string, StagePreloadItem>();
  const add = (url: string | null | undefined, kind: StagePreloadItem['kind'], step: number, aliases: string[] = []): void => {
    if (!url) return;
    const known = byUrl.get(url);
    if (known) {
      known.step = Math.min(known.step, step);
      for (const alias of aliases) if (alias !== url && !known.aliases.includes(alias)) known.aliases.push(alias);
      return;
    }
    byUrl.set(url, { url, kind, step, aliases: aliases.filter((alias, i) => alias !== url && aliases.indexOf(alias) === i) });
  };
  const audio = (assetId: unknown, step: number): void => {
    if (typeof assetId === 'string' && assetId) add(sources.audioUrl(assetId), 'audio', step);
  };

  const chapterOf = new Map<string, { id: string; panel: Panel }>();
  for (const chapter of manifest?.chapters ?? []) {
    for (const [id, panel] of Object.entries(chapter.panels ?? {})) chapterOf.set(id, { id: chapter.id, panel: panel as Panel });
  }

  let videos = 0;
  const chapterStarts = new Map<string, number>();
  panelIds.forEach((panelId, step) => {
    const entry = chapterOf.get(panelId);
    if (!entry) return;
    if (!chapterStarts.has(entry.id)) chapterStarts.set(entry.id, step);
    const panel = entry.panel;
    let hasVideo = false;
    for (const layer of panel.layers ?? []) {
      const l = layer as unknown as Record<string, unknown>;
      if (layer.kind === 'image') {
        const assetId = l['assetId'];
        const asset = typeof assetId === 'string' ? sources.asset(assetId) : null;
        const variants = (asset?.variants ?? []) as ImageVariant[];
        if (variants.length) {
          const picked = selectImageVariantForWidth(variants, widthPx) ?? variants[0];
          // The renderers ask for the first variant before they measure, and
          // for smaller ones on smaller frames: the held copy answers for them.
          const smaller = variants.filter(
            (v) => v === variants[0] || (typeof v.w === 'number' && typeof picked.w === 'number' && v.w <= picked.w)
          );
          add(sources.imageUrl(picked.src), 'image', step, smaller.map((v) => sources.imageUrl(v.src)));
        } else if (typeof l['src'] === 'string') {
          add(sources.imageUrl(l['src']), 'image', step);
        }
      } else if (layer.kind === 'video') {
        hasVideo = true;
        if (typeof l['poster'] === 'string') add(sources.imageUrl(l['poster']), 'image', step);
      } else if (layer.kind === 'sfx' || layer.kind === 'audio') {
        audio(l['assetId'], step);
      }
    }
    if (hasVideo) videos++;
    for (const track of panel.audio ?? []) audio(track.assetId, step);
    audio(panelDescriptionAssetId(panel), step);
  });

  for (const chapter of manifest?.chapters ?? []) {
    const step = chapterStarts.get(chapter.id);
    if (step === undefined) continue;
    const tracks = (chapter as unknown as { sequenceAudioTracks?: { assetId?: unknown }[] }).sequenceAudioTracks ?? [];
    for (const track of tracks) audio(track.assetId, step);
  }

  const items = [...byUrl.values()].sort((a, b) => a.step - b.step);
  return { items, videos };
}
