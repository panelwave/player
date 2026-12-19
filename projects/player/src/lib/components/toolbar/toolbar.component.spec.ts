import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';

import { ToolbarComponent } from './toolbar.component';
import { PwIconComponent } from '../icon/pw-icon.component';

describe('ToolbarComponent', () => {
  let fixture: ComponentFixture<ToolbarComponent>;
  let component: ToolbarComponent;

  const btn = (label: string): HTMLButtonElement | null =>
    fixture.nativeElement.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const iconName = (label: string): string => {
    const de = fixture.debugElement.query(By.css(`button[aria-label="${label}"]`));
    return (de.query(By.directive(PwIconComponent)).componentInstance as PwIconComponent).name();
  };

  function set(inputs: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(inputs)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ToolbarComponent], providers: [provideTranslateService()],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      toolbar: {
        view_toggle: 'Toggle view',
        view_menu: 'Choose a view',
        view_page: 'Page view',
        view_panel: 'Panel view',
        view_scroll: 'Vertical scroll view',
        view_canvas: 'Canvas view',
        view: 'View',
        select_language: 'Language',
        speech_toggle: 'Toggle speech',
        audio_toggle: 'Toggle audio',
        sfx_toggle: 'Toggle SFX',
        audio_sfx_toggle: 'Toggle music and SFX',
        voices_toggle: 'Toggle voices',
        descriptions: 'Describe panels',
        descriptions_toggle: 'Hear/mute the panel descriptions',
        autoplay_toggle: 'Toggle autoplay',
        decrease_speed: 'Slower',
        increase_speed: 'Faster',
        seconds: '{{value}}s',
        thumbs_toggle: 'Toggle thumbnails',
        toc_open: 'Open contents',
        settings_open: 'Open settings',
        characters_open: 'Open characters',
        alt: 'Alt',
        alt_label: 'Alternative panels',
        alt_cycle: 'Cycle through alternative panels',
        choices: 'Choices',
        choices_label: 'Choices ahead',
        choices_view: 'View upcoming choices',
        extras: 'Extras',
        extras_open: 'View bonus content',
        like: 'Like',
        like_work: 'Like this work',
        like_remove: 'Remove like',
        bookmark: 'Bookmark',
        bookmark_panel: 'Bookmark this panel',
        bookmark_remove: 'Remove bookmark',
        share: 'Share',
        share_panel: 'Share this panel',
        comments: 'Comments',
        comments_view: 'View comments',
        close: 'Close toolbar',
        fullscreen_enter: 'Fullscreen',
        fullscreen_exit: 'Exit fullscreen',
        made_with: 'Made with',
        panelwave_link: 'PanelWave website',
        help_open: 'Open the player help',
        balloon_size: 'Balloons',
        balloon_size_toggle: 'Balloon size: {{size}}',
      },
      settings: {
        balloon_size_normal: 'Normal',
        balloon_size_large: 'Large',
        balloon_size_extra_large: 'Extra large',
      },
    });
    translate.use('en');
    fixture = TestBed.createComponent(ToolbarComponent);
    component = fixture.componentInstance;
    set({ visible: true });
  });

  it('reflects the visible input as a class', () => {
    const container = fixture.nativeElement.querySelector('.toolbar-container') as HTMLElement;
    expect(container.classList).toContain('visible');
    set({ visible: false });
    expect(container.classList).not.toContain('visible');
  });

  it('renders translated labels', () => {
    expect(btn('Toggle view')?.title).toBe('Toggle view');
    expect(btn('Toggle view')?.querySelector('.btn-label')?.textContent?.trim()).toBe('View');
  });

  describe('fullscreen', () => {
    it('is hidden when the browser cannot go fullscreen', () => {
      set({ fullscreenAvailable: false });
      expect(btn('Fullscreen')).toBeNull();
    });

    it('enters fullscreen, then offers the way back to the browser view', () => {
      const toggle = jasmine.createSpy('toggleFullscreen');
      component.toggleFullscreen.subscribe(toggle);
      set({ fullscreenAvailable: true, fullscreen: false });
      expect(iconName('Fullscreen')).toBe('lucideMaximize');
      btn('Fullscreen')?.click();
      expect(toggle).toHaveBeenCalledTimes(1);

      set({ fullscreen: true });
      expect(btn('Fullscreen')).toBeNull();
      expect(iconName('Exit fullscreen')).toBe('lucideMinimize');
      expect(btn('Exit fullscreen')?.getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('made with PanelWave + help', () => {
    it('links PanelWave to panelwave.org and the help icon to the player docs', () => {
      const credit = fixture.nativeElement.querySelector('.brand-credit') as HTMLElement;
      expect(credit.textContent?.replace(/\s+/g, ' ').trim()).toBe('Made with PanelWave');
      const link = credit.querySelector('a') as HTMLAnchorElement;
      expect(link.textContent?.trim()).toBe('PanelWave');
      expect(link.getAttribute('href')).toBe('https://panelwave.org');
      expect(link.target).toBe('_blank');

      const help = fixture.nativeElement.querySelector('a[aria-label="Open the player help"]') as HTMLAnchorElement;
      expect(help.getAttribute('href')).toBe('https://docs.panelwave.org/player/overview');
      expect(help.target).toBe('_blank');
      expect(help.rel).toContain('noopener');
    });
  });

  describe('view toggle', () => {
    it('is disabled and inert when page view is unavailable', () => {
      const b = btn('Toggle view') as HTMLButtonElement;
      expect(b.disabled).toBeTrue();
      expect(b.classList).toContain('disabled');
      const spy = jasmine.createSpy('toggleView');
      component.toggleView.subscribe(spy);
      component.onToggleView();
      expect(spy).not.toHaveBeenCalled();
    });

    it('emits when page view is available', () => {
      set({ pageViewAvailable: true });
      const spy = jasmine.createSpy('toggleView');
      component.toggleView.subscribe(spy);
      btn('Toggle view')?.click();
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('shows an icon for each view mode', () => {
      expect(iconName('Toggle view')).toBe('lucideSquare');
      set({ viewMode: 'page' });
      expect(iconName('Toggle view')).toBe('lucideLayoutGrid');
      set({ viewMode: 'canvas' });
      expect(iconName('Toggle view')).toBe('lucideGlobe');
    });
  });

  describe('view menu (three or more views)', () => {
    const items = (): HTMLButtonElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('.view-menu-item')) as HTMLButtonElement[];

    it('two views keep the plain toggle', () => {
      set({ availableViews: ['page', 'panel'], viewMode: 'panel' });
      const spy = jasmine.createSpy('toggleView');
      component.toggleView.subscribe(spy);
      btn('Toggle view')?.click();
      fixture.detectChanges();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(items().length).toBe(0);
    });

    it('a single view disables the button', () => {
      set({ availableViews: ['panel'], pageViewAvailable: true });
      expect((btn('Toggle view') as HTMLButtonElement).disabled).toBeTrue();
    });

    it('opens a menu listing each view with the current one checked', () => {
      set({ availableViews: ['page', 'panel', 'scroll'], viewMode: 'scroll' });
      const b = btn('Choose a view') as HTMLButtonElement;
      expect(b.getAttribute('aria-haspopup')).toBe('menu');
      expect(b.getAttribute('aria-expanded')).toBe('false');
      expect(iconName('Choose a view')).toBe('lucideGalleryVertical');
      b.click();
      fixture.detectChanges();
      expect(b.getAttribute('aria-expanded')).toBe('true');
      expect(items().map((i) => i.dataset['view'])).toEqual(['page', 'panel', 'scroll']);
      expect(items().map((i) => i.textContent?.trim())).toEqual(['Page view', 'Panel view', 'Vertical scroll view']);
      expect(items().map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    });

    it('choosing a view emits selectView and closes the menu; the current view emits nothing', () => {
      set({ availableViews: ['page', 'panel', 'scroll', 'canvas'], viewMode: 'page' });
      const select = jasmine.createSpy('selectView');
      const toggle = jasmine.createSpy('toggleView');
      component.selectView.subscribe(select);
      component.toggleView.subscribe(toggle);
      btn('Choose a view')?.click();
      fixture.detectChanges();
      items()[0].click();
      fixture.detectChanges();
      expect(select).not.toHaveBeenCalled();
      expect(items().length).toBe(0);
      btn('Choose a view')?.click();
      fixture.detectChanges();
      items()[2].click();
      fixture.detectChanges();
      expect(select).toHaveBeenCalledOnceWith('scroll');
      expect(toggle).not.toHaveBeenCalled();
      expect(items().length).toBe(0);
    });

    it('closes on Escape, on an outside pointerdown and when the toolbar hides', () => {
      set({ availableViews: ['page', 'panel', 'scroll'], visible: true });
      const open = (): void => {
        btn('Choose a view')?.click();
        fixture.detectChanges();
        expect(items().length).toBe(3);
      };
      open();
      items()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(items().length).toBe(0);
      expect(document.activeElement).toBe(btn('Choose a view'));

      open();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      fixture.detectChanges();
      expect(items().length).toBe(0);

      open();
      set({ visible: false });
      expect(items().length).toBe(0);
    });
  });

  describe('language selector', () => {
    it('is hidden with a single locale', () => {
      expect(btn('Language')).toBeNull();
    });

    it('shows the current locale and opens the language modal', () => {
      set({ availableLocales: ['en-US', 'de-DE'], locale: 'de-DE' });
      const b = btn('Language') as HTMLButtonElement;
      expect(b.querySelector('.btn-label')?.textContent?.trim()).toBe('de-DE');
      const spy = jasmine.createSpy('openLanguage');
      component.openLanguage.subscribe(spy);
      b.click();
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  describe('toggles', () => {
    const toggles: [string, 'speechEnabled' | 'audioEnabled' | 'sfxEnabled' | 'voicesEnabled' | 'thumbnailsVisible'][] = [
      ['Toggle speech', 'speechEnabled'],
      ['Toggle audio', 'audioEnabled'],
      ['Toggle SFX', 'sfxEnabled'],
      ['Toggle voices', 'voicesEnabled'],
      ['Toggle thumbnails', 'thumbnailsVisible'],
    ];

    it('reflect pressed state from inputs', () => {
      for (const [label, input] of toggles) {
        set({ [input]: true });
        expect(btn(label)?.getAttribute('aria-pressed')).withContext(label).toBe('true');
        expect(btn(label)?.classList).withContext(label).toContain('active');
        set({ [input]: false });
        expect(btn(label)?.getAttribute('aria-pressed')).withContext(label).toBe('false');
        expect(btn(label)?.classList).withContext(label).not.toContain('active');
      }
    });

    it('swap the audio icon when muted', () => {
      expect(iconName('Toggle audio')).toBe('lucideVolume2');
      set({ audioEnabled: false });
      expect(iconName('Toggle audio')).toBe('lucideVolumeX');
    });

    it('emit their outputs on click', () => {
      const speech = jasmine.createSpy('speech');
      const audio = jasmine.createSpy('audio');
      const sfx = jasmine.createSpy('sfx');
      const voices = jasmine.createSpy('voices');
      const thumbs = jasmine.createSpy('thumbs');
      component.toggleSpeech.subscribe(speech);
      component.toggleAudio.subscribe(audio);
      component.toggleSfx.subscribe(sfx);
      component.toggleVoices.subscribe(voices);
      component.toggleThumbnails.subscribe(thumbs);
      btn('Toggle speech')?.click();
      btn('Toggle audio')?.click();
      btn('Toggle SFX')?.click();
      btn('Toggle voices')?.click();
      btn('Toggle thumbnails')?.click();
      expect(speech).toHaveBeenCalledTimes(1);
      expect(audio).toHaveBeenCalledTimes(1);
      expect(sfx).toHaveBeenCalledTimes(1);
      expect(voices).toHaveBeenCalledTimes(1);
      expect(thumbs).toHaveBeenCalledTimes(1);
    });

    it('offer Describe panels only when the work asks for it (format 1.19)', () => {
      expect(btn('Hear/mute the panel descriptions')).toBeNull();
      set({ descriptionsToggleOffered: true, descriptionsEnabled: true });
      const describe = btn('Hear/mute the panel descriptions') as HTMLButtonElement;
      expect(describe.getAttribute('aria-pressed')).toBe('true');
      expect(iconName('Hear/mute the panel descriptions')).toBe('lucideImage');
      const toggled = jasmine.createSpy('descriptions');
      component.toggleDescriptions.subscribe(toggled);
      describe.click();
      expect(toggled).toHaveBeenCalledTimes(1);
    });

    it('offer the Aa balloon size button in page and panel view only when asked (format 1.20)', () => {
      const aa = (): HTMLButtonElement | null => fixture.nativeElement.querySelector('[data-testid="balloon-size-btn"]');
      expect(aa()).toBeNull();
      set({ balloonSizeToggleOffered: true, viewMode: 'panel', balloonSize: 'large' });
      expect(aa()!.getAttribute('aria-label')).toBe('Balloon size: Large');
      expect(aa()!.classList).toContain('active');
      expect(iconName('Balloon size: Large')).toBe('lucideALargeSmall');
      const cycled = jasmine.createSpy('cycle');
      component.cycleBalloonSize.subscribe(cycled);
      aa()!.click();
      expect(cycled).toHaveBeenCalledTimes(1);
      set({ balloonSize: 'normal' });
      expect(aa()!.classList).not.toContain('active');
      set({ viewMode: 'page' });
      expect(aa()).not.toBeNull();
      set({ viewMode: 'scroll' });
      expect(aa()).toBeNull();
    });
  });

  describe('merged Audio + SFX button (desktop and mobile)', () => {
    const merged = () => btn('Toggle music and SFX') as HTMLButtonElement;
    let audio: jasmine.Spy;
    let sfx: jasmine.Spy;

    beforeEach(() => {
      audio = jasmine.createSpy('audio');
      sfx = jasmine.createSpy('sfx');
      component.toggleAudio.subscribe(audio);
      component.toggleSfx.subscribe(sfx);
    });

    it('is pressed with both on, mixed with one, off with none', () => {
      set({ audioEnabled: true, sfxEnabled: true });
      expect(merged().getAttribute('aria-pressed')).toBe('true');
      expect(merged().classList).toContain('active');
      expect(iconName('Toggle music and SFX')).toBe('lucideVolume2');
      set({ sfxEnabled: false });
      expect(merged().getAttribute('aria-pressed')).toBe('mixed');
      set({ audioEnabled: false });
      expect(merged().getAttribute('aria-pressed')).toBe('false');
      expect(merged().classList).not.toContain('active');
      expect(iconName('Toggle music and SFX')).toBe('lucideVolumeX');
    });

    it('shows the muted look while only one channel is on, either one', () => {
      // Regression: "music off, SFX on" looked fully on while the music and
      // video sound stayed silent.
      for (const state of [
        { audioEnabled: false, sfxEnabled: true },
        { audioEnabled: true, sfxEnabled: false },
      ]) {
        set(state);
        expect(merged().getAttribute('aria-pressed')).toBe('mixed');
        expect(merged().classList).not.toContain('active');
        expect(iconName('Toggle music and SFX')).toBe('lucideVolumeX');
      }
    });

    it('mutes both when both are on', () => {
      set({ audioEnabled: true, sfxEnabled: true });
      merged().click();
      expect(audio).toHaveBeenCalledTimes(1);
      expect(sfx).toHaveBeenCalledTimes(1);
    });

    it('turns on only the channel that is off (music off, SFX on)', () => {
      set({ audioEnabled: false, sfxEnabled: true });
      merged().click();
      expect(audio).toHaveBeenCalledTimes(1);
      expect(sfx).not.toHaveBeenCalled();
    });

    it('turns on only the channel that is off (music on, SFX off)', () => {
      set({ audioEnabled: true, sfxEnabled: false });
      merged().click();
      expect(audio).not.toHaveBeenCalled();
      expect(sfx).toHaveBeenCalledTimes(1);
    });

    it('turns both on when both are off', () => {
      set({ audioEnabled: false, sfxEnabled: false });
      merged().click();
      expect(audio).toHaveBeenCalledTimes(1);
      expect(sfx).toHaveBeenCalledTimes(1);
    });
  });

  describe('order', () => {
    const labels = () =>
      Array.from(fixture.nativeElement.querySelectorAll('.toolbar-btn') as NodeListOf<HTMLElement>).map(
        (b) => b.getAttribute('aria-label')
      );

    it('puts Fullscreen right of View, before the language', () => {
      set({ fullscreenAvailable: true, availableLocales: ['en-US', 'de-DE'] });
      expect(labels().slice(0, 3)).toEqual(['Toggle view', 'Fullscreen', 'Language']);
    });

    it('puts Settings right of Extras, at the end of its section', () => {
      const right = Array.from(
        fixture.nativeElement.querySelectorAll('.toolbar-right .toolbar-btn') as NodeListOf<HTMLElement>
      ).map((b) => b.getAttribute('aria-label'));
      expect(right.slice(-2)).toEqual(['Extras', 'Open settings']);
    });
  });

  describe('fit to width', () => {
    /** Fake a bar whose content shrinks by `step` px per fit level. */
    function fakeBar(content: number, client: number, step: number): HTMLElement {
      const container = fixture.nativeElement.querySelector('.toolbar-container') as HTMLElement;
      const bar = fixture.nativeElement.querySelector('.toolbar') as HTMLElement;
      const level = () => [1, 2, 3, 4, 5].filter((i) => container.classList.contains(`fit-${i}`)).length;
      Object.defineProperty(bar, 'scrollWidth', { configurable: true, get: () => content - level() * step });
      Object.defineProperty(bar, 'clientWidth', { configurable: true, get: () => client });
      return container;
    }

    it('applies no fit step when everything fits', () => {
      const container = fakeBar(1000, 1200, 100);
      component.fit();
      expect(component.fitLevel).toBe(0);
      expect(container.className).not.toContain('fit-');
    });

    it('applies the smallest cumulative step that fits', () => {
      const container = fakeBar(1500, 1250, 100); // fits from level 3 (1200)
      component.fit();
      expect(component.fitLevel).toBe(3);
      expect(['fit-1', 'fit-2', 'fit-3'].every((c) => container.classList.contains(c))).toBeTrue();
      expect(container.classList).not.toContain('fit-4');
    });

    it('widens again when the bar grows', () => {
      const container = fakeBar(1500, 1250, 100);
      component.fit();
      fakeBar(1500, 1600, 100);
      component.fit();
      expect(component.fitLevel).toBe(0);
      expect(container.classList).not.toContain('fit-1');
    });

    it('buttons never animate a size: fit() measures right after it changes the classes', () => {
      const buttons = Array.from(fixture.nativeElement.querySelectorAll('.toolbar-btn, .control-btn')) as HTMLElement[];
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        const animated = getComputedStyle(button).transitionProperty.split(',').map((p) => p.trim());
        expect(animated.filter((p) => p === 'all' || /padding|width|height|margin|gap|font/.test(p)))
          .withContext(button.className)
          .toEqual([]);
      }
    });

    it('stops at icons only when even that does not fit (the bar scrolls)', () => {
      fakeBar(3000, 400, 100);
      component.fit();
      expect(component.fitLevel).toBe(ToolbarComponent.MAX_FIT_LEVEL);
    });
  });

  describe('autoplay', () => {
    it('emits toggleAutoplay and hides the speed controls while off', () => {
      const spy = jasmine.createSpy('autoplay');
      component.toggleAutoplay.subscribe(spy);
      btn('Toggle autoplay')?.click();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(iconName('Toggle autoplay')).toBe('lucidePlay');
      expect(fixture.nativeElement.querySelector('.autoplay-controls')).toBeNull();
      expect(fixture.nativeElement.querySelector('.autoplay-progress-bar')).toBeNull();
    });

    it('shows progress, the pause icon and the seconds value while on', () => {
      set({ autoplayEnabled: true, autoplayProgress: 40, secondsPerPanel: 7 });
      expect(iconName('Toggle autoplay')).toBe('lucidePause');
      const fill = fixture.nativeElement.querySelector('.autoplay-progress-fill') as HTMLElement;
      expect(fill.style.width).toBe('40%');
      expect(fixture.nativeElement.querySelector('.control-value')?.textContent?.trim()).toBe('7s');
    });

    it('adjusts seconds per panel via the +/- buttons', () => {
      set({ autoplayEnabled: true, secondsPerPanel: 5 });
      const values: number[] = [];
      component.secondsPerPanelChange.subscribe((v) => values.push(v));
      btn('Slower')?.click();
      btn('Faster')?.click();
      expect(values).toEqual([4, 6]);
    });

    it('marks the author timing and starts a picked speed from the authored seconds', () => {
      set({ autoplayEnabled: true, autoplayTiming: 'author', secondsPerPanel: 3.4 });
      expect(fixture.nativeElement.querySelector('.control-value.author-timing .control-tag')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.control-btn-text')).toBeNull();
      const values: number[] = [];
      component.secondsPerPanelChange.subscribe((v) => values.push(v));
      btn('Faster')?.click();
      expect(values).toEqual([4]);
    });

    it('offers the way back to the author timing once the reader picked a speed', () => {
      set({ autoplayEnabled: true, autoplayTiming: 'manual', secondsPerPanel: 4 });
      expect(fixture.nativeElement.querySelector('.control-tag')).toBeNull();
      const timings: string[] = [];
      component.autoplayTimingChange.subscribe((t) => timings.push(t));
      (fixture.nativeElement.querySelector('.control-btn-text') as HTMLButtonElement).click();
      expect(timings).toEqual(['author']);
    });

    it('clamps seconds per panel to 0.5..120', () => {
      const values: number[] = [];
      component.secondsPerPanelChange.subscribe((v) => values.push(v));
      set({ secondsPerPanel: 1 });
      component.adjustSecondsPerPanel(-1);
      set({ secondsPerPanel: 120 });
      component.adjustSecondsPerPanel(1);
      expect(values).toEqual([0.5, 120]);
    });
  });

  describe('navigation buttons', () => {
    it('emit toc, settings, characters, extras and close', () => {
      const toc = jasmine.createSpy('toc');
      const settings = jasmine.createSpy('settings');
      const characters = jasmine.createSpy('characters');
      const extras = jasmine.createSpy('extras');
      const close = jasmine.createSpy('close');
      component.openToc.subscribe(toc);
      component.openSettings.subscribe(settings);
      component.openCharacters.subscribe(characters);
      component.openExtras.subscribe(extras);
      component.close.subscribe(close);
      btn('Open contents')?.click();
      btn('Open settings')?.click();
      btn('Open characters')?.click();
      btn('Extras')?.click();
      btn('Close toolbar')?.click();
      for (const spy of [toc, settings, characters, extras, close]) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    });

    it('shows alternatives and branch buttons only when available', () => {
      expect(btn('Alternative panels')).toBeNull();
      expect(btn('Choices ahead')).toBeNull();
      set({ hasAlternatives: true, hasBranches: true });
      const alt = jasmine.createSpy('alt');
      const branches = jasmine.createSpy('branches');
      component.cycleAlternative.subscribe(alt);
      component.showBranches.subscribe(branches);
      btn('Alternative panels')?.click();
      btn('Choices ahead')?.click();
      expect(alt).toHaveBeenCalledTimes(1);
      expect(branches).toHaveBeenCalledTimes(1);
    });
  });

  describe('social cluster', () => {
    it('can be hidden', () => {
      set({ showSocial: false });
      expect(fixture.nativeElement.querySelector('.toolbar-social')).toBeNull();
      expect(btn('Like')).toBeNull();
    });

    it('reflects liked/bookmarked state in aria-pressed and titles', () => {
      expect(btn('Like')?.getAttribute('aria-pressed')).toBe('false');
      expect(btn('Like')?.title).toBe('Like this work');
      expect(btn('Bookmark')?.title).toBe('Bookmark this panel');
      set({ liked: true, bookmarked: true });
      expect(btn('Like')?.getAttribute('aria-pressed')).toBe('true');
      expect(btn('Like')?.classList).toContain('active');
      expect(btn('Like')?.title).toBe('Remove like');
      expect(btn('Bookmark')?.classList).toContain('active');
      expect(btn('Bookmark')?.title).toBe('Remove bookmark');
    });

    it('emits like, bookmark, share and comments', () => {
      const like = jasmine.createSpy('like');
      const bookmark = jasmine.createSpy('bookmark');
      const share = jasmine.createSpy('share');
      const comments = jasmine.createSpy('comments');
      component.like.subscribe(like);
      component.bookmark.subscribe(bookmark);
      component.share.subscribe(share);
      component.openComments.subscribe(comments);
      btn('Like')?.click();
      btn('Bookmark')?.click();
      btn('Share')?.click();
      btn('Comments')?.click();
      for (const spy of [like, bookmark, share, comments]) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    });
  });

  describe('localization', () => {
    const labelOf = (el: HTMLButtonElement | null): string =>
      (el?.querySelector('.btn-label')?.textContent ?? '').trim();

    it('renders the English labels/titles of the formerly hard-coded buttons from translation keys', () => {
      set({ hasAlternatives: true, hasBranches: true });
      expect(labelOf(btn('Alternative panels'))).toBe('Alt');
      expect(btn('Alternative panels')?.title).toBe('Cycle through alternative panels');
      expect(labelOf(btn('Choices ahead'))).toBe('Choices');
      expect(btn('Choices ahead')?.title).toBe('View upcoming choices');
      expect(labelOf(btn('Extras'))).toBe('Extras');
      expect(btn('Extras')?.title).toBe('View bonus content');
      expect(btn('Share')?.title).toBe('Share this panel');
      expect(btn('Comments')?.title).toBe('View comments');
      expect(btn('Close toolbar')?.title).toBe('Close toolbar');
    });

    it('follows the active language (no hard-coded English left)', () => {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('de', {
        toolbar: {
          alt: 'Alt',
          alt_label: 'Alternativen',
          alt_cycle: 'Durch alternative Panels wechseln',
          choices: 'Entscheidungen',
          choices_label: 'Anstehende Entscheidungen',
          choices_view: 'Anstehende Entscheidungen anzeigen',
          extras: 'Extras',
          extras_open: 'Bonus-Inhalte anzeigen',
          like: 'Gefällt mir',
          like_work: 'Dieses Werk gefällt mir',
          like_remove: 'Gefällt mir nicht mehr',
          bookmark: 'Merken',
          bookmark_panel: 'Dieses Panel merken',
          bookmark_remove: 'Nicht mehr merken',
          share: 'Teilen',
          share_panel: 'Dieses Panel teilen',
          comments: 'Kommentare',
          comments_view: 'Kommentare anzeigen',
          close: 'Werkzeugleiste schließen',
        },
      });
      translate.use('de');
      set({ hasAlternatives: true, hasBranches: true });

      for (const en of ['Alternative panels', 'Choices ahead', 'Extras', 'Like', 'Bookmark', 'Share', 'Comments', 'Close toolbar']) {
        // 'Extras' is identical in German, every other English name must be gone
        if (en !== 'Extras') expect(btn(en)).withContext(en).toBeNull();
      }
      expect(labelOf(btn('Alternativen'))).toBe('Alt');
      expect(labelOf(btn('Anstehende Entscheidungen'))).toBe('Entscheidungen');
      expect(btn('Extras')?.title).toBe('Bonus-Inhalte anzeigen');
      expect(btn('Gefällt mir')?.title).toBe('Dieses Werk gefällt mir');
      expect(btn('Merken')?.title).toBe('Dieses Panel merken');
      expect(btn('Teilen')?.title).toBe('Dieses Panel teilen');
      expect(btn('Kommentare')?.title).toBe('Kommentare anzeigen');
      expect(btn('Werkzeugleiste schließen')).not.toBeNull();

      set({ liked: true, bookmarked: true });
      expect(btn('Gefällt mir')?.title).toBe('Gefällt mir nicht mehr');
      expect(btn('Merken')?.title).toBe('Nicht mehr merken');
    });
  });
});
