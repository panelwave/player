/**
 * The sound-effect chunk: the lettering engine (`utils/comic-sfx.ts`, synced
 * from the CMS editor) and `SfxLettering`, which draws one sound-effect layer
 * into the host element of `pw-sfx-layer`. Loaded on demand
 * (`utils/sfx-loader.ts`) — nothing here is part of the player's main bundle.
 *
 * This file may import from the rest of the library only what the public API
 * exports (see `sfx-loader.ts`); `pw-sfx-layer` hands in the rest
 * (`SfxLetteringEnv`).
 *
 * What costs time, and when it is paid:
 *
 * - **Layout** (`layoutSfx` measures the text letter by letter) runs when the
 *   word, the resolved style, the box, the language or a face of the style's
 *   font list changes — never for a clock transition, a scroll, a zoom or a
 *   change detection that changed nothing. What the SVG was laid out from is
 *   remembered as one key; the same key draws nothing.
 * - **A panel that is mounted but not shown** (page view, the working set of
 *   the canvas view) asks for its font and nothing else: the lettering is
 *   laid out when its panel is shown.
 * - **Fonts.** One listener on `document.fonts` serves every sound effect on
 *   the page. A face that arrives re-draws only the sound effects whose font
 *   list names its family, and the measure cache is dropped once.
 * - **Showing and hiding** touch the DOM only when the state changes. The
 *   entrance is a Web Animation on transform, opacity or clip: nothing of it
 *   stays on the element once it has played.
 */
import type { LocaleCode, Panel, PanelWaveManifest, SfxLayer } from '../../../types';
import type { BubbleClock } from '../../../utils/bubble-clock';
import {
  SFX_NOMINAL_SIZE, canvasSfxMeasure, clearSfxMeasureCache, layoutSfx, resolveSfxStyle, sfxLines, sfxPaintToSvgElement,
  type ResolvedSfxStyle, type SfxEnter,
} from '../../../utils/comic-sfx';
import { SFX_FONT_WAIT_MS, sfxLayersOf, sfxShowAtMs, sfxText } from '../../../utils/sfx-utils';
import { SFX_ENTER_CLASS, SFX_HIDDEN_CLASS } from './sfx-layer.component';

// The engine, for hosts that draw sound effects themselves (`loadSfxEngine()`).
export {
  DEFAULT_SFX_STYLE, SFX_ENTERS, SFX_NOMINAL_SIZE, SFX_STYLE_NAMES, SFX_STYLE_RANGES, canvasSfxMeasure, clearSfxMeasureCache,
  diffSfxStyle, layoutSfx, resolveSfxStyle, sanitizeSfxStyle, sfxNaturalSize, sfxPaintToSvg, sfxPaintToSvgElement,
} from '../../../utils/comic-sfx';

/** What `pw-sfx-layer` hands to its lettering. */
export interface SfxLetteringEnv {
  /** The loaded manifest: the SFX style sheet and the default language. */
  manifest(): PanelWaveManifest | null;
  /** The clock of the panel the layer is on; null without one (shown at once). */
  clock: BubbleClock | null;
  /** A static print render: everything shown at once, nothing waits for a face. */
  print(): boolean;
  /** The reader's reduced-motion preference, used when the layer's own input is unset. */
  reduceMotion(): boolean;
  /**
   * Stage mode, sound effects on cue: null = the panel clock decides (as in
   * the reader); false = the lettering waits for the presenter's click;
   * true = the click was given. Absent = null.
   */
  cue?(): boolean | null;
}

/** The inputs of `pw-sfx-layer`. */
export interface SfxLetteringInput {
  layer: SfxLayer;
  locale: LocaleCode;
  boxWidth: number;
  boxHeight: number;
  reducedMotion: boolean | undefined;
}

type Typography = NonNullable<NonNullable<PanelWaveManifest['settings']>['typography']>;

/** The resolved style of a layer: format default → work base → named style → the layer's own. */
export function sfxStyleOf(layer: Pick<SfxLayer, 'styleRef' | 'style'>, typography: Typography | null | undefined): ResolvedSfxStyle {
  const named = layer.styleRef ? typography?.sfxStyles?.[layer.styleRef] : undefined;
  return resolveSfxStyle(typography?.sfx_style, named, layer.style);
}

/** The accessible name: the layer's `alt` in the reader's language, else the word itself on one line. */
export function sfxAccessibleName(layer: Pick<SfxLayer, 'alt'>, word: string, locale: LocaleCode, defaultLocale: LocaleCode | undefined): string {
  return sfxText(layer.alt, locale, defaultLocale) || word.replace(/\s+/g, ' ').trim();
}

// ── Fonts: one listener for every sound effect on the page ────────────────

/** A sound effect that wants to know when a face of its font list arrives. */
export interface SfxFontListener {
  /** The families of the style's font list, lower case, unquoted. */
  readonly families: readonly string[];
  fontsArrived(): void;
}

const fontListeners = new Set<SfxFontListener>();
/** Faces whose arrival has been passed on already (a load is reported twice: by its promise and by `loadingdone`). */
const announced = new WeakSet<FontFace>();

function fontSet(): FontFaceSet | null {
  return typeof document !== 'undefined' && document.fonts ? document.fonts : null;
}

const familyKey = (family: string): string => family.trim().replace(/^["']|["']$/g, '').toLowerCase();

/** The families of a CSS font list, as `SfxFontListener.families` wants them. */
export function sfxFontFamilies(fontFamily: string): string[] {
  return fontFamily.split(',').map(familyKey).filter(Boolean);
}

const onLoadingDone = (event: Event): void => announceSfxFonts((event as FontFaceSetLoadEvent).fontfaces);

function watchSfxFonts(listener: SfxFontListener): void {
  if (!fontListeners.size) {
    // Nobody listened for a while: a face may have arrived unnoticed.
    clearSfxMeasureCache();
    fontSet()?.addEventListener?.('loadingdone', onLoadingDone);
  }
  fontListeners.add(listener);
}

function unwatchSfxFonts(listener: SfxFontListener): void {
  if (fontListeners.delete(listener) && !fontListeners.size) fontSet()?.removeEventListener?.('loadingdone', onLoadingDone);
}

/**
 * Faces have arrived: the measure cache holds the numbers of their fallback
 * and is dropped, and the sound effects lettered in them are laid out again
 * — only those. Without a list of faces (a browser that does not say which)
 * every sound effect is.
 */
export function announceSfxFonts(faces: readonly FontFace[] | null | undefined): void {
  let families: Set<string> | null = null;
  if (faces) {
    families = new Set();
    for (const face of faces) {
      if (announced.has(face)) continue;
      announced.add(face);
      families.add(familyKey(face.family));
    }
    if (!families.size) return;
  }
  clearSfxMeasureCache();
  for (const listener of Array.from(fontListeners)) {
    if (!families || listener.families.some((family) => families.has(family))) listener.fontsArrived();
  }
}

/** Faces and words already asked for ahead of time (`requestSfxFonts`). */
const requestedAhead = new Set<string>();

/**
 * Ask the browser for the faces the sound effects of `panels` are lettered
 * in, before the panels are shown. A face is asked for once per word; one the
 * browser has, or a family nobody declared, costs a `check()`.
 */
export function requestSfxFonts(
  panels: readonly (Pick<Panel, 'layers'> | null | undefined)[],
  manifest: PanelWaveManifest | null | undefined,
  locale: LocaleCode,
): void {
  const fonts = fontSet();
  if (!fonts || typeof fonts.load !== 'function') return;
  const typography = manifest?.settings?.typography;
  const defaultLocale = manifest?.meta?.default_locale;
  for (const panel of panels) {
    for (const layer of sfxLayersOf(panel)) {
      const style = sfxStyleOf(layer, typography);
      const word = sfxLines(sfxText(layer.text, locale, defaultLocale), style).join(' ');
      if (!word) continue;
      const spec = `${SFX_NOMINAL_SIZE}px ${style.fontFamily}`;
      const key = `${spec}|${word}`;
      if (requestedAhead.has(key)) continue;
      if (requestedAhead.size > 500) requestedAhead.clear();
      requestedAhead.add(key);
      try {
        if (!fonts.check(spec, word)) fonts.load(spec, word).then(announceSfxFonts, () => undefined);
      } catch {
        // A font list the browser cannot parse: the lettering falls back when it is drawn.
      }
    }
  }
}

// ── Entrances ─────────────────────────────────────────────────────────────

const POP = 'cubic-bezier(0.2, 1.4, 0.4, 1)';
const SLAM = 'cubic-bezier(0.2, 0.9, 0.3, 1)';

/**
 * The entrances (`SfxStyle.enter`), played once when a sound effect appears.
 * Transform, opacity and clip only, so they run on the compositor. The easing
 * stands on each step, as the timing function of a CSS animation does.
 */
export const SFX_ENTRANCES: Readonly<Record<Exclude<SfxEnter, 'none'>, Keyframe[]>> = {
  pop: [
    { transform: 'scale(0.55)', opacity: 0, easing: POP },
    { transform: 'scale(1.1)', opacity: 1, offset: 0.6, easing: POP },
    { transform: 'scale(1)', opacity: 1 },
  ],
  slam: [
    { transform: 'scale(1.9)', opacity: 0, easing: SLAM },
    { transform: 'scale(0.94)', opacity: 1, offset: 0.55, easing: SLAM },
    { transform: 'scale(1)', opacity: 1 },
  ],
  shake: [
    { transform: 'translate(0, 0)', opacity: 0 },
    { transform: 'translate(-5%, 2%)', opacity: 1, offset: 0.1 },
    { transform: 'translate(4%, -2%)', offset: 0.25 },
    { transform: 'translate(-3%, 1.5%)', offset: 0.4 },
    { transform: 'translate(2.5%, -1%)', offset: 0.55 },
    { transform: 'translate(-1.5%, 0.5%)', offset: 0.7 },
    { transform: 'translate(1%, 0)', offset: 0.85 },
    { transform: 'translate(0, 0)', opacity: 1 },
  ],
  fade: [{ opacity: 0, easing: 'ease-out' }, { opacity: 1 }],
  // The lettering may reach a little outside its box (a blur): the wipe starts and ends beyond it.
  wipe: [{ clipPath: 'inset(-20% 120% -20% -20%)', easing: 'ease-out' }, { clipPath: 'inset(-20% -20% -20% -20%)' }],
};

// ── One layer ─────────────────────────────────────────────────────────────

let serial = 0;

/** What a layer letters right now, resolved from its inputs. */
interface SfxPlan {
  text: string;
  style: ResolvedSfxStyle;
  /** The word as lettered, on one line: what the face is asked for, and the fallback name. */
  word: string;
  label: string;
  /** Everything the layout depends on. */
  key: string;
}

/**
 * The lettering of one sound-effect layer in the host element of
 * `pw-sfx-layer`:
 *
 * - **Box.** `boxWidth × boxHeight` is the layer's box in reference units —
 *   the SVG's user space.
 * - **Fonts.** The face is asked from the browser before measuring. Until it
 *   is there the lettering stays hidden, for at most SFX_FONT_WAIT_MS; then
 *   it is drawn in the fallback face and drawn again when the font arrives.
 * - **Time.** `showAtMs` waits on the panel's clock. When due the lettering
 *   appears with its style's entrance; print, static copies and reduced
 *   motion show it at once. A restart of the clock hides it again.
 * - **Cue.** In a live reading with sound effects on cue, the presenter's
 *   click is the moment instead (`env.cue`, `cueChanged()`): the lettering
 *   waits for it, appears with its entrance and hides again when the
 *   presenter steps back.
 *
 * Runs outside the Angular zone and touches the DOM directly.
 */
export class SfxLettering implements SfxFontListener {
  private readonly uid = `pwsfx${++serial}`;
  private readonly subscription: { unsubscribe(): void } | null = null;
  private input: SfxLetteringInput | null = null;
  private plan: SfxPlan | null = null;
  families: string[] = [];
  private fontList = '';
  /** Counts the arrivals of a face of this font list: part of the layout key. */
  private fontEpoch = 0;
  /** Font request already made for this face and text ("spec|text"). */
  private requested = '';
  /** The face and text the browser last reported ready, when the layer was resolved. */
  private readyFor = '';
  /** The lettering may be drawn although its face is not there (the wait is over). */
  private fontWaitOver = false;
  private fontPending = false;
  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  private fontTimer: ReturnType<typeof setTimeout> | null = null;
  private revealed = false;
  private destroyed = false;
  /** The key the SVG in the host was laid out from; '' while nothing has been laid out. */
  private drawnKey = '';
  private markup = '';
  private hidden: boolean | null = null;
  /** The entrance that is playing, with the class that marks it on the host. */
  private entrance: { animation: Animation; marker: string } | null = null;

  constructor(private readonly host: HTMLElement, private readonly env: SfxLetteringEnv) {
    if (env.clock) {
      this.subscription = env.clock.changes$.subscribe((state) => {
        // The panel is shown again: the lettering waits for its time again.
        if (state === 'waiting') this.revealed = false;
        this.apply(true);
      });
    }
    watchSfxFonts(this);
  }

  /** The inputs of the layer changed (or are set for the first time). */
  update(input: SfxLetteringInput): void {
    if (this.destroyed) return;
    this.input = input;
    this.resolve();
    this.apply(false);
  }

  /** Stage, sound effects on cue: this layer's cue may have changed — a click given now is its moment. */
  cueChanged(): void {
    if (this.destroyed || !this.input) return;
    this.apply(true, true);
  }

  /** A face of this layer's font list arrived: measure and draw again. */
  fontsArrived(): void {
    if (this.destroyed || !this.input) return;
    this.fontEpoch++;
    this.resolve();
    this.apply(false);
  }

  /** The resolved style of the layer as it is drawn. */
  resolvedStyle(): ResolvedSfxStyle | null {
    return this.plan?.style ?? null;
  }

  destroy(): void {
    this.destroyed = true;
    this.subscription?.unsubscribe();
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.revealTimer = this.fontTimer = null;
    this.clearEntrance();
    unwatchSfxFonts(this);
  }

  /** Inputs → what to letter. Asks for the face; measures nothing. */
  private resolve(): void {
    const input = this.input as SfxLetteringInput;
    const manifest = this.env.manifest();
    const defaultLocale = manifest?.meta?.default_locale;
    const layer = input.layer;
    const style = sfxStyleOf(layer, manifest?.settings?.typography);
    const text = sfxText(layer.text, input.locale, defaultLocale);
    const word = sfxLines(text, style).join(' ');
    const label = sfxAccessibleName(layer, word, input.locale, defaultLocale);
    const key = JSON.stringify([text, layer.fit, layer.id, input.boxWidth, input.boxHeight, label, this.fontEpoch, style]);
    this.plan = { text, style, word, label, key };
    if (style.fontFamily !== this.fontList) {
      this.fontList = style.fontFamily;
      this.families = sfxFontFamilies(style.fontFamily);
    }
    if (word) this.ensureFont(style, word);
    else this.fontPending = false;
  }

  /** Lay the lettering out and put its SVG into the host — unless it is there already. */
  private draw(): void {
    const plan = this.plan as SfxPlan;
    const input = this.input as SfxLetteringInput;
    if (plan.key === this.drawnKey) return;
    this.drawnKey = plan.key;
    const paint = layoutSfx({
      text: plan.text, style: plan.style, width: input.boxWidth, height: input.boxHeight, fit: input.layer.fit,
      seed: String(input.layer.id ?? ''), measure: canvasSfxMeasure,
    });
    const markup = paint.empty ? '' : sfxPaintToSvgElement(paint, this.uid, plan.label);
    if (markup !== this.markup) {
      this.markup = markup;
      if (markup) this.host.innerHTML = markup;
      else this.host.replaceChildren();
    }
    this.host.dataset['enter'] = plan.style.enter;
  }

  /**
   * Ask the browser for the face. `document.fonts.check` is true for a face
   * that is loaded — and for a family nobody declared, which then simply is
   * the fallback; both may be drawn at once.
   */
  private ensureFont(style: ResolvedSfxStyle, word: string): void {
    const fonts = fontSet();
    if (!fonts || typeof fonts.check !== 'function') {
      this.fontPending = false;
      return;
    }
    const print = this.env.print();
    const spec = `${SFX_NOMINAL_SIZE}px ${style.fontFamily}`;
    let ready = true;
    try {
      ready = fonts.check(spec, word);
    } catch {
      ready = true;
    }
    this.fontPending = !ready && !this.fontWaitOver && !print;
    const key = `${spec}|${word}`;
    if (ready) this.readyFor = key;
    if (ready || this.requested === key) return;
    this.requested = key;
    this.fontWaitOver = false;
    this.fontPending = !print;
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.fontTimer = setTimeout(() => {
      this.fontTimer = null;
      this.fontWaitOver = true;
      this.fontPending = false;
      this.apply(false);
    }, SFX_FONT_WAIT_MS);
    fonts.load(spec, word).then(
      (faces) => {
        if (this.destroyed) return;
        announceSfxFonts(faces);
        // The announcement did not reach this layer (a family spelled another way): draw again all the same.
        if (this.requested === key && this.readyFor !== key) this.fontsArrived();
      },
      () => undefined,
    );
  }

  /**
   * Show or hide the lettering for the clock's time and schedule the reveal
   * still to come. `fromClock`: called for a clock transition, so a reveal
   * that happens now is the moment the sound effect appears — it plays its
   * entrance. `cueMoment`: called for a cue change (stage), the same for a
   * lettering on cue.
   */
  private apply(fromClock: boolean, cueMoment = false): void {
    if (this.destroyed || !this.plan || !this.input) return;
    if (this.revealTimer !== null) {
      clearTimeout(this.revealTimer);
      this.revealTimer = null;
    }
    const clock = this.env.clock;
    const print = this.env.print();
    // Stage, sound effects on cue: the presenter's click is the moment, not the clock.
    const cue = print ? null : (this.env.cue?.() ?? null);
    // Without a clock, in print and on a finished clock (static copy, reduced
    // motion, nothing timed): shown. Otherwise the panel has to be shown first.
    const timeless = !clock || print || clock.state === 'done';
    const started = timeless || clock.state === 'running' || clock.state === 'paused';
    // The layout waits for the panel to be shown; once drawn, the SVG follows its inputs.
    if (started || this.drawnKey || cue === true) this.draw();

    if (cue === false) {
      // Waits for its click; shown again later, it plays its entrance anew.
      this.revealed = false;
      this.setHidden(true);
      return;
    }
    const showAt = sfxShowAtMs(this.input.layer);
    const due = cue === true || timeless || (started && (clock.allDue || clock.elapsed() + 1 >= showAt));
    if (!due) {
      this.setHidden(true);
      if (clock && clock.state === 'running') {
        const wait = Math.max(0, showAt - clock.elapsed());
        this.revealTimer = setTimeout(() => {
          this.revealTimer = null;
          this.apply(true);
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
    // On cue the click is the moment (a panel entered with its cues given shows them still).
    const moment = cue === true ? cueMoment : !timeless && (fromClock || clock?.state === 'running');
    if (first && moment) this.playEntrance();
  }

  private setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.host.classList.toggle(SFX_HIDDEN_CLASS, hidden);
    if (hidden) {
      this.host.setAttribute('aria-hidden', 'true');
      // Hidden, the entrance is over: the next time the lettering appears it starts anew.
      this.clearEntrance();
    } else {
      this.host.removeAttribute('aria-hidden');
    }
  }

  /**
   * Play the style's entrance. Not for readers who asked for less motion —
   * by the player's setting or by their system's.
   */
  private playEntrance(): void {
    const style = (this.plan as SfxPlan).style;
    this.clearEntrance();
    if (style.enter === 'none' || typeof this.host.animate !== 'function') return;
    if ((this.input as SfxLetteringInput).reducedMotion || this.env.reduceMotion()) return;
    const marker = `${SFX_ENTER_CLASS}${style.enter}`;
    const animation = this.host.animate(SFX_ENTRANCES[style.enter], { duration: style.enterMs });
    const entrance = (this.entrance = { animation, marker });
    this.host.classList.add(marker);
    animation.onfinish = () => {
      if (this.entrance !== entrance) return;
      this.entrance = null;
      this.host.classList.remove(marker);
    };
  }

  /** Stop the entrance that is playing (the lettering stands as drawn) and take its marker off. */
  private clearEntrance(): void {
    const entrance = this.entrance;
    if (!entrance) return;
    this.entrance = null;
    entrance.animation.onfinish = null;
    entrance.animation.cancel();
    this.host.classList.remove(entrance.marker);
  }
}
