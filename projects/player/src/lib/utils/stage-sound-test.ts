/**
 * The start screen's sound test (concept §8.4), as pure data: what to play
 * so the artist can set the room volume before the audience hears the first
 * panel — the first music (else ambience) the reading's range would sound,
 * from where it would sound it, or a short tone when the range has none.
 */
import type { PanelWaveManifest } from '../types';
import { DEFAULT_PANEL_MS, buildWorkTimeline, resolveTrackRanges } from './sequence-audio-timeline';

/** What the sound test plays. */
export type StageSoundTestSource =
  | {
      kind: 'track';
      assetId: string;
      /** Where in the file the reading would hear it (ms on the timeline). */
      offsetMs: number;
      /** The track's own gain, 0–2. */
      volume: number;
    }
  | { kind: 'tone' };

export interface StageSoundTestOptions {
  /** The page format the reading uses (null = every page). */
  format: string | null;
  /** First and last panel of the range (default: the whole work). */
  fromPanelId?: string;
  toPanelId?: string;
  /** Seconds per panel of the work, as ms (the timeline's default panel length). */
  defaultPanelMs?: number;
  /** The role of a panel track's asset, when the track has none of its own. */
  assetRole?: (assetId: string) => string | undefined;
}

const MUSIC_ROLES = ['music', 'ambient'] as const;

function gain(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 1;
}

/**
 * The first music track of the range (timeline tracks first, then panel
 * tracks in reading order), else its first ambience, else the tone.
 */
export function stageSoundTestSource(
  manifest: PanelWaveManifest | null | undefined,
  options: StageSoundTestOptions
): StageSoundTestSource {
  const timeline = buildWorkTimeline(manifest, options.format, options.defaultPanelMs ?? DEFAULT_PANEL_MS);
  const from = (options.fromPanelId && timeline.byPanel.get(options.fromPanelId)) || timeline.entries[0];
  if (!from) return { kind: 'tone' };
  const to = options.toPanelId ? timeline.byPanel.get(options.toPanelId) : undefined;
  const endMs = to && to.endMs > from.startMs ? to.endMs : timeline.endMs;
  const ranges = resolveTrackRanges(manifest, timeline, options.format).filter(
    (range) => range.endMs > from.startMs && range.startMs < endMs
  );
  const entries = timeline.entries.filter((entry) => entry.startMs >= from.startMs && entry.startMs < endMs);
  const panelOf = (panelId: string) => {
    for (const chapter of manifest?.chapters ?? []) {
      const panel = chapter.panels?.[panelId];
      if (panel) return panel;
    }
    return undefined;
  };

  for (const role of MUSIC_ROLES) {
    const range = ranges
      .filter((candidate) => candidate.track.role === role)
      .sort((a, b) => a.startMs - b.startMs)[0];
    if (range) {
      return {
        kind: 'track',
        assetId: range.track.assetId,
        offsetMs: Math.max(0, from.startMs - range.startMs),
        volume: gain(range.track.volume),
      };
    }
    for (const entry of entries) {
      const track = (panelOf(entry.panelId)?.audio ?? []).find(
        (candidate) => !!candidate?.assetId && (candidate.role ?? options.assetRole?.(candidate.assetId)) === role
      );
      if (track) return { kind: 'track', assetId: track.assetId, offsetMs: 0, volume: gain(track.gain) };
    }
  }
  return { kind: 'tone' };
}
