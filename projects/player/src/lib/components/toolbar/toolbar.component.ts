/**
 * Toolbar Component
 * Bottom toolbar with all player controls
 */

import {
  Component,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  ElementRef,
  ViewChild,
  AfterViewInit,
  OnChanges,
  OnDestroy,
  HostListener,
  SimpleChanges,
} from '@angular/core';

import { TranslatePipe } from '@ngx-translate/core';
import type { LocaleCode, ViewMode } from '../../types';
import { PwIconComponent } from '../icon/pw-icon.component';

/** Icon and label of each view in the view menu (§10.5 of the scroll-view concept). */
const VIEW_ENTRIES: Readonly<Record<ViewMode, { icon: string; label: string }>> = {
  page: { icon: 'lucideLayoutGrid', label: 'toolbar.view_page' },
  panel: { icon: 'lucideSquare', label: 'toolbar.view_panel' },
  scroll: { icon: 'lucideGalleryVertical', label: 'toolbar.view_scroll' },
  canvas: { icon: 'lucideGlobe', label: 'toolbar.view_canvas' },
};

/** The view menu's width (px), as in the CSS. */
const VIEW_MENU_WIDTH = 220;

/**
 * Toolbar Component
 * Provides all player controls in a bottom toolbar
 */
@Component({
    selector: 'pw-toolbar',
    imports: [TranslatePipe, PwIconComponent],
    templateUrl: './toolbar.component.html',
    styleUrls: ['./toolbar.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ToolbarComponent implements AfterViewInit, OnChanges, OnDestroy {
  /**
   * Fit steps applied when the bar is still too narrow for its buttons
   * (cumulative `fit-N` classes on the container, see the CSS):
   *   1 Audio + SFX merged, Settings icon only (the desktop tier)
   *   2 right section (Contents, Characters, Alt, Choices, Extras) icon only
   *   3 center section (Speech, Audio, Voices, Autoplay, Thumbnails) icon only
   *   4 "Made with PanelWave" credit hidden (the help icon stays)
   *   5 icons only (the mobile tier)
   * The container queries set the floor per size; these steps go further
   * only as far as the current labels (locale) and buttons need.
   */
  static readonly MAX_FIT_LEVEL = 5;

  @ViewChild('container', { static: true }) private containerRef?: ElementRef<HTMLElement>;
  @ViewChild('bar', { static: true }) private barRef?: ElementRef<HTMLElement>;

  /** Fit step currently applied (0 = none). */
  fitLevel = 0;

  private resizeObserver?: ResizeObserver;
  private mutationObserver?: MutationObserver;
  private contentObserver?: ResizeObserver;
  /** Widths of the bar's sections right after the last fit (ours, not news). */
  private fittedSignature = '';
  private observedWidth = -1;
  private refitFrame = 0;

  /**
   * Current locale
   */
  @Input() locale: LocaleCode = 'en-US';

  /**
   * Available locales
   */
  @Input() availableLocales: LocaleCode[] = ['en-US'];

  /**
   * Current view mode
   */
  @Input() viewMode: ViewMode = 'panel';

  /**
   * Page view available
   */
  @Input() pageViewAvailable = false;

  /**
   * The views the reader can switch between here, in menu order. With two
   * the button toggles; with three or more it opens the view menu. Empty
   * (hosts that do not set it): the page / panel toggle by
   * `pageViewAvailable`, as before.
   */
  @Input() availableViews: readonly ViewMode[] = [];

  /**
   * Speech bubbles enabled
   */
  @Input() speechEnabled = true;

  /**
   * Audio enabled
   */
  @Input() audioEnabled = true;

  /**
   * SFX enabled
   */
  @Input() sfxEnabled = true;

  /**
   * Voices enabled (spoken lines of the balloons, voiceover bus)
   */
  @Input() voicesEnabled = true;

  /**
   * Autoplay enabled
   */
  @Input() autoplayEnabled = false;

  /**
   * Seconds per panel (autoplay). With the author's timing this is the
   * current panel's (page's) authored dwell time, shown for orientation.
   */
  @Input() secondsPerPanel = 5;

  /**
   * Autoplay timing source: 'author' (each panel's durationMs from the CMS
   * timeline) or 'manual' (the reader's seconds per panel).
   */
  @Input() autoplayTiming: 'author' | 'manual' = 'manual';

  /**
   * Autoplay progress (0-100)
   */
  @Input() autoplayProgress = 0;

  /**
   * Thumbnails visible
   */
  @Input() thumbnailsVisible = false;

  /**
   * Has alternatives for current panel
   */
  @Input() hasAlternatives = false;

  /**
   * Has branch choices ahead
   */
  @Input() hasBranches = false;

  /** The work has footnotes or a source list (format 1.17): offer "Notes & sources". */
  @Input() hasFootnotes = false;

  /** The footnote marks show on the panels (the Notes toggle's state). */
  @Input() footnotesEnabled = true;

  /** Offer the Notes toggle (work has footnotes, ui.controls.showFootnotesToggle not false). */
  @Input() footnotesToggleOffered = false;

  /** Spoken panel descriptions on (the Describe-panels toggle's state, format 1.19). */
  @Input() descriptionsEnabled = false;

  /** Offer the Describe-panels toggle (ui.controls.showDescriptionsToggle). */
  @Input() descriptionsToggleOffered = false;

  /** The chosen balloon size (format 1.20, low-vision readers). */
  @Input() balloonSize: 'normal' | 'large' | 'extra-large' = 'normal';

  /**
   * Offer the Aa button (tablets and larger, the work's showBalloonSizeToggle,
   * the host leaves the size to the reader). Shown in page and panel view.
   */
  @Input() balloonSizeToggleOffered = false;

  /**
   * Reader has liked this work (renders the Like button pressed)
   */
  @Input() liked = false;

  /**
   * Current panel is the reader's bookmark (renders the Bookmark button pressed)
   */
  @Input() bookmarked = false;

  /**
   * Show social controls
   */
  @Input() showSocial = true;

  /**
   * Visible state
   */
  @Input() visible = false;

  /**
   * Whether the player is in fullscreen (the button then returns to the
   * browser view).
   */
  @Input() fullscreen = false;

  /** Whether the browser can show the player in fullscreen (hides the button when not). */
  @Input() fullscreenAvailable = false;

  /** Fullscreen button clicked: enter fullscreen, or leave it. */
  @Output() toggleFullscreen = new EventEmitter<void>();

  /**
   * Toggle page/panel view
   */
  @Output() toggleView = new EventEmitter<void>();

  /** A view picked in the view menu. */
  @Output() selectView = new EventEmitter<ViewMode>();

  /** The view menu is open. */
  viewMenuOpen = false;
  /** The view menu's left edge in the bar (px), under its button and inside the bar. */
  viewMenuLeft = 0;

  /**
   * Locale changed
   */
  @Output() localeChange = new EventEmitter<LocaleCode>();

  /**
   * Toggle speech bubbles
   */
  @Output() toggleSpeech = new EventEmitter<void>();

  /**
   * Toggle audio
   */
  @Output() toggleAudio = new EventEmitter<void>();

  /**
   * Toggle SFX
   */
  @Output() toggleSfx = new EventEmitter<void>();

  /**
   * Toggle voices
   */
  @Output() toggleVoices = new EventEmitter<void>();

  /** Toggle the spoken panel descriptions. */
  @Output() toggleDescriptions = new EventEmitter<void>();

  /**
   * Toggle autoplay
   */
  @Output() toggleAutoplay = new EventEmitter<void>();

  /**
   * Seconds per panel changed
   */
  @Output() secondsPerPanelChange = new EventEmitter<number>();

  /**
   * Switch the autoplay timing source (the "Author" button restores the
   * author's timing after the reader picked a speed).
   */
  @Output() autoplayTimingChange = new EventEmitter<'author' | 'manual'>();

  /**
   * Toggle thumbnails
   */
  @Output() toggleThumbnails = new EventEmitter<void>();

  /**
   * Open table of contents
   */
  @Output() openToc = new EventEmitter<void>();

  /**
   * Open settings
   */
  @Output() openSettings = new EventEmitter<void>();

  /**
   * Open characters
   */
  @Output() openCharacters = new EventEmitter<void>();

  /**
   * Cycle alternatives
   */
  @Output() cycleAlternative = new EventEmitter<void>();

  /**
   * Show branch choices
   */
  @Output() showBranches = new EventEmitter<void>();

  /**
   * Open extras
   */
  @Output() openExtras = new EventEmitter<void>();

  /** Footnote marks on / off (format 1.17). */
  @Output() toggleFootnotes = new EventEmitter<void>();

  /** Aa button: the next balloon size (Normal → Large → Extra large → Normal; format 1.20). */
  @Output() cycleBalloonSize = new EventEmitter<void>();

  /** Translation key of the chosen balloon size's name. */
  get balloonSizeKey(): string {
    return `settings.balloon_size_${this.balloonSize.replace('-', '_')}`;
  }

  /** Open the "Notes & sources" overview (format 1.17). */
  @Output() openNotes = new EventEmitter<void>();

  /**
   * Like action
   */
  @Output() like = new EventEmitter<void>();

  /**
   * Bookmark action
   */
  @Output() bookmark = new EventEmitter<void>();

  /**
   * Share action
   */
  @Output() share = new EventEmitter<void>();

  /**
   * Open comments
   */
  @Output() openComments = new EventEmitter<void>();

  /**
   * Close toolbar
   */
  @Output() close = new EventEmitter<void>();

  /**
   * Open language modal
   */
  @Output() openLanguage = new EventEmitter<void>();

  ngAfterViewInit(): void {
    const container = this.containerRef?.nativeElement;
    if (container && typeof ResizeObserver !== 'undefined') {
      // Width only: the fit steps change the bar's content, never its width,
      // so this cannot loop.
      this.resizeObserver = new ResizeObserver((entries) => {
        const width = Math.round(entries[entries.length - 1]?.contentRect.width ?? 0);
        if (width !== this.observedWidth) {
          this.observedWidth = width;
          this.fit();
        }
      });
      this.resizeObserver.observe(container);
    }
    // Content changes no input announces: translations arriving (label
    // text), buttons and icons rendering. fit() only touches the container's
    // classes, outside the observed subtree, so this cannot loop either.
    const bar = this.barRef?.nativeElement;
    if (bar && typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver(() => this.scheduleFit());
      this.mutationObserver.observe(bar, { childList: true, subtree: true, characterData: true });
    }
    // Width changes without a DOM change (a web font swapping in). fit()
    // resizes the sections too, so only sizes different from the ones it
    // left behind count.
    if (bar && typeof ResizeObserver !== 'undefined') {
      this.contentObserver = new ResizeObserver(() => {
        if (this.sectionSignature(bar) !== this.fittedSignature) this.scheduleFit();
      });
    }
    // Web fonts change the label widths once they arrive.
    if (typeof document !== 'undefined') {
      document.fonts?.ready.then(() => this.scheduleFit()).catch(() => undefined);
    }
    this.fit();
  }

  ngOnChanges(changes: SimpleChanges = {}): void {
    if (changes['visible'] && !this.visible) this.viewMenuOpen = false;
    // Labels (locale), optional buttons (Alt, Choices, language) and the
    // autoplay controls change the content width: re-fit after rendering.
    this.scheduleFit();
  }

  /** The view button does something here. */
  get viewSwitchOffered(): boolean {
    return this.availableViews.length ? this.availableViews.length > 1 : this.pageViewAvailable;
  }

  /** The button opens the menu (three or more views). */
  get viewMenuOffered(): boolean {
    return this.availableViews.length > 2;
  }

  viewIcon(mode: ViewMode): string {
    return VIEW_ENTRIES[mode]?.icon ?? 'lucideSquare';
  }

  viewLabel(mode: ViewMode): string {
    return VIEW_ENTRIES[mode]?.label ?? 'toolbar.view';
  }

  onSelectView(mode: ViewMode): void {
    this.viewMenuOpen = false;
    if (mode !== this.viewMode) this.selectView.emit(mode);
  }

  /**
   * The bar scrolls sideways on narrow screens, which would clip a menu
   * inside it, so the menu is `position: fixed` in the bar (its transform
   * makes the bar the containing block): left under its button, kept
   * inside the bar.
   */
  private menuLeftFor(selector: string, width: number): number {
    const container = this.containerRef?.nativeElement;
    const button = container?.querySelector<HTMLElement>(selector);
    if (!container || !button) return 0;
    const bar = container.getBoundingClientRect();
    const left = button.getBoundingClientRect().left - bar.left;
    return Math.max(8, Math.min(left, bar.width - width - 8));
  }

  /** A click outside the view menu closes it. */
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: Event): void {
    if (!this.viewMenuOpen) return;
    const target = event.target as Node | null;
    const menu = this.containerRef?.nativeElement.querySelector('.view-dropdown');
    if (target && menu?.contains(target)) return;
    this.viewMenuOpen = false;
  }

  /** Escape inside the open view menu closes it and returns focus to the view button. */
  @HostListener('keydown.escape', ['$event'])
  onMenuEscape(event: Event): void {
    if (!this.viewMenuOpen) return;
    event.stopPropagation();
    this.viewMenuOpen = false;
    this.containerRef?.nativeElement.querySelector<HTMLElement>('.view-btn')?.focus();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
    this.contentObserver?.disconnect();
    if (this.refitFrame && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.refitFrame);
    }
  }

  /**
   * Apply the smallest fit step at which every button fits the bar without
   * scrolling. Starts from 0 each time, so it also widens again when space
   * grows. Below the mobile tier the bar may still scroll (icons only).
   */
  fit(): void {
    const container = this.containerRef?.nativeElement;
    const bar = this.barRef?.nativeElement;
    if (!container || !bar) return;
    let level = 0;
    this.applyFitLevel(container, level);
    while (level < ToolbarComponent.MAX_FIT_LEVEL && bar.scrollWidth > bar.clientWidth + 1) {
      level++;
      this.applyFitLevel(container, level);
    }
    this.fitLevel = level;
    this.fittedSignature = this.sectionSignature(bar);
    // (Re-)observe the bar's sections: the social one comes and goes.
    for (const child of Array.from(bar.children)) {
      this.contentObserver?.observe(child);
    }
  }

  private sectionSignature(bar: HTMLElement): string {
    return Array.from(bar.children)
      .map((child) => Math.round((child as HTMLElement).offsetWidth))
      .join(',');
  }

  private scheduleFit(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    if (this.refitFrame) cancelAnimationFrame(this.refitFrame);
    this.refitFrame = requestAnimationFrame(() => {
      this.refitFrame = 0;
      this.fit();
    });
  }

  /** Cumulative classes fit-1 … fit-N (DOM only: no change detection round). */
  private applyFitLevel(container: HTMLElement, level: number): void {
    for (let i = 1; i <= ToolbarComponent.MAX_FIT_LEVEL; i++) {
      container.classList.toggle(`fit-${i}`, i <= level);
    }
  }

  /**
   * Handle view toggle
   */
  onToggleView(): void {
    if (!this.viewSwitchOffered) return;
    if (this.viewMenuOffered) {
      if (!this.viewMenuOpen) this.viewMenuLeft = this.menuLeftFor('.view-btn', VIEW_MENU_WIDTH);
      this.viewMenuOpen = !this.viewMenuOpen;
      return;
    }
    this.toggleView.emit();
  }

  /**
   * Adjust seconds per panel
   */
  adjustSecondsPerPanel(delta: number): void {
    // From the author's timing, the reader's speed starts at the current
    // panel's authored time (whole seconds).
    const base = this.autoplayTiming === 'author' ? Math.round(this.secondsPerPanel) : this.secondsPerPanel;
    const newValue = Math.max(0.5, Math.min(120, base + delta));
    this.secondsPerPanelChange.emit(newValue);
  }

  /** Go back to the author's panel timing. */
  useAuthorTiming(): void {
    this.autoplayTimingChange.emit('author');
  }

  /**
   * Handle speech toggle
   */
  onToggleSpeech(): void {
    this.toggleSpeech.emit();
  }

  /**
   * Handle audio toggle
   */
  onToggleAudio(): void {
    this.toggleAudio.emit();
  }

  /**
   * Handle SFX toggle
   */
  onToggleSfx(): void {
    this.toggleSfx.emit();
  }

  /**
   * State of the merged Audio button (desktop and mobile toolbars, where
   * music and sound effects share one toggle): `mixed` when only one is on.
   */
  get audioSfxPressed(): 'true' | 'false' | 'mixed' {
    if (this.audioEnabled && this.sfxEnabled) return 'true';
    return this.audioEnabled || this.sfxEnabled ? 'mixed' : 'false';
  }

  /**
   * The merged Audio button shows "on" (highlight, speaker icon) only when
   * music and sound effects are both on. With one of them off it shows the
   * muted icon, so the button never claims a sound the reader cannot hear;
   * `aria-pressed="mixed"` (see {@link audioSfxPressed}) tells it apart from
   * both off.
   */
  get audioSfxOn(): boolean {
    return this.audioEnabled && this.sfxEnabled;
  }

  /**
   * Merged Audio button: both on → both off; otherwise (one or both off)
   * → both on, so a click always does what the icon shows.
   * Emits the existing per-channel toggles, so the host needs no new output.
   */
  onToggleAudioAndSfx(): void {
    if (this.audioSfxOn) {
      this.toggleAudio.emit();
      this.toggleSfx.emit();
      return;
    }
    if (!this.audioEnabled) this.toggleAudio.emit();
    if (!this.sfxEnabled) this.toggleSfx.emit();
  }

  /**
   * Handle voices toggle
   */
  onToggleVoices(): void {
    this.toggleVoices.emit();
  }

  /**
   * Handle autoplay toggle
   */
  onToggleAutoplay(): void {
    this.toggleAutoplay.emit();
  }

  /**
   * Handle thumbnails toggle
   */
  onToggleThumbnails(): void {
    this.toggleThumbnails.emit();
  }

  /**
   * Handle ToC open
   */
  onOpenToc(): void {
    this.openToc.emit();
  }

  /** Footnote marks toggle (format 1.17). */
  onToggleFootnotes(): void {
    this.toggleFootnotes.emit();
  }

  /** "Notes & sources" overview (format 1.17). */
  onOpenNotes(): void {
    this.openNotes.emit();
  }

  /**
   * Handle settings open
   */
  onOpenSettings(): void {
    this.openSettings.emit();
  }

  /**
   * Handle characters open
   */
  onOpenCharacters(): void {
    this.openCharacters.emit();
  }

  /**
   * Handle alternative cycle
   */
  onCycleAlternative(): void {
    this.cycleAlternative.emit();
  }

  /**
   * Handle branches display
   */
  onShowBranches(): void {
    this.showBranches.emit();
  }

  /**
   * Handle extras open
   */
  onOpenExtras(): void {
    this.openExtras.emit();
  }

  /**
   * Handle like
   */
  onLike(): void {
    this.like.emit();
  }

  /**
   * Handle bookmark
   */
  onBookmark(): void {
    this.bookmark.emit();
  }

  /**
   * Handle share
   */
  onShare(): void {
    this.share.emit();
  }

  /**
   * Handle comments
   */
  onOpenComments(): void {
    this.openComments.emit();
  }

  /**
   * Handle close
   */
  onClose(): void {
    this.close.emit();
  }
}
