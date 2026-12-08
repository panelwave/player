/**
 * The stage preloader (concept §10.5): fetches a reading's range before
 * Start, in the order the reading needs it, and keeps the files as blobs
 * served through `HeldAssetsService` — so the start screen's promise
 * *"From here on the reading does not need the network"* holds, even when a
 * signed URL expires mid-show.
 *
 * - Four fetches at a time, in plan order.
 * - A budget of {@link STAGE_PRELOAD_BUDGET_BYTES}: beyond it the first files
 *   (in step order) are kept, and as the reading advances the ones left
 *   behind make room for those ahead (rolling window).
 * - A picture the browser may show but not fetch (no CORS on its host) is
 *   warmed in the HTTP cache instead (`Image`), not held. A file that fails
 *   both ways counts as failed; *Retry* tries the failed ones again.
 * - Fonts: the shell's faces are loaded (`FontFace.load`), they stay in the
 *   document's font set.
 *
 * Provided by `pw-stage`; everything held is let go on destroy.
 */
import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { HeldAssetsService } from './held-assets.service';
import type { StagePreloadItem, StagePreloadPlan } from '../utils/stage-preload';

/** Memory the preloader may hold (blobs). */
export const STAGE_PRELOAD_BUDGET_BYTES = 600 * 1024 * 1024;
/** Fetches at a time. */
export const STAGE_PRELOAD_CONCURRENCY = 4;
/** Steps behind the reading that stay held (the presenter steps back). */
export const STAGE_PRELOAD_KEEP_BEHIND = 2;

export interface StagePreloadCount {
  done: number;
  total: number;
}

/** What the start screen's ready bar shows. */
export interface StagePreloadProgress {
  /** idle: nothing asked; loading; ready: every file is there; failed: some could not be loaded. */
  state: 'idle' | 'loading' | 'ready' | 'failed';
  images: StagePreloadCount;
  sounds: StagePreloadCount;
  fonts: StagePreloadCount;
  /** Files that could not be loaded. */
  failed: number;
  /** Video panels in the range (they stream). */
  videos: number;
  /** Bytes held in memory. */
  bytes: number;
  /** The budget is reached: files further ahead come as the reading advances. */
  rolling: boolean;
}

/** Fonts to load: how many, and how (the shell's registered faces). */
export interface StagePreloadFonts {
  total: number;
  load(onSettled: (ok: boolean) => void): Promise<void>;
}

type ItemState = 'queued' | 'loading' | 'held' | 'cached' | 'failed' | 'evicted';

interface Entry {
  item: StagePreloadItem;
  state: ItemState;
  objectUrl?: string;
  bytes: number;
}

const IDLE: StagePreloadProgress = Object.freeze({
  state: 'idle',
  images: { done: 0, total: 0 },
  sounds: { done: 0, total: 0 },
  fonts: { done: 0, total: 0 },
  failed: 0,
  videos: 0,
  bytes: 0,
  rolling: false,
}) as StagePreloadProgress;

@Injectable()
export class StagePreloader implements OnDestroy {
  private readonly held = inject(HeldAssetsService);
  private readonly progressSubject = new BehaviorSubject<StagePreloadProgress>(IDLE);

  /** Progress on every change. */
  readonly progress$: Observable<StagePreloadProgress> = this.progressSubject.asObservable();

  /** Budget in bytes (tests lower it). */
  budgetBytes = STAGE_PRELOAD_BUDGET_BYTES;
  /** Fetch (tests replace it). */
  fetcher: (url: string) => Promise<Blob> = async (url) => {
    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
  };
  /** Warm a picture in the HTTP cache (tests replace it). */
  warmImage: (url: string) => Promise<void> = (url) =>
    new Promise<void>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('image failed'));
      image.src = url;
    });

  private entries: Entry[] = [];
  private videos = 0;
  private fonts: StagePreloadCount = { done: 0, total: 0 };
  private fontFailures = 0;
  private bytes = 0;
  /** Fetches running for the current plan (an earlier plan's never count). */
  private running = 0;
  private position = 0;
  private generation = 0;

  get progress(): StagePreloadProgress {
    return this.progressSubject.value;
  }

  /**
   * Load a plan. Files already held for an earlier plan (another range, a
   * changed format) are kept when the new plan still has them.
   */
  load(plan: StagePreloadPlan, fonts?: StagePreloadFonts): void {
    const generation = ++this.generation;
    const previous = new Map(this.entries.map((entry) => [entry.item.url, entry]));
    this.entries = plan.items.map((item) => {
      const known = previous.get(item.url);
      previous.delete(item.url);
      if (known && (known.state === 'held' || known.state === 'cached')) {
        known.item = item;
        if (known.objectUrl) for (const alias of item.aliases) this.held.hold(alias, known.objectUrl);
        return known;
      }
      return { item, state: 'queued' as ItemState, bytes: 0 };
    });
    for (const gone of previous.values()) this.drop(gone);
    this.videos = plan.videos;
    this.position = 0;
    this.running = 0;
    this.fontFailures = 0;
    if (fonts && fonts.total > 0) {
      this.fonts = { done: 0, total: fonts.total };
      void fonts.load((ok) => {
        if (generation !== this.generation) return;
        if (ok) this.fonts = { ...this.fonts, done: this.fonts.done + 1 };
        else this.fontFailures++;
        this.report();
      });
    } else {
      this.fonts = { done: 0, total: 0 };
    }
    this.report();
    this.pump();
  }

  /** The reading is at `step` (index in the range's panels): make room behind, fetch ahead. */
  advance(step: number): void {
    if (!Number.isFinite(step) || step < 0) return;
    this.position = step;
    if (this.bytes >= this.budgetBytes || this.entries.some((entry) => entry.state === 'evicted')) {
      for (const entry of this.entries) {
        if (entry.state === 'held' && entry.item.step < step - STAGE_PRELOAD_KEEP_BEHIND) {
          this.drop(entry);
          entry.state = 'evicted';
        }
      }
      for (const entry of this.entries) {
        if (entry.state === 'evicted' && entry.item.step >= step - STAGE_PRELOAD_KEEP_BEHIND) entry.state = 'queued';
      }
    }
    this.report();
    this.pump();
  }

  /** Try the failed files again. */
  retry(): void {
    for (const entry of this.entries) if (entry.state === 'failed') entry.state = 'queued';
    this.report();
    this.pump();
  }

  /** Let go of everything held (the reading is over). */
  clear(): void {
    this.generation++;
    for (const entry of this.entries) this.drop(entry);
    this.entries = [];
    this.videos = 0;
    this.fonts = { done: 0, total: 0 };
    this.fontFailures = 0;
    this.bytes = 0;
    this.running = 0;
    this.progressSubject.next(IDLE);
  }

  ngOnDestroy(): void {
    this.clear();
  }

  private pump(): void {
    while (this.running < STAGE_PRELOAD_CONCURRENCY) {
      const entry = this.entries.find((candidate) => candidate.state === 'queued' && candidate.item.step >= this.position - STAGE_PRELOAD_KEEP_BEHIND);
      if (!entry || !this.roomLeft()) break;
      entry.state = 'loading';
      this.running++;
      void this.fetchEntry(entry, this.generation);
    }
    this.report();
  }

  private async fetchEntry(entry: Entry, generation: number): Promise<void> {
    const url = entry.item.url;
    try {
      const blob = await this.fetcher(url);
      if (generation !== this.generation || entry.state !== 'loading') return;
      entry.bytes = blob.size;
      entry.objectUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(blob) : undefined;
      if (entry.objectUrl) {
        this.held.hold(url, entry.objectUrl);
        for (const alias of entry.item.aliases) this.held.hold(alias, entry.objectUrl);
        entry.state = 'held';
        this.bytes += entry.bytes;
      } else {
        entry.state = 'cached';
      }
    } catch {
      if (generation !== this.generation || entry.state !== 'loading') return;
      // A picture whose host sends no CORS headers can still be shown: warm the cache.
      if (entry.item.kind === 'image') {
        try {
          await this.warmImage(url);
          if (generation === this.generation && entry.state === 'loading') entry.state = 'cached';
        } catch {
          if (generation === this.generation && entry.state === 'loading') entry.state = 'failed';
        }
      } else {
        entry.state = 'failed';
      }
    } finally {
      if (generation === this.generation) {
        this.running = Math.max(0, this.running - 1);
        this.pump();
      }
    }
  }

  /**
   * Room in the budget for one more fetch: the files in flight count at the
   * average size of those held (their sizes are known only once they arrive).
   */
  private roomLeft(): boolean {
    const held = this.entries.filter((entry) => entry.state === 'held').length;
    const inFlight = held > 0 ? this.running * (this.bytes / held) : 0;
    return this.bytes + inFlight < this.budgetBytes;
  }

  private drop(entry: Entry): void {
    if (entry.objectUrl) {
      this.held.release(entry.item.url);
      for (const alias of entry.item.aliases) {
        if (this.held.resolve(alias) === entry.objectUrl) this.held.release(alias);
      }
      if (typeof URL !== 'undefined' && URL.revokeObjectURL) URL.revokeObjectURL(entry.objectUrl);
      this.bytes = Math.max(0, this.bytes - entry.bytes);
    }
    entry.objectUrl = undefined;
    entry.bytes = 0;
  }

  private report(): void {
    const count = (kind: StagePreloadItem['kind']): StagePreloadCount => {
      const of = this.entries.filter((entry) => entry.item.kind === kind);
      return { done: of.filter((entry) => entry.state === 'held' || entry.state === 'cached').length, total: of.length };
    };
    const images = count('image');
    const sounds = count('audio');
    const failed = this.entries.filter((entry) => entry.state === 'failed').length + this.fontFailures;
    const pending = this.entries.some((entry) => entry.state === 'queued' || entry.state === 'loading');
    const rolling = this.entries.some((entry) => entry.state === 'evicted') || (pending && this.bytes >= this.budgetBytes);
    const fontsPending = this.fonts.done + this.fontFailures < this.fonts.total;
    const total = images.total + sounds.total + this.fonts.total;
    const state: StagePreloadProgress['state'] =
      total === 0 ? 'ready' : (pending && !rolling) || fontsPending ? 'loading' : failed > 0 ? 'failed' : 'ready';
    this.progressSubject.next({
      state,
      images,
      sounds,
      fonts: { ...this.fonts },
      failed,
      videos: this.videos,
      bytes: this.bytes,
      rolling,
    });
  }
}
