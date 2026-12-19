/**
 * The panel-description chunk: plays the spoken descriptions
 * (`Panel.accessibility.audioAssetId`, schema 1.19). Loaded on demand by
 * `PanelDescriptionService` the first time a reader turns Describe-panels on,
 * so works and readers that never do never download it.
 *
 * Like the other chunks (`utils/sfx-loader.ts`, `utils/sound-credits.ts`) it
 * may import from the rest of the library only what the public API exports;
 * this one imports nothing at run time: the service hands it what it needs
 * (`DescriptionHost`).
 *
 * - **Only the current panel** (`setCurrentPanel`) is described: in page and
 *   canvas view the other shown panels stay silent, and a panel that becomes
 *   current while shown is described then (its clock already runs).
 * - **A shown panel's clock waits** (`release`) while its description plays
 *   and starts when it ends, or at once when there is none to play.
 * - **Under it:** music and ambience are lowered by 6 dB (`DESCRIPTION_DUCK`)
 *   and the balloons' lines wait (`BubbleVoiceService.setHeld`); a line cut
 *   short is spoken again after the description.
 * - **Once:** a text panel's description is the take of its text block, which
 *   is a voice line too. While it plays, and when it has played, the Voices
 *   path leaves that line out; a take cut short is left to it again.
 * - **Leaving** the panel stops the description; it plays again when the
 *   panel is shown again. One that ended is not repeated until the panel is
 *   entered anew (`reset`).
 * - **The language** picks the take like a balloon's; switching it plays the
 *   current panel's description again in the new one (also when it had ended:
 *   the switch re-reads the panel, as it does the balloons' lines).
 * - It plays on the `description` bus, which the Voices toggle does not mute;
 *   Describe panels mutes it while off.
 *   A take refused before the first user gesture (autoplay policy) does not
 *   hold the panel: its clock starts, and the description plays on the gesture.
 */
import type { AudioEngineService } from './audio-engine.service';
import type { BubbleVoiceService } from './bubble-voice.service';
import type { PlayerStateService } from './player-state.service';
import type { UserGestureService } from './user-gesture.service';
import type { DescribablePanel } from '../utils/panel-description-utils';

/** Music and ambience under a spoken description: −6 dB. */
export const DESCRIPTION_DUCK = 0.5;

/** Fade applied when a description is cut short. */
export const DESCRIPTION_STOP_FADE_MS = 150;

/** Duck source name on the engine's buses. */
const DUCK_SOURCE = 'description';

/** A shown panel that may be described. */
export interface DescribedPanel {
  key: string;
  panel: DescribablePanel;
  /** Starts the panel's clock; set while the clock waits for the description. */
  release: (() => void) | null;
}

/** What the service hands the chunk. */
export interface DescriptionHost {
  readonly engine: AudioEngineService;
  readonly voices: BubbleVoiceService;
  readonly playerState: PlayerStateService;
  readonly gesture: UserGestureService;
  /** URL of the panel's description in `locale` (its own language or base language only), or null. */
  urlFor(panel: DescribablePanel, locale: string | undefined): string | null;
  /** The catalog id of the panel's description. */
  assetId(panel: DescribablePanel): string;
  /** The catalog item's `durationMs` (0 when unknown). */
  durationMs(panel: DescribablePanel): number;
  /** The key of the panel being described, null while silent. */
  speaking(key: string | null): void;
}

export class DescriptionPlayer {
  private enabled = false;
  private locale: string | undefined;
  private currentKey: string | undefined;

  /** Shown panels by key. */
  private readonly shownPanels = new Map<string, DescribedPanel>();
  /** Panels whose description ended since they were entered. */
  private readonly completed = new Set<string>();

  private speakingNow: { entry: DescribedPanel; trackId: string } | null = null;
  /** A description the autoplay policy refused before the first gesture. */
  private blocked: DescribedPanel | null = null;
  private seq = 0;
  private readonly unsubscribe: (() => void)[] = [];

  constructor(private readonly host: DescriptionHost) {
    this.locale = host.playerState.getLocale();
    // A language switch re-reads the current panel (as the balloons' lines
    // do): its description plays again in the new language.
    const locale = host.playerState.locale$.subscribe((next) => {
      if (next === this.locale) return;
      this.locale = next;
      const entry = this.speakingNow?.entry ?? (this.currentKey ? this.shownPanels.get(this.currentKey) : undefined);
      if (entry) {
        this.stop(DESCRIPTION_STOP_FADE_MS);
        this.completed.delete(entry.key);
        if (!this.tryPlay(entry)) this.release(entry);
      }
    });
    const gesture = host.gesture.userHasInteracted$.subscribe((interacted) => {
      if (interacted) this.onUserGesture();
    });
    this.unsubscribe.push(() => locale.unsubscribe(), () => gesture.unsubscribe());
  }

  /**
   * Take over the panels shown before the chunk arrived: the current one is
   * described when Describe-panels is (still) on, every other one goes on.
   */
  adopt(entries: Iterable<DescribedPanel>, currentKey: string | undefined, enabled: boolean): void {
    this.currentKey = currentKey;
    this.enabled = enabled;
    for (const entry of entries) {
      this.shownPanels.set(entry.key, entry);
      if (!this.tryPlay(entry)) this.release(entry);
    }
  }

  /** The reader's toggle. On: the current panel is described now. Off: a description stops and its panel goes on. */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.blocked = null;
      const entry = this.speakingNow?.entry;
      this.stop(DESCRIPTION_STOP_FADE_MS);
      if (entry) this.release(entry);
      return;
    }
    const current = this.currentKey ? this.shownPanels.get(this.currentKey) : undefined;
    if (current) {
      this.completed.delete(current.key);
      this.tryPlay(current);
    }
  }

  isSpeaking(): boolean {
    return this.speakingNow !== null;
  }

  /** The panel the reader is on: another panel's description stops; this one is described if shown and not yet. */
  setCurrentPanel(key: string | undefined): void {
    if (this.currentKey === key) return;
    this.currentKey = key;
    const entry = this.speakingNow?.entry;
    if (entry && entry.key !== key) {
      this.stop(DESCRIPTION_STOP_FADE_MS);
      this.release(entry);
    }
    const next = key ? this.shownPanels.get(key) : undefined;
    if (next && !this.speakingNow) this.tryPlay(next);
  }

  /** A panel is shown (see `PanelDescriptionService.shown`). */
  shown(key: string, panel: DescribablePanel, release: (() => void) | null): () => void {
    const previous = this.shownPanels.get(key);
    if (previous) this.hide(previous);
    const entry: DescribedPanel = { key, panel, release };
    this.shownPanels.set(key, entry);
    if (!this.tryPlay(entry)) this.release(entry);
    return () => this.hide(entry);
  }

  /** The panel is no longer shown: its description stops, its clock is not started. */
  hide(entry: DescribedPanel): void {
    if (this.shownPanels.get(entry.key) === entry) this.shownPanels.delete(entry.key);
    if (this.blocked === entry) this.blocked = null;
    if (this.speakingNow?.entry === entry) this.stop(DESCRIPTION_STOP_FADE_MS);
    entry.release = null;
  }

  /** The panel is entered anew: its description plays again. */
  reset(key: string): void {
    this.completed.delete(key);
  }

  /** How long the panel's description takes (ms; 0 when none would play). */
  descriptionMs(panel: DescribablePanel): number {
    return this.enabled && this.host.urlFor(panel, this.locale) ? this.host.durationMs(panel) : 0;
  }

  /** Stop and forget every panel. */
  stopAll(): void {
    this.blocked = null;
    this.stop(0);
    this.shownPanels.clear();
    this.completed.clear();
    this.currentKey = undefined;
  }

  dispose(): void {
    this.stopAll();
    while (this.unsubscribe.length) this.unsubscribe.pop()?.();
  }

  // ---------------------------------------------------------------------------

  /** Start the description of `entry` when it is due; false when it is not described now. */
  private tryPlay(entry: DescribedPanel): boolean {
    if (!this.enabled || entry.key !== this.currentKey || this.completed.has(entry.key)) return false;
    const url = this.host.urlFor(entry.panel, this.locale);
    if (!url) return false;
    const other = this.speakingNow?.entry;
    if (other && other !== entry) {
      this.stop(DESCRIPTION_STOP_FADE_MS);
      this.release(other);
    }
    this.play(entry, url);
    return true;
  }

  private play(entry: DescribedPanel, url: string): void {
    const { engine, voices, gesture } = this.host;
    const trackId = `description:${entry.key}:${this.seq++}`;
    const current = { entry, trackId };
    this.speakingNow = current;
    this.host.speaking(entry.key);
    voices.setHeld(true);
    voices.setDescribed(entry.key, this.host.assetId(entry.panel));
    this.duck(DESCRIPTION_DUCK);
    engine
      .play({
        id: trackId,
        url,
        role: 'description',
        loop: false,
        volume: 1,
        onEnded: () => {
          if (this.speakingNow !== current) return;
          this.completed.add(entry.key);
          this.stop(0, true);
          this.release(entry);
        },
      })
      .then(() => {
        // Cut short while it was still starting: the engine registers a track
        // only once it plays, so stop() could not stop it then.
        if (this.speakingNow !== current && engine.isActive(trackId)) {
          void engine.stop(trackId, DESCRIPTION_STOP_FADE_MS);
        }
      })
      .catch((error: unknown) => {
        if (this.speakingNow !== current) return;
        this.stop(0);
        const name = (error as { name?: string } | null)?.name;
        if ((name === 'NotAllowedError' || name === 'AbortError') && !gesture.hasInteracted()) {
          // Played on the first gesture; the panel does not wait for it.
          this.blocked = entry;
        } else {
          this.completed.add(entry.key);
        }
        this.release(entry);
      });
  }

  /** Stop the description being spoken (its panel's clock is not started). `ended`: it was spoken to its end. */
  private stop(fadeMs: number, ended = false): void {
    const current = this.speakingNow;
    if (!current) return;
    this.speakingNow = null;
    this.host.speaking(null);
    this.duck(1);
    if (!ended) this.host.voices.setDescribed(current.entry.key, '');
    this.host.voices.setHeld(false);
    if (this.host.engine.isActive(current.trackId)) {
      void this.host.engine.stop(current.trackId, fadeMs);
    }
  }

  /** Start the panel's clock if it waits. */
  private release(entry: DescribedPanel): void {
    const start = entry.release;
    entry.release = null;
    start?.();
  }

  private duck(factor: number): void {
    const rampMs = factor < 1 ? 250 : 400;
    this.host.engine.setRoleDuck('music', factor, rampMs, DUCK_SOURCE);
    this.host.engine.setRoleDuck('ambient', factor, rampMs, DUCK_SOURCE);
  }

  private onUserGesture(): void {
    const entry = this.blocked;
    this.blocked = null;
    if (entry && this.shownPanels.get(entry.key) === entry && !this.speakingNow) this.tryPlay(entry);
  }
}
