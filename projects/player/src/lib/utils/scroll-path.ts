/**
 * Vertical scroll view (format 1.20): which panels the strip shows, in which
 * order (concept §7).
 *
 * The walker follows the graph the way *next* does in panel view, on a
 * SIMULATED variable store (concept T3): edge mutations go to the copy, and
 * conditions further down are evaluated on it. Each panel item keeps the
 * mutations of the edge that led to it (`effects`); the shell commits them to
 * the live store when the item first becomes current, so the strip and the
 * story never disagree.
 *
 * The walk stops where the strip cannot go on by itself: a decision (the
 * reader chooses), a locked panel, an age gate, the end of the work or of the
 * chapter scope, and the loop guard. Everything the walker needs from the
 * player (graph steps, locks, gates) comes in through {@link ScrollPathSource},
 * so it stays pure and testable on fixtures.
 */
import type { Chapter, Edge, Hotspot, Mutation, Panel } from '../types';
import { chapterEntry, isChapterEndPanel } from './reading-order';
import { resolvePanelVariant } from './variant-utils';
import { isChapterHeadingPanel } from './text-panel';

/** Kinds of strip items. */
export type ScrollItemKind = 'cover' | 'chapter' | 'panel' | 'decision' | 'lock' | 'gate' | 'end' | 'stop';

/** Items that end the strip: nothing is appended after them until the reader acts. */
export const SCROLL_TERMINAL_KINDS: ReadonlySet<ScrollItemKind> = new Set(['decision', 'lock', 'gate', 'end', 'stop']);

/** One panel at most this many times in a strip (the loop guard, §7.4). */
export const SCROLL_LOOP_LIMIT = 3;

/**
 * One option of a decision (concept §7.2): a labelled edge, or a `goTo`
 * hotspot of a hotspot choice. Labels are localized when the card is drawn.
 */
export interface ScrollChoiceOption {
  /** The panel the option leads to. */
  to: string;
  edge?: Edge;
  hotspot?: Hotspot;
}

/** One item of the strip. */
export interface ScrollPathItem {
  /** Stable identity: `panelId#occurrence` for panels (a revisited panel is a new item); prefixed for the others. */
  key: string;
  kind: ScrollItemKind;
  /** The chapter the item belongs to. */
  chapterId: string;
  /** Panel items: the panel. decision: the panel the reader decides at. lock / gate / stop: the panel that could not be shown. */
  panelId?: string;
  /** Panel items: how often the panel is in the strip up to here, from 1. */
  occurrence?: number;
  /** Panel items: the panel with its variant applied (resolved on the simulated store). */
  panel?: Panel;
  variantId?: string;
  /**
   * Panel items: the mutations of the edge that led here, to commit to the
   * live store when the item first becomes current. Absent for the first
   * item of a walk, for prefix items (already read in another view) and after
   * a choice (the shell commits a choice when it is made).
   */
  effects?: Mutation[];
  /** The chapter id the effects are scoped to (the edge's source chapter, as panel view applies them). */
  effectsChapterId?: string;
  /** decision: the panel the reader picked, once picked. */
  chosen?: string;
  /** decision: the options, evaluated on the simulated store where the reader decides. */
  options?: ScrollChoiceOption[];
}

/** The simulated variable store (a `VariableStoreService.clone()`), or the live one. */
export interface ScrollSimulation {
  createContext(chapterId?: string): Record<string, unknown>;
  applyMutations(mutations: readonly Mutation[], ids?: { chapterId?: string }): void;
}

/** What the walker asks the player. */
export interface ScrollPathSource {
  /** The work's chapters in reading order. */
  chapters: readonly Chapter[];
  /** False outside a chapter embed's scope: the strip ends there. */
  inScope(chapterId: string): boolean;
  /** The chapter that holds a panel (edges may cross chapters). */
  chapterOf(panelId: string): string | undefined;
  /** The page format whose pages order a chapter without edges (absent: every page). `next` uses the same one. */
  pageFormat?: string | null;
  /** The step *next* takes: `FlowEngineService.getNextInChapter`. */
  next(chapter: Chapter, panelId: string, context: Record<string, unknown>): { nextPanelId: string | null; action?: Mutation[] };
  /** The reader decides at this panel (labelled edges, hotspot choices). */
  isDecision(chapter: Chapter, panelId: string, context: Record<string, unknown>, panel: Panel): boolean;
  /** The options of a decision (the choice card's rows); absent: the card has none to offer. */
  choices?(chapter: Chapter, panelId: string, context: Record<string, unknown>, panel: Panel): ScrollChoiceOption[];
  /** The panel is locked (paywall rules, `x-locked` stubs). */
  isLocked(chapterId: string, panelId: string, panel: Panel): boolean;
  /** The panel needs the age question first. */
  needsAgeGate(chapterId: string, panelId: string, panel: Panel): boolean;
  /** The branch the reader already took at a decision, if known (walks over already-read parts). */
  chosen?(panelId: string): string | undefined;
}

/** A simulation that evaluates on a store but never changes it (walks over parts already read). */
function readOnly(sim: ScrollSimulation): ScrollSimulation {
  return { createContext: (chapterId) => sim.createContext(chapterId), applyMutations: () => undefined };
}

/** How a strip starts. */
export interface ScrollBeginOptions {
  /** Open with the cover item (the shell shows a cover: reading from the start). */
  cover?: boolean;
  /** Open with the chapter divider of the start chapter (never with a cover). */
  divider?: boolean;
  /**
   * Plan from the chapter's entry up to the start panel (concept §7.5), so
   * the reader can scroll up to the chapter's start. The prefix was read
   * already: its mutations are not simulated again.
   */
  fromEntry?: boolean;
  /** Safety bound of the prefix walk. */
  maxPrefixSteps?: number;
}

/**
 * Walks the reader's path through the graph and keeps the strip's items.
 * Not injectable: the shell (Block F) creates one per strip.
 */
export class ScrollPathWalker {
  /** The strip's items in order. */
  readonly items: ScrollPathItem[] = [];
  private readonly occurrences = new Map<string, number>();
  private dividers = 0;
  /** The panel the next step starts from. */
  private cursor: { chapterId: string; panelId: string } | null = null;

  constructor(
    private readonly src: ScrollPathSource,
    private readonly sim: ScrollSimulation
  ) {}

  /**
   * Continue a kept prefix of a strip (after a cut, a re-plan or *Change
   * choice*) with a fresh simulation: the live store at the prefix's last
   * panel. The prefix keeps its keys and occurrence counts.
   */
  static resume(src: ScrollPathSource, sim: ScrollSimulation, prefix: readonly ScrollPathItem[]): ScrollPathWalker {
    const walker = new ScrollPathWalker(src, sim);
    for (const item of prefix) {
      walker.items.push(item);
      walker.count(item);
    }
    walker.cursor = walker.lastPanelPosition();
    return walker;
  }

  /** The last item when it ends the strip, else null. */
  get terminal(): ScrollPathItem | null {
    const last = this.items[this.items.length - 1];
    return last && SCROLL_TERMINAL_KINDS.has(last.kind) ? last : null;
  }

  /** Nothing more can be appended without the reader. */
  get done(): boolean {
    return !this.cursor || this.terminal !== null;
  }

  /**
   * Start the strip at a panel. Returns `onPath: false` when `fromEntry` was
   * asked but the panel is not on the path from the chapter's entry (reached
   * through a choice in another view): the strip then starts at the panel,
   * and the view offers *Start of the chapter*.
   */
  begin(chapterId: string, panelId: string, options: ScrollBeginOptions = {}): { onPath: boolean } {
    this.items.length = 0;
    this.occurrences.clear();
    this.dividers = 0;
    this.cursor = null;
    if (options.cover) {
      this.items.push({ key: 'cover', kind: 'cover', chapterId });
    } else if (options.divider) {
      this.pushDivider(chapterId, options.fromEntry ? this.entryOf(this.chapterById(chapterId)) : panelId);
    }
    let onPath = true;
    if (options.fromEntry) {
      const prefix = this.prefixTo(chapterId, panelId, options.maxPrefixSteps ?? 2000);
      if (prefix) {
        for (const item of prefix) {
          this.items.push(item);
          this.count(item);
        }
      } else {
        onPath = false;
      }
    }
    this.pushPanel(chapterId, panelId, undefined, undefined);
    return { onPath };
  }

  /** Append one step: the next panel (after a chapter divider when the chapter changes) or the item that ends the strip. */
  step(): ScrollPathItem[] {
    if (this.done || !this.cursor) return [];
    const from = this.items.length;
    this.advance(this.sim);
    return this.items.slice(from);
  }

  /** Step until `enough()` says so or the strip is done; at most `maxSteps` steps. */
  extend(enough: () => boolean, maxSteps = 200): ScrollPathItem[] {
    const from = this.items.length;
    for (let i = 0; i < maxSteps && !this.done && !enough(); i++) {
      this.advance(this.sim);
    }
    return this.items.slice(from);
  }

  /**
   * The reader picked an option of the decision card: the branch continues
   * at `to`. The shell commits the choice (its `mutations`) to the live store
   * when it is made; the simulation gets them here, so the target item
   * carries no effects.
   */
  choose(to: string, mutations?: readonly Mutation[]): ScrollPathItem[] {
    const decision = this.terminal;
    if (!decision || decision.kind !== 'decision' || !this.cursor) return [];
    // A new object: views and re-plans compare items by identity.
    this.items[this.items.length - 1] = { ...decision, chosen: to };
    const from = this.items.length;
    const fromChapter = this.cursor.chapterId;
    if (mutations?.length) this.sim.applyMutations(mutations, { chapterId: fromChapter });
    this.goTo(fromChapter, to, undefined);
    return this.items.slice(from);
  }

  /**
   * A jump (a hotspot `goTo` off the path, concept §7.3): continue the strip
   * at `panelId` after its last panel, with a chapter divider when the
   * chapter changes. The shell has applied the jump's mutations to the live
   * store, which the simulation was cloned from. Nothing after a terminal item.
   */
  jumpTo(panelId: string): ScrollPathItem[] {
    if (this.terminal || !this.cursor) return [];
    const from = this.items.length;
    this.goTo(this.cursor.chapterId, panelId, undefined);
    return this.items.slice(from);
  }

  /**
   * The chapter before the strip's first chapter, walked from its entry over
   * the branches the reader took (`chosen`), for the *Previous chapter*
   * prepend (§7.5). Items are new keys of this walker; the caller inserts
   * them at the start. Null when there is no earlier chapter in scope. The
   * walk ends early at a decision whose branch is unknown.
   */
  previousChapter(maxSteps = 2000): ScrollPathItem[] | null {
    const first = this.items.find((item) => item.kind !== 'cover');
    if (!first) return null;
    const index = this.src.chapters.findIndex((chapter) => chapter.id === first.chapterId);
    const chapter = index > 0 ? this.src.chapters[index - 1] : undefined;
    const entry = this.entryOf(chapter);
    if (!chapter || !entry || !this.src.inScope(chapter.id)) return null;
    const sub = new ScrollPathWalker(this.src, readOnly(this.sim));
    sub.dividers = this.dividers;
    for (const [id, n] of this.occurrences) sub.occurrences.set(id, n);
    sub.pushDivider(chapter.id, entry);
    sub.pushPanel(chapter.id, entry, undefined, undefined);
    for (let i = 0; i < maxSteps && !sub.done; i++) {
      if (sub.cursor && sub.cursor.chapterId !== chapter.id) break;
      if (!sub.followChosen() && !sub.advanceWithinChapter(chapter)) break;
    }
    // Only this chapter, and nothing that ends a strip: the strip below goes on.
    const items = sub.items.filter((item) => item.chapterId === chapter.id && !SCROLL_TERMINAL_KINDS.has(item.kind));
    for (const item of items) {
      item.effects = undefined;
      this.count(item);
    }
    this.dividers = sub.dividers;
    return items;
  }

  // ---------------------------------------------------------------------------

  /** One step from the cursor on `sim`. */
  private advance(sim: ScrollSimulation): void {
    const cursor = this.cursor;
    if (!cursor) return;
    const chapter = this.chapterById(cursor.chapterId);
    const current = this.lastPanelItem();
    if (!chapter || !current?.panel) {
      this.pushEnd(cursor.chapterId);
      return;
    }
    const context = sim.createContext(cursor.chapterId);
    if (this.src.isDecision(chapter, cursor.panelId, context, current.panel)) {
      const options = this.src.choices?.(chapter, cursor.panelId, context, current.panel);
      this.items.push({
        key: `decision:${current.key}`,
        kind: 'decision',
        chapterId: cursor.chapterId,
        panelId: cursor.panelId,
        ...(options ? { options } : {}),
      });
      return;
    }
    const result = this.src.next(chapter, cursor.panelId, context);
    if (result.nextPanelId) {
      if (result.action?.length) sim.applyMutations(result.action, { chapterId: cursor.chapterId });
      this.goTo(cursor.chapterId, result.nextPanelId, result.action?.length ? result.action : undefined);
      return;
    }
    if (isChapterEndPanel(chapter, cursor.panelId, this.src.pageFormat ?? null)) {
      const index = this.src.chapters.findIndex((c) => c.id === chapter.id);
      const nextChapter = index >= 0 ? this.src.chapters[index + 1] : undefined;
      const entry = this.entryOf(nextChapter);
      if (nextChapter && entry && this.src.inScope(nextChapter.id)) {
        this.pushDivider(nextChapter.id, entry);
        this.pushPanel(nextChapter.id, entry, undefined, undefined);
        return;
      }
    }
    this.pushEnd(cursor.chapterId);
  }

  private entryOf(chapter: Chapter | undefined): string | undefined {
    return chapterEntry(chapter, this.src.pageFormat ?? null);
  }

  /** Move to a panel reached from `fromChapter` (an edge or a choice). */
  private goTo(fromChapter: string, panelId: string, effects: Mutation[] | undefined): void {
    const chapterId = this.src.chapterOf(panelId) ?? fromChapter;
    if (!this.src.inScope(chapterId)) {
      this.pushEnd(fromChapter);
      return;
    }
    if (chapterId !== fromChapter) this.pushDivider(chapterId, panelId);
    this.pushPanel(chapterId, panelId, effects, effects ? fromChapter : undefined);
  }

  /** Push a panel, or the item that stops the strip in front of it. */
  private pushPanel(chapterId: string, panelId: string, effects: Mutation[] | undefined, effectsChapterId: string | undefined): void {
    const base = this.chapterById(chapterId)?.panels?.[panelId];
    if (!base) {
      this.pushEnd(chapterId);
      return;
    }
    const seen = this.occurrences.get(panelId) ?? 0;
    if (seen >= SCROLL_LOOP_LIMIT) {
      this.items.push({ key: `stop:${panelId}`, kind: 'stop', chapterId, panelId });
      return;
    }
    if (this.src.isLocked(chapterId, panelId, base)) {
      this.items.push({ key: `lock:${panelId}#${seen + 1}`, kind: 'lock', chapterId, panelId });
      return;
    }
    if (this.src.needsAgeGate(chapterId, panelId, base)) {
      this.items.push({ key: `gate:${panelId}#${seen + 1}`, kind: 'gate', chapterId, panelId });
      return;
    }
    const resolved = resolvePanelVariant(base, this.sim.createContext(chapterId));
    const occurrence = seen + 1;
    this.occurrences.set(panelId, occurrence);
    this.items.push({
      key: `${panelId}#${occurrence}`,
      kind: 'panel',
      chapterId,
      panelId,
      occurrence,
      panel: resolved.panel,
      ...(resolved.variantId ? { variantId: resolved.variantId } : {}),
      ...(effects?.length ? { effects, effectsChapterId: effectsChapterId ?? chapterId } : {}),
    });
    this.cursor = { chapterId, panelId };
  }

  /**
   * The divider in front of a chapter, whose first panel on the path is
   * `firstPanelId`. A chapter heading (format 1.22: a text panel with purpose
   * `chapter`) shown there is the divider: none is drawn.
   */
  private pushDivider(chapterId: string, firstPanelId?: string): void {
    const first = firstPanelId ? this.chapterById(chapterId)?.panels?.[firstPanelId] : undefined;
    if (
      first && firstPanelId && isChapterHeadingPanel(first) &&
      !this.src.isLocked(chapterId, firstPanelId, first) && !this.src.needsAgeGate(chapterId, firstPanelId, first)
    ) {
      return;
    }
    this.dividers++;
    this.items.push({ key: `chapter:${chapterId}#${this.dividers}`, kind: 'chapter', chapterId });
  }

  private pushEnd(chapterId: string): void {
    this.items.push({ key: 'end', kind: 'end', chapterId });
  }

  /**
   * The items from the chapter's entry up to (not including) `panelId`,
   * walked without simulating mutations and over the branches the reader
   * took. Null when the panel is not reached.
   */
  private prefixTo(chapterId: string, panelId: string, maxSteps: number): ScrollPathItem[] | null {
    const chapter = this.chapterById(chapterId);
    const entry = this.entryOf(chapter);
    if (!chapter || !entry) return null;
    if (entry === panelId) return [];
    const sub = new ScrollPathWalker(this.src, readOnly(this.sim));
    sub.dividers = this.dividers;
    sub.pushPanel(chapterId, entry, undefined, undefined);
    for (let i = 0; i < maxSteps; i++) {
      const last = sub.items[sub.items.length - 1];
      if (last?.kind === 'panel' && last.panelId === panelId) {
        sub.items.pop();
        const items = sub.items.filter((item) => item.kind === 'panel' || item.kind === 'chapter');
        for (const item of items) item.effects = undefined;
        this.dividers = sub.dividers;
        return items;
      }
      if (sub.done) {
        // A decision: follow the branch the reader took, if known.
        if (!sub.followChosen()) return null;
        continue;
      }
      sub.advance(sub.sim);
    }
    return null;
  }

  /** At a decision with a known choice: drop the card and continue on that branch. */
  private followChosen(): boolean {
    const terminal = this.terminal;
    if (!terminal) return false;
    if (terminal.kind !== 'decision' || !terminal.panelId || !this.cursor) return false;
    const to = this.src.chosen?.(terminal.panelId);
    if (!to) return false;
    this.items.pop();
    this.goTo(this.cursor.chapterId, to, undefined);
    return true;
  }

  /** One read-only step inside `chapter`; false when the walk cannot go on. */
  private advanceWithinChapter(chapter: Chapter): boolean {
    if (this.done) return false;
    const before = this.items.length;
    this.advance(this.sim);
    const added = this.items.slice(before);
    return added.length > 0 && added.every((item) => item.chapterId === chapter.id);
  }

  private count(item: ScrollPathItem): void {
    if (item.kind === 'panel' && item.panelId) {
      this.occurrences.set(item.panelId, Math.max(this.occurrences.get(item.panelId) ?? 0, item.occurrence ?? 1));
    }
    if (item.kind === 'chapter') this.dividers++;
  }

  private lastPanelItem(): ScrollPathItem | undefined {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].kind === 'panel') return this.items[i];
    }
    return undefined;
  }

  private lastPanelPosition(): { chapterId: string; panelId: string } | null {
    const item = this.lastPanelItem();
    return item?.panelId ? { chapterId: item.chapterId, panelId: item.panelId } : null;
  }

  private chapterById(id: string): Chapter | undefined {
    return this.src.chapters.find((chapter) => chapter.id === id);
  }
}
