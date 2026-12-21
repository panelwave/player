import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import type { Page } from '../../../types';
import { formatFramePx } from '../../../utils/panel-border';
import { placementFrame } from '../../../utils/placement-frame';
import { pageAspectRatio } from '../../../utils/page-format-utils';
import type { DrawnReadingArrow, ReadingArrowStyle } from '../../../utils/reading-arrows';
import { loadReadingArrowsRuntime, readingArrowsRuntime } from '../../../utils/reading-arrows-loader';

const NONE: ReadonlySet<string> = new Set();

/**
 * The reading arrows of a page (format 1.23.0, `Page.readingArrows`): arrows
 * that lead from a panel to the next one where the author found the order
 * unclear. Place it as the last child of `.page-canvas` — arrows lie across
 * panel edges, so they cannot live inside a panel. One SVG in frame px (the
 * page's output-format frame) that the viewBox scales with the page. It takes
 * no pointer events: a click on an arrow belongs to the panel under it.
 *
 * The engine that lays the arrows out is a chunk of its own
 * (`utils/reading-arrows-loader.ts`), asked for when the manifest is loaded;
 * until it is there the page shows no arrows.
 */
@Component({
  selector: 'pw-reading-arrows',
  template: `
    @if (look && arrows.length) {
      <svg class="pw-reading-arrows-svg" [attr.viewBox]="viewBox" focusable="false">
        @for (arrow of arrows; track arrow.from) {
          <path
            [attr.d]="arrow.d"
            [attr.transform]="'translate(' + round(arrow.x) + ' ' + round(arrow.y) + ') rotate(' + round(arrow.angle) + ')'"
            [attr.fill]="look.color"
            [attr.stroke]="look.outlineWidth ? look.outlineColor : null"
            [attr.stroke-width]="look.outlineWidth ? 2 * look.outlineWidth : null"
            stroke-linejoin="round" />
        }
      </svg>
    }
  `,
  styles: [
    `
      :host {
        position: absolute;
        inset: 0;
        display: block;
        pointer-events: none;
        /* Above every placement (z up to 9999). */
        z-index: 10000;
      }
      .pw-reading-arrows-svg {
        display: block;
        width: 100%;
        height: 100%;
      }
      /* The outline grows outward only. */
      path {
        paint-order: stroke;
      }
    `,
  ],
  host: { 'aria-hidden': 'true' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingArrowsComponent implements OnChanges, OnDestroy {
  private readonly cdr = inject(ChangeDetectorRef);

  @Input() page: Page | null = null;
  /** `settings.typography.reading_arrow_style` as stored. */
  @Input() arrowStyle: unknown;
  /** Panels the page shows as placeholders (off the path, or behind an open choice). */
  @Input() hiddenPanelIds: ReadonlySet<string> = NONE;
  /** The part of them the reader decided against. */
  @Input() unchosenPanelIds: ReadonlySet<string> = NONE;
  /** The shortest an arrow may be, in frame px; 0 = as authored (print). */
  @Input() minLengthPx = 0;

  arrows: DrawnReadingArrow[] = [];
  /** The resolved look; null until the engine is there. */
  look: ReadingArrowStyle | null = null;
  viewBox = '0 0 1 1';

  private destroyed = false;

  ngOnChanges(): void {
    const page = this.page;
    if (!page?.readingArrows?.length) {
      this.arrows = [];
      return;
    }
    if (readingArrowsRuntime()) {
      this.layout();
      return;
    }
    loadReadingArrowsRuntime().then(
      () => {
        if (this.destroyed) return;
        this.layout();
        this.cdr.markForCheck();
      },
      () => undefined,
    );
  }

  ngOnDestroy(): void {
    this.destroyed = true;
  }

  /** Lay the arrows out with the engine (there by now) for the current inputs. */
  private layout(): void {
    const engine = readingArrowsRuntime();
    const page = this.page;
    if (!engine || !page?.readingArrows?.length) {
      this.arrows = [];
      return;
    }
    const size = formatFramePx(page.layout?.format, page.layout?.canvasSize, pageAspectRatio(page));
    const frames = (page.layout?.placements ?? []).map((placement) => {
      const frame = placementFrame(placement);
      return {
        panelId: placement.panelId,
        x: frame.x * size.width,
        y: frame.y * size.height,
        width: frame.w * size.width,
        height: frame.h * size.height,
        rotation: placement.r ?? 0,
        originX: placement.origin?.x,
        originY: placement.origin?.y,
      };
    });
    this.look = engine.resolveReadingArrowStyle(this.arrowStyle);
    this.viewBox = `0 0 ${size.width} ${size.height}`;
    this.arrows = engine.layoutReadingArrows(
      { size, frames, readingOrder: page.readingOrder, readingArrows: page.readingArrows },
      this.look,
      { branch: { hidden: this.hiddenPanelIds, unchosen: this.unchosenPanelIds }, minLength: this.minLengthPx },
    );
  }

  round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
