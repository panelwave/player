/**
 * Panel Body Component
 *
 * One panel's body in a window: its layers, hotspots, speech bubbles,
 * footnote marks and border, the locked placeholder, and a content-warning
 * blur. Vertical scroll view (format 1.20) draws every strip item with it.
 *
 * The host is the window (`windowWidth` × `boxHeight`, CSS px) and clips; the
 * panel box (`boxWidth` × `boxHeight`) sits in it shifted left by `windowX`
 * (the crop rule, `scrollPanelGeometry`). Layers, hotspots and balloons are
 * normalized to the box as everywhere; balloons and footnote marks are kept
 * inside the window (`visible*`, the framed-placement rule of format 1.13);
 * the border is drawn around the window.
 *
 * The viewport keeps its own copies of the panel body in this release
 * (concept T5); adopting this component there is a later refactor.
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import type { BalloonConfig, Character, Hotspot, Layer, LocaleCode, NormalizedRect, Panel, VariableContext } from '../../types';
import { LayerRendererComponent } from '../layer-renderer/layer-renderer.component';
import { HotspotsOverlayComponent } from '../overlays/hotspots-overlay/hotspots-overlay.component';
import { SpeechBubblesComponent } from '../overlays/speech-bubbles/speech-bubbles.component';
import { FootnoteMarksComponent } from '../overlays/footnote-marks/footnote-marks.component';
import { PanelBorderComponent } from '../panel-border/panel-border.component';
import { LockedPanelComponent } from '../locked-panel/locked-panel.component';
import { PanelAnimationDirective } from '../../directives/panel-animation.directive';
import { BubbleClockDirective } from '../../directives/bubble-clock.directive';
import { ManifestService } from '../../services/manifest.service';
import { artworkLetteringScale } from '../../utils/balloon-config';
import type { ResolvedPanelBorder } from '../../utils/panel-border';
import type { PanelFootnoteView } from '../../utils/footnote-view';
import { footnoteInsetPx, layerAltTextFor } from '../../utils/panel-body-utils';

const WHOLE: NormalizedRect = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

@Component({
  selector: 'pw-panel-body',
  imports: [
    LayerRendererComponent,
    HotspotsOverlayComponent,
    SpeechBubblesComponent,
    FootnoteMarksComponent,
    PanelBorderComponent,
    LockedPanelComponent,
    PanelAnimationDirective,
    BubbleClockDirective,
  ],
  templateUrl: './panel-body.component.html',
  styleUrls: ['./panel-body.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'pw-panel-body',
    '[style.width.px]': 'windowWidth || boxWidth',
    '[style.height.px]': 'boxHeight',
  },
})
export class PanelBodyComponent {
  private readonly manifestService = inject(ManifestService);

  /** The panel to draw (its variant already applied). */
  @Input({ required: true }) panel!: Panel;
  /** The panel's id (layer, clock and footnote identities). */
  @Input() panelId = '';

  /** The panel box, CSS px: what layers, hotspots and balloons are normalized to. */
  @Input() boxWidth = 0;
  @Input() boxHeight = 0;
  /** The window shown of the box: its width (CSS px, default the box) and left edge inside the box. */
  @Input() windowWidth = 0;
  @Input() windowX = 0;
  /** The window in fractions of the box (balloons and marks stay inside it). */
  @Input() visible: NormalizedRect = WHOLE;

  @Input() locale: LocaleCode = 'en-US';
  @Input() rtl = false;
  @Input() speechEnabled = true;
  @Input() interactive = true;
  @Input() reducedMotion = false;
  /**
   * The panel is the current one: its clock and animation run, its videos
   * play (`on-view`), its images load first. Off, the panel shows its start
   * state (timed balloons hidden).
   */
  @Input() running = false;

  @Input() variableContext: VariableContext | null = null;
  @Input() workBalloonConfig: BalloonConfig | null = null;
  @Input() characters: Character[] = [];
  /** Image variant width to request, CSS px × dpr (0 = the renderer picks). */
  @Input() targetWidth = 0;
  /** Hotspot choice already taken here (dims the other targets). */
  @Input() chosenTarget: string | null = null;

  /** Show the locked placeholder instead of the content. */
  @Input() locked = false;
  /** The border to draw around the window. */
  @Input() border: ResolvedPanelBorder | null = null;
  /** The size the border line is drawn in (frame px); default the window's CSS px. */
  @Input() borderFrame: { width: number; height: number } | null = null;

  /** Footnote marks of the panel as drawn (null = none or toggle off). */
  @Input() footnotes: PanelFootnoteView | null = null;
  @Input() footnoteMarkSize = 20;
  @Input() activeFootnoteId: string | null = null;

  /**
   * Content warnings: while `contentWarningText` is set and the reader has
   * not chosen to show the panel, it is blurred behind the text and a button
   * labelled `showText`.
   */
  @Input() contentWarningText: string | null = null;
  @Input() showText = 'Show';

  @Output() hotspotActivate = new EventEmitter<{ hotspot: Hotspot; x: number; y: number }>();
  @Output() footnoteActivate = new EventEmitter<string>();
  @Output() layerClick = new EventEmitter<{ layerId: string; x: number; y: number }>();
  @Output() lockedActivate = new EventEmitter<void>();

  /** The reader chose to show a panel with a content warning. */
  revealed = false;

  get windowPx(): number {
    return this.windowWidth > 0 ? this.windowWidth : this.boxWidth;
  }

  /** Lettering scale: the panel-view rule on the box. */
  get readingScale(): number {
    return artworkLetteringScale(this.boxWidth, this.boxHeight);
  }

  get borderSize(): { width: number; height: number } {
    return this.borderFrame ?? { width: this.windowPx, height: this.boxHeight };
  }

  get footnoteInset(): number {
    return footnoteInsetPx(this.border, this.windowPx, this.borderSize.width);
  }

  get warned(): boolean {
    return !!this.contentWarningText && !this.revealed && !this.locked;
  }

  altText(layer: Layer): string {
    return layerAltTextFor(this.manifestService.getManifest()?.assets?.catalog, layer, this.panel, this.locale);
  }

  reveal(event: Event): void {
    event.stopPropagation();
    this.revealed = true;
  }

  onHotspotActivate(event: { hotspot: Hotspot; x: number; y: number }): void {
    if (this.interactive) this.hotspotActivate.emit(event);
  }

  onFootnoteActivate(footnoteId: string): void {
    if (this.interactive) this.footnoteActivate.emit(footnoteId);
  }
}
