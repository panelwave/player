/**
 * Spoken lines of a panel: of its speech balloons (`SpeechBubble.audioAssetId`,
 * format 1.12 convention) and of its text blocks (`DisplayTextLayer.audioAssetId`,
 * format 1.22) — which have a voice and in which order they are spoken.
 *
 * A balloon's line is spoken when the balloon appears — at `showAtMs` on the
 * panel's clock — and lines queue in array order, one after another, so two
 * balloons shown together never talk over each other. A text block is there
 * from the start: its line comes first, before the balloons'.
 */
import type { Panel, SpeechBubble } from '../types';
import { bubbleShowAtMs } from './bubble-timing-utils';
import { displayTextLayersOf } from './text-panel';

/** A panel as the voice rules read it. */
export type VoicedPanel = Pick<Panel, 'speechBubbles'> & Partial<Pick<Panel, 'layers'>>;

/** One spoken line, in speaking order. */
export interface VoiceCue {
  /** The balloon's id; `layer:{layerId}` for a text block. */
  bubbleId: string;
  /** Catalog id of the audio asset (its variants may carry a `locale` each). */
  assetId: string;
  /** When the balloon appears on the panel clock (0 = with the panel). */
  showAtMs: number;
  /** Position of the balloon in `speechBubbles` (ties on `showAtMs` keep array order); text blocks come before them (negative). */
  index: number;
}

/**
 * The catalog id of a balloon's spoken line: `audioAssetId` as a string or
 * as an asset reference (`{ assetId }`); '' when the balloon has none.
 */
export function bubbleAudioAssetId(bubble: Pick<SpeechBubble, 'audioAssetId'> | null | undefined): string {
  const ref = bubble?.audioAssetId as unknown;
  if (typeof ref === 'string') {
    return ref.trim();
  }
  if (ref && typeof ref === 'object' && typeof (ref as { assetId?: unknown }).assetId === 'string') {
    return ((ref as { assetId: string }).assetId).trim();
  }
  return '';
}

/**
 * The takes of a spoken line a reader in `locale` may hear: the exact
 * locale, else the same language (a de-AT reader hears de-DE), else a take
 * without a locale (language-free: a laugh, a scream). Unlike images
 * (`localizeVariants`) there is NO fallback to the work's default language:
 * a line not recorded in the reader's language stays silent instead of
 * speaking another one. A line whose takes carry no locale at all (format
 * 1.12 without localized takes) is spoken in every language.
 */
export function voiceVariantsFor<T extends { locale?: string }>(variants: T[] | undefined, locale: string | undefined): T[] {
  const all = variants ?? [];
  if (!all.some((variant) => variant.locale)) {
    return all;
  }
  const neutral = all.filter((variant) => !variant.locale);
  if (!locale) {
    return neutral;
  }
  const lower = locale.toLowerCase();
  const exact = all.filter((variant) => variant.locale?.toLowerCase() === lower);
  if (exact.length > 0) {
    return exact;
  }
  const language = lower.split('-')[0];
  const sameLanguage = all.find((variant) => variant.locale?.toLowerCase().split('-')[0] === language);
  if (sameLanguage?.locale) {
    const match = sameLanguage.locale.toLowerCase();
    return all.filter((variant) => variant.locale?.toLowerCase() === match);
  }
  return neutral;
}

/** The lines of the panel's text blocks, from the back to the front (`z`, then layer order): spoken at 0 ms, before the balloons'. */
function textBlockCues(panel: VoicedPanel | null | undefined): VoiceCue[] {
  if (!panel?.layers) return [];
  const voiced = displayTextLayersOf({ layers: panel.layers }).filter(
    (layer) => layer.id && typeof layer.audioAssetId === 'string' && layer.audioAssetId.trim() !== ''
  );
  return voiced
    .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
    .map((layer, i) => ({
      bubbleId: `layer:${layer.id}`,
      assetId: (layer.audioAssetId as string).trim(),
      showAtMs: 0,
      index: i - voiced.length,
    }));
}

/** Whether any balloon or text block of the panel has a spoken line. */
export function hasVoicedBubbles(panel: VoicedPanel | null | undefined): boolean {
  return (panel?.speechBubbles ?? []).some((bubble) => bubbleAudioAssetId(bubble) !== '') || textBlockCues(panel).length > 0;
}

/**
 * The panel's spoken lines in speaking order: its text blocks, then its
 * balloons by appear time and array order. Those without a line are left out.
 */
export function voiceCuesFor(panel: VoicedPanel | null | undefined): VoiceCue[] {
  const cues: VoiceCue[] = textBlockCues(panel);
  (panel?.speechBubbles ?? []).forEach((bubble, index) => {
    const assetId = bubbleAudioAssetId(bubble);
    if (!assetId || typeof bubble?.id !== 'string' || !bubble.id) {
      return;
    }
    cues.push({ bubbleId: bubble.id, assetId, showAtMs: bubbleShowAtMs(bubble), index });
  });
  return cues.sort((a, b) => a.showAtMs - b.showAtMs || a.index - b.index);
}
