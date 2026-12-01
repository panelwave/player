/**
 * Scroll text layer (schema 1.10+ `kind: "scrollText"`): longer text that
 * scrolls inside its box, plain or in the safe Markdown subset
 * (utils/safe-markdown). An optional title stays on top. Fades at the top /
 * bottom edge show that there is more; links open in a new tab.
 *
 * Fonts: ui.theme body font → `styleRef` preset (settings.typography.textStyles)
 * → inline `style`. In a print render the text shrinks to fit its box (down
 * to PRINT_MIN_SCALE, never below PRINT_MIN_FONT_PX); what still does not
 * fit is clipped, with a "continued in the digital edition" line and the QR
 * code to the online reader.
 *
 * `layout: "reading"` (schema 1.16): a page of text. The text size comes from
 * the page (`--pw-reading-font`, set by the viewport from the page format —
 * utils/reading-layout), scaled by the style's `sizePt` against 10.5 pt; the
 * text block is centred at ~70 characters per line, two columns in a
 * landscape box (the first `---` starts the second). Two columns that do not
 * fit shrink a little and then fall back to one scrolling column (screen);
 * print shrinks them to fit.
 */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { NgStyle } from '@angular/common';
import { TranslateService } from '@ngx-translate/core';
import type { ScrollTextLayer, TextStyle } from '../../../../types';
import { ManifestService } from '../../../../services/manifest.service';
import { renderPlainText, renderSafeMarkdown } from '../../../../utils/safe-markdown';
import { isPrintRender } from '../../../../utils/widget-utils';
import { PrintContextService } from '../../../../services/print-context.service';
import { PrintQrComponent } from '../print-qr/print-qr.component';
import { localized, widgetRootStyles, widgetText } from '../widget-shared';
import { READING_MIN_SHRINK, readingColumns, readingStyleRatio } from '../../../../utils/reading-layout';

/** Reference size the `sizePt` of a text style is relative to inside a widget. */
const BASE_PT = 14;

/** Print: smallest font scale the text shrinks to before it is clipped. */
export const PRINT_MIN_SCALE = 0.6;
/** Print: never smaller than this (CSS px; 9.33 px = 7 pt at 96 dpi). */
export const PRINT_MIN_FONT_PX = 9.33;
const PRINT_SCALE_STEP = 0.05;

@Component({
  selector: 'pw-scroll-text-layer',
  standalone: true,
  imports: [NgStyle, PrintQrComponent],
  templateUrl: './scroll-text-layer.component.html',
  styleUrls: ['../widget-card.css', './scroll-text-layer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScrollTextLayerComponent implements OnChanges, AfterViewInit, OnDestroy {
  private readonly manifest = inject(ManifestService);
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly printContext = inject(PrintContextService);
  private readonly cdr = inject(ChangeDetectorRef);

  @Input({ required: true }) layer!: ScrollTextLayer;
  @Input() locale = 'en-US';
  @Input() panelId = '';

  @ViewChild('scroller') scrollerRef?: ElementRef<HTMLElement>;

  readonly print = isPrintRender();
  /** Print: font scale the text was shrunk to so it fits its box. */
  printScale = 1;
  html = '';
  atTop = true;
  atBottom = true;
  overflowing = false;
  private resize?: ResizeObserver;

  ngOnChanges(): void {
    const text = localized(this.layer?.text, this.locale);
    this.html = this.layer?.format === 'markdown' ? renderSafeMarkdown(text) : renderPlainText(text);
    queueMicrotask(() => this.measure());
  }

  ngAfterViewInit(): void {
    const el = this.scrollerRef?.nativeElement;
    if (el && typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.measure());
      this.resize.observe(el);
    }
    this.measure();
    // Print and the reading layout: fit again once the web fonts are in (their metrics differ).
    if ((this.print || this.reading) && typeof document !== 'undefined') void document.fonts?.ready.then(() => this.measure());
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
  }

  get title(): string {
    return localized(this.layer?.title, this.locale);
  }

  get plain(): boolean {
    return this.layer?.appearance === 'plain';
  }

  /** Schema 1.16 reading layout: a page of text. */
  get reading(): boolean {
    return this.layer?.layout === 'reading';
  }

  /** Reading layout: the number of columns the text was laid out in (1 while unmeasured). */
  columns: 1 | 2 = 1;

  get regionLabel(): string {
    return this.title || widgetText(this.translate, 'scroll_region');
  }

  get continuedText(): string {
    return widgetText(this.translate, 'continued_online');
  }

  /** Print: QR code to this panel in the online reader (null: none). */
  get printLink(): string | null {
    return this.print ? this.printContext.linkFor(this.panelId) : null;
  }

  get rootStyles(): Record<string, string> {
    return widgetRootStyles(this.layer);
  }

  /** Effective text style: styleRef preset + inline style (inline wins). */
  get textStyles(): Record<string, string> {
    const ref = this.layer?.styleRef;
    const preset = (ref ? this.manifest.getManifest()?.settings?.typography?.textStyles?.[ref] : undefined) as TextStyle | undefined;
    const style: TextStyle = { ...(preset ?? {}), ...(this.layer?.style ?? {}) };
    const out: Record<string, string> = {};
    if (style.font) out['font-family'] = `${style.font}, var(--pw-theme-font-body, Georgia, serif)`;
    if (this.reading) {
      // The card letters at the page's reading size; sizePt counts against 10.5 pt.
      out['font-size'] = `calc(${Math.round(readingStyleRatio(style.sizePt) * 10000) / 10000}em * var(--pw-reading-shrink, 1))`;
    } else if (typeof style.sizePt === 'number' && style.sizePt > 0) {
      out['font-size'] = `${style.sizePt / BASE_PT}em`;
    }
    if (style.color) out['color'] = style.color;
    if (style.weight) out['font-weight'] = String(style.weight);
    if (style.align) out['text-align'] = style.align;
    return out;
  }

  /**
   * Scrolling only moves the fades. The layout runs on changes, resizes and
   * font loads: re-running the reading layout here tried two columns first,
   * which clamped the scroll position, so a one-column fallback could not be
   * scrolled (it jumped back up on every scroll event).
   */
  onScroll(): void {
    const el = this.scrollerRef?.nativeElement;
    if (el) this.updateScrollState(el);
  }

  /**
   * Links in the text always open in a new tab (never navigate the reader
   * away). Enter on a focused link fires the same click.
   */
  @HostListener('click', ['$event'])
  onContentClick(event: MouseEvent): void {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    event.preventDefault();
    if (!this.print && typeof window !== 'undefined') {
      window.open(link.href, '_blank', 'noopener,noreferrer');
    }
  }

  /** Print: shrink the text in steps until it fits (or reaches the minimum size). */
  private fitForPrint(el: HTMLElement): void {
    const content = el.querySelector<HTMLElement>('.content');
    if (!content) return;
    // `zoom` scales the text with its own (preset / inline) size and line height.
    content.style.zoom = '1';
    const base = parseFloat(getComputedStyle(content).fontSize) || 16;
    let scale = 1;
    while (el.scrollHeight > el.clientHeight + 1 && scale > PRINT_MIN_SCALE && base * (scale - PRINT_SCALE_STEP) >= PRINT_MIN_FONT_PX) {
      scale = Math.round((scale - PRINT_SCALE_STEP) * 100) / 100;
      content.style.zoom = String(scale);
    }
    if (scale !== this.printScale) {
      this.printScale = scale;
      this.cdr.markForCheck();
    }
  }

  /**
   * Reading layout: the page's body text size in CSS px. The viewport tags the
   * page canvas (page view) and itself (panel view) with the size in px of the
   * page's format frame and the frame size (`data-pw-reading-px`,
   * `data-pw-frame-w/h`): page view scales it by the canvas width, panel view
   * as the page would show on this screen (like panel borders). Null outside a
   * viewport (the widget's box-based size applies).
   */
  static readingFontPx(el: HTMLElement): number | null {
    const holder = el.closest<HTMLElement>('[data-pw-reading-px]');
    if (!holder) return null;
    const px = Number(holder.getAttribute('data-pw-reading-px'));
    const fw = Number(holder.getAttribute('data-pw-frame-w'));
    const fh = Number(holder.getAttribute('data-pw-frame-h'));
    if (!(px > 0) || !(fw > 0) || !(fh > 0)) return null;
    if (holder.classList.contains('page-canvas')) {
      const width = holder.clientWidth;
      return width > 0 ? px * (width / fw) : null;
    }
    const rect = holder.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? px * Math.min(rect.width / fw, rect.height / fh) : null;
  }

  /**
   * Reading layout: centre the text block at the measure, two columns when the
   * box allows them; columns that do not fit shrink (screen: to
   * READING_MIN_SHRINK, then one scrolling column; print: like fitForPrint).
   */
  private layoutReading(el: HTMLElement): void {
    const content = el.querySelector<HTMLElement>('.content');
    if (!content) return;
    const card = el.closest<HTMLElement>('.pw-scroll');
    const reading = ScrollTextLayerComponent.readingFontPx(el);
    if (card) {
      if (reading) card.style.setProperty('--pw-reading-font', `${Math.round(reading * 100) / 100}px`);
      else card.style.removeProperty('--pw-reading-font');
    }
    const cs = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    const box = {
      width: el.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight),
      height: el.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom),
    };
    if (!(box.width > 0) || !(box.height > 0)) return;
    const apply = (shrink: number, maxColumns: 1 | 2): 1 | 2 => {
      content.style.setProperty('--pw-reading-shrink', String(shrink));
      const font = parseFloat(getComputedStyle(content).fontSize) || 16;
      const cols = readingColumns(box, font, maxColumns);
      content.style.maxWidth = `${cols.width}px`;
      content.style.columnCount = cols.columns === 2 ? '2' : '';
      content.style.columnGap = cols.columns === 2 ? `${cols.gap}px` : '';
      content.classList.toggle('two-columns', cols.columns === 2);
      return cols.columns;
    };
    const fits = () => content.offsetHeight <= box.height + 1;

    let columns = apply(1, 2);
    const base = parseFloat(getComputedStyle(content).fontSize) || 16;
    let shrink = 1;
    if (this.print) {
      while (!fits() && shrink > PRINT_MIN_SCALE && base * (shrink - PRINT_SCALE_STEP) >= PRINT_MIN_FONT_PX) {
        shrink = Math.round((shrink - PRINT_SCALE_STEP) * 100) / 100;
        columns = apply(shrink, columns);
      }
      this.printScale = shrink;
    } else if (columns === 2) {
      while (!fits() && shrink - PRINT_SCALE_STEP >= READING_MIN_SHRINK - 1e-6) {
        shrink = Math.round((shrink - PRINT_SCALE_STEP) * 100) / 100;
        columns = apply(shrink, 2);
      }
      if (!fits()) columns = apply(1, 1);
    }
    if (columns !== this.columns) {
      this.columns = columns;
      this.cdr.markForCheck();
    }
  }

  private measure(): void {
    const el = this.scrollerRef?.nativeElement;
    if (!el) return;
    if (this.reading) {
      // The trial layouts (two columns first) can clamp the scroll position: keep the reader's place.
      const keep = el.scrollTop;
      this.layoutReading(el);
      if (keep > 0 && el.scrollTop !== keep) el.scrollTop = keep;
    } else if (this.print) {
      this.fitForPrint(el);
    }
    this.updateScrollState(el);
  }

  /** Overflow and the top / bottom fades from the scroller's current position. */
  private updateScrollState(el: HTMLElement): void {
    const overflowing = el.scrollHeight > el.clientHeight + 1;
    const atTop = el.scrollTop <= 1;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if (overflowing !== this.overflowing || atTop !== this.atTop || atBottom !== this.atBottom) {
      this.overflowing = overflowing;
      this.atTop = atTop;
      this.atBottom = atBottom;
      this.cdr.markForCheck();
    }
  }
}
