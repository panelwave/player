/**
 * Bubble Clock Directive
 *
 * Owns the clock that timed speech balloons wait on (schema 1.10
 * `SpeechBubble.showAtMs`). Sits on a panel's host element — the same element
 * that carries `pwPanelAnimation` — and `pw-speech-bubbles` inside it injects
 * the directive to read `clock`. The host outlives the overlay (the speech
 * toggle re-creates the overlay, fonts / resize / locale re-render it), so a
 * balloon that has appeared never disappears again and one not yet due is
 * never shown early.
 *
 * How the clock runs:
 *
 * - **Panel with a video layer:** starts when one of its videos starts playing
 *   (native `playing`, captured on the host — media events do not bubble but
 *   do pass through the capture phase), pauses while every video is paused or
 *   buffering, resumes on the next `playing`. The end of a pass (`pause` with
 *   `ended`) does not stop it: a balloon timed after the clip still appears.
 *   With an `on-click` / `on-hover` video the reader's click or hover starts it.
 * - **Any other panel:** starts when the panel is shown (the panel animation
 *   rule, `observePanelShown`), pauses while it is scrolled away or the tab is
 *   hidden.
 * - **Done right away** (every balloon shown): print renders, static copies
 *   (the outgoing panel of a transition), a panel with neither timed nor
 *   voiced balloons. Reduced motion, or no timed balloon, makes every balloon
 *   due at once (`markAllDue`) while the clock keeps following the panel.
 * - **Sound effects** (`kind: "sfx"` layers, format 1.18) wait on the same
 *   clock: `showAtMs` like a balloon, and even an untimed one appears — with
 *   its entrance — only once the panel is shown.
 * - **Spoken lines** (`SpeechBubble.audioAssetId`, format 1.12, and text
 *   blocks, format 1.22): a panel with voiced lines is attached to
 *   `BubbleVoiceService` while its clock runs, so a text block is read when
 *   the panel is shown and each balloon's line plays when it appears.
 * - **Spoken description** (`Panel.accessibility.audioAssetId`, format 1.19;
 *   a text panel's is the take of its text block):
 *   a shown panel is reported to `PanelDescriptionService`. While the clock
 *   still stands at 0 it waits for the description (Describe-panels on, the
 *   current panel): balloons, lines and sound effects start after it. Hiding
 *   the panel stops the description; showing it again plays it again.
 * - `pwBubbleClockRunning` (default true): while false the clock waits at 0
 *   (timed balloons hidden) and follows nothing (vertical scroll view: a
 *   panel that is not the current one yet). Turning it on starts the clock
 *   from 0; turning it off pauses it where it is (shown balloons stay).
 * - A new `pwBubbleClockKey` (another panel shown in the same host) restarts
 *   it from 0. Other input changes restart it only when they change how it
 *   runs (timed balloons appear / disappear, the video layers change).
 *
 * Everything runs outside the Angular zone; the overlay reacts to
 * `clock.changes$` by touching the DOM directly.
 */
import { Directive, ElementRef, Input, NgZone, OnChanges, OnDestroy, inject } from '@angular/core';
import type { Panel } from '../types';
import { BubbleClock } from '../utils/bubble-clock';
import { hasTimedBubbles, panelVideoLayerIds } from '../utils/bubble-timing-utils';
import { hasVoicedBubbles } from '../utils/bubble-voice-utils';
import { hasTimedSfx, sfxLayersOf } from '../utils/sfx-utils';
import { BubbleVoiceService } from '../services/bubble-voice.service';
import { PanelDescriptionService } from '../services/panel-description.service';
import { panelDescriptionAssetId } from '../utils/panel-description-utils';
import { observePanelShown } from '../utils/panel-visibility';
import { shouldReduceMotion } from '../utils/animation-utils';
import { isPrintRender } from '../utils/widget-utils';

/** Video elements whose playback drives the clock: the ones rendered by video layers. */
const VIDEO_SELECTOR = 'pw-video-layer video';

@Directive({
  selector: '[pwBubbleClock]',
  standalone: true,
})
export class BubbleClockDirective implements OnChanges, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly voices = inject(BubbleVoiceService);
  private readonly descriptions = inject(PanelDescriptionService);

  /** The shown panel: its balloons, video layers and spoken description decide how the clock runs. */
  @Input('pwBubbleClock') panel: Pick<Panel, 'speechBubbles' | 'layers' | 'accessibility'> | null | undefined;

  /** Identity of the shown panel — a change restarts the clock. */
  @Input() pwBubbleClockKey = '';

  /**
   * Position of the panel in the reading order (page view): the spoken lines
   * of the panels shown together queue in this order. Unset: in the order
   * the panels were shown.
   */
  @Input() pwBubbleClockOrder: number | undefined;

  /** Reduced motion: every balloon at once. Unset: the OS preference. */
  @Input() pwBubbleClockReducedMotion: boolean | undefined;

  /** Hold the end state (e.g. the outgoing panel of a transition): every balloon at once. */
  @Input() pwBubbleClockStatic = false;

  /** False: wait at 0 and follow nothing. On: start from 0. Off again: pause where it is. */
  @Input() pwBubbleClockRunning = true;

  /** `pwBubbleClockRunning` as last applied. */
  private running = true;

  /** The clock the balloons of this panel wait on. */
  readonly clock = new BubbleClock();

  private signature: string | null = null;
  private readonly cleanups: (() => void)[] = [];
  private shown = false;
  /** Reported to PanelDescriptionService as shown: call to report it hidden. */
  private leaveDescription: (() => void) | null = null;
  /** The clock waits for the panel's description. */
  private waitsForDescription = false;

  ngOnChanges(): void {
    const signature = this.computeSignature();
    const runningChanged = this.pwBubbleClockRunning !== this.running;
    this.running = this.pwBubbleClockRunning;
    if (signature !== this.signature) {
      this.signature = signature;
      this.restart();
      return;
    }
    if (!runningChanged) return;
    if (this.running) {
      this.restart();
    } else {
      // Paused where it is: balloons that appeared stay, the rest wait.
      this.teardown();
      this.clock.pause();
    }
  }

  ngOnDestroy(): void {
    this.teardown();
    this.clock.dispose();
  }

  private computeSignature(): string {
    return [
      this.pwBubbleClockKey,
      this.pwBubbleClockOrder ?? '',
      this.pwBubbleClockStatic ? 's' : '',
      this.isReducedMotion() ? 'r' : '',
      hasTimedBubbles(this.panel) ? 't' : '',
      hasTimedSfx(this.panel) ? 'x' : '',
      sfxLayersOf(this.panel).length > 0 ? 'l' : '',
      hasVoicedBubbles(this.panel) ? 'v' : '',
      panelDescriptionAssetId(this.panel) ? 'd' : '',
      panelVideoLayerIds(this.panel).join(','),
    ].join('|');
  }

  private isReducedMotion(): boolean {
    return this.pwBubbleClockReducedMotion ?? shouldReduceMotion();
  }

  private restart(): void {
    this.teardown();
    this.clock.reset();
    this.descriptions.reset(this.pwBubbleClockKey);
    const timed = !this.isReducedMotion() && (hasTimedBubbles(this.panel) || hasTimedSfx(this.panel));
    const voiced = hasVoicedBubbles(this.panel);
    // Sound effects (schema 1.18) appear — with their entrance — when the panel
    // is shown, so a panel that has any keeps its clock following the panel.
    const lettered = !this.isReducedMotion() && sfxLayersOf(this.panel).length > 0;
    // A spoken description (schema 1.19) plays when the panel is shown.
    const described = panelDescriptionAssetId(this.panel) !== '';
    if (this.pwBubbleClockStatic || isPrintRender() || (!timed && !voiced && !lettered && !described)) {
      this.clock.finish();
      return;
    }
    // No timed balloon (or reduced motion): every balloon at once, but the
    // clock still follows the panel so its spoken lines play when it is shown.
    if (!timed) this.clock.markAllDue();
    // Not running yet: wait at 0 until the panel becomes current.
    if (!this.running) return;
    if (voiced && this.panel) {
      this.cleanups.push(this.voices.attach(this.pwBubbleClockKey, this.panel, this.clock, this.pwBubbleClockOrder));
    }
    const hasVideo = panelVideoLayerIds(this.panel).length > 0;
    this.zone.runOutsideAngular(() => (hasVideo ? this.followVideo() : this.followVisibility()));
  }

  private teardown(): void {
    while (this.cleanups.length) this.cleanups.pop()?.();
    this.shown = false;
    this.hideDescription();
  }

  /**
   * The panel is shown: report it to PanelDescriptionService (once per
   * showing). While the clock still stands at 0 it starts when the
   * description ends; otherwise it resumes now.
   */
  private startClock(): void {
    if (!this.leaveDescription && this.panel) {
      const fresh = this.clock.state === 'waiting';
      this.waitsForDescription = fresh;
      this.leaveDescription = this.descriptions.shown(
        this.pwBubbleClockKey,
        this.panel,
        fresh
          ? () => {
              this.waitsForDescription = false;
              this.clock.start();
            }
          : null
      );
      if (fresh) return;
    }
    if (!this.waitsForDescription) this.clock.start();
  }

  /** The panel is hidden (scrolled away, tab hidden): its description stops. */
  private hideDescription(): void {
    const leave = this.leaveDescription;
    this.leaveDescription = null;
    this.waitsForDescription = false;
    leave?.();
  }

  /** Video panel: run while one of the panel's videos plays. */
  private followVideo(): void {
    const onPlaying = (event: Event): void => {
      if (this.layerVideo(event)) this.startClock();
    };
    const onHold = (event: Event): void => {
      const video = this.layerVideo(event);
      if (!video) return;
      // The end of a pass is not a pause of the dialogue: a balloon timed
      // after the clip still appears (on the wall clock).
      if (event.type === 'pause' && video.ended) return;
      if (this.anotherVideoPlays(video)) return;
      this.clock.pause();
    };
    this.listen(this.host, 'playing', onPlaying);
    this.listen(this.host, 'pause', onHold);
    this.listen(this.host, 'waiting', onHold);
    // Re-armed while a video already plays (e.g. timed balloons were added).
    if (this.anotherVideoPlays(null)) this.startClock();
  }

  /** Image / widget panel: run while the panel is shown and the tab visible. */
  private followVisibility(): void {
    const stop = observePanelShown(this.host, (shown) => {
      this.shown = shown;
      this.syncVisibility();
    });
    this.cleanups.push(stop);
    if (typeof document !== 'undefined') {
      this.listen(document, 'visibilitychange', () => this.syncVisibility(), false);
    }
  }

  private syncVisibility(): void {
    const tabHidden = typeof document !== 'undefined' && document.hidden;
    if (this.shown && !tabHidden) {
      this.startClock();
    } else {
      this.hideDescription();
      this.clock.pause();
    }
  }

  /** The event's target when it is a video rendered by a video layer of this panel. */
  private layerVideo(event: Event): HTMLVideoElement | null {
    const target = event.target;
    if (typeof HTMLVideoElement === 'undefined' || !(target instanceof HTMLVideoElement)) return null;
    return target.closest('pw-video-layer') && this.host.contains(target) ? target : null;
  }

  /** Whether a layer video of this panel other than `except` is playing right now. */
  private anotherVideoPlays(except: HTMLVideoElement | null): boolean {
    const videos = Array.from(this.host.querySelectorAll<HTMLVideoElement>(VIDEO_SELECTOR));
    return videos.some((video) => video !== except && !video.paused && !video.ended && video.readyState > 2);
  }

  private listen(target: EventTarget, type: string, handler: (event: Event) => void, capture = true): void {
    target.addEventListener(type, handler, capture);
    this.cleanups.push(() => target.removeEventListener(type, handler, capture));
  }
}
