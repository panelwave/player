import type { Chapter, Page } from '../types';
import { pagesForFormat } from './page-format-utils';

/** True when the chapter's graph declares no edges at all. */
export function isEdgelessChapter(chapter: Chapter): boolean {
  return !chapter.graph?.edges?.length;
}

/**
 * Deterministic reading order of a chapter, for the page format shown
 * (null: every page).
 *
 * - With edges: breadth-first over the graph from the entry panel(s), then
 *   any unreachable panels in declaration order. Branching narratives have no
 *   single true order — BFS approximates "distance from start".
 * - Without edges, with pages: the pages decide. Page by page, each in its
 *   own reading order; a panel that is on no page is not part of it.
 * - Without edges and pages (and on a canvas): entry first, then the
 *   remaining panels in `chapter.panels` key order.
 */
export function chapterReadingOrder(chapter: Chapter, pageFormat: string | null): string[] {
  return pagedOrder(chapter, pageFormat) ?? graphOrder(chapter);
}

/** The panel a chapter starts with: the first one on its pages where these decide the order, else the graph's entry. */
export function chapterEntry(chapter: Chapter | null | undefined, pageFormat: string | null): string | undefined {
  if (!chapter) return undefined;
  const entry = chapter.graph?.entry as string | string[] | undefined;
  return pagedOrder(chapter, pageFormat)?.[0] ?? (typeof entry === 'string' ? entry : entry?.[0]);
}

/** The panel after `panelId` in a chapter without edges; null after the last one. */
export function nextInReadingOrder(chapter: Chapter, panelId: string, pageFormat: string | null): string | null {
  return neighbour(chapter, panelId, pageFormat, 1);
}

/** The panel before `panelId` in a chapter without edges; null before the first one. */
export function previousInReadingOrder(chapter: Chapter, panelId: string, pageFormat: string | null): string | null {
  return neighbour(chapter, panelId, pageFormat, -1);
}

/**
 * Is this the chapter's last panel? With edges: a panel without outgoing
 * edges. Without edges: the panel nothing follows in the reading order.
 */
export function isChapterEndPanel(chapter: Chapter, panelId: string, pageFormat: string | null): boolean {
  if (isEdgelessChapter(chapter)) {
    return !!chapter.panels?.[panelId] && nextInReadingOrder(chapter, panelId, pageFormat) === null;
  }
  return !chapter.graph.edges.some((edge) => edge.from === panelId);
}

/** The panels a page shows, in its reading order; listed but unplaced panels are left out, placed but unlisted ones come last. */
function panelsOnPage(page: Page): string[] {
  const listed = page.readingOrder ?? [];
  const placements = page.layout?.placements;
  if (!placements) return listed;
  const placed = placements.map((placement) => placement.panelId);
  return [...listed.filter((id) => placed.includes(id)), ...placed];
}

/** The order the chapter's pages give it; null where the pages do not decide (edges, a canvas, no panel on a page). */
function pagedOrder(chapter: Chapter, pageFormat: string | null): string[] | null {
  if (!isEdgelessChapter(chapter) || Object.keys(chapter.canvas?.placements ?? {}).length > 0) return null;
  const order = new Set(pagesForFormat(chapter.pages, pageFormat).flatMap(panelsOnPage).filter((id) => !!chapter.panels?.[id]));
  return order.size > 0 ? [...order] : null;
}

function graphOrder(chapter: Chapter): string[] {
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const graph = chapter.graph;

  const entry = graph?.entry;
  const queue: string[] = entry === undefined ? [] : typeof entry === 'string' ? [entry] : [...entry];

  while (queue.length > 0) {
    const panelId = queue.shift()!;
    if (seen.has(panelId)) {
      continue;
    }
    seen.add(panelId);
    orderedIds.push(panelId);
    for (const edge of graph?.edges ?? []) {
      if (edge.from === panelId && !seen.has(edge.to)) {
        queue.push(edge.to);
      }
    }
  }

  for (const panelId of Object.keys(chapter.panels ?? {})) {
    if (!seen.has(panelId)) {
      orderedIds.push(panelId);
    }
  }
  return orderedIds;
}

/**
 * One step along the reading order. A panel that is on no page (a link or a
 * hotspot opened it) goes on with the closest panel of the chapter that is.
 */
function neighbour(chapter: Chapter, panelId: string, pageFormat: string | null, step: 1 | -1): string | null {
  const order = chapterReadingOrder(chapter, pageFormat);
  const index = order.indexOf(panelId);
  if (index >= 0) return order[index + step] ?? null;
  const all = graphOrder(chapter);
  const from = all.indexOf(panelId);
  if (from < 0) return null;
  const rest = step > 0 ? all.slice(from + 1) : all.slice(0, from).reverse();
  return rest.find((id) => order.includes(id)) ?? null;
}
