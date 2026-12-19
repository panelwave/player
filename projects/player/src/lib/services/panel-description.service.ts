/**
 * Panel Description Service
 *
 * Speaks a panel's description (`Panel.accessibility.audioAssetId`, schema
 * 1.19; a text panel without one is described by its text block's take) when
 * the reader's Describe-panels toggle is on: entering a panel plays its
 * description first, and the panel's clock — timed balloons, their spoken
 * lines, sound effects — starts when it ends.
 *
 * - **Who asks:** `BubbleClockDirective` calls `shown()` when its panel is
 *   shown instead of starting the clock right away. While the clock still
 *   stands at 0 it passes the start as `release`; the service calls it when
 *   the description ends, or at once when there is none to play.
 * - **Only the current panel** (the one the shell reports with
 *   `setCurrentPanel`) is described; music and ambience are lowered by 6 dB
 *   and the balloons' lines wait under it. Details: `panel-description-player.ts`.
 * - **On demand:** the playback is a chunk of its own, fetched the first time
 *   Describe-panels is turned on. Until then (and for good while it stays
 *   off) a shown panel's clock starts at once; a panel shown while the chunk
 *   is on its way waits for it when it has a description.
 */

import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { AudioEngineService } from './audio-engine.service';
import { BubbleVoiceService } from './bubble-voice.service';
import { ManifestService } from './manifest.service';
import { PlayerStateService } from './player-state.service';
import { UserGestureService } from './user-gesture.service';
import { resolveAudioAsset } from '../utils/audio-asset-utils';
import { voiceVariantsFor } from '../utils/bubble-voice-utils';
import { ownDescriptionAssetId, panelDescriptionAssetId, type DescribablePanel } from '../utils/panel-description-utils';
import type { AssetCatalogItem } from '../types';
import type { DescribedPanel, DescriptionHost, DescriptionPlayer } from './panel-description-player';

@Injectable({
  providedIn: 'root',
})
export class PanelDescriptionService implements OnDestroy {
  private readonly manifestService = inject(ManifestService);

  private enabled = false;
  private currentKey: string | undefined;
  /** The playback, once its chunk has arrived. */
  private player: DescriptionPlayer | null = null;
  private loading: Promise<void> | null = null;
  /** Panels shown before the chunk arrived. */
  private readonly early = new Map<string, DescribedPanel>();
  private readonly warned = new Set<string>();

  private readonly speakingSubject = new BehaviorSubject<string | null>(null);

  /** The key of the panel being described, `null` while silent. */
  readonly speaking$: Observable<string | null> = this.speakingSubject.asObservable();

  private readonly host: DescriptionHost = {
    engine: inject(AudioEngineService),
    voices: inject(BubbleVoiceService),
    playerState: inject(PlayerStateService),
    gesture: inject(UserGestureService),
    urlFor: (panel, locale) => this.urlFor(panel, locale),
    assetId: panelDescriptionAssetId,
    durationMs: (panel) => {
      const ms = Number((this.manifestService.getAsset(panelDescriptionAssetId(panel)) as { durationMs?: number } | null)?.durationMs);
      return ms > 0 ? ms : 0;
    },
    speaking: (key) => this.speakingSubject.next(key),
  };

  ngOnDestroy(): void {
    this.early.clear();
    this.player?.dispose();
  }

  /** The reader's Describe-panels toggle. On: the current panel is described now. Off: a description stops and its panel goes on. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.player) this.player.setEnabled(enabled);
    else if (enabled) void this.load();
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Whether a description is being spoken. */
  isSpeaking(): boolean {
    return this.player?.isSpeaking() ?? false;
  }

  /**
   * The panel the reader is on (the shell's current panel; `undefined` under
   * the cover or on a locked panel). Another panel's description stops; this
   * one is described if it is shown and was not yet.
   */
  setCurrentPanel(key: string | undefined): void {
    this.currentKey = key;
    this.player?.setCurrentPanel(key);
  }

  /**
   * The panel under `key` is shown. `release` starts its clock: called when
   * its description ends, or at once when it is not described (`null`: the
   * clock already runs). Returns the function to call when the panel is no
   * longer shown.
   */
  shown(key: string, panel: DescribablePanel, release: (() => void) | null): () => void {
    if (this.player) return this.player.shown(key, panel, release);
    const entry: DescribedPanel = { key, panel, release };
    if (!this.enabled || !panelDescriptionAssetId(panel)) {
      entry.release = null;
      release?.();
    }
    const previous = this.early.get(key);
    if (previous) previous.release = null;
    this.early.set(key, entry);
    return () => {
      if (this.player) {
        this.player.hide(entry);
      } else if (this.early.get(key) === entry) {
        this.early.delete(key);
      }
      entry.release = null;
    };
  }

  /** The panel under `key` is entered anew (its clock was reset): its description plays again. */
  reset(key: string): void {
    this.player?.reset(key);
  }

  /**
   * How long the panel's description takes (ms; 0 when none would play):
   * the item's `durationMs`. Autoplay adds it to the panel's time. A text
   * panel described by its own take adds nothing: the panel's time is the
   * time it takes to read it.
   */
  descriptionMs(panel: DescribablePanel | null | undefined): number {
    return this.player && panel && ownDescriptionAssetId(panel) ? this.player.descriptionMs(panel) : 0;
  }

  /** Stop and forget every panel (shell teardown). */
  stopAll(): void {
    this.early.clear();
    this.currentKey = undefined;
    this.player?.stopAll();
  }

  // ---------------------------------------------------------------------------

  private load(): Promise<void> {
    return (this.loading ??= import('./panel-description-player').then(
      ({ DescriptionPlayer }) => {
        this.player = new DescriptionPlayer(this.host);
        const early = [...this.early.values()];
        this.early.clear();
        this.player.adopt(early, this.currentKey, this.enabled);
      },
      (error: unknown) => {
        this.loading = null;
        console.warn('[PanelWave] The panel descriptions could not be loaded.', error);
        // The panels that waited for it go on.
        for (const entry of this.early.values()) {
          const start = entry.release;
          entry.release = null;
          start?.();
        }
      }
    ));
  }

  /** The URL of the panel's description in the reader's language, or null. */
  private urlFor(panel: DescribablePanel, locale: string | undefined): string | null {
    const assetId = panelDescriptionAssetId(panel);
    if (!assetId) return null;
    const raw = this.manifestService.getAsset(assetId);
    let asset: AssetCatalogItem | null = raw;
    const variants = (raw as { variants?: { locale?: string }[] } | null)?.variants;
    if (raw && variants?.length) {
      const own = voiceVariantsFor(variants, locale);
      if (own.length === 0) return null;
      asset = { ...raw, variants: own } as AssetCatalogItem;
    }
    const resolved = resolveAudioAsset(asset, this.manifestService.getManifest()?.assets?.base);
    if ('error' in resolved) {
      if (!this.warned.has(assetId)) {
        this.warned.add(assetId);
        console.warn(`[PanelDescriptionService] Spoken description "${assetId}" ${resolved.error}.`);
      }
      return null;
    }
    return resolved.url;
  }
}
