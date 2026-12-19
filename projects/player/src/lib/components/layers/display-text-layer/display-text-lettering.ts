/**
 * The text block chunk: the engine (`utils/display-text.ts`, synced from the
 * CMS editor) and `DisplayTextLettering`, which draws one text block into the
 * host element of `pw-display-text-layer`. Loaded on demand
 * (`utils/display-text-loader.ts`) — nothing here is part of the player's
 * main bundle.
 *
 * This file may import from the rest of the library only what the public API
 * exports (see `display-text-loader.ts`); `pw-display-text-layer` hands in
 * the rest (`DisplayTextEnv`).
 *
 * What costs time, and when it is paid:
 *
 * - **Layout** runs when the words, the resolved style, the box, the language
 *   or a face of the style changes. What the SVG was laid out from is
 *   remembered as one key; the same key draws nothing. A text panel's block
 *   follows its host's size through a `ResizeObserver` and is set again only
 *   when the box changed by more than 1 px.
 * - **Fonts.** The faces of the style (and the emphasis faces of marked text)
 *   are asked for before measuring; one listener on `document.fonts` serves
 *   every text block on the page. A face that arrives re-sets only the blocks
 *   set in its family.
 * - **The accessible copy** is rebuilt only when the words change.
 */
import type { DisplayTextLayer, LocaleCode, PanelWaveManifest } from '../../../types';
import type { PanelEntranceState } from '../../../directives/panel-animation.directive';
import {
  canvasDisplayMeasure, clearDisplayMeasureCache, displayBlocks, displayFontSpecs, displayPaintToSvgElement, displayPlainText,
  layoutDisplayText, resolveDisplayBlockStyle,
  type DisplayBlock, type DisplayEnter, type DisplayPaint, type DisplayPurpose, type ResolvedDisplayStyle,
} from '../../../utils/display-text';
import { parseBalloonText } from '../../../utils/balloon-markup';
import { SFX_FONT_WAIT_MS } from '../../../utils/sfx-utils';
import { displayPlaceholderValues, displayTextsFor } from '../../../utils/text-panel';
import { DISPLAY_TEXT_WAITING_CLASS } from './display-text-layer.component';

/** What `pw-display-text-layer` hands to its lettering. */
export interface DisplayTextEnv {
  /** The loaded manifest: the sheet, the default language, the chapters and the work's title. */
  manifest(): PanelWaveManifest | null;
  /** The chapter of the panel the block is on (placeholders); null when unknown. */
  chapterId(): string | null;
  /** The panel's entrances (PanelAnimationDirective); null without one: the end state at once. */
  entrance: { state(): PanelEntranceState; watch(listener: () => void): () => void } | null;
  /** A static print render: the end state at once, nothing waits for a face. */
  print(): boolean;
  /** The reader's reduced-motion preference, used when the layer's own input is unset. */
  reduceMotion(): boolean;
  /** The URL and natural size of a ground picture for a box `widthPx` wide; null when the catalog has none. */
  groundImage(assetId: string, widthPx: number): { href: string; width: number; height: number } | null;
}

/** The inputs of `pw-display-text-layer`. */
export interface DisplayTextInput {
  layer: DisplayTextLayer;
  locale: LocaleCode;
  boxWidth: number;
  boxHeight: number;
  fill: boolean;
  reducedMotion: boolean | undefined;
}

type Typography = NonNullable<NonNullable<PanelWaveManifest['settings']>['typography']>;

/**
 * The resolved style of a block: format default → work base → named design →
 * the block's own. `hasBox`: not a text panel's block — its ground is
 * transparent unless a level names `groundOpacity`, and its box is the size
 * limit instead of the design's `maxUnit`.
 */
export function displayStyleOf(
  layer: Pick<DisplayTextLayer, 'styleRef' | 'style'>,
  typography: Typography | null | undefined,
  hasBox = false,
): ResolvedDisplayStyle {
  const named = layer.styleRef ? typography?.displayStyles?.[layer.styleRef] : undefined;
  return resolveDisplayBlockStyle(hasBox, typography?.display_style, named, layer.style);
}

// ── The accessible copy (concept §18) ─────────────────────────────────────

/** Purposes whose kicker and title are one heading. */
const HEADING_PURPOSES: ReadonlySet<string> = new Set<DisplayPurpose>(['chapter', 'part', 'end']);

/** The runs of a text as text nodes, `<strong>` and `<em>` (built with textContent, never as markup). */
function appendRuns(parent: HTMLElement, text: string): void {
  const doc = parent.ownerDocument;
  for (const run of parseBalloonText(text.replace(/\u00ad/g, ''))) {
    if (!run.text) continue;
    let node: Node = doc.createTextNode(run.text);
    if (run.italic) {
      const em = doc.createElement('em');
      em.appendChild(node);
      node = em;
    }
    if (run.bold) {
      const strong = doc.createElement('strong');
      strong.appendChild(node);
      node = strong;
    }
    parent.appendChild(node);
  }
}

function element(parent: HTMLElement, tag: string, text?: string): HTMLElement {
  const el = parent.ownerDocument.createElement(tag);
  if (text !== undefined) appendRuns(el, text);
  parent.appendChild(el);
  return el;
}

/**
 * The words of a block for screen readers, in stacking order with the
 * placeholders resolved: chapter, part and end — the kicker and the title as
 * one heading (*Chapter 3: The Storm*), the rest as paragraphs; a quote — the
 * body in a `<blockquote>` with the attribution in its `<footer>`; any other
 * purpose — paragraphs. The numeral (`number`) is a graphic element and is
 * left out unless it is all the block says.
 */
export function buildDisplayCopy(container: HTMLElement, blocks: readonly DisplayBlock[], purpose: DisplayPurpose | undefined): void {
  container.replaceChildren();
  const shown = blocks.length > 1 ? blocks.filter((block) => block.role !== 'number') : blocks.slice();
  const text = (role: string) => shown.find((block) => block.role === role)?.text;

  if (purpose && HEADING_PURPOSES.has(purpose) && (text('kicker') || text('title'))) {
    const heading = element(container, 'div');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    const kicker = text('kicker');
    const title = text('title');
    if (kicker) appendRuns(heading, kicker);
    if (kicker && title) heading.appendChild(container.ownerDocument.createTextNode(/[:.!?…]\s*$/.test(kicker) ? ' ' : ': '));
    if (title) appendRuns(heading, title);
    for (const block of shown) if (block.role !== 'kicker' && block.role !== 'title') element(container, 'p', block.text);
    return;
  }

  if (purpose === 'quote' && text('body')) {
    let quote: HTMLElement | null = null;
    for (const block of shown) {
      if (block.role === 'body') {
        quote = element(container, 'blockquote');
        element(quote, 'p', block.text);
      } else if (block.role === 'attribution' && quote) {
        element(quote, 'footer', block.text);
      } else {
        element(container, 'p', block.text);
      }
    }
    return;
  }

  for (const block of shown) element(container, 'p', block.text);
}

// ── Fonts: one listener for every text block on the page ──────────────────

const fontListeners = new Set<DisplayTextLettering>();
const announced = new WeakSet<FontFace>();

function fontSet(): FontFaceSet | null {
  return typeof document !== 'undefined' && document.fonts ? document.fonts : null;
}

const familyKey = (family: string): string => family.trim().replace(/^["']|["']$/g, '').toLowerCase();

/** The families named by CSS `font` shorthands (`italic 700 100px 'Crimson Text', serif`). */
export function displayFontFamilies(specs: readonly string[]): string[] {
  const out = new Set<string>();
  for (const spec of specs) {
    const list = spec.replace(/^.*?\d+(?:\.\d+)?px\s+/, '');
    for (const family of list.split(',')) {
      const key = familyKey(family);
      if (key) out.add(key);
    }
  }
  return Array.from(out);
}

const onLoadingDone = (event: Event): void => announceDisplayFonts((event as FontFaceSetLoadEvent).fontfaces);

function watchFonts(listener: DisplayTextLettering): void {
  if (!fontListeners.size) {
    // Nobody listened for a while: a face may have arrived unnoticed.
    clearDisplayMeasureCache();
    fontSet()?.addEventListener?.('loadingdone', onLoadingDone);
  }
  fontListeners.add(listener);
}

function unwatchFonts(listener: DisplayTextLettering): void {
  if (fontListeners.delete(listener) && !fontListeners.size) fontSet()?.removeEventListener?.('loadingdone', onLoadingDone);
}

/**
 * Faces have arrived: the measure cache holds the numbers of their fallback
 * and is dropped, and the blocks set in them are set again — only those.
 * Without a list of faces every block is.
 */
export function announceDisplayFonts(faces: readonly FontFace[] | null | undefined): void {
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
  clearDisplayMeasureCache();
  for (const listener of Array.from(fontListeners)) {
    if (!families || listener.families.some((family) => families.has(family))) listener.fontsArrived();
  }
}

// ── Entrances ─────────────────────────────────────────────────────────────

/** Share of a line's duration after which the next line of the `lines` entrance starts. */
const LINE_STAGGER = 0.5;

/**
 * The keyframes of an entrance for one group of words: `fade` — the opacity;
 * `rise` and `lines` — the opacity and a rise of `distance` user units.
 */
export function displayEntranceKeyframes(enter: Exclude<DisplayEnter, 'none'>, distance: number): Keyframe[] {
  if (enter === 'fade') return [{ opacity: 0, easing: 'ease-out' }, { opacity: 1 }];
  return [
    { opacity: 0, transform: `translate(0px, ${Math.round(distance * 100) / 100}px)`, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
    { opacity: 1, transform: 'translate(0px, 0px)' },
  ];
}

// ── One block ─────────────────────────────────────────────────────────────

let serial = 0;

/** What a block sets right now, resolved from its inputs. */
interface DisplayPlan {
  blocks: DisplayBlock[];
  style: ResolvedDisplayStyle;
  specs: string[];
  /** The words as plain text: what the faces are asked for. */
  plain: string;
  /** Everything the accessible copy depends on. */
  copyKey: string;
}

/**
 * The type of one text block in the host element of `pw-display-text-layer`:
 *
 * - **Box.** A text panel's block (`fill`) is set for its host's size in CSS
 *   px, observed; any other block for `boxWidth × boxHeight` in reference units.
 * - **Fonts.** The faces are asked from the browser before measuring. Until
 *   they are there the words stay hidden, for at most SFX_FONT_WAIT_MS; the
 *   ground is drawn at once. Then the words are set in the fallback face and
 *   set again when a face arrives.
 * - **Entrance** (`enter`, opt-in): the words wait for their panel to be
 *   shown and come in with it; reduced motion, print and stills show the end
 *   state at once.
 *
 * Runs outside the Angular zone and touches the DOM directly.
 */
export class DisplayTextLettering {
  private readonly uid = `pwtxt${++serial}`;
  private input: DisplayTextInput | null = null;
  private plan: DisplayPlan | null = null;
  families: string[] = [];
  private fontEpoch = 0;
  private requested = '';
  private fontWaitOver = false;
  private fontPending = false;
  private fontTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private drawnKey = '';
  private svg: Element | null = null;
  private readonly copy: HTMLElement;
  private copyKey = '';
  private waiting: boolean | null = null;
  private revealed = false;
  private animations: Animation[] = [];
  private paint: DisplayPaint | null = null;
  private observer: ResizeObserver | null = null;
  private measured = { width: 0, height: 0 };
  private readonly stopWatchingEntrance: (() => void) | null = null;

  constructor(private readonly host: HTMLElement, private readonly env: DisplayTextEnv) {
    this.copy = host.ownerDocument.createElement('div');
    this.copy.className = 'pw-display-copy';
    host.appendChild(this.copy);
    const entrance = env.entrance;
    if (entrance) {
      this.stopWatchingEntrance = entrance.watch(() => {
        // Another panel under the same block (a new key): its words wait for it and come in anew.
        if (entrance.state() === 'waiting') this.revealed = false;
        this.apply();
      });
    }
    watchFonts(this);
  }

  /** The inputs of the block changed (or are set for the first time). */
  update(input: DisplayTextInput): void {
    if (this.destroyed) return;
    this.input = input;
    this.observe(input.fill);
    this.resolve();
    this.apply();
  }

  /** A face of this block arrived: measure and set again. */
  fontsArrived(): void {
    if (this.destroyed || !this.input) return;
    this.fontEpoch++;
    this.resolve();
    this.apply();
  }

  /** The resolved style of the block as it is drawn. */
  resolvedStyle(): ResolvedDisplayStyle | null {
    return this.plan?.style ?? null;
  }

  destroy(): void {
    this.destroyed = true;
    this.stopWatchingEntrance?.();
    this.observer?.disconnect();
    this.observer = null;
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.fontTimer = null;
    this.clearEntrance();
    unwatchFonts(this);
  }

  /** A text panel's block follows its host's size. */
  private observe(fill: boolean): void {
    if (!fill) {
      this.observer?.disconnect();
      this.observer = null;
      return;
    }
    if (this.observer || typeof ResizeObserver === 'undefined') {
      if (!this.observer) this.measureHost();
      return;
    }
    this.measureHost();
    this.observer = new ResizeObserver(() => {
      if (this.destroyed) return;
      if (this.measureHost()) this.apply();
    });
    this.observer.observe(this.host);
  }

  /** Read the host's size; true when it changed by more than 1 px. */
  private measureHost(): boolean {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const last = this.measured;
    if (Math.abs(width - last.width) <= 1 && Math.abs(height - last.height) <= 1) return false;
    this.measured = { width, height };
    return true;
  }

  /** The box the block is set for. */
  private box(): { width: number; height: number } {
    const input = this.input as DisplayTextInput;
    if (input.fill) return this.measured;
    return { width: Math.max(0, input.boxWidth || 0), height: Math.max(0, input.boxHeight || 0) };
  }

  /** Inputs → what to set. Asks for the faces; measures nothing. */
  private resolve(): void {
    const input = this.input as DisplayTextInput;
    const manifest = this.env.manifest();
    const style = displayStyleOf(input.layer, manifest?.settings?.typography, !input.fill);
    const texts = displayTextsFor(input.layer, input.locale, manifest?.meta?.default_locale);
    const values = displayPlaceholderValues(manifest, this.env.chapterId(), input.locale);
    const blocks = displayBlocks(texts, style, values);
    const specs = displayFontSpecs(blocks, style);
    const plain = displayPlainText(blocks, ' ');
    const copyKey = JSON.stringify([blocks, input.layer.purpose ?? null]);
    this.plan = { blocks, style, specs, plain, copyKey };
    this.families = displayFontFamilies(specs);
    if (plain && specs.length) this.ensureFonts(specs, plain);
    else this.fontPending = false;
  }

  /** Lay the block out and put its SVG into the host — unless it is there already. */
  private draw(): void {
    const plan = this.plan as DisplayPlan;
    const input = this.input as DisplayTextInput;
    const { width, height } = this.box();
    const groundId = plan.style.groundAssetId;
    const ground = groundId ? this.env.groundImage(groundId, Math.round(width * (globalThis.devicePixelRatio || 1))) : null;
    const key = JSON.stringify([plan.blocks, plan.style, Math.round(width), Math.round(height), input.locale, this.fontEpoch, ground]);
    if (plan.copyKey !== this.copyKey) {
      this.copyKey = plan.copyKey;
      buildDisplayCopy(this.copy, plan.blocks, input.layer.purpose);
    }
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    // Set again (a new box, a face): the entrance that is playing is over.
    this.clearEntrance();
    const paint = layoutDisplayText({ blocks: plan.blocks, style: plan.style, width, height, locale: input.locale, measure: canvasDisplayMeasure });
    this.paint = paint;
    const markup = paint.empty || !(width > 0) || !(height > 0)
      ? ''
      : displayPaintToSvgElement(paint, this.uid, ground ? {
        groundImageHref: ground.href,
        ...(ground.width > 0 && ground.height > 0 ? { groundImageSize: { width: ground.width, height: ground.height } } : {}),
      } : {});
    const template = this.host.ownerDocument.createElement('template');
    template.innerHTML = markup;
    const next = template.content.firstElementChild;
    if (this.svg) this.svg.remove();
    this.svg = next;
    if (next) this.host.insertBefore(next, this.copy);
    this.host.dataset['enter'] = plan.style.enter;
  }

  /**
   * Ask the browser for the faces. `document.fonts.check` is true for a face
   * that is loaded — and for a family nobody declared, which then simply is
   * the fallback; both may be drawn at once.
   */
  private ensureFonts(specs: readonly string[], text: string): void {
    const fonts = fontSet();
    if (!fonts || typeof fonts.check !== 'function') {
      this.fontPending = false;
      return;
    }
    const print = this.env.print();
    const missing = specs.filter((spec) => {
      try {
        return !fonts.check(spec, text);
      } catch {
        return false;
      }
    });
    const key = `${specs.join('|')}|${text}`;
    if (!missing.length) {
      this.fontPending = false;
      return;
    }
    this.fontPending = !this.fontWaitOver && !print;
    if (this.requested === key) return;
    this.requested = key;
    this.fontWaitOver = false;
    this.fontPending = !print;
    if (this.fontTimer !== null) clearTimeout(this.fontTimer);
    this.fontTimer = setTimeout(() => {
      this.fontTimer = null;
      this.fontWaitOver = true;
      this.fontPending = false;
      this.apply();
    }, SFX_FONT_WAIT_MS);
    Promise.all(missing.map((spec) => fonts.load(spec, text).catch(() => [] as FontFace[]))).then((loaded) => {
      if (this.destroyed || this.requested !== key) return;
      announceDisplayFonts(loaded.flat());
      // The announcement did not reach this block (a family spelled another way): set again all the same.
      if (this.fontPending) this.fontsArrived();
    });
  }

  /** Draw, then show or hide the words for the faces and the panel; play the entrance when the panel is shown now. */
  private apply(): void {
    if (this.destroyed || !this.plan || !this.input) return;
    this.draw();
    const enter = this.plan.style.enter;
    const print = this.env.print();
    const state = this.env.entrance?.state() ?? 'still';
    const still = enter === 'none' || print || state === 'still';
    if (this.fontPending || (!still && state === 'waiting' && !this.revealed)) {
      this.setWaiting(true);
      return;
    }
    const first = !this.revealed;
    this.revealed = true;
    this.setWaiting(false);
    if (first && !still && state === 'shown') this.playEntrance();
  }

  private setWaiting(waiting: boolean): void {
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    this.host.classList.toggle(DISPLAY_TEXT_WAITING_CLASS, waiting);
    if (waiting) this.clearEntrance();
  }

  /** Play the style's entrance — not for readers who asked for less motion. */
  private playEntrance(): void {
    const style = (this.plan as DisplayPlan).style;
    const svg = this.svg;
    this.clearEntrance();
    if (style.enter === 'none' || !svg || !this.paint) return;
    if ((this.input as DisplayTextInput).reducedMotion || this.env.reduceMotion()) return;
    const groups = Array.from(svg.querySelectorAll<SVGGElement>('.pw-display-behind, .pw-display-line'));
    if (!groups.length || typeof groups[0].animate !== 'function') return;
    const distance = Math.max(4, this.paint.unit * 0.6);
    const frames = displayEntranceKeyframes(style.enter, distance);
    const lines = style.enter === 'lines';
    groups.forEach((group, i) => {
      const delay = lines ? Math.round(i * style.enterMs * LINE_STAGGER) : 0;
      this.animations.push(group.animate(frames, { duration: style.enterMs, delay, fill: 'backwards' }));
    });
  }

  /** Stop the entrance that is playing (the words stand as set). */
  private clearEntrance(): void {
    for (const animation of this.animations) animation.cancel();
    this.animations = [];
  }
}
