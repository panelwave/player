/**
 * Audio Engine Service
 * Manages audio playback with Web Audio API
 */

import { Injectable, inject } from '@angular/core';
import { HeldAssetsService } from './held-assets.service';
import { BehaviorSubject, Observable, combineLatest } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import type { SequenceAudioTrack } from '../types';

/**
 * Audio role/bus type. `description` (schema 1.19) carries spoken panel
 * descriptions: a bus of its own, so the Voices toggle (which mutes
 * `voiceover`) does not silence them. Describe panels mutes it while off, so
 * any audio of that role (a panel's, a timeline track's) plays only with it on.
 */
export type AudioRole = 'ambient' | 'music' | 'voiceover' | 'sfx' | 'description';

/**
 * Audio track definition
 */
export interface AudioTrack {
  id: string;
  url: string;
  role: AudioRole;
  loop?: boolean;
  /** Per-track gain (0-2; 1 = as authored). */
  volume?: number;
  fadeIn?: number; // milliseconds
  fadeOut?: number; // milliseconds
  /** Playback speed (0.25-4; 1 = as recorded). */
  playbackRate?: number;
  /** Called once when a one-shot track reaches its end (after the engine released it). */
  onEnded?: () => void;
}

/**
 * Playback state
 */
export interface PlaybackState {
  id: string;
  role: AudioRole;
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
}

/**
 * Per-track bookkeeping: the element, its source node, its own gain node
 * (between source and bus, so fades and per-track gain never touch the bus)
 * and the bus it plays on.
 */
interface ActiveTrack {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  role: AudioRole;
  volume: number;
  onEnded?: () => void;
}

const ROLES: AudioRole[] = ['ambient', 'music', 'voiceover', 'description', 'sfx'];

/** At most this many files wait fetched ahead of their start (see `prepare`). */
export const AUDIO_PREPARED_MAX = 6;

/**
 * Whether an audio URL must be loaded with `crossOrigin = 'anonymous'`: an
 * http(s) file on another origin than the page. Same-origin files, data:/
 * blob: URLs and `file:` pages (the offline self-hosting package) stay in
 * no-CORS mode — CORS requests from a file: page fail.
 */
export function needsCorsMode(url: string, pageHref: string = typeof location !== 'undefined' ? location.href : ''): boolean {
  try {
    const target = new URL(url, pageHref || undefined);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return false;
    }
    const page = pageHref ? new URL(pageHref) : null;
    if (page && page.protocol !== 'http:' && page.protocol !== 'https:') {
      return false;
    }
    return !page || target.origin !== page.origin;
  } catch {
    return false;
  }
}

/**
 * Audio Engine Service
 * Provides Web Audio API-based audio playback with multiple buses.
 *
 * Signal chain: element -> track gain -> role gain -> master gain -> output.
 * Volumes and mutes are independent: a bus keeps its volume while muted and
 * comes back at that volume when unmuted (the toolbar's Audio/SFX toggles
 * drive the mute flags; the settings' volumes drive the gains).
 */
@Injectable({
  providedIn: 'root',
})
export class AudioEngineService {
  /** Files a live reading holds in memory (stage preload): played from there. */
  private readonly held = inject(HeldAssetsService);

  /**
   * Audio context
   */
  private audioContext?: AudioContext;

  /**
   * Master gain node
   */
  private masterGain?: GainNode;

  /**
   * Gain nodes for each role
   */
  private roleGains = new Map<AudioRole, GainNode>();

  /**
   * Active tracks by id
   */
  private tracks = new Map<string, ActiveTrack>();

  /** Elements fetching their file ahead of their start, by URL, oldest first (see `prepare`). */
  private prepared = new Map<string, HTMLAudioElement>();

  /**
   * Master volume (0-1)
   */
  private _masterVolume = 1.0;

  /**
   * Role volumes (0-1)
   */
  private roleVolumes = new Map<AudioRole, number>([
    ['ambient', 1.0],
    ['music', 1.0],
    ['voiceover', 1.0],
    ['sfx', 1.0],
    ['description', 1.0],
  ]);

  /** Master mute flag (independent of the master volume). */
  private readonly masterMutedSubject = new BehaviorSubject<boolean>(false);
  /** Mute flag for the sound outside the buses (video, audio widgets), see {@link setMediaMuted}. */
  private readonly mediaMutedSubject = new BehaviorSubject<boolean>(false);
  /** Per-bus duck factors by source (1 = none), see {@link setRoleDuck}. */
  private readonly duckFactors = new Map<AudioRole, Map<string, number>>();

  /** Muted buses (independent of their volumes). */
  private mutedRoles = new Set<AudioRole>();

  /** Level meter on the master output (made on first use, see {@link outputLevel}). */
  private analyser?: AnalyserNode;
  private levelSamples?: Float32Array<ArrayBuffer>;

  /**
   * Master mute state: everything is silent, the buses and the sound outside
   * them (see {@link mediaMuted$}). The reader's toolbar does not use it; a
   * live reading does (stage mode's *All muted*).
   */
  readonly masterMuted$: Observable<boolean> = this.masterMutedSubject
    .asObservable()
    .pipe(distinctUntilChanged());

  /**
   * Whether the sound that plays outside the buses — video layers, the video
   * modal, audio-player widgets, each through its own media element — is
   * muted: by the master mute or by {@link setMediaMuted} (the reader's Audio
   * toggle). Those elements follow this, not the bus mutes.
   */
  readonly mediaMuted$: Observable<boolean> = combineLatest([this.masterMutedSubject, this.mediaMutedSubject]).pipe(
    map(([master, media]) => master || media),
    distinctUntilChanged()
  );

  /**
   * Autoplay allowed flag
   */
  private autoplayAllowed = false;

  /**
   * Initialize audio context and gain nodes
   */
  async initialize(): Promise<void> {
    if (this.audioContext) {
      return; // Already initialized
    }

    try {
      // Create audio context
      const AudioContextCtor =
        window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      this.audioContext = new AudioContextCtor!();

      // Create master gain
      this.masterGain = this.audioContext.createGain();
      this.masterGain.connect(this.audioContext.destination);
      this.masterGain.gain.value = this.effectiveMasterGain();

      // Create gain nodes for each role
      ROLES.forEach((role) => {
        const gain = this.audioContext!.createGain();
        gain.connect(this.masterGain!);
        gain.gain.value = this.effectiveRoleGain(role);
        this.roleGains.set(role, gain);
      });

      // Test autoplay policy
      await this.testAutoplayPolicy();
    } catch (error) {
      console.error('Failed to initialize audio context:', error);
      throw error;
    }
  }

  /**
   * Test autoplay policy
   */
  private async testAutoplayPolicy(): Promise<void> {
    if (!this.audioContext) return;

    try {
      // Try to resume context
      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }
      this.autoplayAllowed = this.audioContext.state === 'running';
    } catch (error) {
      console.warn('Autoplay not allowed:', error);
      this.autoplayAllowed = false;
    }
  }

  /**
   * State of the audio context (`running`: sound plays; `suspended`: the
   * browser waits for a gesture). Null before the first sound made it.
   */
  get contextState(): AudioContextState | null {
    return this.audioContext?.state ?? null;
  }

  /**
   * Resume audio context (call on user interaction)
   */
  async resumeContext(): Promise<void> {
    if (!this.audioContext) {
      await this.initialize();
      return;
    }

    if (this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume();
        this.autoplayAllowed = true;
      } catch (error) {
        console.error('Failed to resume audio context:', error);
      }
    }
  }

  /**
   * Play audio track, optionally from `offsetSeconds` into the file.
   */
  async play(track: AudioTrack, offsetSeconds = 0): Promise<void> {
    await this.startTrack(track, offsetSeconds);
  }

  /**
   * Fetch a file ahead of its start, for a sound that has to begin on time
   * (the sound of a sound effect, timed to its lettering): the browser
   * buffers it from now on, and the next track with this URL plays the
   * buffered element instead of starting its download at that moment.
   * At most AUDIO_PREPARED_MAX files wait this way; the oldest gives way.
   * Needs neither the audio context nor a user gesture.
   */
  prepare(url: string): void {
    if (!url || this.prepared.has(url) || typeof Audio === 'undefined') return;
    const audio = this.createElement(url);
    audio.preload = 'auto';
    this.prepared.set(url, audio);
    if (this.prepared.size > AUDIO_PREPARED_MAX) {
      this.discardPrepared(this.prepared.keys().next().value as string);
    }
  }

  /** Whether a file is waiting fetched ahead (`prepare`) and has not been played or given way yet. */
  isPrepared(url: string): boolean {
    return this.prepared.has(url);
  }

  private discardPrepared(url: string): void {
    const audio = this.prepared.get(url);
    if (!audio) return;
    this.prepared.delete(url);
    audio.src = '';
    audio.load();
  }

  /**
   * An audio element for a file. A file from another origin (object storage,
   * a CDN) must be fetched in CORS mode: routed through Web Audio
   * (createMediaElementSource), a no-CORS cross-origin element plays but
   * outputs silence. crossOrigin has to be set before the src.
   */
  private createElement(url: string): HTMLAudioElement {
    const audio = new Audio();
    // A live reading plays the copy its preloader holds in memory (same origin).
    const src = this.held.resolve(url);
    if (needsCorsMode(src)) {
      audio.crossOrigin = 'anonymous';
    }
    audio.src = src;
    return audio;
  }

  /**
   * Stop audio track
   */
  async stop(id: string, fadeOutMs?: number): Promise<void> {
    const active = this.tracks.get(id);
    if (!active) return;

    // Apply fade out if specified
    if (fadeOutMs && fadeOutMs > 0) {
      await this.fadeOut(id, fadeOutMs);
      // A newer track may have replaced this id while fading.
      if (this.tracks.get(id) !== active) {
        return;
      }
    }

    // Stop playback
    active.audio.pause();
    active.audio.currentTime = 0;

    // Cleanup
    this.cleanup(id);
  }

  /**
   * Pause audio track
   */
  pause(id: string): void {
    const audio = this.tracks.get(id)?.audio;
    if (audio && !audio.paused) {
      audio.pause();
    }
  }

  /**
   * Resume audio track
   */
  async resume(id: string): Promise<void> {
    const audio = this.tracks.get(id)?.audio;
    if (audio && audio.paused) {
      await audio.play();
    }
  }

  /**
   * Fade in audio
   */
  private fadeIn(id: string, durationMs: number, targetVolume: number): Promise<void> {
    return new Promise((resolve) => {
      const gainNode = this.getTrackGainNode(id);
      if (!gainNode || !this.audioContext) {
        resolve();
        return;
      }

      const currentTime = this.audioContext.currentTime;
      gainNode.gain.setValueAtTime(0, currentTime);
      gainNode.gain.linearRampToValueAtTime(targetVolume, currentTime + durationMs / 1000);

      setTimeout(resolve, durationMs);
    });
  }

  /**
   * Fade out audio
   */
  private fadeOut(id: string, durationMs: number): Promise<void> {
    return new Promise((resolve) => {
      const gainNode = this.getTrackGainNode(id);
      if (!gainNode || !this.audioContext) {
        resolve();
        return;
      }

      const currentTime = this.audioContext.currentTime;
      const currentGain = gainNode.gain.value;
      gainNode.gain.setValueAtTime(currentGain, currentTime);
      gainNode.gain.linearRampToValueAtTime(0, currentTime + durationMs / 1000);

      setTimeout(resolve, durationMs);
    });
  }

  /**
   * Get the per-track gain node (sits between the element and its bus).
   */
  private getTrackGainNode(id: string): GainNode | undefined {
    return this.tracks.get(id)?.gain;
  }

  /**
   * Set master volume
   */
  setMasterVolume(volume: number): void {
    this._masterVolume = Math.max(0, Math.min(1, volume));
    this.applyMasterGain();
  }

  /**
   * Get master volume
   */
  getMasterVolume(): number {
    return this._masterVolume;
  }

  /**
   * Mute/unmute everything without touching the master volume.
   */
  setMasterMuted(muted: boolean): void {
    if (this.masterMutedSubject.value === muted) {
      return;
    }
    this.masterMutedSubject.next(muted);
    this.applyMasterGain();
  }

  /**
   * Whether the master output is muted.
   */
  isMasterMuted(): boolean {
    return this.masterMutedSubject.value;
  }

  /**
   * Mute/unmute the sound outside the buses (video layers, the video modal,
   * audio-player widgets) without touching the buses. The reader's Audio
   * toggle sets it together with the music and ambient buses, so sound
   * effects, voices and spoken descriptions keep their own toggles.
   */
  setMediaMuted(muted: boolean): void {
    if (this.mediaMutedSubject.value !== muted) {
      this.mediaMutedSubject.next(muted);
    }
  }

  /**
   * Whether the sound outside the buses is muted (master mute or {@link setMediaMuted}).
   */
  isMediaMuted(): boolean {
    return this.masterMutedSubject.value || this.mediaMutedSubject.value;
  }

  /**
   * Set role volume
   */
  setRoleVolume(role: AudioRole, volume: number): void {
    const normalizedVolume = Math.max(0, Math.min(1, volume));
    this.roleVolumes.set(role, normalizedVolume);
    this.applyRoleGain(role);
  }

  /**
   * Get role volume
   */
  getRoleVolume(role: AudioRole): number {
    return this.roleVolumes.get(role) ?? 1.0;
  }

  /**
   * Duck one bus (schema 1.10 audio player widgets lower music and ambient
   * while they play; a spoken panel description lowers them too): `factor`
   * 0..1 multiplies the bus gain on top of the reader's volume and mute,
   * 1 = no ducking. Each `source` keeps its own factor and the lowest one
   * applies, so one source letting go never lifts another's duck. Ramps over
   * `rampMs` so the music fades instead of jumping.
   */
  setRoleDuck(role: AudioRole, factor: number, rampMs = 250, source = 'widget'): void {
    const next = Math.max(0, Math.min(1, factor));
    const sources = this.duckFactors.get(role) ?? new Map<string, number>();
    if (next >= 1) {
      sources.delete(source);
    } else {
      sources.set(source, next);
    }
    if (sources.size) {
      this.duckFactors.set(role, sources);
    } else {
      this.duckFactors.delete(role);
    }
    const gainNode = this.roleGains.get(role);
    if (!gainNode || !this.audioContext) return;
    const now = this.audioContext.currentTime;
    gainNode.gain.cancelScheduledValues?.(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value, now);
    gainNode.gain.linearRampToValueAtTime(this.effectiveRoleGain(role), now + Math.max(0, rampMs) / 1000);
  }

  /** Current duck factor of a bus: the lowest of its sources (1 = not ducked). */
  getRoleDuck(role: AudioRole): number {
    let factor = 1;
    for (const value of this.duckFactors.get(role)?.values() ?? []) factor = Math.min(factor, value);
    return factor;
  }

  /**
   * The level of what the player sounds now, 0–1 (RMS of the master output,
   * after the master volume and mute). The stage's sound test shows it as a
   * meter. The meter taps the output on first use; 0 before any sound.
   */
  outputLevel(): number {
    if (!this.audioContext || !this.masterGain) return 0;
    if (!this.analyser) {
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 1024;
      this.levelSamples = new Float32Array(this.analyser.fftSize);
      // A tap beside the output: browsers keep an analyser without outputs running.
      this.masterGain.connect(this.analyser);
    }
    const samples = this.levelSamples!;
    this.analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    // RMS of a full-scale sine is 1/√2: scale so that reads as 1.
    return Math.min(1, Math.sqrt(sum / samples.length) * Math.SQRT2);
  }

  /**
   * Mute/unmute one bus without touching its volume.
   */
  setRoleMuted(role: AudioRole, muted: boolean): void {
    if (muted) {
      this.mutedRoles.add(role);
    } else {
      this.mutedRoles.delete(role);
    }
    this.applyRoleGain(role);
  }

  /**
   * Whether a bus is muted.
   */
  isRoleMuted(role: AudioRole): boolean {
    return this.mutedRoles.has(role);
  }

  /**
   * Change the per-track gain (0-2) of a playing track.
   */
  setTrackVolume(id: string, volume: number): void {
    const active = this.tracks.get(id);
    if (!active) return;
    active.volume = this.clampTrackVolume(volume);
    if (this.audioContext) {
      active.gain.gain.setValueAtTime(active.volume, this.audioContext.currentTime);
    } else {
      active.gain.gain.value = active.volume;
    }
  }

  /**
   * Make a playing track loop, or run out (a timeline track whose reading
   * mode changes: the clock of panel view ↔ the live mode of scroll view).
   * A track that no longer loops is released when it ends, as one started so.
   */
  setTrackLoop(id: string, loop: boolean): void {
    const active = this.tracks.get(id);
    if (!active || active.audio.loop === loop) return;
    active.audio.loop = loop;
    if (typeof active.audio.addEventListener !== 'function') return;
    if (loop && active.onEnded) {
      active.audio.removeEventListener('ended', active.onEnded);
      active.onEnded = undefined;
    } else if (!loop && !active.onEnded) {
      active.onEnded = () => {
        if (this.tracks.get(id) === active) this.cleanup(id);
      };
      active.audio.addEventListener('ended', active.onEnded);
    }
  }

  /**
   * Get playback state
   */
  getPlaybackState(id: string): PlaybackState | undefined {
    const active = this.tracks.get(id);
    if (!active) return undefined;

    return {
      id,
      role: active.role,
      playing: !active.audio.paused,
      currentTime: active.audio.currentTime,
      duration: active.audio.duration,
      volume: active.volume,
    };
  }

  /**
   * Get all active tracks
   */
  getActiveTracks(): string[] {
    return Array.from(this.tracks.keys());
  }

  /**
   * Whether a track with this id is currently registered (playing or paused).
   */
  isActive(id: string): boolean {
    return this.tracks.has(id);
  }

  /**
   * Stop all audio
   */
  async stopAll(fadeOutMs?: number): Promise<void> {
    const ids = this.getActiveTracks();
    await Promise.all(ids.map((id) => this.stop(id, fadeOutMs)));
  }

  /**
   * Cleanup track resources
   */
  private cleanup(id: string): void {
    const active = this.tracks.get(id);
    if (!active) return;
    this.tracks.delete(id);

    if (active.onEnded && typeof active.audio.removeEventListener === 'function') {
      active.audio.removeEventListener('ended', active.onEnded);
    }
    active.source.disconnect();
    active.gain.disconnect();
    active.audio.src = '';
    active.audio.load();
  }

  /**
   * Check if autoplay is allowed
   */
  isAutoplayAllowed(): boolean {
    return this.autoplayAllowed;
  }

  /**
   * Play sequence audio tracks for a chapter based on playback time
   * @param tracks Array of sequence audio tracks from chapter
   * @param currentTimeMs Current playback time in milliseconds
   * @param assetBaseUrl Base URL for resolving asset URLs
   */
  async playSequenceTracks(
    tracks: SequenceAudioTrack[],
    currentTimeMs: number,
    assetBaseUrl = ''
  ): Promise<void> {
    // Ensure initialized
    if (!this.audioContext) {
      await this.initialize();
    }

    // Resume if needed
    if (this.audioContext!.state === 'suspended') {
      await this.resumeContext();
    }

    // Play tracks that should be playing at current time
    for (const track of tracks) {
      // Skip muted tracks
      if (track.muted) continue;

      const trackStartMs = track.startTime;
      const trackEndMs = trackStartMs + track.duration;

      // Check if track should be playing at current time
      if (currentTimeMs >= trackStartMs && currentTimeMs < trackEndMs) {
        // Calculate offset within the track
        const offsetMs = currentTimeMs - trackStartMs;
        const offsetSeconds = offsetMs / 1000;

        // Construct asset URL
        const audioUrl = assetBaseUrl + track.assetId;

        // Create audio track definition
        const audioTrack: AudioTrack = {
          id: track.id,
          url: audioUrl,
          role: track.role,
          loop: track.loop,
          volume: track.volume !== undefined && isFinite(track.volume)
            ? Math.max(0, Math.min(2, track.volume))
            : 1.0,
          fadeIn: track.fadeIn,
          fadeOut: track.fadeOut,
        };

        try {
          // Play track from offset
          await this.startTrack(audioTrack, offsetSeconds);
        } catch (error) {
          console.error(`Failed to play sequence track ${track.id}:`, error);
        }
      }
    }
  }

  /**
   * Create the element + node chain for a track and start it (optionally
   * from an offset). Replaces any active track with the same id.
   */
  private async startTrack(track: AudioTrack, offsetSeconds: number): Promise<void> {
    // Ensure initialized
    if (!this.audioContext) {
      await this.initialize();
    }

    // Resume if needed
    if (this.audioContext!.state === 'suspended') {
      await this.resumeContext();
    }

    // Stop existing track with same ID
    if (this.tracks.has(track.id)) {
      await this.stop(track.id);
    }

    const bus = this.roleGains.get(track.role);
    if (!bus) {
      throw new Error(`Invalid role: ${track.role}`);
    }

    // The element fetched ahead for this file (prepare), else a new one.
    let audio = this.prepared.get(track.url);
    if (audio) {
      this.prepared.delete(track.url);
    } else {
      audio = this.createElement(track.url);
    }
    audio.loop = track.loop || false;
    const rate = typeof track.playbackRate === 'number' && isFinite(track.playbackRate) ? Math.max(0.25, Math.min(4, track.playbackRate)) : 1;
    if (rate !== 1) {
      audio.playbackRate = rate;
    }
    if (offsetSeconds > 0) {
      audio.currentTime = offsetSeconds;
    }

    // Element -> track gain -> bus
    const source = this.audioContext!.createMediaElementSource(audio);
    const gain = this.audioContext!.createGain();
    const volume = this.clampTrackVolume(track.volume);
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(bus);

    const active: ActiveTrack = { audio, source, gain, role: track.role, volume };
    this.tracks.set(track.id, active);

    // One-shot tracks release their resources when they finish.
    if (!audio.loop && typeof audio.addEventListener === 'function') {
      active.onEnded = () => {
        if (this.tracks.get(track.id) === active) {
          this.cleanup(track.id);
          track.onEnded?.();
        }
      };
      audio.addEventListener('ended', active.onEnded);
    }

    try {
      // Fade in (shortened when starting mid-fade). The ramp runs while the
      // element plays — awaiting it first delayed the start by the fade.
      const fadeMs = track.fadeIn && track.fadeIn > 0 ? track.fadeIn - offsetSeconds * 1000 : 0;
      if (fadeMs > 0) {
        void this.fadeIn(track.id, fadeMs, volume);
      }

      // Play audio
      await audio.play();
    } catch (error) {
      console.error(`Failed to play audio ${track.id}:`, error);
      // Cleanup on error
      this.cleanup(track.id);
      throw error;
    }
  }

  /**
   * Stop sequence audio tracks
   * @param trackIds Array of track IDs to stop (optional, stops all if not provided)
   */
  async stopSequenceTracks(trackIds?: string[]): Promise<void> {
    if (trackIds) {
      await Promise.all(trackIds.map((id) => this.stop(id)));
    } else {
      await this.stopAll();
    }
  }

  /**
   * Cleanup on destroy
   */
  destroy(): void {
    // Stop all audio
    this.stopAll();

    // Close audio context
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close();
    }

    // Clear references
    for (const url of Array.from(this.prepared.keys())) {
      this.discardPrepared(url);
    }
    this.roleGains.clear();
    this.tracks.clear();
    this.analyser = undefined;
    this.levelSamples = undefined;
    this.audioContext = undefined;
    this.masterGain = undefined;
    this.autoplayAllowed = false;
  }

  private clampTrackVolume(volume: number | undefined): number {
    if (volume === undefined || !isFinite(volume)) {
      return 1.0;
    }
    return Math.max(0, Math.min(2, volume));
  }

  private effectiveMasterGain(): number {
    return this.masterMutedSubject.value ? 0 : this._masterVolume;
  }

  private effectiveRoleGain(role: AudioRole): number {
    return this.mutedRoles.has(role) ? 0 : this.getRoleVolume(role) * this.getRoleDuck(role);
  }

  private applyMasterGain(): void {
    if (this.masterGain && this.audioContext) {
      this.masterGain.gain.setValueAtTime(this.effectiveMasterGain(), this.audioContext.currentTime);
    }
  }

  private applyRoleGain(role: AudioRole): void {
    const gainNode = this.roleGains.get(role);
    if (gainNode && this.audioContext) {
      gainNode.gain.setValueAtTime(this.effectiveRoleGain(role), this.audioContext.currentTime);
    }
  }
}
