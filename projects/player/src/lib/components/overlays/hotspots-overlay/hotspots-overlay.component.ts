/**
 * Hotspots Overlay Component
 * Renders a panel's interactive hotspots (manifest shape, normalized 0-1
 * geometry) on top of the panel content, mirroring the speech-bubbles
 * overlay contract: absolutely positioned host, container dimensions from
 * the parent, pointer events enabled per shape only.
 */

import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  OnChanges,
} from '@angular/core';

import type {
  Hotspot,
  HotspotShape,
  HotspotRect,
  HotspotCircle,
  HotspotPolygon,
  LocalizedString,
  SpeechBubble,
} from '../../../types';
import type { VariableContext } from '../../../types';
import { evaluateJsonLogic, isHotspotSelected, resolveLocalizedString } from '../../../utils';

/** Button label font size bounds (px) and its box metrics (see the CSS of .hotspot-label). */
const LABEL_MIN_PX = 9;
const LABEL_MAX_PX = 18;
const LABEL_PAD_EM = 0.6;
const LABEL_LINE_HEIGHT = 1.15;

/**
 * Estimated advance of a label glyph in em (semibold UI sans). On the wide
 * side on purpose: a label had better end up a little small than clipped.
 */
function glyphEm(ch: string): number {
  if (ch === ' ') return 0.3;
  return ch !== ch.toLowerCase() || (ch >= '0' && ch <= '9') ? 0.72 : 0.6;
}

function wordWidthEm(word: string): number {
  let em = 0;
  for (const ch of word) em += glyphEm(ch);
  return em;
}

/** Does a label (as words) fit a width × height box at this font size, wrapped at spaces? */
function labelFits(words: string[], px: number, width: number, height: number): boolean {
  const line = width - 2 * LABEL_PAD_EM * px;
  if (line <= 0) return false;
  const space = glyphEm(' ') * px;
  let lines = 1;
  let used = 0;
  for (const word of words) {
    const w = wordWidthEm(word) * px;
    if (w > line) return false;
    if (used > 0 && used + space + w > line) {
      lines++;
      used = w;
    } else {
      used += (used > 0 ? space : 0) + w;
    }
  }
  return lines * LABEL_LINE_HEIGHT * px <= height;
}

/**
 * Hotspots Overlay Component
 * Displays interactive clickable areas over panel content
 */
@Component({
  selector: 'pw-hotspots-overlay',
  imports: [],
  templateUrl: './hotspots-overlay.component.html',
  styleUrls: ['./hotspots-overlay.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HotspotsOverlayComponent implements OnChanges {
  /**
   * Hotspots of the current panel (manifest shape)
   */
  @Input() hotspots: Hotspot[] = [];

  /**
   * The panel's speech bubbles: a choice hotspot whose label is already
   * lettered as a bubble keeps its invisible area under `display: auto`.
   */
  @Input() bubbles: SpeechBubble[] = [];

  /**
   * Current locale for label resolution
   */
  @Input() locale = 'en-US';

  /**
   * Container width. Pixels in panel/page view, world units in canvas view —
   * both work because the SVG viewBox scales with the element.
   */
  @Input() containerWidth = 0;

  /**
   * Container height (same unit as containerWidth)
   */
  @Input() containerHeight = 0;

  /**
   * Variable context for visibleIf evaluation (null shows all hotspots)
   */
  @Input() context: VariableContext | null = null;

  /**
   * When false the overlay is render-only: no pointer events, no tab stops
   */
  @Input() interactive = true;

  /**
   * Show the pulsing indicator animation
   */
  @Input() showIndicators = true;

  /**
   * The panel the reader's choice on this panel led to (shell `madeChoices`),
   * or null. Marks the goTo hotspot that took the reader there as selected.
   */
  @Input() chosenTarget: string | null = null;

  /**
   * Hotspot activated (click or keyboard). x/y are normalized 0-1
   * panel-relative coordinates of the activation point.
   */
  @Output() hotspotActivate = new EventEmitter<{ hotspot: Hotspot; x: number; y: number }>();

  /**
   * Hotspots passing their visibleIf condition
   */
  visibleHotspots: Hotspot[] = [];

  /**
   * Hotspots shown as labelled buttons: `display: "button"`, and with `auto`
   * (the default) the goTo hotspots of a panel whose hotspots lead to two or
   * more panels (a decision). `area` — and any other auto hotspot — stays an
   * invisible area over the artwork (a door, a phone, a painted button).
   */
  choiceIds: ReadonlySet<string> = new Set();

  /**
   * Hotspots whose choice the story still reflects (see utils/hotspot-selection):
   * shown highlighted with a check mark, so a reader returning to the panel
   * sees what they picked — vital for setVariables hotspots that stay put.
   */
  selectedIds: ReadonlySet<string> = new Set();

  ngOnChanges(): void {
    const ctx = this.context;
    this.visibleHotspots = (this.hotspots ?? []).filter(
      (h) => !h.visibleIf || !ctx || evaluateJsonLogic(h.visibleIf, ctx)
    );
    this.selectedIds = new Set(
      this.visibleHotspots
        .filter((h) => isHotspotSelected(h, ctx, this.chosenTarget))
        .map((h) => h.id)
    );
    // Hotspot.display (schema 1.7.0): button / area as authored; auto = button for a choice.
    const goTos = (this.hotspots ?? []).filter((h) => h.action?.type === 'goTo');
    const targets = new Set(goTos.map((h) => (h.action as { to?: string }).to));
    const isChoice = new Set(targets.size > 1 ? goTos.map((h) => h.id) : []);
    // A choice whose label is already lettered as a speech bubble of the panel
    // (an authored "choice" caption sitting on the hotspot) stays an invisible
    // area under auto — the balloon IS the button; drawing the label again
    // would show the text twice.
    const bubbleTexts = new Set(
      (this.bubbles ?? [])
        .map((b) => this.resolveLocalized(b.text as LocalizedString).trim().toLowerCase())
        .filter((t) => t.length > 0)
    );
    const letteredAsBubble = (h: Hotspot) =>
      bubbleTexts.has(this.resolveLocalized(h.label).trim().toLowerCase());
    this.choiceIds = new Set(
      (this.hotspots ?? [])
        .filter((h) => h.display === 'button'
          || ((h.display ?? 'auto') === 'auto' && isChoice.has(h.id) && !letteredAsBubble(h)))
        .map((h) => h.id)
    );
  }

  /** The visible button text of a choice hotspot (its label), or '' for plain areas. */
  choiceText(h: Hotspot): string {
    return this.choiceIds.has(h.id) ? this.resolveLocalized(h.label) : '';
  }

  /** Bounding box (container units) of a hotspot shape — where its button label sits. */
  boundsOf(s: HotspotShape): { x: number; y: number; width: number; height: number } {
    switch (s.type) {
      case 'rect':
        return this.rectAttrs(s);
      case 'circle': {
        const c = this.circleAttrs(s);
        return { x: c.cx - c.r, y: c.cy - c.r, width: 2 * c.r, height: 2 * c.r };
      }
      case 'polygon': {
        const xs = s.points.map((p) => p[0] * this.containerWidth);
        const ys = s.points.map((p) => p[1] * this.containerHeight);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
      }
    }
  }

  /**
   * Check-mark badge of a selected hotspot: a disc inside the top-right
   * corner of its bounds (inside, so a hotspot at the panel edge is not
   * clipped), sized to the shape but always legible.
   */
  checkBadge(h: Hotspot): { cx: number; cy: number; r: number; path: string } {
    const b = this.boundsOf(h.shape);
    const r = Math.max(6, Math.min(14, Math.min(b.width, b.height) * 0.18));
    const pad = r * 0.4;
    const cx = b.x + b.width - r - pad;
    const cy = b.y + r + pad;
    const p = (dx: number, dy: number) => `${cx + dx * r},${cy + dy * r}`;
    return { cx, cy, r, path: `M${p(-0.45, 0.02)} L${p(-0.12, 0.35)} L${p(0.48, -0.32)}` };
  }

  /**
   * ARIA state of a selected hotspot: a setVariables hotspot is a toggle
   * (`aria-pressed`), a goTo hotspot marks the path taken (`aria-current`).
   */
  ariaPressed(h: Hotspot): string | null {
    if (!this.interactive || h.action?.type !== 'setVariables') return null;
    return this.selectedIds.has(h.id) ? 'true' : 'false';
  }

  ariaCurrent(h: Hotspot): string | null {
    return h.action?.type === 'goTo' && this.selectedIds.has(h.id) ? 'true' : null;
  }

  /**
   * Label font size: follows the button height, readable but never huge, and
   * shrinks until the label fits the button: its longest word on one line,
   * all its lines within the height. At the minimum a word that is still too
   * long breaks (CSS `overflow-wrap: anywhere`) instead of being clipped.
   */
  choiceFontSize(h: Hotspot): number {
    const b = this.boundsOf(h.shape);
    const largest = Math.max(LABEL_MIN_PX, Math.min(LABEL_MAX_PX, b.height * 0.42));
    const words = this.resolveLocalized(h.label).split(/\s+/).filter(Boolean);
    for (let px = largest; px > LABEL_MIN_PX; px -= 0.5) {
      if (labelFits(words, px, b.width, b.height)) return px;
    }
    return LABEL_MIN_PX;
  }

  /**
   * Accessible label: ariaLabel wins over label, falls back to the id
   */
  resolveLabel(h: Hotspot): string {
    return (
      this.resolveLocalized(h.ariaLabel) || this.resolveLocalized(h.label) || h.id
    );
  }

  private resolveLocalized(ls?: LocalizedString): string {
    return resolveLocalizedString(ls, this.locale, 'en-US');
  }

  /**
   * Denormalizers used by the template
   */
  rectAttrs(s: HotspotRect): { x: number; y: number; width: number; height: number } {
    return {
      x: s.x * this.containerWidth,
      y: s.y * this.containerHeight,
      width: s.w * this.containerWidth,
      height: s.h * this.containerHeight,
    };
  }

  circleAttrs(s: HotspotCircle): { cx: number; cy: number; r: number } {
    // r is normalized to the container WIDTH by convention
    return {
      cx: s.cx * this.containerWidth,
      cy: s.cy * this.containerHeight,
      r: s.r * this.containerWidth,
    };
  }

  polygonPoints(s: HotspotPolygon): string {
    return s.points
      .map(([px, py]) => `${px * this.containerWidth},${py * this.containerHeight}`)
      .join(' ');
  }

  /**
   * Pointer activation: emit the normalized click point
   */
  onShapeClick(h: Hotspot, event: MouseEvent): void {
    if (!this.interactive) return;
    event.preventDefault();
    // The upstream dead-click handler must NOT also fire for hotspot hits.
    event.stopPropagation();
    const target = event.currentTarget as SVGElement;
    const svg = target.ownerSVGElement ?? (target as unknown as SVGSVGElement);
    const r = svg.getBoundingClientRect();
    const x = r.width > 0 ? (event.clientX - r.left) / r.width : 0;
    const y = r.height > 0 ? (event.clientY - r.top) / r.height : 0;
    this.hotspotActivate.emit({ hotspot: h, x: this.clamp01(x), y: this.clamp01(y) });
  }

  /**
   * Keyboard activation: emit the shape centroid
   */
  activateByKeyboard(h: Hotspot): void {
    if (!this.interactive) return;
    const c = this.centroidOf(h.shape);
    this.hotspotActivate.emit({ hotspot: h, x: c.x, y: c.y });
  }

  onKeyDown(h: Hotspot, event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      this.activateByKeyboard(h);
    }
  }

  private centroidOf(s: HotspotShape): { x: number; y: number } {
    switch (s.type) {
      case 'rect':
        return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
      case 'circle':
        return { x: s.cx, y: s.cy };
      case 'polygon': {
        const n = s.points.length || 1;
        return {
          x: s.points.reduce((a, p) => a + p[0], 0) / n,
          y: s.points.reduce((a, p) => a + p[1], 0) / n,
        };
      }
    }
  }

  private clamp01(v: number): number {
    return Math.min(1, Math.max(0, v));
  }
}
