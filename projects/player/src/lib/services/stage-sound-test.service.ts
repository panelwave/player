/**
 * The sound test of a live reading's start screen (concept §8.4): the artist
 * plays a bit of the reading's own music — or a short tone when the range has
 * none — and sets the room volume before the audience hears the first panel.
 *
 * It plays on the music bus, so the stage's music volume (start screen,
 * `-` / `+`) applies to it exactly as to the reading. Pressing the test
 * button is a user gesture: the audio context is resumed first. Provided by
 * `pw-stage`.
 */
import { Injectable, OnDestroy, inject } from '@angular/core';
import { AudioEngineService } from './audio-engine.service';
import { ManifestService } from './manifest.service';
import { resolveAudioAsset } from '../utils/audio-asset-utils';
import type { StageSoundTestSource } from '../utils/stage-sound-test';
import { stageTestToneUrl } from '../utils/stage-test-tone';

/** Engine id of the test sound (never collides with asset or timeline ids). */
export const STAGE_SOUND_TEST_ID = 'stage:sound-test';
/** A test with the reading's music stops after this long. */
export const STAGE_SOUND_TEST_MS = 8000;
/** Fade-in and fade-out of the test. */
export const STAGE_SOUND_TEST_FADE_MS = 300;

@Injectable()
export class StageSoundTestService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);
  private readonly manifestService = inject(ManifestService);
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** The test sound is playing. */
  get playing(): boolean {
    return this.engine.isActive(STAGE_SOUND_TEST_ID);
  }

  /** The output level for the meter, 0–1. */
  level(): number {
    return this.engine.outputLevel();
  }

  /**
   * Play the test (again from its start when it plays). False when the
   * sound could not start (the asset is gone, the browser refused).
   */
  async start(source: StageSoundTestSource): Promise<boolean> {
    this.clearTimer();
    let url: string;
    let offsetMs = 0;
    let volume = 1;
    if (source.kind === 'track') {
      const resolved = resolveAudioAsset(
        this.manifestService.getAsset(source.assetId),
        this.manifestService.getManifest()?.assets?.base
      );
      if ('error' in resolved) return this.start({ kind: 'tone' });
      url = resolved.url;
      offsetMs = source.offsetMs;
      volume = source.volume;
    } else {
      url = stageTestToneUrl();
    }
    try {
      await this.engine.resumeContext();
      await this.engine.play(
        { id: STAGE_SOUND_TEST_ID, url, role: 'music', loop: false, volume, fadeIn: STAGE_SOUND_TEST_FADE_MS },
        offsetMs / 1000
      );
    } catch {
      return false;
    }
    if (source.kind === 'track') {
      this.timer = setTimeout(() => this.stop(), STAGE_SOUND_TEST_MS);
    }
    return true;
  }

  /** Stop the test (fading out). */
  stop(): void {
    this.clearTimer();
    if (this.engine.isActive(STAGE_SOUND_TEST_ID)) {
      void this.engine.stop(STAGE_SOUND_TEST_ID, STAGE_SOUND_TEST_FADE_MS);
    }
  }

  ngOnDestroy(): void {
    this.clearTimer();
    if (this.engine.isActive(STAGE_SOUND_TEST_ID)) void this.engine.stop(STAGE_SOUND_TEST_ID, 0);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
