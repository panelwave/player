/**
 * Stage mode and hotspots (live readings): hotspots are not shown on stage.
 * A hotspot *choice* still works — its options appear in the stage chooser,
 * like a graph decision; every other hotspot action does not run, and the
 * start screen names works that have such interactions.
 */
import type { Hotspot, PanelWaveManifest } from '../types';

/**
 * The choice a panel's hotspots offer on stage: its `goTo` hotspots when they
 * lead to two or more panels (the rule the hotspot overlay uses for choice
 * buttons), one per target in authored order. Empty when there is no choice.
 * `visible` filters by `visibleIf` (default: every hotspot counts).
 */
export function stageHotspotChoices(
  hotspots: readonly Hotspot[] | null | undefined,
  visible: (hotspot: Hotspot) => boolean = () => true
): Hotspot[] {
  const seen = new Set<string>();
  const choices: Hotspot[] = [];
  for (const hotspot of hotspots ?? []) {
    const action = hotspot.action;
    if (action?.type !== 'goTo' || !action.to || seen.has(action.to) || !visible(hotspot)) continue;
    seen.add(action.to);
    choices.push(hotspot);
  }
  return choices.length > 1 ? choices : [];
}

/**
 * How many hotspots of the work do not run in a live reading: every hotspot
 * that is not part of a choice (a single jump, variables, a modal, extras,
 * a plugin event). Panel variants count too. 0: the reading loses nothing.
 */
export function stageSkippedInteractions(manifest: Pick<PanelWaveManifest, 'chapters'> | null | undefined): number {
  let skipped = 0;
  for (const chapter of manifest?.chapters ?? []) {
    for (const panel of Object.values(chapter.panels ?? {})) {
      const lists = [panel.hotspots, ...(panel.variants ?? []).map((variant) => variant.overrides?.hotspots)];
      for (const list of lists) {
        if (!list?.length) continue;
        const targets = new Set(stageHotspotChoices(list).map((hotspot) => goToTarget(hotspot)));
        skipped += list.filter((hotspot) => !targets.has(goToTarget(hotspot))).length;
      }
    }
  }
  return skipped;
}

function goToTarget(hotspot: Hotspot): string | undefined {
  return hotspot.action?.type === 'goTo' ? hotspot.action.to : undefined;
}
