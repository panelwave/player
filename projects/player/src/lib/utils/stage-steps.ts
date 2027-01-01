/**
 * Stage mode steps (live readings): what one click shows, as pure data.
 *
 * Live stepping asks the flow engine (so branching works without a special
 * case); this module describes positions, lists the steps of a work for the
 * counter, `Home` / `End`, jumps and the presenter window, and decides where
 * a reading's range ends. With sound effects on cue, a panel's sound
 * effects are steps of their own inside the panel (`stageSfxCues`).
 */
import type { Chapter, Page, Panel, PanelWaveManifest, SfxLayer } from '../types';
import type { StageRef, StageStepMode } from '../types/stage.types';
import { chapterReadingOrder } from './reading-order';
import { pagesForFormat } from './page-format-utils';
import { sfxLayersOf, sfxShowAtMs } from './sfx-utils';

/** One step of a reading: a panel full screen, or a whole page. */
export interface StageStep {
  kind: 'panel' | 'page';
  chapterId: string;
  /** The panel shown; on a page step the page's first panel in reading order. */
  panelId: string;
  /** The page (of the active format) that holds the panel, if the work has pages. */
  pageId?: string;
}

/** A stage reference resolved against the manifest. */
export interface ResolvedStageRef {
  chapterId: string;
  pageId?: string;
  panelId?: string;
}

/** Panels of a page in reading order (`readingOrder`, else placement order). */
export function pageReadingOrder(page: Page): string[] {
  if (page.readingOrder?.length) return [...page.readingOrder];
  return (page.layout?.placements ?? []).map((p) => p.panelId);
}

/** The first page of a sequence that places a panel. */
function pageHolding(pages: readonly Page[], panelId: string): Page | undefined {
  return pages.find((page) => page.layout?.placements?.some((p) => p.panelId === panelId));
}

/**
 * Every step of the work (or of the listed chapters) in reading order, for a
 * step mode and a page format. Branches are listed in the reading order the
 * player uses elsewhere (graph breadth-first from the entry); chapters
 * without pages of the format fall back to panel steps.
 */
export function buildStageSteps(
  manifest: Pick<PanelWaveManifest, 'chapters'> | null | undefined,
  options: { mode: StageStepMode; pageFormat: string | null; chapterIds?: readonly string[] }
): StageStep[] {
  const steps: StageStep[] = [];
  const chapters = (manifest?.chapters ?? []).filter(
    (chapter) => !options.chapterIds || options.chapterIds.includes(chapter.id)
  );
  for (const chapter of chapters) {
    const pages = pagesForFormat(chapter.pages, options.pageFormat);
    const panelSteps = (): void => {
      for (const panelId of chapterReadingOrder(chapter, options.pageFormat)) {
        const pageId = pageHolding(pages, panelId)?.id;
        steps.push({ kind: 'panel', chapterId: chapter.id, panelId, ...(pageId ? { pageId } : {}) });
      }
    };
    if (options.mode === 'panels' || pages.length === 0) {
      panelSteps();
      continue;
    }
    for (const page of pages) {
      const order = pageReadingOrder(page).filter((id) => !!chapter.panels?.[id]);
      if (order.length === 0) continue;
      steps.push({ kind: 'page', chapterId: chapter.id, panelId: order[0], pageId: page.id });
      if (options.mode === 'page-then-panels') {
        for (const panelId of order) steps.push({ kind: 'panel', chapterId: chapter.id, panelId, pageId: page.id });
      }
    }
  }
  return steps;
}

/**
 * Resolve a stage reference: a chapter, a page or a panel by id. `{ id }`
 * (the URL's `to=`) is tried as a page id first, then as a panel id. Page
 * ids are looked up in every format; a panel's page is the one of
 * `pageFormat`. Null when nothing matches.
 */
export function resolveStageRef(
  manifest: Pick<PanelWaveManifest, 'chapters'> | null | undefined,
  ref: StageRef | null | undefined,
  pageFormat: string | null = null
): ResolvedStageRef | null {
  if (!ref) return null;
  const chapters: Chapter[] = manifest?.chapters ?? [];
  const byPage = (pageId: string): ResolvedStageRef | null => {
    for (const chapter of chapters) {
      if (chapter.pages?.some((page) => page.id === pageId)) return { chapterId: chapter.id, pageId };
    }
    return null;
  };
  const byPanel = (panelId: string): ResolvedStageRef | null => {
    for (const chapter of chapters) {
      if (chapter.panels?.[panelId]) {
        const pageId = pageHolding(pagesForFormat(chapter.pages, pageFormat), panelId)?.id;
        return { chapterId: chapter.id, panelId, ...(pageId ? { pageId } : {}) };
      }
    }
    return null;
  };
  if ('chapterId' in ref) return chapters.some((c) => c.id === ref.chapterId) ? { chapterId: ref.chapterId } : null;
  if ('pageId' in ref) return byPage(ref.pageId);
  if ('panelId' in ref) return byPanel(ref.panelId);
  return byPage(ref.id) ?? byPanel(ref.id);
}

/**
 * The reading's last step has been reached: *next* shows the end card.
 * `next` is where the next step would go (null: the work, or the chapter
 * scope, ends here). The range ends at `to` — on its panel; on its page
 * (page steps: the page itself; panel steps: the page's last panel); or
 * when the next step leaves its chapter. In `page-then-panels` a page step
 * is never the last one: its panels follow.
 */
export function reachedRangeEnd(
  mode: StageStepMode,
  current: StageStep,
  next: Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'> | null,
  to: ResolvedStageRef | null | undefined
): boolean {
  if (!next) return true;
  if (!to) return false;
  const pageStepEnds = current.kind === 'page' && mode === 'pages';
  if (to.panelId) {
    if (current.kind === 'panel') return current.panelId === to.panelId;
    // A page step shows the whole page: the range ends on the page that holds the panel.
    return pageStepEnds && !!to.pageId && current.pageId === to.pageId;
  }
  if (to.pageId) {
    if (current.pageId !== to.pageId) return false;
    return current.kind === 'page' ? pageStepEnds : next.pageId !== to.pageId;
  }
  if (current.kind === 'page' && mode === 'page-then-panels') return false;
  return current.chapterId === to.chapterId && next.chapterId !== to.chapterId;
}

/**
 * Sound effects on cue (concept §8.3): the sound effects of a panel that are
 * steps of their own — those with a sound, in `showAtMs` order (ties: layer
 * order) — as layer ids. Lettering without a sound keeps its panel time.
 * `visible` leaves out what `visibleIf` hides.
 */
export function stageSfxCues(
  panel: Pick<Panel, 'layers'> | null | undefined,
  visible: (layer: SfxLayer) => boolean = () => true
): string[] {
  return sfxLayersOf(panel)
    .map((layer, order) => ({ layer, order }))
    .filter(({ layer }) => typeof layer.assetId === 'string' && !!layer.assetId && typeof layer.id === 'string' && !!layer.id && visible(layer))
    .sort((a, b) => sfxShowAtMs(a.layer) - sfxShowAtMs(b.layer) || a.order - b.order)
    .map(({ layer }) => layer.id as string);
}

/**
 * The steps of a reading's range: from the first step at `from` (else the
 * first step) to the last step at `to` (else the last). A reference matches a
 * step by panel, by page, or by chapter — the most precise it names. Empty
 * when `to` lies before `from`.
 */
export function stageRangeSteps(
  steps: readonly StageStep[],
  from: ResolvedStageRef | null | undefined,
  to: ResolvedStageRef | null | undefined
): StageStep[] {
  const matches = (ref: ResolvedStageRef) => (step: StageStep): boolean =>
    ref.panelId ? step.panelId === ref.panelId : ref.pageId ? step.pageId === ref.pageId : step.chapterId === ref.chapterId;
  const start = from ? steps.findIndex(matches(from)) : 0;
  if (start < 0) return [];
  let end = steps.length - 1;
  if (to) {
    const match = matches(to);
    end = -1;
    for (let i = steps.length - 1; i >= 0; i--) {
      if (match(steps[i])) {
        end = i;
        break;
      }
    }
  }
  return end < start ? [] : steps.slice(start, end + 1);
}

/**
 * Index of a position in a step list (for the counter and the presenter):
 * the step of that kind on that page (page steps) or of that panel. -1 when
 * the position is not listed.
 */
export function stageStepIndex(steps: readonly StageStep[], position: StageStep): number {
  return steps.findIndex((step) =>
    step.kind === position.kind &&
    step.chapterId === position.chapterId &&
    (position.kind === 'page' ? step.pageId === position.pageId : step.panelId === position.panelId)
  );
}
