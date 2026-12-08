/**
 * Panel Audio Service
 *
 * Drives the AudioEngineService from the manifest: every panel's `audio[]`
 * tracks (schema `AudioTrack`) and `kind: "audio"` layers start when the
 * panel becomes current and stop when the reader leaves it. A looping track
 * that the next panel references too keeps playing (ambience continuity);
 * one-shot tracks restart on every panel enter.
 *
 * Sound effects (`kind: "sfx"` layers, schema 1.18) carry their sound on the
 * layer: it plays once on the SFX bus at `showAtMs + soundOffsetMs` after the
 * panel is entered, and not at all while `visibleIf` hides the layer.
 *
 * Starting on time: a track that starts later than its panel is fetched when
 * the panel is entered (`AudioEngineService.prepare`), and the sounds of the
 * sound effects on the panels ahead are fetched while the reader is still on
 * the current one (`warmPanels`), so a sound begins with its lettering and
 * not a download later. While the reader has the SFX bus or everything
 * muted, the sound of a sound effect costs nothing: it is neither fetched
 * nor started (it would be over before the switch is back on).
 *
 * Browser autoplay policy: a track refused before the first user gesture is
 * remembered and retried (and the AudioContext resumed) on that gesture — a
 * sound-effect sound only while its moment is less than SFX_LATE_SOUND_MS past.
 */

import { Injectable, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { AudioEngineService } from './audio-engine.service';
import type { AudioRole } from './audio-engine.service';
import { ManifestService } from './manifest.service';
import { UserGestureService } from './user-gesture.service';
import { evaluateJsonLogic } from '../utils/json-logic-utils';
import { resolveAudioAsset } from '../utils/audio-asset-utils';
import { SFX_LATE_SOUND_MS, isSfxLayer, sfxSoundStartMs } from '../utils/sfx-utils';
import type {
  Panel,
  PanelAudioRole,
  PanelAudioTrack,
  VariableContext,
} from '../types';

/**
 * A manifest track resolved to something the engine can play.
 */
export interface ResolvedPanelAudio {
  /** Engine track id (asset id, suffixed when a panel references it twice). */
  id: string;
  url: string;
  role: AudioRole;
  loop: boolean;
  /** Per-track gain 0-2. */
  gain: number;
  /** Delay after panel enter, ms. */
  startAtMs: number;
  /**
   * A one-shot tied to a moment (the sound of a sound effect): when the
   * browser refused it, it is retried only this many ms after that moment.
   */
  lateLimitMs?: number;
}

/** Fade applied when a looping track is stopped because the panel changed. */
export const PANEL_AUDIO_LEAVE_FADE_MS = 250;

/** At most this many sound-effect sounds are fetched for the panels ahead (`warmPanels`). */
export const PANEL_AUDIO_WARM_MAX = 4;

/**
 * Map a manifest role onto an engine bus. `ui` sounds share the SFX bus so
 * the SFX toggle covers them; `description` (schema 1.19) plays on its own
 * bus, which Describe panels silences while off; `none` (the schema default)
 * goes to the music bus, which only the master Audio toggle silences.
 */
export function busForRole(role: PanelAudioRole | undefined): AudioRole {
  switch (role) {
    case 'ambient':
    case 'music':
    case 'voiceover':
    case 'sfx':
    case 'description':
      return role;
    case 'ui':
      return 'sfx';
    default:
      return 'music';
  }
}

@Injectable({
  providedIn: 'root',
})
export class PanelAudioService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);
  private readonly manifestService = inject(ManifestService);
  private readonly gesture = inject(UserGestureService);

  /** Tracks wanted by the current panel, by engine id. */
  private desired = new Map<string, ResolvedPanelAudio>();

  /** Pending `startAtMs` timers. */
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Tracks refused by the autoplay policy, retried on the first gesture; the value is when they were due. */
  private blocked = new Map<string, number>();

  /** Assets already warned about (missing / not audio), to keep the console quiet. */
  private warned = new Set<string>();

  private currentPanelId?: string;

  private readonly gestureSub: Subscription;

  constructor() {
    this.gestureSub = this.gesture.userHasInteracted$.subscribe((interacted) => {
      if (interacted) {
        this.onUserGesture();
      }
    });
  }

  ngOnDestroy(): void {
    this.gestureSub.unsubscribe();
    this.stopAll();
  }

  /**
   * Make the engine's playing set match `panel`. Call whenever the current
   * panel (or the variable context its `visibleIf` conditions depend on)
   * changes. Idempotent for an unchanged panel.
   */
  syncPanel(
    panelId: string | undefined,
    panel: Panel | undefined,
    context: VariableContext | null | undefined
  ): void {
    const panelChanged = panelId !== this.currentPanelId;
    this.currentPanelId = panelId;

    const next = this.resolve(panel, context);

    // Tracks the new panel does not want any more.
    for (const [id, prev] of this.desired) {
      if (!next.has(id)) {
        this.release(id, prev.loop ? PANEL_AUDIO_LEAVE_FADE_MS : 0);
      }
    }

    for (const [id, track] of next) {
      const prev = this.desired.get(id);
      if (prev) {
        const pending = this.timers.has(id) || this.blocked.has(id);
        const active = this.engine.isActive(id);
        // Same panel re-evaluated (variables changed): never restart, only
        // follow a gain change. Across panels a looping track continues.
        if (!panelChanged || (track.loop && (active || pending))) {
          if (active && prev.gain !== track.gain) {
            this.engine.setTrackVolume(id, track.gain);
          }
          continue;
        }
      }
      this.schedule(track);
    }

    this.desired = next;
  }

  /**
   * Stop everything this service started (shell teardown).
   */
  stopAll(): void {
    for (const id of this.desired.keys()) {
      this.release(id, 0);
    }
    this.desired.clear();
    this.currentPanelId = undefined;
  }

  /**
   * Ids of the tracks the current panel wants (started, pending or blocked).
   */
  getDesiredTrackIds(): string[] {
    return Array.from(this.desired.keys());
  }

  /**
   * Fetch the sounds of the sound effects on `panels` — the panels the reader
   * sees next — so each starts with its lettering. At most
   * PANEL_AUDIO_WARM_MAX files; nothing while they would not be heard.
   */
  warmPanels(panels: readonly (Panel | undefined)[], context: VariableContext | null | undefined): void {
    if (this.engine.isMasterMuted() || this.engine.isRoleMuted('sfx')) {
      return;
    }
    let left = PANEL_AUDIO_WARM_MAX;
    for (const panel of panels) {
      if (!panel?.layers?.some(isSfxLayer)) {
        continue;
      }
      for (const track of this.resolve(panel, context).values()) {
        if (track.lateLimitMs === undefined) {
          continue;
        }
        if (left-- <= 0) {
          return;
        }
        this.engine.prepare(track.url);
      }
    }
  }

  // ---------------------------------------------------------------------------

  /**
   * The sound of a sound effect while the reader has its bus (or everything)
   * muted: over before it could be heard, so not worth a request.
   */
  private unheard(track: ResolvedPanelAudio): boolean {
    return track.lateLimitMs !== undefined && (this.engine.isMasterMuted() || this.engine.isRoleMuted(track.role));
  }

  private schedule(track: ResolvedPanelAudio): void {
    this.release(track.id, 0);
    if (track.startAtMs > 0) {
      // Its moment is known: fetch the file now, so it starts on time.
      if (!this.unheard(track)) {
        this.engine.prepare(track.url);
      }
      const timer = setTimeout(() => {
        this.timers.delete(track.id);
        this.start(track);
      }, track.startAtMs);
      this.timers.set(track.id, timer);
      return;
    }
    this.start(track);
  }

  private start(track: ResolvedPanelAudio): void {
    this.blocked.delete(track.id);
    if (this.unheard(track)) {
      return;
    }
    this.engine
      .play({
        id: track.id,
        url: track.url,
        role: track.role,
        loop: track.loop,
        volume: track.gain,
      })
      .catch((error: unknown) => {
        if (this.isAutoplayRefusal(error) && !this.gesture.hasInteracted()) {
          this.blocked.set(track.id, Date.now());
        }
      });
  }

  private release(id: string, fadeMs: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.blocked.delete(id);
    if (this.engine.isActive(id)) {
      void this.engine.stop(id, fadeMs);
    }
  }

  /**
   * First user gesture: resume a suspended context (tracks that started
   * silently become audible) and retry the refused ones.
   */
  private onUserGesture(): void {
    void this.engine.resumeContext().catch(() => undefined);
    for (const [id, dueAt] of Array.from(this.blocked)) {
      const track = this.desired.get(id);
      this.blocked.delete(id);
      if (!track) {
        continue;
      }
      // A bang long after its lettering is worse than no bang.
      if (track.lateLimitMs !== undefined && Date.now() - dueAt > track.lateLimitMs) {
        continue;
      }
      this.start(track);
    }
  }

  private isAutoplayRefusal(error: unknown): boolean {
    const name = (error as { name?: string } | null)?.name;
    return name === 'NotAllowedError' || name === 'AbortError';
  }

  // ---------------------------------------------------------------------------
  // Manifest resolution
  // ---------------------------------------------------------------------------

  private resolve(
    panel: Panel | undefined,
    context: VariableContext | null | undefined
  ): Map<string, ResolvedPanelAudio> {
    const result = new Map<string, ResolvedPanelAudio>();
    if (!panel) {
      return result;
    }

    const entries: (PanelAudioTrack & { lateLimitMs?: number })[] = [...(panel.audio ?? [])];
    for (const layer of panel.layers ?? []) {
      if (isSfxLayer(layer)) {
        // The sound of a sound effect: once, on the SFX bus, with its lettering.
        if (typeof layer.assetId === 'string' && layer.assetId) {
          entries.push({
            assetId: layer.assetId,
            role: 'sfx',
            loop: false,
            gain: layer.gain,
            startAtMs: sfxSoundStartMs(layer),
            visibleIf: layer.visibleIf,
            lateLimitMs: SFX_LATE_SOUND_MS,
          });
        }
        continue;
      }
      if (layer.kind !== 'audio' || !layer.assetId) {
        continue;
      }
      const audioLayer = layer as unknown as {
        assetId: string;
        loop?: boolean;
        gain?: number;
        volume?: number;
        startAtMs?: number;
        visibleIf?: PanelAudioTrack['visibleIf'];
      };
      entries.push({
        assetId: audioLayer.assetId,
        loop: audioLayer.loop,
        gain: audioLayer.gain ?? audioLayer.volume,
        startAtMs: audioLayer.startAtMs,
        visibleIf: audioLayer.visibleIf ?? layer.visibleIf,
      });
    }

    for (const entry of entries) {
      if (!entry?.assetId) {
        continue;
      }
      if (
        entry.visibleIf !== undefined &&
        entry.visibleIf !== null &&
        !evaluateJsonLogic(entry.visibleIf, context ?? {})
      ) {
        continue;
      }
      const resolved = this.resolveTrack(entry);
      if (!resolved) {
        continue;
      }
      // A panel referencing the same asset twice gets distinct engine ids;
      // the first occurrence keeps the bare asset id so cross-panel
      // continuity matches.
      let id = resolved.id;
      let n = 2;
      while (result.has(id)) {
        id = `${resolved.id}#${n++}`;
      }
      result.set(id, { ...resolved, id, ...(entry.lateLimitMs !== undefined ? { lateLimitMs: entry.lateLimitMs } : {}) });
    }
    return result;
  }

  private resolveTrack(entry: PanelAudioTrack): ResolvedPanelAudio | null {
    const resolved = resolveAudioAsset(
      this.manifestService.getAsset(entry.assetId),
      this.manifestService.getManifest()?.assets?.base
    );
    if ('error' in resolved) {
      if (resolved.error !== 'has no usable URL') {
        this.warnOnce(entry.assetId, resolved.error);
      }
      return null;
    }
    return {
      id: entry.assetId,
      url: resolved.url,
      role: busForRole(entry.role ?? resolved.role),
      loop: entry.loop ?? resolved.loop ?? false,
      gain: this.clampGain(entry.gain),
      startAtMs: typeof entry.startAtMs === 'number' && entry.startAtMs > 0 ? entry.startAtMs : 0,
    };
  }

  private clampGain(gain: number | undefined): number {
    if (typeof gain !== 'number' || !isFinite(gain)) {
      return 1;
    }
    return Math.max(0, Math.min(2, gain));
  }

  private warnOnce(assetId: string, reason: string): void {
    if (this.warned.has(assetId)) {
      return;
    }
    this.warned.add(assetId);
    console.warn(`[PanelAudioService] audio asset "${assetId}" ${reason}; track skipped.`);
  }
}
