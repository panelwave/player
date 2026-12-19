/**
 * Text block layer (format 1.22 `DisplayTextLayer`).
 *
 * The host element of a text block. What draws it — the engine the CMS editor
 * uses (`utils/display-text.ts`, synced from there) and `DisplayTextLettering`
 * (style cascade → placeholders → layout fitted to the box → SVG, the wait
 * for the faces, the accessible copy, the entrance) — is a chunk of its own
 * that only works with text blocks download (`utils/display-text-loader.ts`).
 * The chunk is asked for when the manifest is loaded, so it is normally there
 * when the first text block is rendered; until it arrives the host is empty.
 *
 * - **Box.** A text panel's block (`fill`) is set for the size of its host —
 *   the box the view gives the panel — and set again when that changes. Any
 *   other block is set once for `boxWidth × boxHeight`, its box in reference
 *   units, and scales with the panel like a sound effect.
 * - **Entrance.** Played when the panel is shown (`PanelAnimationDirective`
 *   on the panel host); the end state at once with reduced motion, in print
 *   and on a still.
 */
import {
  ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewEncapsulation, inject,
} from '@angular/core';
import type { DisplayTextLayer, ImageVariant, LocaleCode } from '../../../types';
import { PanelAnimationDirective } from '../../../directives/panel-animation.directive';
import { AssetUrlService } from '../../../services/asset-url.service';
import { ManifestService } from '../../../services/manifest.service';
import { shouldReduceMotion } from '../../../utils/animation-utils';
import { displayTextRuntime, loadDisplayTextRuntime, type DisplayTextRuntime } from '../../../utils/display-text-loader';
import { selectImageVariantForWidth } from '../../../utils/image-variant-utils';
import { isPrintRender } from '../../../utils/widget-utils';
import type { DisplayTextLettering } from './display-text-lettering';

/** Class of the host while its words wait for their faces or for the panel to be shown (the ground is drawn). */
export const DISPLAY_TEXT_WAITING_CLASS = 'pw-display-text-waiting';

@Component({
  selector: 'pw-display-text-layer',
  standalone: true,
  template: '',
  styleUrls: ['./display-text-layer.component.css'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pw-display-text-layer' },
})
export class DisplayTextLayerComponent implements OnChanges, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly manifestService = inject(ManifestService);
  private readonly assetUrl = inject(AssetUrlService);
  private readonly animation = inject(PanelAnimationDirective, { optional: true });

  @Input({ required: true }) layer!: DisplayTextLayer;

  /** The panel the block is on: its chapter gives `{chapter.number}` and `{chapter.title}`. */
  @Input() panelId = '';

  @Input() locale: LocaleCode = 'en-US';

  /** The block's box in reference units (a block with a box of its own). */
  @Input() boxWidth = 0;
  @Input() boxHeight = 0;

  /** A text panel's block: set for the host's own size. */
  @Input() fill = false;

  /** Reduced motion: no entrance. Unset: the OS preference. */
  @Input() reducedMotion: boolean | undefined;

  private lettering: DisplayTextLettering | null = null;
  private destroyed = false;

  ngOnChanges(): void {
    if (this.lettering) {
      this.draw();
      return;
    }
    const runtime = displayTextRuntime();
    if (runtime) this.attach(runtime);
    else loadDisplayTextRuntime().then((loaded) => this.attach(loaded), () => undefined);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.lettering?.destroy();
  }

  private attach(runtime: DisplayTextRuntime): void {
    if (this.destroyed || this.lettering) return;
    const animation = this.animation;
    this.lettering = new runtime.DisplayTextLettering(this.host, {
      manifest: () => this.manifestService.getManifest(),
      chapterId: () => this.manifestService.getPanel(this.panelId)?.chapterId ?? null,
      entrance: animation
        ? { state: () => animation.entranceState, watch: (listener) => animation.watchEntrance(listener) }
        : null,
      print: isPrintRender,
      reduceMotion: shouldReduceMotion,
      groundImage: (assetId, widthPx) => this.groundImage(assetId, widthPx),
    });
    this.draw();
  }

  /** The ground picture of a style: the smallest variant that covers the box, with its size. */
  private groundImage(assetId: string, widthPx: number): { href: string; width: number; height: number } | null {
    const asset = this.manifestService.getAsset(assetId, this.locale);
    const variants = asset?.variants as ImageVariant[] | undefined;
    const variant = selectImageVariantForWidth(variants, widthPx) ?? variants?.[0];
    if (!variant?.src) return null;
    const href = this.assetUrl.resolve(variant.src, 'image');
    return href ? { href, width: variant.w ?? 0, height: variant.h ?? 0 } : null;
  }

  private draw(): void {
    this.zone.runOutsideAngular(() => this.lettering?.update(this));
  }
}
