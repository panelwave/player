/**
 * Vertical scroll view (format 1.20): the strip's state, without the DOM.
 *
 * Holds the items (from {@link ScrollPathWalker}), their geometry and layout
 * for the strip width, and follows the reader: the current item (under the
 * reading line), panels seen (≥ 50 % for 700 ms), settling (concept §9), the
 * toolbar's hide/show signal, and the commit of edge effects when an item
 * first becomes current (T3). `pw-scroll-view` drives it from the scroll
 * position; the shell (Block F) creates it and listens to its events.
 *
 * Not injectable: one controller per strip.
 */
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import type { OutputPreset } from '../types';
import {
  ScrollLayout,
  scrollAnchorAt,
  scrollChapterHeight,
  scrollCropRect,
  scrollGapShare,
  scrollMountRange,
  scrollNeedsMore,
  scrollPanelGapShare,
  scrollPanelGeometry,
  scrollPreloadRange,
  scrollReadingLine,
  scrollStripWidth,
  scrollTopForAnchor,
  type ScrollAnchor,
  type ScrollLayoutSize,
  type ScrollPanelGeometry,
  type ScrollRange,
} from '../utils/scroll-layout';
import {
  ScrollPathWalker,
  type ScrollBeginOptions,
  type ScrollPathItem,
  type ScrollPathSource,
  type ScrollSimulation,
} from '../utils/scroll-path';
import { knownArtworkAspect } from '../utils/layer-reference';
import { isTextPanel, textPanelStripHeight } from '../utils/text-panel';
import type { Mutation } from '../types';

/** A panel counts as seen after this long on screen (concept §6.4). */
export const SCROLL_SEEN_MS = 700;
/** …with at least this share of it on screen (or this share of the viewport covered). */
export const SCROLL_SEEN_SHARE = 0.5;
/** Scrolling has settled after this long without movement… */
export const SCROLL_SETTLE_MS = 400;
/** …or while it moves slower than this (px per ms). */
export const SCROLL_SETTLE_SPEED = 0.3;
/** The toolbar hides / returns after this much scrolling in one direction. */
export const SCROLL_CHROME_DISTANCE = 24;

/** Cards are laid out at these shares of the strip width (at least the px minimum) until measured. */
const CARD_ESTIMATES: Readonly<Record<string, [number, number]>> = {
  decision: [0.6, 220],
  lock: [0.8, 280],
  gate: [0.6, 240],
  end: [0.6, 240],
  stop: [0.5, 200],
};

/** What the strip lays out with: the home format, its preset, and the catalog. */
export interface ScrollStripContext {
  /** `mobile-portrait` or `tablet-portrait` (scroll-device.ts). */
  homeFormat: string;
  /** The home format's output preset (gap). */
  preset: OutputPreset | null;
  /** Catalog lookup with the reader's locale applied (artwork aspect). */
  getAsset(assetId: string): unknown;
  /** Width / height of the cover, when the strip can open with it. */
  coverAspect?: number;
}

/** One item's place in the strip. */
export interface ScrollItemGeometry {
  height: number;
  gapBefore: number;
  /** Panels: the crop geometry (box, window). */
  panel: ScrollPanelGeometry | null;
  /** The height is an estimate: a card not measured yet, a panel without dimensions. */
  estimated: boolean;
}

/** An item and where it is drawn (what `pw-scroll-view` mounts). */
export interface ScrollMountedItem {
  index: number;
  item: ScrollPathItem;
  top: number;
  geometry: ScrollItemGeometry;
}

export class ScrollViewController {
  /** The strip's items in order. */
  readonly items = signal<readonly ScrollPathItem[]>([]);
  /** Bumped whenever item tops or heights change. */
  readonly version = signal(0);
  /** Bumped by {@link start}: the view scrolls to {@link startIndex}. */
  readonly generation = signal(0);
  /** Index of the current item (always a panel item when there is one); -1 before the first. */
  readonly current = signal(-1);
  /** Scrolling has settled (sound, P12). */
  readonly settled = signal(true);
  /**
   * Index of the item that plays (§9.2, §9.3): the current item once
   * scrolling has settled — its panel clock runs, its sound, voices,
   * description and `on-view` videos play. -1 while a fling passes panels;
   * a faster stretch inside the same panel keeps it.
   */
  readonly active = signal(-1);
  /** The toolbar is hidden (the reader scrolls down). */
  readonly chromeHidden = signal(false);
  /** The strip starts where the reader asked, on the path from the chapter's entry (§7.5). */
  readonly onPath = signal(true);

  /** Edge effects to commit to the live store, in reading order (T3). */
  readonly commits$ = new Subject<ScrollPathItem[]>();
  /** The current item changed. */
  readonly currentChange$ = new Subject<ScrollPathItem>();
  /** A panel was seen (analytics `panel_view`, §9.1). */
  readonly seen$ = new Subject<ScrollPathItem>();
  /** The playing item changed ({@link active}; null: none while a fling passes). */
  readonly activeChange$ = new Subject<ScrollPathItem | null>();

  readonly layout = new ScrollLayout();

  private geometry: ScrollItemGeometry[] = [];
  private keyList: string[] = [];
  private stripWidth = 0;
  private walker: ScrollPathWalker | null = null;
  /** Index of the last item whose effects are committed. */
  private committed = -1;
  private readonly seenKeys = new Set<string>();
  private readonly seenSince = new Map<string, number>();
  /** Card heights measured from the DOM, by key. */
  private readonly measured = new Map<string, number>();
  /** Artwork aspects learnt from loaded images (panels without dimensions), by panel id. */
  private readonly loadedAspect = new Map<string, number>();

  /** Where the viewport's top starts inside the start item (share of its height). */
  private startOffset = 0;
  /**
   * The target of the last jump (opening, a view switch, J/K, a link): it is
   * the current item while the strip rests where the jump put it, also when
   * it is shorter than the reading line's 40 % (the line would already be in
   * the next panel). Leaving that position hands back to the reading line.
   */
  private pinned: { key: string; index: number; offset: number; arrived: boolean } | null = null;
  private lastScrollTop: number | null = null;
  private lastScrollTs = 0;
  private chromeTravel = 0;

  constructor(
    private readonly source: ScrollPathSource,
    private readonly simulation: () => ScrollSimulation,
    private context: ScrollStripContext
  ) {}

  /** Item keys in order (layout and anchors). */
  get keys(): readonly string[] {
    return this.keyList;
  }

  get width(): number {
    return this.stripWidth;
  }

  get done(): boolean {
    return this.walker?.done ?? true;
  }

  geometryOf(index: number): ScrollItemGeometry | undefined {
    return this.geometry[index];
  }

  indexOfKey(key: string): number {
    return this.keyList.indexOf(key);
  }

  /** The current item, if any. */
  currentItem(): ScrollPathItem | undefined {
    return this.items()[this.current()];
  }

  // ---------------------------------------------------------------------------
  // Building the strip
  // ---------------------------------------------------------------------------

  /**
   * Start a new strip at a panel (see {@link ScrollPathWalker.begin}). The
   * start item is current and committed. `offset`: where the viewport's top
   * starts inside it, as a share of its height (a bookmark).
   */
  start(chapterId: string, panelId: string, options: ScrollBeginOptions & { offset?: number } = {}): void {
    this.startOffset = Math.min(1, Math.max(0, options.offset ?? 0));
    this.lastScrollTop = null;
    this.chromeTravel = 0;
    this.walker = new ScrollPathWalker(this.source, this.simulation());
    const { onPath } = this.walker.begin(chapterId, panelId, options);
    this.onPath.set(onPath);
    this.seenKeys.clear();
    this.seenSince.clear();
    this.measured.clear();
    const items = [...this.walker.items];
    this.committed = items.length - 1;
    this.setItems(items);
    this.relayout();
    const start = this.lastPanelIndex(items.length - 1);
    this.current.set(options.cover ? this.firstPanelIndex() : start);
    this.settled.set(true);
    this.active.set(this.current());
    this.pinned = null;
    if (!options.cover) this.pin(start, this.startOffset);
    this.generation.update((g) => g + 1);
  }

  /** A jump to `index` (its top at the viewport's top, plus `offset` of its height): see {@link pinned}. */
  pin(index: number, offset = 0): void {
    const item = this.items()[index];
    this.pinned = item?.kind === 'panel' ? { key: item.key, index, offset, arrived: false } : null;
  }

  /** The index the strip should open at: the start panel (or the cover). */
  startIndex(): number {
    const items = this.items();
    if (items[0]?.kind === 'cover') return 0;
    const index = this.current();
    return index >= 0 ? index : 0;
  }

  /** The scroll position the strip opens at: the start item's top (plus the start offset). */
  startTop(): number {
    const index = this.startIndex();
    if (index < 0 || index >= this.layout.length) return 0;
    return this.layout.topOf(index) + (this.items()[index]?.kind === 'panel' ? this.layout.heightOf(index) * this.startOffset : 0);
  }

  /** Where the viewport's top is inside the current panel, as a share of its height (bookmarks). */
  offsetAt(scrollTop: number): number {
    const index = this.current();
    const height = index >= 0 ? this.layout.heightOf(index) : 0;
    if (!(height > 0)) return 0;
    return Math.min(1, Math.max(0, (scrollTop - this.layout.topOf(index)) / height));
  }

  /** The panel item showing `panelId` nearest the current item (forward first); -1 when none. */
  indexOfPanel(panelId: string): number {
    const items = this.items();
    const from = Math.max(0, this.current());
    for (let i = from; i < items.length; i++) if (items[i].kind === 'panel' && items[i].panelId === panelId) return i;
    for (let i = from - 1; i >= 0; i--) if (items[i].kind === 'panel' && items[i].panelId === panelId) return i;
    return -1;
  }

  /** The panel item after (`1`) or before (`-1`) the current one; else the strip's last / first item; -1 when none. */
  adjacentIndex(direction: 1 | -1, from = this.current()): number {
    const items = this.items();
    for (let i = from + direction; i >= 0 && i < items.length; i += direction) if (items[i].kind === 'panel') return i;
    if (direction > 0 && items.length && from < items.length - 1) return items.length - 1;
    if (direction < 0 && from > 0) return 0;
    return -1;
  }

  /** New context (a language switch: localized images can change size). Call {@link relayout} after. */
  setContext(context: ScrollStripContext): void {
    this.context = context;
    // Card text (and with it the height) follows the locale: measure again.
    this.measured.clear();
  }

  /** The container's width changed; true when the strip width changed (relayout done). */
  setContainerWidth(containerWidth: number): boolean {
    const width = scrollStripWidth(containerWidth);
    if (width === this.stripWidth) return false;
    this.stripWidth = width;
    this.measured.clear();
    this.relayout();
    return true;
  }

  /** Recompute every item's geometry and the layout. */
  relayout(): void {
    this.geometry = this.items().map((item) => this.geometryFor(item));
    this.layout.replaceFrom(0, this.geometry);
    this.bump();
  }

  /**
   * Extend the path while less than 4 viewport heights lie below the
   * viewport, or fewer than `minPanelsAhead` panel items lie below the
   * current one. Returns the items appended.
   */
  fill(scrollTop: number, viewportHeight: number, minPanelsAhead = 0, maxSteps = 60): ScrollPathItem[] {
    const walker = this.walker;
    if (!walker || this.stripWidth <= 0) return [];
    const added: ScrollPathItem[] = [];
    for (let i = 0; i < maxSteps && !walker.done; i++) {
      const needsHeight = scrollNeedsMore(this.layout, scrollTop, viewportHeight);
      if (!needsHeight && this.panelsBelowCurrent() >= minPanelsAhead) break;
      const step = walker.step();
      if (!step.length) break;
      added.push(...step);
      this.appendItems(step);
    }
    return added;
  }

  /** The reader picked an option of the decision card; `mutations` go to the simulation (see {@link chooseOnLive}). */
  choose(to: string, mutations?: readonly Mutation[]): ScrollPathItem[] {
    if (!this.walker) return [];
    const added = this.walker.choose(to, mutations);
    // The walker replaced the decision item (chosen): take its items even when nothing was added.
    this.setItems([...this.walker.items]);
    this.appendItems(added, false);
    return added;
  }

  /** Index of the last item whose edge effects are in the live store. */
  get committedIndex(): number {
    return this.committed;
  }

  /**
   * Commit the edge effects of the items up to `index` now, in reading order
   * (a choice or a jump is made there, so the reader has read up to it).
   */
  commitThrough(index: number): void {
    const items = this.items();
    const to = Math.min(index, items.length - 1);
    if (to <= this.committed) return;
    const effects = items.slice(this.committed + 1, to + 1).filter((item) => item.effects?.length);
    this.committed = to;
    if (effects.length) this.commits$.next(effects);
  }

  /**
   * A choice on the open decision card (concept §7.2), made on the live
   * store: the shell has committed through the card ({@link commitThrough})
   * and applied the choice's own effects (edge mutations, the hotspot's
   * action). The branch is planned on a fresh simulation of that store.
   */
  chooseOnLive(to: string): ScrollPathItem[] {
    const items = this.items();
    if (items[items.length - 1]?.kind !== 'decision') return [];
    this.walker = ScrollPathWalker.resume(this.source, this.simulation(), items);
    this.committed = Math.max(this.committed, items.length - 1);
    return this.choose(to);
  }

  /**
   * A jump from item `index` (a hotspot `goTo` off the path, concept §7.3):
   * the items below it go, and the strip continues at `panelId` on a fresh
   * simulation of the live store (the shell has committed through `index`
   * and applied the jump's mutations). Returns the index to scroll to: the
   * target panel, else the item that stops the strip in front of it (a lock,
   * a gate, the end); -1 when nothing was added.
   */
  jumpAfter(index: number, panelId: string): number {
    if (!this.walker || index < 0 || index >= this.items().length) return -1;
    this.cutAfter(index);
    const added = this.walker.jumpTo(panelId);
    this.appendItems(added);
    const target = added.find((item) => item.kind === 'panel' && item.panelId === panelId) ?? added.find((item) => item.kind !== 'chapter');
    return target ? this.indexOfKey(target.key) : -1;
  }

  /**
   * Keep the items up to `index` and continue from there on a fresh
   * simulation of the live store (a re-plan after a store change, *Change
   * choice* after the shell restored the store). An open decision at
   * `index` loses its choice.
   */
  cutAfter(index: number): void {
    const items = this.items();
    if (index < 0 || index >= items.length) return;
    const kept = items.slice(0, index + 1).map((item, i) =>
      i === index && item.kind === 'decision' && item.chosen ? { ...item, chosen: undefined } : item
    );
    this.walker = ScrollPathWalker.resume(this.source, this.simulation(), kept);
    this.committed = Math.min(this.committed, index);
    for (const key of this.keyList.slice(index + 1)) {
      this.seenKeys.delete(key);
      this.seenSince.delete(key);
      this.measured.delete(key);
    }
    this.setItems(kept);
    this.geometry.length = kept.length;
    this.geometry[index] = this.geometryFor(kept[index]);
    this.layout.replaceFrom(index, [this.geometry[index]]);
    if (this.current() > index) this.current.set(this.lastPanelIndex(index));
    this.syncActive();
    this.bump();
  }

  /**
   * Plan again below the current item (a store change that is not a commit:
   * a hotspot mutation, an entitlement change). Items that come out the same
   * keep their identity, so the DOM does not change.
   */
  replanBelowCurrent(scrollTop: number, viewportHeight: number): void {
    // From the last committed item: the live store holds the effects up to
    // there (a choice commits through its card), so walking them again
    // would apply them twice.
    const at = Math.max(this.current(), this.committed);
    if (at < 0 || !this.walker) return;
    const items = this.items();
    const before = items.slice(at + 1);
    const chosen = items[at]?.kind === 'decision' ? items[at].chosen : undefined;
    this.cutAfter(at);
    if (chosen && this.walker) {
      // The choice made there stands (its effects are in the live store): its branch is planned again.
      this.choose(chosen);
      // The card came out the same: keep its identity (no DOM change).
      if (sameItem(this.walker.items[at], items[at])) {
        this.walker.items[at] = items[at];
        this.setItems([...this.walker.items]);
      }
    }
    this.fill(scrollTop, viewportHeight);
    const after = this.items();
    let same = 0;
    while (same < before.length && at + 1 + same < after.length && sameItem(before[same], after[at + 1 + same])) same++;
    if (same > 0) {
      const merged = [...after];
      for (let i = 0; i < same; i++) merged[at + 1 + i] = before[i];
      this.items.set(merged);
    }
  }

  /**
   * Prepend the chapter before the strip (the reader reached the top).
   * Returns how far the old content moved down (0 when nothing was added) —
   * the caller adds it to `scrollTop` in the same frame.
   */
  prependPrevious(): number {
    const walker = this.walker;
    if (!walker || this.items()[0]?.kind === 'cover') return 0;
    const before = walker.previousChapter();
    if (!before?.length) return 0;
    walker.items.unshift(...before);
    const geometry = before.map((item) => this.geometryFor(item));
    this.geometry.unshift(...geometry);
    const moved = this.layout.prepend(geometry);
    this.setItems([...walker.items]);
    this.committed += before.length;
    this.current.set(this.current() + before.length);
    // The same item plays on, further down.
    if (this.active() >= 0) this.active.set(this.active() + before.length);
    this.bump();
    return moved;
  }

  /** A card's measured height (cards only). Returns the height change in px. */
  measure(index: number, height: number): number {
    const item = this.items()[index];
    if (!item || item.kind === 'panel' || !(height > 0)) return 0;
    if (this.measured.get(item.key) === height) return 0;
    this.measured.set(item.key, height);
    this.geometry[index] = { ...this.geometry[index], height, estimated: false };
    const delta = this.layout.setHeight(index, height);
    if (delta) this.bump();
    return delta;
  }

  /** The height change {@link measure} would make (0 when it would make none). */
  measureDelta(index: number, height: number): number {
    const item = this.items()[index];
    if (!item || item.kind === 'panel' || !(height > 0) || this.measured.get(item.key) === height) return 0;
    return height - this.layout.heightOf(index);
  }

  /** The height change {@link correctAspect} would make. */
  aspectDelta(index: number, aspect: number): number {
    const item = this.items()[index];
    if (item?.kind !== 'panel' || !item.panel || !(aspect > 0) || !this.geometry[index]?.estimated) return 0;
    const geometry = scrollPanelGeometry(this.stripWidth, aspect, scrollCropRect(item.panel.formatViews, this.context.homeFormat));
    return geometry.boxHeight - this.layout.heightOf(index);
  }

  /** A panel without dimensions loaded its image: lay it out at the real aspect. Returns the height change. */
  correctAspect(index: number, aspect: number): number {
    const item = this.items()[index];
    if (item?.kind !== 'panel' || !item.panelId || !(aspect > 0) || !this.geometry[index]?.estimated) return 0;
    this.loadedAspect.set(item.panelId, aspect);
    this.geometry[index] = this.geometryFor(item);
    const delta = this.layout.setHeight(index, this.geometry[index].height);
    if (delta) this.bump();
    return delta;
  }

  // ---------------------------------------------------------------------------
  // Following the reader
  // ---------------------------------------------------------------------------

  /**
   * The scroll position changed: the current item (and the commit of
   * effects up to it), seen panels, settle and toolbar state. Returns the
   * time (ms from `now`) after which seen should be checked again, or null.
   */
  update(scrollTop: number, viewportHeight: number, now: number): number | null {
    this.trackMovement(scrollTop, viewportHeight, now);
    this.updateCurrent(scrollTop, viewportHeight);
    this.syncActive();
    return this.updateSeen(scrollTop, viewportHeight, now);
  }

  /** No scroll movement for {@link SCROLL_SETTLE_MS}: scrolling has settled. */
  markSettled(): void {
    if (this.settled()) return;
    this.settled.set(true);
    this.syncActive();
  }

  /** The item that plays, or null ({@link active}). */
  activeItem(): ScrollPathItem | null {
    const index = this.active();
    return index >= 0 ? (this.items()[index] ?? null) : null;
  }

  /** A tap on a panel: show or hide the toolbar. */
  toggleChrome(): void {
    this.chromeHidden.set(!this.chromeHidden());
    this.chromeTravel = 0;
  }

  /** Items to mount (see scrollMountRange); a focused item stays mounted. */
  mountRange(scrollTop: number, viewportHeight: number): ScrollRange {
    const items = this.items();
    return scrollMountRange(this.layout, scrollTop, viewportHeight, (i) => items[i]?.kind === 'panel', Math.max(0, this.current()));
  }

  /** Items whose images to preload, nearest first: the preload window, and at least `minPanels` panels below the current one. */
  preloadIndices(scrollTop: number, viewportHeight: number, minPanels = 0): number[] {
    const items = this.items();
    const { start, end } = scrollPreloadRange(this.layout, scrollTop, viewportHeight);
    const out: number[] = [];
    for (let i = start; i < end; i++) if (items[i]?.kind === 'panel') out.push(i);
    let count = 0;
    for (let i = Math.max(0, this.current()) + 1; i < items.length && count < minPanels; i++) {
      if (items[i].kind !== 'panel') continue;
      count++;
      if (!out.includes(i)) out.push(i);
    }
    return out.sort((a, b) => a - b);
  }

  mounted(range: ScrollRange, extra: readonly number[] = []): ScrollMountedItem[] {
    const items = this.items();
    const indices = new Set<number>();
    for (let i = range.start; i < range.end; i++) indices.add(i);
    for (const i of extra) if (i >= 0 && i < items.length) indices.add(i);
    return [...indices]
      .sort((a, b) => a - b)
      .map((index) => ({ index, item: items[index], top: this.layout.topOf(index), geometry: this.geometry[index] }));
  }

  anchor(scrollTop: number, viewportHeight: number): ScrollAnchor | null {
    return scrollAnchorAt(this.layout, this.keyList, scrollTop, viewportHeight);
  }

  scrollTopFor(anchor: ScrollAnchor, viewportHeight: number): number | null {
    return scrollTopForAnchor(this.layout, this.keyList, anchor, viewportHeight);
  }

  /** The anchor item's index at a scroll position (for height corrections above it). */
  anchorIndex(scrollTop: number, viewportHeight: number): number {
    return this.layout.itemAt(scrollReadingLine(scrollTop, viewportHeight));
  }

  // ---------------------------------------------------------------------------

  private geometryFor(item: ScrollPathItem): ScrollItemGeometry {
    const W = this.stripWidth;
    const workGap = scrollGapShare(this.context.preset);
    if (item.kind === 'panel' && item.panel) {
      const panel = item.panel;
      // A text panel (format 1.22) is the strip width × its stripHeight: known at once, never cropped.
      if (isTextPanel(panel)) {
        const geometry = scrollPanelGeometry(W, 1 / textPanelStripHeight(panel), null);
        return {
          height: geometry.boxHeight,
          gapBefore: scrollPanelGapShare(panel.formatViews, this.context.homeFormat, workGap) * W,
          panel: geometry,
          estimated: false,
        };
      }
      const known = knownArtworkAspect(panel.layers ?? [], (id) => this.context.getAsset(id));
      const loaded = item.panelId ? this.loadedAspect.get(item.panelId) : undefined;
      const aspect = known ?? loaded ?? 16 / 9;
      const geometry = scrollPanelGeometry(W, aspect, scrollCropRect(panel.formatViews, this.context.homeFormat));
      return {
        height: geometry.boxHeight,
        gapBefore: scrollPanelGapShare(panel.formatViews, this.context.homeFormat, workGap) * W,
        panel: geometry,
        estimated: known === null && loaded === undefined,
      };
    }
    const gapBefore = workGap * W;
    if (item.kind === 'chapter') {
      return { height: scrollChapterHeight(W), gapBefore, panel: null, estimated: false };
    }
    if (item.kind === 'cover') {
      const aspect = this.context.coverAspect && this.context.coverAspect > 0 ? this.context.coverAspect : 2 / 3;
      return { height: W / aspect, gapBefore: 0, panel: null, estimated: false };
    }
    const measured = this.measured.get(item.key);
    if (measured) return { height: measured, gapBefore, panel: null, estimated: false };
    const [share, min] = CARD_ESTIMATES[item.kind] ?? [0.5, 200];
    return { height: Math.max(min, share * W), gapBefore, panel: null, estimated: true };
  }

  private appendItems(added: readonly ScrollPathItem[], setItems = true): void {
    if (!added.length) return;
    if (setItems && this.walker) this.setItems([...this.walker.items]);
    else this.keyList = this.items().map((item) => item.key);
    const geometry = added.map((item) => this.geometryFor(item));
    this.geometry.push(...geometry);
    this.layout.append(geometry as ScrollLayoutSize[]);
    this.bump();
  }

  private setItems(items: readonly ScrollPathItem[]): void {
    this.items.set(items);
    this.keyList = items.map((item) => item.key);
  }

  private bump(): void {
    this.version.update((v) => v + 1);
  }

  private firstPanelIndex(): number {
    return this.items().findIndex((item) => item.kind === 'panel');
  }

  /** The panel item at or above `index`, else the first panel below, else -1. */
  private lastPanelIndex(index: number): number {
    const items = this.items();
    for (let i = Math.min(index, items.length - 1); i >= 0; i--) if (items[i].kind === 'panel') return i;
    return this.firstPanelIndex();
  }

  private panelsBelowCurrent(): number {
    const items = this.items();
    let n = 0;
    for (let i = Math.max(0, this.current()) + 1; i < items.length; i++) if (items[i].kind === 'panel') n++;
    return n;
  }

  private updateCurrent(scrollTop: number, viewportHeight: number): void {
    let index = this.pinnedIndex(scrollTop, viewportHeight);
    if (index === null) {
      const line = this.layout.itemAt(scrollReadingLine(scrollTop, viewportHeight));
      if (line < 0) return;
      index = this.lastPanelIndex(line);
    }
    if (index < 0 || index === this.current()) return;
    this.current.set(index);
    const items = this.items();
    if (index > this.committed) {
      const effects = items.slice(this.committed + 1, index + 1).filter((item) => item.effects?.length);
      this.committed = index;
      if (effects.length) this.commits$.next(effects);
    }
    this.currentChange$.next(items[index]);
  }

  /** Settled: the current item plays; moving fast: it keeps playing only while it is still current. */
  private syncActive(): void {
    const current = this.current();
    const index = this.settled() || this.active() === current ? current : -1;
    if (index === this.active()) return;
    this.active.set(index);
    this.activeChange$.next(this.activeItem());
  }

  /** The pinned jump target while the strip rests at its position, else null (and the pin ends once left). */
  private pinnedIndex(scrollTop: number, viewportHeight: number): number | null {
    const pin = this.pinned;
    if (!pin) return null;
    if (this.keyList[pin.index] !== pin.key) pin.index = this.indexOfKey(pin.key);
    if (pin.index < 0) {
      this.pinned = null;
      return null;
    }
    const wanted = this.layout.topOf(pin.index) + this.layout.heightOf(pin.index) * pin.offset;
    // Near the end the strip cannot scroll that far: its lowest position counts.
    const top = Math.min(wanted, Math.max(0, this.layout.totalHeight - viewportHeight));
    if (Math.abs(scrollTop - top) <= 2) {
      pin.arrived = true;
      return pin.index;
    }
    // On the way there (smooth scrolling) the reading line decides; once left, the pin ends.
    if (pin.arrived) this.pinned = null;
    return null;
  }

  private updateSeen(scrollTop: number, viewportHeight: number, now: number): number | null {
    const items = this.items();
    const bottom = scrollTop + viewportHeight;
    const { start, end } = this.layout.rangeFor(scrollTop, bottom);
    const onScreen = new Set<string>();
    let recheck: number | null = null;
    for (let i = start; i < end; i++) {
      const item = items[i];
      if (item?.kind !== 'panel' || this.seenKeys.has(item.key)) continue;
      const top = this.layout.topOf(i);
      const height = this.layout.heightOf(i);
      const overlap = Math.max(0, Math.min(bottom, top + height) - Math.max(scrollTop, top));
      const visible = height > 0 && (overlap / height >= SCROLL_SEEN_SHARE || overlap / viewportHeight >= SCROLL_SEEN_SHARE);
      if (!visible) continue;
      onScreen.add(item.key);
      const since = this.seenSince.get(item.key) ?? now;
      this.seenSince.set(item.key, since);
      if (now - since >= SCROLL_SEEN_MS) {
        this.seenKeys.add(item.key);
        this.seenSince.delete(item.key);
        this.seen$.next(item);
      } else {
        const wait = SCROLL_SEEN_MS - (now - since);
        recheck = recheck === null ? wait : Math.min(recheck, wait);
      }
    }
    for (const key of [...this.seenSince.keys()]) if (!onScreen.has(key)) this.seenSince.delete(key);
    return recheck;
  }

  private trackMovement(scrollTop: number, viewportHeight: number, now: number): void {
    const last = this.lastScrollTop;
    const dt = now - this.lastScrollTs;
    this.lastScrollTop = scrollTop;
    this.lastScrollTs = now;
    if (last === null) return;
    const delta = scrollTop - last;
    if (delta === 0) return;
    // Settle: slow movement counts as settled (reading while dragging slowly).
    const speed = dt > 0 ? Math.abs(delta) / dt : Infinity;
    const settled = speed < SCROLL_SETTLE_SPEED;
    if (settled !== this.settled()) this.settled.set(settled);
    // Toolbar: hide after scrolling down, show after scrolling up, at the top and at the end.
    const max = this.layout.totalHeight - viewportHeight;
    if (scrollTop <= 0 || scrollTop >= max - 1) {
      this.chromeHidden.set(false);
      this.chromeTravel = 0;
      return;
    }
    this.chromeTravel = Math.sign(delta) === Math.sign(this.chromeTravel) ? this.chromeTravel + delta : delta;
    if (this.chromeTravel >= SCROLL_CHROME_DISTANCE) this.chromeHidden.set(true);
    else if (this.chromeTravel <= -SCROLL_CHROME_DISTANCE) this.chromeHidden.set(false);
  }
}

function sameItem(a: ScrollPathItem, b: ScrollPathItem): boolean {
  return (
    a.key === b.key &&
    a.kind === b.kind &&
    a.variantId === b.variantId &&
    a.chosen === b.chosen &&
    optionTargets(a) === optionTargets(b) &&
    // The same panel over another edge carries other effects (they are committed from the item).
    a.effectsChapterId === b.effectsChapterId &&
    (a.effects === b.effects || JSON.stringify(a.effects ?? null) === JSON.stringify(b.effects ?? null))
  );
}

function optionTargets(item: ScrollPathItem): string {
  return (item.options ?? []).map((option) => option.to).join('|');
}
