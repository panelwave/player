/**
 * `pw-stage-show` — the player as a display for live readings (stage mode).
 *
 * Hosts use `pw-stage` (`stage.component.ts`), which loads this component
 * and everything only it needs as a chunk of its own (`loadStage()`): a
 * reader who never opens a reading never downloads it. The chunk may import
 * from the rest of the library only what the public API exports.
 *
 * Wraps `pw-player-shell` with `stage` set and adds what a reading needs
 * around it: the start screen (soundcheck: preload, checks, choices, sound
 * test), the clicker / keyboard / touch input (StageController), the
 * curtain, the cover card, the end card, the keep-awake guards and the stage
 * events. Everything else is passed through to the shell. The music volume
 * and the start screen's choices are remembered per work on the device
 * (`utils/stage-memory.ts`). See docs/STAGE_MODE.md.
 */
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { PlayerShellComponent, type EntitlementAdapter } from '../player-shell/player-shell.component';
import { StageStartComponent, type StageStartOption } from './stage-start.component';
import { StageEndCardComponent } from './stage-end-card.component';
import { stageText } from './stage-text';
import { StageContextService } from '../../services/stage-context.service';
import { StageController, type StageEvent } from '../../services/stage-controller.service';
import { StageSoundTestService } from '../../services/stage-sound-test.service';
import { StageKeepAwake } from '../../services/stage-keep-awake.service';
import { StagePreloader, type StagePreloadProgress } from '../../services/stage-preloader.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { ManifestService } from '../../services/manifest.service';
import { applyStageChoices, loadStageMemory, saveStageMemory, stageChoicesOf, type StageChoices } from '../../utils/stage-memory';
import type { StageRangeReport } from '../../utils/stage-report';
import { pageFormatsOf } from '../../utils/page-format-utils';
import { resolveLocalizedString } from '../../utils/locale-utils';
import { loadSoundCredits, manifestHasSoundCredits } from '../../utils/sound-credits';
import type { LocaleCode, LocalizedString, PanelWaveManifest } from '../../types';
import type { PlayerLocation } from '../../utils/player-location';
import type { EntitlementSnapshot } from '../../entitlement/paywall-evaluator';
import type { StageOptions, StageRef } from '../../types/stage.types';
import type { StageStep } from '../../utils/stage-steps';
import type { PwThemeOverride } from '../../services/theme.service';

/** A step of the reading, as reported to the host. */
export interface StageStepEvent extends StageStep {
  /** 0-based index in the reading's step list (-1 when not listed, e.g. off the default path). */
  index: number;
  total: number;
}

/** How long the *Press Esc again* hint waits for the second Escape. */
export const STAGE_LEAVE_CONFIRM_MS = 3000;
/** How often the start screen looks whether the sound test still plays. */
const SOUND_TEST_POLL_MS = 250;

const NEXT_KEYS = new Set(['PageDown', 'ArrowRight', 'ArrowDown', ' ', 'Spacebar', 'Enter', 'n', 'N']);

@Component({
  selector: 'pw-stage-show',
  imports: [PlayerShellComponent, StageStartComponent, StageEndCardComponent],
  providers: [StageContextService, StageController, StageSoundTestService, StageKeepAwake, StagePreloader],
  templateUrl: './stage-show.component.html',
  styleUrls: ['./stage-show.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageShowComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly translate = inject(TranslateService, { optional: true });
  readonly context = inject(StageContextService);
  readonly controller = inject(StageController);
  /** The start screen's sound test. */
  readonly soundTest = inject(StageSoundTestService);
  private readonly keepAwake = inject(StageKeepAwake);
  private readonly preloader = inject(StagePreloader);
  private readonly engine = inject(AudioEngineService);
  private readonly manifestService = inject(ManifestService);

  // ── Passed through to pw-player-shell ─────────────────────────────────────
  @Input() manifest?: PanelWaveManifest;
  @Input() manifestUrl?: string;
  @Input() locale: LocaleCode = 'en-US';
  @Input() entitlementAdapter?: EntitlementAdapter;
  @Input() entitlementSnapshot?: EntitlementSnapshot;
  @Input() entitlementEndpoint?: string;
  @Input() readerToken?: string;
  @Input() initialChapterId?: string;
  @Input() initialPanelId?: string;
  @Input() initialPageId?: string;
  @Input() chapterScope?: string;
  @Input() imageCacheBudgetMb?: number;
  @Input() themeOverride?: PwThemeOverride | null;

  /** Stage options (`true` = all defaults). */
  @Input() stage: StageOptions | boolean | null = true;

  /** The shell is loaded: the start screen is up (or, without one, the reading runs). */
  @Output() ready = new EventEmitter<void>();
  /** The presenter pressed Start: the story is on screen. */
  @Output() stageStart = new EventEmitter<void>();
  /** Every step of the reading (position, index, total). */
  @Output() stageStep = new EventEmitter<StageStepEvent>();
  /** The range is over: the end card is up. */
  @Output() stageEnd = new EventEmitter<void>();
  /** The presenter asked to leave the show (`Escape`, twice during a reading). The host decides what follows. */
  @Output() stageExit = new EventEmitter<void>();
  /** The reading position moved (as the shell reports it): hosts keep their address bar on it. */
  @Output() locationChange = new EventEmitter<PlayerLocation>();
  /** The shell failed to load. */
  @Output() error = new EventEmitter<Error>();

  @ViewChild(PlayerShellComponent) private shell?: PlayerShellComponent;

  /** What the step counter and the announcements count in (cached per mode). */
  private stepsCache: { mode: string; steps: StageStep[] } | null = null;
  /** The last step reported (a step is reported once, whoever moved). */
  private lastStepKey = '';
  /** Polite announcement of the current step (screen readers, a blind presenter). */
  announcement = '';
  /** Hotspots of the work that do not run on stage (the start screen names them; 0 = none). */
  skippedInteractions = 0;
  /** The music volume last remembered for the work (null until the work is loaded). */
  private rememberedVolume: number | null = null;

  /** The work is loaded (the start screen can show). */
  loaded = false;
  /** What the start screen says about the range. */
  report: StageRangeReport | null = null;
  startOptions: StageStartOption[] = [];
  /** The *Start at* value (`''` = where the link points). */
  startValue = '';
  /** The work's page formats. */
  formats: string[] = [];
  /** Creator names (start screen, end card). */
  creators = '';
  /** Sound credits for the end card, one line each. */
  credits: string[] = [];
  progress: StagePreloadProgress;
  soundTesting = false;
  /** *Press Esc again to leave* is showing. */
  leaveHint = false;
  /** The range start as the link gave it (or where the player opened). */
  private linkFrom: StageRef | undefined;
  /** The range's panels in reading order (the preloader's step numbers). */
  private rangePanelIds: string[] = [];
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  private soundTestPoll: ReturnType<typeof setInterval> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.progress = this.preloader.progress;
    this.controller.events$.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => this.onStageEvent(event));
    this.context.changes$.pipe(takeUntilDestroyed(destroyRef)).subscribe((live) => {
      this.rememberVolume(live.musicVolume);
      this.cdr.markForCheck();
    });
    this.preloader.progress$.pipe(takeUntilDestroyed(destroyRef)).subscribe((progress) => {
      this.progress = progress;
      this.cdr.markForCheck();
    });
    destroyRef.onDestroy(() => {
      this.clearLeaveHint();
      this.stopSoundTestPoll();
      if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    });
  }

  /** The shell's `stage` input: always on stage. Stable reference for OnPush. */
  get shellStage(): StageOptions | true {
    return this.stage && typeof this.stage === 'object' ? this.stage : true;
  }

  t(key: string, params?: Record<string, unknown>): string {
    return stageText(this.translate, key, params);
  }

  get workTitle(): string {
    return this.shell?.workTitle ?? '';
  }

  get coverUrl(): string {
    return this.shell?.coverUrl ?? '';
  }

  get ended(): boolean {
    return this.controller.ended;
  }

  /** The start screen shows (not over the cover card, not over the shell's age check). */
  get startScreenUp(): boolean {
    return this.loaded && this.context.waiting && !this.context.live.cover && !this.shell?.ageGateVisible;
  }

  /** The cover card shows (`C`, or *Show cover only* before the reading). */
  get coverUp(): boolean {
    return this.loaded && this.context.active && this.context.live.cover;
  }

  /** The end card's content, or null when the host left it out (a black stage then). */
  get endCard(): { url: string; label: string } | null {
    const card = this.context.settings?.endCard;
    if (card === false) return null;
    return { url: card?.url ?? '', label: card?.label ? this.localized(card.label) : '' };
  }

  get fullscreenAvailable(): boolean {
    return typeof document !== 'undefined' && !!document.fullscreenEnabled;
  }

  /** The output level for the start screen's meter. */
  readonly level = (): number => this.soundTest.level();

  /** The shell loaded the work: hand it to the controller, prepare the start screen. */
  onShellReady(): void {
    const shell = this.shell;
    if (shell) this.controller.attach(shell);
    const memory = loadStageMemory(this.workId);
    // The venue run starts with the volume and the choices the rehearsal ended on.
    if (memory.musicVolume !== undefined) this.context.set({ musicVolume: memory.musicVolume });
    if (memory.choices) this.applyChoices(memory.choices);
    this.rememberedVolume = this.context.live.musicVolume;
    this.stepsCache = null;
    this.skippedInteractions = shell?.stageSkippedInteractions() ?? 0;
    const manifest = this.manifestService.getManifest();
    this.creators = creatorLine(manifest);
    this.formats = pageFormatsOf((manifest?.chapters ?? []).flatMap((chapter) => chapter.pages ?? []));
    this.loadCredits(manifest);

    const settings = this.context.settings;
    const given = settings?.range.from;
    // The range starts where the link points: `range.from`, else where the player opened (deep link, chapter).
    this.linkFrom = given ?? this.positionRef();
    if (settings && !given && this.linkFrom) {
      this.context.updateSettings({ range: { ...settings.range, from: this.linkFrom } });
    }
    this.startValue = '';
    this.startOptions = this.buildStartOptions();
    this.loaded = true;
    if (this.context.waiting) {
      this.refreshRange();
    } else {
      // No start screen (rehearsal, tests): the reading runs at once.
      this.keepAwake.start();
      if (given) void this.controller.home().then(() => this.refreshRange());
      else this.refreshRange();
    }
    this.ready.emit();
    this.cdr.markForCheck();
  }

  /**
   * The shell reports a new position. Steps the controller takes are reported
   * already; this catches the moves it does not take (an option clicked in
   * the chooser) and the first position.
   */
  onShellMoved(location?: PlayerLocation): void {
    if (location) this.locationChange.emit(location);
    const position = this.shell?.stagePosition;
    if (position && !this.controller.ended) this.reportStep(position);
    this.cdr.markForCheck();
  }

  /** The age check was answered on the start screen: the range report follows. */
  onAgeVerified(): void {
    // The shell folds the answer into its snapshot after emitting: look once it has.
    this.scheduleRefresh();
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (this.controller.handleKey(event) || this.startScreenKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      this.cdr.markForCheck();
    }
  }

  onPointerDown(event: PointerEvent): void {
    if (this.isChrome(event)) return;
    this.controller.pointerDown(event);
  }

  onPointerUp(event: PointerEvent): void {
    if (this.isChrome(event)) return;
    if (this.context.waiting) {
      // The cover card before the reading: a click starts, a right click goes back to the start screen.
      if (this.coverUp) {
        if (event.button === 2) this.context.set({ cover: false });
        else void this.start();
      }
      return;
    }
    const rect = (this.host.nativeElement as HTMLElement).getBoundingClientRect();
    this.controller.pointerUp(event, { left: rect.left, width: rect.width });
    this.cdr.markForCheck();
  }

  /** Right click is *previous*: no context menu over the picture. */
  onContextMenu(event: MouseEvent): void {
    if (!this.isChrome(event)) event.preventDefault();
  }

  /**
   * Start the reading (the start screen's *Start*, or a click on the cover
   * card): fullscreen while the click still counts as a gesture, screen kept
   * awake, sound unlocked, and the story appears on its first step.
   */
  async start(): Promise<void> {
    if (!this.loaded || !this.context.waiting) return;
    if (this.report && (this.report.locked > 0 || this.report.ageLocked.length > 0 || this.report.panels === 0)) {
      this.context.set({ cover: false }); // the start screen says why
      return;
    }
    this.enterFullscreen();
    this.keepAwake.start();
    this.stopSoundTest();
    void this.engine.resumeContext().catch(() => undefined);
    this.lastStepKey = '';
    await this.controller.begin();
    this.stageStart.emit();
    this.cdr.markForCheck();
  }

  /** *Show cover only*: the cover card while the room fills; a click or the next key starts. */
  showCoverOnly(): void {
    this.enterFullscreen();
    this.keepAwake.start();
    this.stopSoundTest();
    this.context.set({ cover: true });
  }

  /** A start screen choice: applied at once, remembered for the work. */
  onChoose(choices: StageChoices): void {
    const formatChanged = choices.pageFormat !== undefined && choices.pageFormat !== this.context.settings?.pageFormat;
    this.applyChoices(choices);
    const settings = this.context.settings;
    if (settings) saveStageMemory(this.workId, { choices: stageChoicesOf(settings) });
    if (formatChanged) {
      // Other pages: the start list and the range follow once the shell switched.
      this.startValue = '';
      this.restoreLinkFrom();
      this.scheduleRefresh(true);
    }
    this.cdr.markForCheck();
  }

  /** *Start at*: the range starts there (`''`: where the link points). */
  onStartAt(value: string): void {
    const settings = this.context.settings;
    if (!settings) return;
    this.startValue = value;
    const [kind, id] = value.split(/:(.*)/s);
    const from: StageRef | undefined =
      kind === 'page' && id ? { pageId: id } : kind === 'chapter' && id ? { chapterId: id } : this.linkFrom;
    this.context.updateSettings({ range: { ...settings.range, from } });
    this.refreshRange();
  }

  onVolume(volume: number): void {
    this.context.set({ musicVolume: volume });
  }

  /** Play the sound test, or stop it. */
  async toggleSoundTest(): Promise<void> {
    if (this.soundTesting) {
      this.stopSoundTest();
      return;
    }
    this.soundTesting = await this.testSound();
    this.cdr.markForCheck();
    if (!this.soundTesting) return;
    this.stopSoundTestPoll();
    this.soundTestPoll = setInterval(() => {
      if (this.soundTest.playing) return;
      this.soundTesting = false;
      this.stopSoundTestPoll();
      this.cdr.markForCheck();
    }, SOUND_TEST_POLL_MS);
  }

  /**
   * Play the sound test: the reading's first music (from where the reading
   * would hear it), else a short tone. The volume keys and the start
   * screen's slider set the level it plays at.
   */
  testSound(): Promise<boolean> {
    return this.soundTest.start(this.shell?.stageSoundTestSource() ?? { kind: 'tone' });
  }

  onAgeCheck(): void {
    this.shell?.stagePromptAgeGate();
    this.cdr.markForCheck();
  }

  onRetry(): void {
    this.preloader.retry();
  }

  /** Fullscreen on the stage element itself, so the curtain and the cards stay visible. */
  toggleFullscreen(): void {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    } else {
      this.enterFullscreen();
    }
  }

  private enterFullscreen(): void {
    if (typeof document === 'undefined' || document.fullscreenElement) return;
    const el = this.host.nativeElement as HTMLElement;
    try {
      void el.requestFullscreen?.().catch(() => undefined);
    } catch {
      // not allowed here (no gesture, a frame without allowfullscreen): the reading runs in the window
    }
  }

  /** Keys of the start screen and of the cover card before the reading. True when handled. */
  private startScreenKey(event: KeyboardEvent): boolean {
    if (!this.loaded || !this.context.active || !this.context.waiting || this.shell?.ageGateVisible) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return false;
    const key = event.key;
    if (key === 'f' || key === 'F' || key === 'F5') {
      this.toggleFullscreen();
      return true;
    }
    if (this.context.live.cover) {
      if (NEXT_KEYS.has(key)) {
        void this.start();
        return true;
      }
      if (key === 'Shift') return false;
      this.context.set({ cover: false }); // any other key: back to the start screen
      return true;
    }
    if (key === 'c' || key === 'C') {
      this.showCoverOnly();
      return true;
    }
    if (key === 'Escape') {
      this.leave();
      return true;
    }
    return false;
  }

  private onStageEvent(event: StageEvent): void {
    switch (event.type) {
      case 'step':
        this.reportStep(event.position);
        break;
      case 'choices':
        // The chooser keeps no focus on stage (Enter and Space are *next*): the options are read out.
        this.announcement = this.t('choices', {
          list: event.choices.map((choice, i) => `${i + 1} ${choice.label}`).join(' · '),
        });
        break;
      case 'end':
        this.announcement = this.t('the_end');
        this.shell?.stageEndAudio(true);
        this.stageEnd.emit();
        break;
      case 'resume':
      case 'restart':
        this.shell?.stageEndAudio(false);
        break;
      case 'fullscreen':
        this.toggleFullscreen();
        break;
      case 'exit':
        // A reading is not left by one stray key: the first Escape asks.
        if (this.leaveHint) this.leave();
        else this.showLeaveHint();
        break;
      default:
        break;
    }
    this.cdr.markForCheck();
  }

  private leave(): void {
    this.clearLeaveHint();
    this.keepAwake.stop();
    this.stopSoundTest();
    this.stageExit.emit();
  }

  private showLeaveHint(): void {
    this.clearLeaveHint();
    this.leaveHint = true;
    this.leaveTimer = setTimeout(() => {
      this.leaveTimer = null;
      this.leaveHint = false;
      this.cdr.markForCheck();
    }, STAGE_LEAVE_CONFIRM_MS);
  }

  private clearLeaveHint(): void {
    if (this.leaveTimer !== null) clearTimeout(this.leaveTimer);
    this.leaveTimer = null;
    this.leaveHint = false;
  }

  private reportStep(position: StageStep): void {
    if (this.context.waiting) return; // nothing is shown yet: Start reports the first step
    const key = [position.kind, position.chapterId, position.kind === 'page' ? position.pageId : position.panelId].join('|');
    if (key === this.lastStepKey) return;
    this.lastStepKey = key;
    const mode = this.context.settings?.steps ?? 'panels';
    if (!this.stepsCache || this.stepsCache.mode !== mode) {
      this.stepsCache = { mode, steps: this.shell?.stageSteps(mode) ?? [] };
    }
    const steps = this.stepsCache.steps;
    const index = steps.findIndex(
      (step) =>
        step.kind === position.kind &&
        (position.kind === 'page' ? step.pageId === position.pageId : step.panelId === position.panelId)
    );
    const total = steps.length;
    this.stageStep.emit({ ...position, index, total });
    if (index >= 0) {
      this.announcement = this.t(position.kind === 'page' ? 'step_page' : 'step_panel', { n: index + 1, total });
    }
    // The preloader keeps what lies ahead (and lets go of what lies far behind).
    const rangeIndex = this.rangePanelIds.indexOf(position.panelId);
    if (rangeIndex >= 0) this.preloader.advance(rangeIndex);
  }

  /** Apply choices to the running settings and to the live toggles they stand for. */
  private applyChoices(choices: StageChoices): void {
    const settings = this.context.settings;
    if (!settings) return;
    this.context.updateSettings(applyStageChoices(settings, choices));
    const live: { descriptions?: boolean; autoplay?: boolean } = {};
    if (choices.descriptions !== undefined) live.descriptions = choices.descriptions;
    if (choices.loop !== undefined) live.autoplay = choices.loop;
    if (Object.keys(live).length) this.context.set(live);
    this.stepsCache = null;
  }

  /** Report, start list and preload plan for the range as it stands. */
  private refreshRange(): void {
    const shell = this.shell;
    if (!shell) return;
    this.report = shell.stageRangeReport();
    this.rangePanelIds = shell.stageRangePanelIds();
    this.preloader.load(shell.stagePreloadPlan(this.preloadWidth()), shell.stagePreloadFonts());
    this.cdr.markForCheck();
  }

  /** Refresh once the shell has caught up (a new page format, an answered age check). */
  private scheduleRefresh(options = false): void {
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (options) this.startOptions = this.buildStartOptions();
      this.refreshRange();
    });
  }

  private restoreLinkFrom(): void {
    const settings = this.context.settings;
    if (settings) this.context.updateSettings({ range: { ...settings.range, from: this.linkFrom } });
  }

  /**
   * Device pixels the stage will be wide: the screen's width (the reading
   * goes fullscreen), the stage's own when larger; pixel ratio capped at 2.
   */
  private preloadWidth(): number {
    const el = this.host.nativeElement as HTMLElement;
    const screenWidth = typeof screen !== 'undefined' ? screen.width || 0 : 0;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    return Math.ceil(Math.max(el.clientWidth || 0, screenWidth, 640) * dpr);
  }

  /** Where the player stands, as a range start. */
  private positionRef(): StageRef | undefined {
    const position = this.shell?.stagePosition;
    if (!position) return undefined;
    return position.kind === 'page' && position.pageId ? { pageId: position.pageId } : { panelId: position.panelId };
  }

  /** *Start at*: where the link points, then the pages of the reading (by chapter), else its chapters. */
  private buildStartOptions(): StageStartOption[] {
    const shell = this.shell;
    const manifest = this.manifestService.getManifest();
    if (!shell || !manifest) return [];
    const chapterTitle = (id: string): string => {
      const chapter = manifest.chapters?.find((c) => c.id === id);
      return (chapter?.title && this.localized(chapter.title)) || id;
    };
    const options: StageStartOption[] = [{ value: '', label: this.t('choice_start_here') }];
    const pages = shell.stageSteps('pages').filter((step) => step.kind === 'page' && step.pageId);
    if (pages.length) {
      const chapters = new Set(pages.map((step) => step.chapterId));
      pages.forEach((step, i) =>
        options.push({
          value: 'page:' + step.pageId,
          label: this.t('choice_page', { n: i + 1 }),
          ...(chapters.size > 1 ? { group: chapterTitle(step.chapterId) } : {}),
        })
      );
    } else {
      const chapters = [...new Set(shell.stageSteps('panels').map((step) => step.chapterId))];
      if (chapters.length > 1) {
        for (const id of chapters) options.push({ value: 'chapter:' + id, label: chapterTitle(id) });
      }
    }
    return options.length > 1 ? options : [];
  }

  /** The end card's sound credits (loaded only for a work that has any). */
  private loadCredits(manifest: PanelWaveManifest | null | undefined): void {
    this.credits = [];
    if (!manifest || !manifestHasSoundCredits(manifest)) return;
    void loadSoundCredits()
      .then((kit) => {
        this.credits = kit.soundCredits(manifest).map((credit) => {
          const source = credit.sourceUrl ? hostOf(credit.sourceUrl) : credit.source;
          return [credit.title || credit.id, credit.author, credit.license ? kit.licenseLabel(credit.license) : '', source]
            .filter(Boolean)
            .join(' · ');
        });
        this.cdr.markForCheck();
      })
      .catch(() => undefined);
  }

  private stopSoundTest(): void {
    this.stopSoundTestPoll();
    if (this.soundTesting) this.soundTest.stop();
    this.soundTesting = false;
  }

  private stopSoundTestPoll(): void {
    if (this.soundTestPoll !== null) clearInterval(this.soundTestPoll);
    this.soundTestPoll = null;
  }

  private localized(value: LocalizedString | string): string {
    if (typeof value === 'string') return value;
    const manifest = this.manifestService.getManifest();
    const fallback = manifest?.meta?.default_locale ?? 'en-US';
    return resolveLocalizedString(value, this.locale, fallback);
  }

  private get workId(): string | undefined {
    return this.manifestService.getManifest()?.meta?.id || undefined;
  }

  /** Remember a changed music volume for the work (not before the work is loaded). */
  private rememberVolume(volume: number): void {
    if (this.rememberedVolume === null || volume === this.rememberedVolume) return;
    this.rememberedVolume = volume;
    saveStageMemory(this.workId, { musicVolume: volume });
  }

  /** Pointer events on stage chrome (chooser, buttons, the start screen) are not steps. */
  private isChrome(event: Event): boolean {
    const target = event.target as Element | null;
    return !!target?.closest?.('button, a, input, select, textarea, .branch-chooser-container, [data-stage-ui]');
  }
}

/** The creator names of a work, once each: "Anna Berg · Kurt Lenz". */
function creatorLine(manifest: PanelWaveManifest | null | undefined): string {
  const names = (manifest?.meta?.creators ?? [])
    .map((creator) => (typeof creator?.name === 'string' ? creator.name.trim() : ''))
    .filter(Boolean);
  return [...new Set(names)].join(' · ');
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
