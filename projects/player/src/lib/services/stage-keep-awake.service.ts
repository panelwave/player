/**
 * Keeps a live reading on screen (concept §10.2, R5): the Screen Wake Lock
 * while the reading runs (taken again when the tab comes back — browsers drop
 * it on a hidden tab), the Keyboard Lock on `Escape` while the stage is
 * fullscreen (Chromium: `Escape` reaches the stage instead of leaving
 * fullscreen; a long press still leaves), and the browser's own question
 * before the page is closed or reloaded mid-reading.
 *
 * Every API is optional: where a browser has none of them the reading runs
 * the same, it only may dim or ask nothing. Provided by `pw-stage`.
 */
import { Injectable, OnDestroy } from '@angular/core';

interface WakeLockSentinelLike {
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
}
interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}
interface KeyboardLike {
  lock?(keys?: string[]): Promise<void>;
  unlock?(): void;
}

@Injectable()
export class StageKeepAwake implements OnDestroy {
  private running = false;
  private sentinel: WakeLockSentinelLike | null = null;
  private keysLocked = false;

  private readonly onVisibility = (): void => {
    if (this.running && typeof document !== 'undefined' && document.visibilityState === 'visible') void this.acquire();
  };

  private readonly onFullscreen = (): void => {
    if (typeof document === 'undefined') return;
    if (this.running && document.fullscreenElement) this.lockKeys();
    else this.unlockKeys();
  };

  private readonly onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.running) return;
    event.preventDefault();
    // Older browsers ask only when returnValue is set.
    event.returnValue = '';
  };

  /** The reading is running: keep the screen on, ask before leaving the page. */
  get active(): boolean {
    return this.running;
  }

  /** The screen holds a wake lock right now. */
  get screenLocked(): boolean {
    return this.sentinel !== null;
  }

  start(): void {
    if (this.running || typeof document === 'undefined') return;
    this.running = true;
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('fullscreenchange', this.onFullscreen);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    void this.acquire();
    this.onFullscreen();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    const sentinel = this.sentinel;
    this.sentinel = null;
    void sentinel?.release().catch(() => undefined);
    this.unlockKeys();
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private async acquire(): Promise<void> {
    const wakeLock = (typeof navigator !== 'undefined' ? (navigator as unknown as { wakeLock?: WakeLockLike }).wakeLock : undefined);
    if (!wakeLock || this.sentinel) return;
    try {
      const sentinel = await wakeLock.request('screen');
      if (!this.running) {
        void sentinel.release().catch(() => undefined);
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
      });
    } catch {
      // Refused (battery saver, no permission): the screen may dim, the reading goes on.
    }
  }

  private lockKeys(): void {
    const keyboard = (navigator as unknown as { keyboard?: KeyboardLike }).keyboard;
    if (this.keysLocked || !keyboard?.lock) return;
    this.keysLocked = true;
    keyboard.lock(['Escape']).catch(() => (this.keysLocked = false));
  }

  private unlockKeys(): void {
    if (!this.keysLocked) return;
    this.keysLocked = false;
    (navigator as unknown as { keyboard?: KeyboardLike }).keyboard?.unlock?.();
  }
}
