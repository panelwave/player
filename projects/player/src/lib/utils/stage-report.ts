/**
 * What the start screen says about a reading's range before Start (concept
 * §9.1): how many panels it shows, which of them this link cannot show
 * (locked — Start is refused, an age check can still be answered), how many
 * have a recorded description (inclusive reading), which stream a video, the
 * content warnings, the sound effects that can wait for a cue. Pure: the
 * paywall's verdict comes in through `locked`.
 */
import type { Panel, PanelWaveManifest } from '../types';
import { panelDescriptionAssetId } from './panel-description-utils';
import { isLockedPanel } from './panel-lock';
import { stageSfxCues } from './stage-steps';

/** Why a panel cannot be shown in this link: its reader's age is not confirmed yet, or anything else. */
export type StageLockReason = 'age' | 'locked';

export interface StageRangeReport {
  /** Panels the range shows. */
  panels: number;
  /** Panels this link cannot show (paywall, a locked stub, an unanswered age check). */
  locked: number;
  /** Of those, the panels that wait only for the age check (answering it unlocks them). */
  ageLocked: string[];
  /** Panels with a recorded description (spoken with *Inclusive reading*). */
  described: number;
  /** Panels with a video layer: their clips stream during the reading. */
  videos: number;
  /** The range's content warnings, each once, in reading order. */
  contentWarnings: string[];
  /** Sound effects with a sound: with *on my cue* each is a click of its own. */
  sfxCues: number;
}

/** The report for the panels of a range (in reading order). */
export function stageRangeReport(
  manifest: Pick<PanelWaveManifest, 'chapters'> | null | undefined,
  panelIds: readonly string[],
  locked: (panelId: string, panel: Panel) => StageLockReason | null
): StageRangeReport {
  const byId = new Map<string, Panel>();
  for (const chapter of manifest?.chapters ?? []) {
    for (const [id, panel] of Object.entries(chapter.panels ?? {})) byId.set(id, panel as Panel);
  }
  const report: StageRangeReport = { panels: 0, locked: 0, ageLocked: [], described: 0, videos: 0, contentWarnings: [], sfxCues: 0 };
  const seen = new Set<string>();
  const warnings = new Set<string>();
  for (const id of panelIds) {
    const panel = byId.get(id);
    if (!panel || seen.has(id)) continue;
    seen.add(id);
    report.panels++;
    const reason = isLockedPanel(panel) ? 'locked' : locked(id, panel);
    if (reason) {
      report.locked++;
      if (reason === 'age') report.ageLocked.push(id);
    }
    if (panelDescriptionAssetId(panel)) report.described++;
    if (panel.layers?.some((layer) => layer.kind === 'video')) report.videos++;
    for (const warning of panel.contentWarnings ?? []) {
      const text = typeof warning === 'string' ? warning.trim() : '';
      if (text && !warnings.has(text)) {
        warnings.add(text);
        report.contentWarnings.push(text);
      }
    }
    report.sfxCues += stageSfxCues(panel).length;
  }
  return report;
}
