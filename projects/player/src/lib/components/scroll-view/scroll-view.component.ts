/**
 * Scroll View Component (`pw-scroll-view`, format 1.20)
 *
 * The vertical strip: its own scroll container with the items of a
 * {@link ScrollViewController} positioned absolutely in a box of the strip's
 * total height. Only the items near the viewport are mounted (1.5 viewport
 * heights above, 2.5 below, at most 14 panels); images further down are
 * preloaded. Scrolling is read in a passive listener and a frame callback
 * outside Angular's zone; only real changes (mounted range, current item)
 * enter it.
 *
 * Height corrections above the reading line move `scrollTop` by the same
 * amount in the same frame — every browser, since Safari has no scroll
 * anchoring. While the reader flings, corrections wait for the end of
 * scrolling (setting `scrollTop` stops WebKit momentum) unless they exceed
 * half a viewport height (concept §8.4).
 *
 * The cover and the chapter dividers are drawn here. The other cards
 * (decision, lock, gate, end, stop) come from the host's
 * `<ng-template pwScrollCard let-item>`: they need the shell's state (choices,
 * the paywall, the age gate, likes). Every card is measured from the DOM.
 */
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  ContentChild,
  Directive,
  TemplateRef,
  computed,
  forwardRef,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import type { BalloonConfig, Character, Hotspot, LocaleCode, PreloadSettings, VariableContext } from '../../types';
import { PanelBodyComponent } from '../panel-body/panel-body.component';
import { ManifestService } from '../../services/manifest.service';
import { PreloadService } from '../../services/preload.service';
import { AssetUrlService } from '../../services/asset-url.service';
import { DEFAULT_THEME_COLORS, ThemeService, contrastRatio, readableOn, themeOverrideVars } from '../../services/theme.service';
import { ScrollViewController, type ScrollMountedItem } from '../../services/scroll-view.controller';
import type { ScrollPathItem } from '../../utils/scroll-path';
import type { ScrollRange } from '../../utils/scroll-layout';
import { quantizeTargetWidth, selectImageVariantForWidth } from '../../utils/image-variant-utils';
import { resolvePanelBorder, type ResolvedPanelBorder } from '../../utils/panel-border';
import { layerAltTextFor, pickLocalizedText } from '../../utils/panel-body-utils';
import { mainImageLayerId, panelDescriptionText } from '../../utils/panel-description-utils';
import { chapterNumberOf } from '../../utils/text-panel';
import { FootnoteViewCache, type PanelFootnoteView } from '../../utils/footnote-view';
import { footnoteMarkSize, type ResolvedFootnote } from '../../utils/footnote-marks';
import { footnoteText } from '../overlays/footnote-marks/footnote-marks.component';
import { uiText } from '../../utils/ui-text';

/** English fallback for the `scroll.*` keys the strip itself shows. */
const SCROLL_TEXT_EN: Record<string, string> = {
  content_warning: 'Content warning: {{list}}',
  show: 'Show',
};

/** Scrolling has ended after this long without a scroll event (no `scrollend`). */
export const SCROLL_IDLE_MS = 150;

/** The feed stays `aria-busy` until no items were appended for this long. */
export const SCROLL_BUSY_MS = 300;

/** Context of a card template: the item and its index in the strip. */
export interface ScrollCardContext {
  $implicit: ScrollPathItem;
  index: number;
}

/**
 * The host's card template (`<ng-template pwScrollCard let-item let-index="index">`):
 * drawn for decision, lock, gate, end and stop items.
 */
@Directive({ selector: 'ng-template[pwScrollCard]' })
export class ScrollCardDirective {
  readonly template = inject<TemplateRef<ScrollCardContext>>(TemplateRef);

  static ngTemplateContextGuard(_dir: ScrollCardDirective, ctx: unknown): ctx is ScrollCardContext {
    return true;
  }
}

/** A footnote mark activated on a strip panel. */
export interface ScrollFootnoteEvent {
  item: ScrollPathItem;
  footnoteId: string;
}

/** A hotspot activated on a strip item. */
export interface ScrollHotspotEvent {
  item: ScrollPathItem;
  hotspot: Hotspot;
  x: number;
  y: number;
}

@Component({
  selector: 'pw-scroll-view',
  imports: [PanelBodyComponent, NgTemplateOutlet, forwardRef(() => ScrollMeasureDirective)],
  templateUrl: './scroll-view.component.html',
  styleUrls: ['./scroll-view.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pw-scroll-view' },
})
export class ScrollViewComponent implements OnChanges, AfterViewInit, OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly manifestService = inject(ManifestService);
  private readonly preloadService = inject(PreloadService);
  private readonly assetUrlService = inject(AssetUrlService);
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly theme = toSignal(inject(ThemeService, { optional: true })?.theme$ ?? of(null), { requireSync: true });
  private readonly backgroundColor = signal<string | null>(null);

  /**
   * Theme colours of the cards, which lie directly on the background: where
   * the theme's text could not be read there (a dark theme on white pages),
   * those of the default theme that can. The panels keep the work's theme.
   */
  readonly cardTheme = computed<Record<string, string>>(() => {
    const background = this.backgroundColor();
    const colors = this.theme()?.colors ?? DEFAULT_THEME_COLORS.dark;
    if (!background || contrastRatio(colors.onSurface, background) >= 4.5) return {};
    const { surface, onSurface, surfaceMuted, onSurfaceMuted, border } =
      DEFAULT_THEME_COLORS[readableOn(background) === '#ffffff' ? 'dark' : 'light'];
    return themeOverrideVars({ surface, onSurface, surfaceMuted, onSurfaceMuted, border });
  });

  @Input({ required: true }) controller!: ScrollViewController;
  @Input() locale: LocaleCode = 'en-US';
  @Input() rtl = false;
  @Input() speechEnabled = true;
  @Input() reducedMotion = false;
  @Input() variableContext: VariableContext | null = null;
  @Input() workBalloonConfig: BalloonConfig | null = null;
  @Input() characters: Character[] = [];
  @Input() preload: PreloadSettings | null = null;
  /** Accessible name of the strip (the work's title). */
  @Input() label = '';
  /** The cover image (the cover item); `srcset` / `sizes` as the shell's cover. */
  @Input() coverUrl = '';
  @Input() coverSrcset = '';
  @Input() coverSizes = '';
  /** Hex colour behind the strip (the host paints it): what the cards write on it stays readable. */
  @Input() set background(color: string | null) {
    this.backgroundColor.set(color);
  }
  /**
   * The footnotes of a chapter, numbered as the shell numbers them (panel id
   * → notes); null = none. Marks are drawn while `footnotesEnabled`.
   */
  @Input() footnotes: ((chapterId: string) => ReadonlyMap<string, readonly ResolvedFootnote[]> | null) | null = null;
  @Input() footnotesEnabled = true;
  /** The footnote whose sheet is open (its mark is drawn active). */
  @Input() activeFootnote: { panelId: string; footnoteId: string } | null = null;

  @Output() hotspotActivate = new EventEmitter<ScrollHotspotEvent>();
  @Output() lockedActivate = new EventEmitter<ScrollPathItem>();
  /** A tap on a panel outside hotspots and balloons (the shell toggles the toolbar). */
  @Output() panelTap = new EventEmitter<ScrollPathItem>();
  @Output() footnoteActivate = new EventEmitter<ScrollFootnoteEvent>();

  @ContentChild(ScrollCardDirective) cardTemplate?: ScrollCardDirective;

  @ViewChild('scroller', { static: true }) scrollerRef!: ElementRef<HTMLElement>;

  /** Index range of the mounted items. */
  private readonly range = signal<ScrollRange>({ start: 0, end: 0 });
  /** The item holding the focus stays mounted. */
  private readonly focused = signal<number>(-1);

  readonly mounted = computed<ScrollMountedItem[]>(() => {
    const controller = this.controllerSignal();
    if (!controller) return [];
    controller.version();
    controller.items();
    const focused = this.focused();
    return controller.mounted(this.range(), focused >= 0 ? [focused] : []);
  });

  readonly totalHeight = computed(() => {
    const controller = this.controllerSignal();
    if (!controller) return 0;
    controller.version();
    return controller.layout.totalHeight;
  });

  readonly stripWidth = computed(() => {
    const controller = this.controllerSignal();
    if (!controller) return 0;
    controller.version();
    return controller.width;
  });

  readonly current = computed(() => this.controllerSignal()?.current() ?? -1);

  /** `aria-busy` of the feed: items are being appended while the reader scrolls (§12). */
  readonly busy = signal(false);

  /** `aria-setsize`: the item count once the strip reached the end (*The end*, the loop stop), else -1 (unknown). */
  readonly setSize = computed(() => {
    const controller = this.controllerSignal();
    if (!controller) return -1;
    const items = controller.items();
    const last = items[items.length - 1];
    return last && (last.kind === 'end' || last.kind === 'stop') ? items.length : -1;
  });
  /** The item that plays (clock, voices, video): the current one once scrolling settled (§9.3). */
  readonly active = computed(() => this.controllerSignal()?.active() ?? -1);

  private readonly controllerSignal = signal<ScrollViewController | null>(null);
  /** Variant width per item key (physical px): upgrade-only while mounted. */
  private readonly targetWidths = new Map<string, number>();
  /** `borderOf` per panel object: a stable input keeps the OnPush panel body from re-rendering on every check. */
  private readonly borders = new WeakMap<object, { work: unknown; border: ResolvedPanelBorder }>();
  /**
   * The scroller's height as of the last frame. Templates read this, never
   * `clientHeight`: a layout read in a template forces a reflow on every
   * check of every item (the emulated performance pass found it).
   */
  private readonly viewportH = signal(0);
  private readonly preloaded = new Set<string>();
  private readonly footnoteViews = new FootnoteViewCache();
  private readonly labels = new Map<string, string>();

  private frame = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private seenTimer: ReturnType<typeof setTimeout> | null = null;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private cardObserver: ResizeObserver | null = null;
  private lastWidth = 0;
  private scrolling = false;
  /** Corrections above the reading line held back while the reader flings. */
  private readonly deferred: (() => number)[] = [];
  private viewReady = false;
  private readonly listeners: (() => void)[] = [];

  constructor() {
    // A new strip: scroll to its start.
    effect(() => {
      const controller = this.controllerSignal();
      if (!controller) return;
      controller.generation();
      if (this.viewReady) queueMicrotask(() => this.scrollToStart());
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['controller']) this.controllerSignal.set(this.controller);
    if (changes['locale'] && !changes['locale'].firstChange && this.viewReady) {
      // Localized artwork can differ in size, card text in length.
      this.relayoutFromAnchor(() => this.controller.relayout());
    }
  }

  ngAfterViewInit(): void {
    const scroller = this.scrollerRef.nativeElement;
    this.zone.runOutsideAngular(() => {
      const onScroll = (): void => this.onScroll();
      const onScrollEnd = (): void => this.onIdle();
      const onLoad = (event: Event): void => this.onImageLoad(event);
      const onFocusIn = (event: Event): void => this.onFocusIn(event);
      scroller.addEventListener('scroll', onScroll, { passive: true });
      scroller.addEventListener('scrollend', onScrollEnd, { passive: true });
      scroller.addEventListener('load', onLoad, true);
      scroller.addEventListener('focusin', onFocusIn);
      this.listeners.push(
        () => scroller.removeEventListener('scroll', onScroll),
        () => scroller.removeEventListener('scrollend', onScrollEnd),
        () => scroller.removeEventListener('load', onLoad, true),
        () => scroller.removeEventListener('focusin', onFocusIn)
      );
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.onResize());
        this.resizeObserver.observe(scroller);
      }
    });
    this.viewReady = true;
    this.lastWidth = scroller.clientWidth;
    this.controller.setContainerWidth(scroller.clientWidth);
    this.scrollToStart();
  }

  ngOnDestroy(): void {
    for (const remove of this.listeners) remove();
    this.resizeObserver?.disconnect();
    this.cardObserver?.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    for (const timer of [this.idleTimer, this.settleTimer, this.seenTimer, this.busyTimer]) if (timer) clearTimeout(timer);
  }

  // ---------------------------------------------------------------------------
  // Template helpers
  // ---------------------------------------------------------------------------

  trackItem(_: number, mounted: ScrollMountedItem): string {
    return mounted.item.key;
  }

  targetWidthFor(mounted: ScrollMountedItem): number {
    const box = mounted.geometry.panel?.boxWidth ?? 0;
    if (box <= 0) return 0;
    const width = quantizeTargetWidth(box * devicePixelRatioOf());
    const previous = this.targetWidths.get(mounted.item.key) ?? 0;
    if (width > previous) this.targetWidths.set(mounted.item.key, width);
    return Math.max(width, previous);
  }

  borderOf(mounted: ScrollMountedItem): ResolvedPanelBorder | null {
    const panel = mounted.item.panel;
    if (!panel) return null;
    const work = this.manifestService.getManifest()?.settings?.typography?.panel_border_style;
    const cached = this.borders.get(panel);
    if (cached && cached.work === work) return cached.border;
    const border = resolvePanelBorder(work, panel.border);
    this.borders.set(panel, { work, border });
    return border;
  }

  /**
   * The item's accessible name (§12): a panel's description (format 1.19),
   * else its main image's alt text; a chapter divider's number and title; the
   * cover's work title. Cards are named by their own headings.
   */
  itemLabel(item: ScrollPathItem): string {
    const key = `${item.key}|${this.locale}`;
    const cached = this.labels.get(key);
    if (cached !== undefined) return cached;
    let label = '';
    if (item.kind === 'panel' && item.panel) {
      label = panelDescriptionText(item.panel, this.locale);
      const imageId = label ? undefined : mainImageLayerId(item.panel);
      const image = imageId ? item.panel.layers?.find((layer) => layer.id === imageId) : undefined;
      if (image) label = layerAltTextFor(this.manifestService.getManifest()?.assets?.catalog, image, item.panel, this.locale);
    } else if (item.kind === 'chapter') {
      label = [this.chapterNumber(item), this.chapterTitle(item)].filter(Boolean).join(': ');
    } else if (item.kind === 'cover') {
      label = this.label;
    }
    if (this.labels.size > 500) this.labels.clear();
    this.labels.set(key, label);
    return label;
  }

  chapterTitle(item: ScrollPathItem): string {
    const chapter = this.manifestService.getChapter(item.chapterId);
    return pickLocalizedText(chapter?.title, this.locale);
  }

  /** The chapter divider's number line (*Chapter 2*): its place among the numbered chapters, '' when it is not one. */
  chapterNumber(item: ScrollPathItem): string {
    const n = chapterNumberOf(this.manifestService.getManifest()?.chapters, item.chapterId);
    return n ? uiText(this.translate, 'navigation.chapter_n', 'Chapter {{n}}', { n }) : '';
  }

  /** A hotspot choice taken in the card below the panel: its hotspot is drawn as chosen. */
  chosenAfter(mounted: ScrollMountedItem): string | null {
    const next = this.controller.items()[mounted.index + 1];
    return next?.kind === 'decision' ? (next.chosen ?? null) : null;
  }

  /** The footnote marks of a strip panel (null: none, or the toggle is off). */
  footnotesOf(item: ScrollPathItem): PanelFootnoteView | null {
    if (!this.footnotesEnabled || !this.footnotes || !item.panelId) return null;
    const notes = this.footnotes(item.chapterId)?.get(item.panelId);
    if (!notes?.length) return null;
    const lang = this.translate?.currentLang ?? '';
    return this.footnoteViews.get(item.key, notes, item.panel, this.speechEnabled, lang, (note) =>
      footnoteText(this.translate, note.kind === 'source' ? 'mark_source' : 'mark_note', { n: note.number }));
  }

  /** Mark size: 2.2 % of the shorter side of the strip as shown (16–26 px), as panel view. */
  footnoteMarkPx(): number {
    return footnoteMarkSize(Math.min(this.stripWidth(), this.viewportH() || this.viewportHeight()));
  }

  activeFootnoteOf(item: ScrollPathItem): string | null {
    return this.activeFootnote && this.activeFootnote.panelId === item.panelId ? this.activeFootnote.footnoteId : null;
  }

  onFootnote(item: ScrollPathItem, footnoteId: string): void {
    this.footnoteActivate.emit({ item, footnoteId });
  }

  /** The panel's content warnings (format identifiers), or null: the panel is blurred behind them. */
  contentWarningOf(item: ScrollPathItem): string | null {
    const warnings = (item.panel?.contentWarnings ?? []).filter((warning) => typeof warning === 'string' && warning.trim());
    return warnings.length ? this.text('content_warning', { list: warnings.join(', ') }) : null;
  }

  text(key: string, params?: Record<string, unknown>): string {
    return uiText(this.translate, 'scroll.' + key, SCROLL_TEXT_EN[key], params);
  }

  /** Card items observe their own height (they size to their content). */
  observeCard(element: HTMLElement): void {
    if (!this.cardObserver && typeof ResizeObserver !== 'undefined') {
      this.cardObserver = this.zone.runOutsideAngular(() => new ResizeObserver((entries) => this.onCardResize(entries)));
    }
    this.cardObserver?.observe(element);
  }

  unobserveCard(element: HTMLElement): void {
    this.cardObserver?.unobserve(element);
  }

  onHotspot(item: ScrollPathItem, event: { hotspot: Hotspot; x: number; y: number }): void {
    this.hotspotActivate.emit({ item, ...event });
  }

  onPanelClick(item: ScrollPathItem, event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, [role="button"], .pw-hotspot, .pw-speech-bubble')) return;
    this.panelTap.emit(item);
  }

  /**
   * Plan again below the current item (a store change that is not a commit,
   * concept §7.3); unchanged items keep their DOM.
   */
  replan(): void {
    const scroller = this.scrollerRef.nativeElement;
    this.zone.run(() => this.controller.replanBelowCurrent(scroller.scrollTop, this.viewportHeight()));
    this.refresh();
  }

  /** The items changed outside a scroll (a choice, a jump, *Change choice*): extend, mount, preload. */
  refresh(): void {
    this.syncStripHeight();
    this.tick();
  }

  /** The scroll position (bookmarks). */
  get scrollTop(): number {
    return this.scrollerRef.nativeElement.scrollTop;
  }

  /** Scroll so the item's top is at the viewport's top (navigation, *Start of the chapter*). */
  scrollToIndex(index: number, behavior: ScrollBehavior = 'auto', options: { focus?: boolean } = {}): void {
    const scroller = this.scrollerRef.nativeElement;
    const top = this.controller.layout.topOf(index);
    if (!Number.isFinite(top)) return;
    this.controller.pin(index);
    this.syncStripHeight();
    if (options.focus) this.focused.set(index);
    if (behavior === 'auto') scroller.scrollTop = top;
    else scroller.scrollTo({ top, behavior });
    this.tick();
    if (options.focus) this.focusItem(index);
  }

  /** Items were appended: the feed is busy until no more came for a moment (screen readers wait, §12). */
  private markBusy(): void {
    if (!this.busy()) this.zone.run(() => this.busy.set(true));
    if (this.busyTimer) clearTimeout(this.busyTimer);
    this.busyTimer = setTimeout(() => {
      this.busyTimer = null;
      this.zone.run(() => this.busy.set(false));
    }, SCROLL_BUSY_MS);
  }

  /** The index of the item that holds the focus, or -1 (`J` / `K` step from it, not from a scroll still in flight). */
  focusedIndex(): number {
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const item = active?.closest?.<HTMLElement>('.pw-scroll-item');
    if (!item || !this.scrollerRef.nativeElement.contains(item)) return -1;
    const index = Number(item.dataset['index']);
    return Number.isInteger(index) ? index : -1;
  }

  /** Move focus to an item (`J` / `K`) once it is rendered; it stays mounted while it holds focus. */
  private focusItem(index: number): void {
    const focus = (): void => {
      const element = this.scrollerRef.nativeElement.querySelector<HTMLElement>(`.pw-scroll-item[data-index="${index}"]`);
      element?.focus({ preventScroll: true });
    };
    if (typeof requestAnimationFrame === 'undefined') {
      setTimeout(focus);
    } else {
      requestAnimationFrame(focus);
    }
  }

  /**
   * Write the strip's height to the DOM now: the binding follows only at the
   * next change detection, and until then the browser clamps a scroll
   * position below the old height (a strip that starts mid-chapter would
   * open at its top).
   */
  private syncStripHeight(): void {
    const strip = this.scrollerRef.nativeElement.firstElementChild as HTMLElement | null;
    if (strip) strip.style.height = `${this.controller.layout.totalHeight}px`;
  }

  // ---------------------------------------------------------------------------
  // Scrolling
  // ---------------------------------------------------------------------------

  private scrollToStart(): void {
    const scroller = this.scrollerRef.nativeElement;
    this.controller.setContainerWidth(scroller.clientWidth);
    this.controller.fill(0, this.viewportHeight(), this.minPanelsAhead());
    const top = this.controller.startTop();
    this.controller.fill(top, this.viewportHeight(), this.minPanelsAhead());
    this.syncStripHeight();
    scroller.scrollTop = top;
    this.tick();
  }

  private onScroll(): void {
    this.scrolling = true;
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.tick();
      });
    }
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.onIdle(), SCROLL_IDLE_MS);
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.zone.run(() => this.controller.markSettled()), 400);
  }

  /** Scrolling ended: apply held-back corrections, prepend the previous chapter at the top. */
  private onIdle(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.scrolling = false;
    const scroller = this.scrollerRef.nativeElement;
    let shift = 0;
    for (const correction of this.deferred.splice(0)) shift += correction();
    if (scroller.scrollTop <= 1) {
      shift += this.zone.run(() => this.controller.prependPrevious());
    }
    if (shift) {
      scroller.scrollTop += shift;
      this.tick();
    }
  }

  /** One frame: follow the reader, extend the path, mount and preload. */
  private tick(): void {
    const scroller = this.scrollerRef.nativeElement;
    const top = scroller.scrollTop;
    const vh = this.viewportHeight();
    if (vh !== this.viewportH()) this.viewportH.set(vh);
    const controller = this.controller;
    const before = controller.current();
    const beforeActive = controller.active();
    const recheck = controller.update(top, vh, now());
    const added = controller.fill(top, vh, this.minPanelsAhead());
    if (added.length) this.markBusy();
    const range = controller.mountRange(top, vh);
    const old = this.range();
    if (
      before !== controller.current() ||
      beforeActive !== controller.active() ||
      added.length ||
      range.start !== old.start ||
      range.end !== old.end
    ) {
      this.zone.run(() => this.range.set(range));
    }
    this.preloadAhead(top, vh, range);
    if (this.seenTimer) clearTimeout(this.seenTimer);
    this.seenTimer = recheck === null ? null : setTimeout(() => this.tick(), recheck + 16);
  }

  private viewportHeight(): number {
    return this.scrollerRef.nativeElement.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 0);
  }

  private minPanelsAhead(): number {
    return Math.max(1, this.preload?.panelsAhead ?? 2) * 2;
  }

  private preloadAhead(scrollTop: number, viewportHeight: number, range: ScrollRange): void {
    if (this.preload?.strategy === 'none') return;
    if (this.preload?.maxConcurrent) this.preloadService.setMaxConcurrent(this.preload.maxConcurrent);
    const items = this.controller.items();
    const dpr = devicePixelRatioOf();
    for (const index of this.controller.preloadIndices(scrollTop, viewportHeight, this.minPanelsAhead())) {
      const item = items[index];
      const box = this.controller.geometryOf(index)?.panel?.boxWidth ?? 0;
      if (!item?.panel || box <= 0) continue;
      const width = quantizeTargetWidth(box * dpr);
      const mounted = index >= range.start && index < range.end;
      for (const layer of item.panel.layers ?? []) {
        if (layer.kind !== 'image' || typeof layer.assetId !== 'string') continue;
        const asset = this.manifestService.getAsset(layer.assetId, this.locale);
        const variant = selectImageVariantForWidth(asset?.variants as never, width);
        if (!variant?.src || this.preloaded.has(variant.src)) continue;
        this.preloaded.add(variant.src);
        this.preloadService.add({
          id: variant.src,
          type: 'image',
          url: this.assetUrlService.resolve(variant.src, 'image'),
          priority: mounted ? 'high' : 'low',
          panelId: item.panelId,
          chapterId: item.chapterId,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Size changes
  // ---------------------------------------------------------------------------

  private onResize(): void {
    const scroller = this.scrollerRef.nativeElement;
    const width = scroller.clientWidth;
    if (width !== this.lastWidth) {
      this.lastWidth = width;
      this.relayoutFromAnchor(() => this.controller.setContainerWidth(width));
    } else {
      // Height only (URL bar, keyboard): the windows move, the layout stays.
      this.tick();
    }
  }

  /** Change the layout and keep the reading line on the same place of the same item. */
  private relayoutFromAnchor(change: () => unknown): void {
    const scroller = this.scrollerRef.nativeElement;
    const vh = this.viewportHeight();
    const anchor = this.controller.anchor(scroller.scrollTop, vh);
    this.zone.run(() => change());
    const top = anchor ? this.controller.scrollTopFor(anchor, vh) : null;
    if (top !== null) {
      this.syncStripHeight();
      scroller.scrollTop = top;
    }
    this.tick();
  }

  private onCardResize(entries: ResizeObserverEntry[]): void {
    for (const entry of entries) {
      const element = entry.target as HTMLElement;
      const index = Number(element.closest<HTMLElement>('[data-index]')?.dataset['index']);
      const height = element.offsetHeight;
      if (!Number.isInteger(index) || !(height > 0)) continue;
      this.correct(index, this.controller.measureDelta(index, height), (i) => this.controller.measure(i, height));
    }
  }

  /** A panel laid out without artwork dimensions: use the loaded image's aspect. */
  private onImageLoad(event: Event): void {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.naturalWidth || !img.naturalHeight) return;
    const index = Number(img.closest<HTMLElement>('[data-index]')?.dataset['index']);
    if (!Number.isInteger(index) || !this.controller.geometryOf(index)?.estimated) return;
    const aspect = img.naturalWidth / img.naturalHeight;
    this.correct(index, this.controller.aspectDelta(index, aspect), (i) => this.controller.correctAspect(i, aspect));
  }

  /**
   * Apply a height change of item `index`. Above the reading line the scroll
   * position follows in the same frame; during a fling that waits for the end
   * of scrolling unless the change is larger than half a viewport height.
   */
  private correct(index: number, expected: number, apply: (index: number) => number): void {
    if (!expected) return;
    const scroller = this.scrollerRef.nativeElement;
    const vh = this.viewportHeight();
    const above = index < this.controller.anchorIndex(scroller.scrollTop, vh);
    if (!above) {
      if (this.zone.run(() => apply(index))) this.tick();
      return;
    }
    if (this.scrolling && Math.abs(expected) <= vh / 2) {
      // Held back by key: a prepend can move the item before scrolling ends.
      const key = this.controller.items()[index]?.key;
      this.deferred.push(() => {
        const at = key ? this.controller.indexOfKey(key) : -1;
        return at >= 0 ? this.zone.run(() => apply(at)) : 0;
      });
      return;
    }
    const delta = this.zone.run(() => apply(index));
    if (delta) {
      scroller.scrollTop += delta;
      this.tick();
    }
  }

  private onFocusIn(event: Event): void {
    const index = Number((event.target as HTMLElement | null)?.closest<HTMLElement>('[data-index]')?.dataset['index']);
    if (Number.isInteger(index) && index !== this.focused()) this.zone.run(() => this.focused.set(index));
  }
}

function devicePixelRatioOf(): number {
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Reports a card's element to the strip, which measures its height. */
@Directive({ selector: '[pwScrollMeasure]' })
export class ScrollMeasureDirective implements AfterViewInit, OnDestroy {
  private readonly strip = inject(ScrollViewComponent);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  ngAfterViewInit(): void {
    this.strip.observeCard(this.element.nativeElement);
  }

  ngOnDestroy(): void {
    this.strip.unobserveCard(this.element.nativeElement);
  }
}
