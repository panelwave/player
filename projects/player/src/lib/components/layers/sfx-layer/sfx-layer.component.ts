/**
 * Sound-effect layer (schema 1.18 `SfxLayer`).
 *
 * Draws the lettering of a sound effect with the engine the CMS editor uses
 * (`utils/comic-sfx.ts`, synced from there): style cascade → layout fitted to
 * the layer box → SVG. The component owns nothing but the DOM of its host:
 *
 * - **Box.** `boxWidth × boxHeight` is the layer's box in reference units —
 *   the SVG's user space. The layer renderer sizes the wrapper in percent of
 *   the panel, so the lettering scales with the artwork.
 * - **Fonts.** The face is asked from the browser before measuring. Until it
 *   is there the lettering stays hidden, for at most SFX_FONT_WAIT_MS; then
 *   it is drawn in the fallback face and drawn again when the font arrives.
 * - **Time.** `showAtMs` waits on the panel's clock (`BubbleClockDirective` on
 *   the panel host). When due the lettering appears with its style's
 *   entrance; print, static copies and reduced motion show it at once. A
 *   restart of the clock (the panel is shown again) hides it again.
 *
 * The sound of a sound effect is not played here: `PanelAudioService` starts
 * it for the current panel, like every other panel sound.
 *
 * Everything runs outside the Angular zone and touches the DOM directly.
 */
import {
  ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewEncapsulation, inject,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import type { LocaleCode, SfxLayer } from '../../../types';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { ManifestService } from '../../../services/manifest.service';
import { shouldReduceMotion } from '../../../utils/animation-utils';
import {
  SFX_NOMINAL_SIZE, canvasSfxMeasure, clearSfxMeasureCache, layoutSfx, resolveSfxStyle, sfxLines, sfxPaintToSvgElement,
  type ResolvedSfxStyle,
} from '../../../utils/comic-sfx';
import { SFX_FONT_WAIT_MS, sfxAccessibleName, sfxShowAtMs, sfxText } from '../../../utils/sfx-utils';
import { isPrintRender } from '../../../utils/widget-utils';

let serial = 0;

/** Class of the host while the lettering waits for its time or its font. */
export const SFX_HIDDEN_CLASS = 'pw-sfx-hidden';
/** Class prefix of a running entrance (`pw-sfx-enter-pop`, …). */
export const SFX_ENTER_CLASS = 'pw-sfx-enter-';

@Component({
  selector: 'pw-sfx-layer',
  standalone: true,
  template: '',
  styleUrls: ['./sfx-layer.component.css'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pw-sfx-layer' },
})
export class SfxLayerComponent implements OnChanges, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly manifestService = inject(ManifestService);
  private readonly clockHost = inject(BubbleClockDirective, { optional: true });

  @Input({ required: true }) layer!: SfxLayer;

  @Input() locale: LocaleCode = 'en-US';

  /** The layer's box in reference units: the space the lettering is fitted to. */
  @Input() boxWidth = 0;
  @Input() boxHeight = 0;

  /** Reduced motion: no entrance. Unset: the OS preference. */
  @Input() reducedMotion: boolean | undefined;

  private readonly uid = `pwsfx${++serial}`;
  private clockSubscription: Subscription | null = null;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private fontTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onFontsLoaded = (): void => {
    clearSfxMeasureCache();
    this.draw();
  };
  private listeningForFonts = false;
  /** Font request already made for this face and text ("spec|text"). */
  private requested = '';
  /** The lettering may be drawn although its face is not there (the wait is over). */
  private fontWaitOver = false;
  private fontPending = false;
  private revealed = false;
  private destroyed = false;

  ngOnChanges(): void {
    if (!this.clockSubscription && this.clockHost) {
      this.clockSubscription = this.clockHost.clock.changes$.subscribe((state) => {
        // The panel is shown again: the lettering waits for its time again.
        if (state === 'waiting') this.revealed = false;
        this.applyClock(true);
      });
    }
    this.zone.runOutsideAngular(() => this.draw());
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clockSubscription?.unsubscribe();
    this.clearTimers();
    if (this.listeningForFonts && typeof document !== 'undefined') {
      document.fonts?.removeEventListener?.('loadingdone', this.onFontsLoaded);
    }
  }

  /** Resolved style of this layer: format default → work base → named style → the layer's own. */
  resolveStyle(): ResolvedSfxStyle {
    const typography = this.manifestService.getManifest()?.settings?.typography;
    const named = this.layer.styleRef ? typography?.sfxStyles?.[this.layer.styleRef] : undefined;
    return resolveSfxStyle(typography?.sfx_style, named, this.layer.style);
  }

  private draw(): void {
    if (this.destroyed) return;
    const style = this.resolveStyle();
    const defaultLocale = this.manifestService.getManifest()?.meta?.default_locale;
    const text = sfxText(this.layer.text, this.locale, defaultLocale);
    const paint = layoutSfx({
      text, style, width: this.boxWidth, height: this.boxHeight, fit: this.layer.fit, seed: String(this.layer.id ?? ''), measure: canvasSfxMeasure,
    });
    if (paint.empty) {
      this.host.replaceChildren();
      return;
    }
    const word = sfxLines(text, style).join(' ');
    this.host.innerHTML = sfxPaintToSvgElement(paint, this.uid, sfxAccessibleName(this.layer, word, this.locale, defaultLocale));
    this.host.style.setProperty('--pw-sfx-enter-ms', `${style.enterMs}ms`);
    this.host.dataset['enter'] = style.enter;
    this.ensureFont(style, word);
    this.applyClock(false);
  }

  /**
   * Ask the browser for the face. `document.fonts.check` is true for a face
   * that is loaded — and for a family nobody declared, which then simply is
   * the fallback; both may be drawn at once.
   */
  private ensureFont(style: ResolvedSfxStyle, word: string): void {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts || typeof fonts.check !== 'function') {
      this.fontPending = false;
      return;
    }
    if (!this.listeningForFonts) {
      this.listeningForFonts = true;
      fonts.addEventListener?.('loadingdone', this.onFontsLoaded);
    }
    const spec = `${SFX_NOMINAL_SIZE}px ${style.fontFamily}`;
    let ready = true;
    try {
      ready = fonts.check(spec, word);
    } catch {
      ready = true;
    }
    this.fontPending = !ready && !this.fontWaitOver && !isPrintRender();
    const key = `${spec}|${word}`;
    if (ready || this.requested === key) return;
    this.requested = key;
    this.fontWaitOver = false;
    this.fontPending = !isPrintRender();
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.fontTimer = setTimeout(() => {
      this.fontTimer = null;
      this.fontWaitOver = true;
      this.fontPending = false;
      this.applyClock(false);
    }, SFX_FONT_WAIT_MS);
    void fonts.load(spec, word).then(
      () => { if (!this.destroyed && this.requested === key) this.onFontsLoaded(); },
      () => undefined,
    );
  }

  /**
   * Show or hide the lettering for the clock's time and schedule the reveal
   * still to come. `fromClock`: called for a clock transition, so a reveal
   * that happens now is the moment the sound effect appears — it plays its
   * entrance.
   */
  private applyClock(fromClock: boolean): void {
    if (this.destroyed) return;
    if (this.revealTimer !== null) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }
    const clock = this.clockHost?.clock ?? null;
    const showAt = sfxShowAtMs(this.layer);
    // Without a clock, in print and on a finished clock (static copy, reduced
    // motion, nothing timed): shown. Otherwise the panel has to be shown first.
    const timeless = !clock || isPrintRender() || clock.state === 'done';
    const started = timeless || clock.state === 'running' || clock.state === 'paused';
    const due = timeless || (started && (clock.allDue || clock.elapsed() + 1 >= showAt));

    if (!due) {
      this.setHidden(true);
      if (clock && clock.state === 'running') {
        const wait = Math.max(0, showAt - clock.elapsed());
        this.revealTimer = setTimeout(() => {
          this.revealTimer = null;
          this.applyClock(true);
        }, wait);
      }
      return;
    }
    if (this.fontPending) {
      this.setHidden(true);
      return;
    }
    const first = !this.revealed;
    this.revealed = true;
    this.setHidden(false);
    if (first && !timeless && (fromClock || clock?.state === 'running')) this.playEntrance();
  }

  private setHidden(hidden: boolean): void {
    this.host.classList.toggle(SFX_HIDDEN_CLASS, hidden);
    if (hidden) this.host.setAttribute('aria-hidden', 'true');
    else this.host.removeAttribute('aria-hidden');
  }

  private playEntrance(): void {
    const enter = this.host.dataset['enter'] ?? 'none';
    if (enter === 'none' || (this.reducedMotion ?? shouldReduceMotion())) return;
    for (const name of Array.from(this.host.classList)) {
      if (name.startsWith(SFX_ENTER_CLASS)) this.host.classList.remove(name);
    }
    // Restart the animation when the same entrance plays again.
    void this.host.offsetWidth;
    this.host.classList.add(`${SFX_ENTER_CLASS}${enter}`);
  }

  private clearTimers(): void {
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.revealTimer = this.fontTimer = null;
  }
}
