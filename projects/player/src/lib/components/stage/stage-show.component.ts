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
 *
 * Two windows (concept §9.4, §10.4): *Use two screens* (or `S`) opens
 * this page again in the stage role and turns this window into the
 * presenter console (`pw-stage-presenter`, no shell). The stage window runs
 * the reading and is the single executor: it runs the console's commands
 * through the controller and reports its state after every change
 * (`StageLink`). A stage window whose console is gone goes on alone; a
 * reloaded console comes back as a single window and becomes the console
 * again when its stage speaks to it.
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
  OnInit,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { PlayerShellComponent, type EntitlementAdapter } from '../player-shell/player-shell.component';
import { StageStartComponent, type StageStartOption } from './stage-start.component';
import { StageEndCardComponent } from './stage-end-card.component';
import { StagePresenterComponent } from './stage-presenter.component';
import { stageText, stageTextChanges } from './stage-text';
import { StageContextService } from '../../services/stage-context.service';
import { StageController, type StageEvent } from '../../services/stage-controller.service';
import { StageSoundTestService } from '../../services/stage-sound-test.service';
import { StageKeepAwake } from '../../services/stage-keep-awake.service';
import { StagePreloader, type StagePreloadProgress } from '../../services/stage-preloader.service';
import { StageLink, type StageWindowPlacement } from '../../services/stage-link.service';
import { AudioEngineService } from '../../services/audio-engine.service';
import { ManifestService } from '../../services/manifest.service';
import { applyStageChoices, loadStageMemory, saveStageMemory, stageChoicesOf, type StageChoices } from '../../utils/stage-memory';
import type { StageRangeReport } from '../../utils/stage-report';
import type {
  StageAudioState,
  StageCommand,
  StageLinkState,
  StageLinkStatus,
  StagePhase,
} from '../../utils/stage-link';
import { pageFormatsOf } from '../../utils/page-format-utils';
import { resolveLocalizedString } from '../../utils/locale-utils';
import { loadSoundCredits, manifestHasSoundCredits } from '../../utils/sound-credits';
import type { LocaleCode, LocalizedString, PanelWaveManifest } from '../../types';
import type { PlayerLocation } from '../../utils/player-location';
import type { EntitlementSnapshot } from '../../entitlement/paywall-evaluator';
import type { StageOptions, StageRef, StageRole } from '../../types/stage.types';
import { stageRangeSteps, stageStepIndex, type StageStep } from '../../utils/stage-steps';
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
  imports: [PlayerShellComponent, StageStartComponent, StageEndCardComponent, StagePresenterComponent],
  providers: [StageContextService, StageController, StageSoundTestService, StageKeepAwake, StagePreloader, StageLink],
  templateUrl: './stage-show.component.html',
  styleUrls: ['./stage-show.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageShowComponent implements OnInit {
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
  /** The channel to the other window of a two-window reading. */
  readonly link = inject(StageLink);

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

  // ── Two windows ───────────────────────────────────────────────────────────
  /** This window's part: the whole reading (`single`), the stage, or the presenter console. */
  role: StageRole = 'single';
  linkStatus: StageLinkStatus = 'off';
  /** What the stage reports (console). */
  linkState: StageLinkState | null = null;
  /** Where the stage window went (console; null: not tried yet). */
  placement: StageWindowPlacement | null = null;
  /** The browser blocked the stage window (pop-ups). */
  popupBlocked = false;
  /** When Start was pressed (the console's clock). */
  private startedAt: number | null = null;
  /** The start screen's choices, for the stage window once it answers (console). */
  private pendingConfigure: Extract<StageCommand, { cmd: 'configure' }> | null = null;
  private publishQueued = false;
  /** Sound and fullscreen as last reported: the heartbeat reports a change. */
  private reportedAudio: StageAudioState | null = null;
  private reportedFullscreen = false;
  private lastConsoleLocation = '';

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.progress = this.preloader.progress;
    this.controller.events$.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => this.onStageEvent(event));
    this.context.changes$.pipe(takeUntilDestroyed(destroyRef)).subscribe((live) => {
      // Off stage (the shell left: the console, the show closing) the volume is no choice of the presenter's.
      if (this.context.active) this.rememberVolume(live.musicVolume);
      this.schedulePublish();
      this.cdr.markForCheck();
    });
    this.preloader.progress$.pipe(takeUntilDestroyed(destroyRef)).subscribe((progress) => {
      this.progress = progress;
      this.schedulePublish();
      this.cdr.markForCheck();
    });
    this.watchLink(destroyRef);
    stageTextChanges(this.translate)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        if (this.loaded) this.startOptions = this.buildStartOptions();
        this.cdr.markForCheck();
      });
    destroyRef.onDestroy(() => {
      this.clearLeaveHint();
      this.stopSoundTestPoll();
      if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    });
  }

  ngOnInit(): void {
    const role = this.stage && typeof this.stage === 'object' ? this.stage.role ?? 'single' : 'single';
    // A stage window without a console to talk to (opened from a bookmark, its opener gone) reads alone.
    this.role = role === 'stage' && !this.link.opener ? 'single' : role;
    if (this.role === 'presenter') this.loadConsoleManifest();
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
    if (this.role === 'stage') {
      // The console starts the reading: until then the room sees the cover.
      this.link.connect('stage', this.workId ?? '', this.link.opener);
      if (this.context.waiting) this.context.set({ cover: true });
    } else if (this.role === 'single' && this.twoWindows) {
      // A reloaded console comes back as a single window: its stage finds it.
      this.link.watch(this.workId ?? '');
    }
    if (this.context.waiting) {
      this.refreshRange();
    } else {
      // No start screen (rehearsal, tests): the reading runs at once.
      this.keepAwake.start();
      if (given) void this.controller.home().then(() => this.refreshRange());
      else this.refreshRange();
    }
    this.ready.emit();
    this.publishNow();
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
    this.schedulePublish();
    this.cdr.markForCheck();
  }

  /** The age check was answered on the start screen: the range report follows. */
  onAgeVerified(): void {
    // The shell folds the answer into its snapshot after emitting: look once it has.
    this.scheduleRefresh();
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (this.role === 'presenter') return; // the console has keys of its own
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
      // In the stage window the console starts: a click there arms the sound and goes fullscreen.
      if (this.coverUp) {
        if (this.stageLinked) this.armStage();
        else if (event.button === 2) this.context.set({ cover: false });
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
    if (this.startBlocked) {
      this.context.set({ cover: false }); // the start screen says why
      this.schedulePublish();
      return;
    }
    this.enterFullscreen();
    this.keepAwake.start();
    this.stopSoundTest();
    void this.engine.resumeContext().catch(() => undefined);
    this.lastStepKey = '';
    this.startedAt = Date.now();
    await this.controller.begin();
    this.stageStart.emit();
    this.schedulePublish();
    this.cdr.markForCheck();
  }

  /** Start would be refused: locked panels, an unanswered age check, an empty range. */
  get startBlocked(): boolean {
    const report = this.report;
    return !!report && (report.locked > 0 || report.ageLocked.length > 0 || report.panels === 0);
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

  // ── Two windows ───────────────────────────────────────────────────────────

  /** *Use two screens* can be offered: a window of its own that is not itself the stage window. */
  get presenterAvailable(): boolean {
    return this.role === 'single' && this.twoWindows;
  }

  /** A second window can open here and load the work by itself (the host did not rule it out). */
  private get twoWindows(): boolean {
    return this.link.available && this.context.settings?.presenter !== false;
  }

  /** Why the start screen offers no presenter window, or what went wrong opening it. */
  get presenterNote(): string {
    if (this.popupBlocked) return this.t('presenter_popup_blocked');
    if (this.context.settings?.presenter === false) return ''; // the host's choice: nothing to explain
    if (this.role === 'single' && !this.link.available) return this.t('presenter_unavailable');
    return '';
  }

  /** This is the stage window and its console is there: the console starts the reading. */
  get stageLinked(): boolean {
    return this.role === 'stage' && (this.linkStatus === 'connected' || this.linkStatus === 'waiting');
  }

  /** The stage window waits for its click (sound, fullscreen): a quiet line on the cover card. */
  get stageArmHint(): boolean {
    return this.stageLinked && this.coverUp && this.context.waiting && (this.audioState() !== 'armed' || !this.fullscreen);
  }

  /** The work's title for the console (which has no shell to ask). */
  get consoleTitle(): string {
    const title = this.manifestService.getManifest()?.meta?.title;
    return title ? this.localized(title) : '';
  }

  private get fullscreen(): boolean {
    return typeof document !== 'undefined' && !!document.fullscreenElement;
  }

  /**
   * Open the stage window and become its console (*Use two screens*,
   * `S`). Runs in the click or key press that asks for it: browsers allow a
   * pop-up only then.
   */
  openPresenter(): void {
    if (!this.presenterAvailable || !this.loaded) return;
    const stageWindow = this.link.openStage();
    this.popupBlocked = !stageWindow;
    if (stageWindow) {
      this.becomePresenter();
      this.link.connect('presenter', this.workId ?? '', stageWindow);
      this.placeStage(stageWindow);
    }
    this.cdr.markForCheck();
  }

  /** Open the stage window again (closed, or blocked by the browser). */
  reopenStage(): void {
    const stageWindow = this.link.openStage();
    this.popupBlocked = !stageWindow;
    if (stageWindow) {
      this.link.connect('presenter', this.workId ?? '', stageWindow);
      this.placeStage(stageWindow);
    }
    this.cdr.markForCheck();
  }

  /** A button or key of the console: a command for the stage window. */
  sendCommand(command: StageCommand): void {
    this.link.send(command);
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.schedulePublish();
  }

  /**
   * This window becomes the console: the start screen's choices wait for the
   * stage window, the shell leaves the page (its sound stops, the stage
   * context switches off), the laptop stays awake.
   */
  private becomePresenter(): void {
    const settings = this.context.settings;
    if (settings) {
      const from = settings.range.from;
      this.pendingConfigure = { cmd: 'configure', choices: stageChoicesOf(settings), ...(from ? { from } : {}) };
    }
    this.stopSoundTest();
    this.clearLeaveHint();
    this.preloader.clear();
    this.controller.attach(null);
    this.keepAwake.start();
    this.role = 'presenter';
    this.cdr.markForCheck();
  }

  /** Put the stage window on the other screen where the browser lets us; the console says what happened. */
  private placeStage(stageWindow: Window): void {
    this.placement = null;
    void this.link.placeStage(stageWindow).then((placement) => {
      this.placement = placement;
      this.cdr.markForCheck();
    });
  }

  private watchLink(destroyRef: DestroyRef): void {
    const link = this.link;
    link.status$.pipe(takeUntilDestroyed(destroyRef)).subscribe((status) => {
      const was = this.linkStatus;
      this.linkStatus = status;
      if (status === 'connected' && was !== 'connected') {
        if (this.role === 'presenter') this.sendConfigure();
        // The console is back: the room sees the cover again until it starts.
        if (this.role === 'stage' && this.loaded && this.context.waiting) this.context.set({ cover: true });
      }
      this.cdr.markForCheck();
    });
    link.state$.pipe(takeUntilDestroyed(destroyRef)).subscribe((state) => {
      this.linkState = state;
      if (state && this.role === 'presenter') this.followStage(state);
      this.cdr.markForCheck();
    });
    link.commands$.pipe(takeUntilDestroyed(destroyRef)).subscribe((command) => this.runCommand(command));
    link.hello$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.publishNow());
    link.found$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      // This window was the console and was reloaded: its stage window speaks to it.
      if (this.role !== 'single') return;
      this.becomePresenter();
      this.pendingConfigure = null; // the stage window keeps its own choices
    });
    link.tick$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      if (this.role !== 'stage') return;
      if (this.audioState() !== this.reportedAudio || this.fullscreen !== this.reportedFullscreen) this.schedulePublish();
      this.cdr.markForCheck();
    });
  }

  /** The start screen's choices for the stage window; only the first window starts where the start screen said. */
  private sendConfigure(): void {
    const command = this.pendingConfigure;
    if (!command) return;
    this.link.send(command);
    this.pendingConfigure = { cmd: 'configure', choices: command.choices };
  }

  /** The console's address bar follows the reading, so a stage window opened again opens where it stands. */
  private followStage(state: StageLinkState): void {
    const position = state.position;
    if (!position || state.phase === 'loading') return;
    const key = [position.kind, position.chapterId, position.pageId ?? '', position.panelId].join('|');
    if (key === this.lastConsoleLocation) return;
    this.lastConsoleLocation = key;
    this.locationChange.emit(
      position.kind === 'page' && position.pageId
        ? { view: 'page', chapterId: position.chapterId, pageId: position.pageId }
        : { view: 'panel', chapterId: position.chapterId, panelId: position.panelId }
    );
  }

  /** A command from the console: the stage window runs it as its own input. */
  private runCommand(command: StageCommand): void {
    if (this.role !== 'stage' || !this.loaded) return;
    // Before Start only what the start screen offers: nothing moves the story under the cover.
    const beforeStart = ['start', 'configure', 'volume', 'fullscreen'];
    if (this.context.waiting && !beforeStart.includes(command.cmd)) {
      if (command.cmd !== 'toggle' || command.key === 'cover' || command.key === 'curtain') return;
    }
    switch (command.cmd) {
      case 'start':
        void this.start();
        break;
      case 'next':
        void this.controller.next();
        break;
      case 'previous':
        void this.controller.previous();
        break;
      case 'home':
        void this.controller.home();
        break;
      case 'end':
        void this.controller.end();
        break;
      case 'page':
        void this.controller.jumpToPage(command.n);
        break;
      case 'step': {
        const step = this.stageStepList()[command.index];
        if (step) void this.controller.jumpToStep(step);
        break;
      }
      case 'choose':
        void this.controller.chooseNumber(command.n);
        break;
      case 'toggle':
        this.context.toggle(command.key);
        break;
      case 'volume':
        this.context.set({
          ...(command.music !== undefined ? { musicVolume: command.music } : {}),
          ...(command.sfx !== undefined ? { sfxVolume: command.sfx } : {}),
        });
        break;
      case 'stepMode':
        this.controller.cycleStepMode();
        break;
      case 'fullscreen':
        this.toggleFullscreen();
        break;
      case 'configure':
        this.configureFromConsole(command);
        break;
      default:
        break;
    }
    this.schedulePublish();
    this.cdr.markForCheck();
  }

  /** The console's start-screen choices (and range start), before Start. */
  private configureFromConsole(command: Extract<StageCommand, { cmd: 'configure' }>): void {
    if (!this.context.waiting) return;
    this.onChoose(command.choices);
    const settings = this.context.settings;
    if (command.from && settings) {
      this.context.updateSettings({ range: { ...settings.range, from: command.from } });
      this.refreshRange();
    }
  }

  /** A click in the stage window before the reading: sound armed, fullscreen; the console starts. */
  private armStage(): void {
    this.enterFullscreen();
    this.keepAwake.start();
    void this.engine
      .resumeContext()
      .catch(() => undefined)
      .then(() => this.schedulePublish());
    this.schedulePublish();
  }

  /**
   * Whether the stage window may play sound: the audio context runs, or the
   * window has had a click (before the first sound made the context); else it
   * waits for one.
   */
  private audioState(): StageAudioState {
    const state = this.engine.contextState;
    if (state === 'running') return 'armed';
    if (state === 'suspended') return 'blocked';
    const activation =
      typeof navigator !== 'undefined'
        ? (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
        : undefined;
    if (activation) return activation.hasBeenActive ? 'armed' : 'blocked';
    return 'unknown';
  }

  /** Report the state once the current change has settled (many changes, one message). */
  private schedulePublish(): void {
    if (this.role !== 'stage' || this.publishQueued) return;
    this.publishQueued = true;
    queueMicrotask(() => {
      this.publishQueued = false;
      this.publishNow();
    });
  }

  private publishNow(): void {
    if (this.role !== 'stage' || this.link.linkedAs !== 'stage') return;
    const state = this.linkStateNow();
    this.reportedAudio = state.audio;
    this.reportedFullscreen = state.fullscreen;
    this.link.publish(state);
  }

  /** What the console shows: the steps, where the reading stands, the toggles, sound, preload. */
  private linkStateNow(): StageLinkState {
    const steps = this.stageStepList();
    const phase: StagePhase = !this.loaded
      ? 'loading'
      : this.context.waiting
        ? 'waiting'
        : this.controller.ended
          ? 'ended'
          : 'reading';
    const position = phase === 'waiting' ? this.rangeStartStep(steps) : this.shell?.stagePosition ?? null;
    const progress = this.progress;
    const counts = [progress.images, progress.sounds, progress.fonts];
    const shell = this.shell;
    return {
      phase,
      steps,
      mode: this.context.settings?.steps ?? 'panels',
      index: position ? stageStepIndex(steps, position) : -1,
      position,
      live: { ...this.context.live },
      audio: this.audioState(),
      progress:
        progress.state === 'idle'
          ? null
          : {
              state: progress.state,
              done: counts.reduce((sum, count) => sum + count.done, 0),
              total: counts.reduce((sum, count) => sum + count.total, 0),
              failed: progress.failed,
              rolling: progress.rolling,
            },
      choices: shell?.branchChooserVisible ? shell.branchChoices.map((choice) => choice.label) : [],
      blocked: this.startBlocked || !!shell?.ageGateVisible,
      fullscreen: this.fullscreen,
      startedAt: this.startedAt,
    };
  }

  /** Before Start: the step the reading will start on. */
  private rangeStartStep(steps: readonly StageStep[]): StageStep | null {
    const shell = this.shell;
    const from = this.context.settings?.range.from;
    const resolved = from ? shell?.resolveStageRef(from) : null;
    return (resolved ? stageRangeSteps(steps, resolved, null)[0] : undefined) ?? shell?.stagePosition ?? null;
  }

  /** The console opened from a link of its own (`role=presenter`): it reads the manifest itself. */
  private loadConsoleManifest(): void {
    const done = (): void => {
      this.loaded = true;
      this.loadCredits(this.manifestService.getManifest());
      this.ready.emit();
      this.cdr.markForCheck();
    };
    const source = this.manifest
      ? this.manifestService.loadManifestFromObject(this.manifest)
      : this.manifestUrl
        ? this.manifestService.loadManifestFromUrl(this.manifestUrl)
        : null;
    if (!source) {
      if (this.manifestService.getManifest()) done();
      return;
    }
    source.subscribe({
      next: () => done(),
      error: (error: unknown) => this.error.emit(error instanceof Error ? error : new Error(String(error))),
    });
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
      if (this.stageLinked) {
        // The stage window shows the cover until the console starts; Escape still leaves.
        if (key !== 'Escape') return false;
        this.leave();
        return true;
      }
      this.context.set({ cover: false }); // any other key: back to the start screen
      return true;
    }
    if (key === 'c' || key === 'C') {
      this.showCoverOnly();
      return true;
    }
    if ((key === 's' || key === 'S') && this.presenterAvailable) {
      this.openPresenter();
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
      case 'presenter':
        this.openPresenter();
        break;
      case 'exit':
        // A reading is not left by one stray key: the first Escape asks.
        if (this.leaveHint) this.leave();
        else this.showLeaveHint();
        break;
      default:
        break;
    }
    this.schedulePublish();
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
    const steps = this.stageStepList();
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

  /** The reading's steps in the current mode (cached per mode). */
  private stageStepList(): StageStep[] {
    const mode = this.context.settings?.steps ?? 'panels';
    if (!this.stepsCache || this.stepsCache.mode !== mode) {
      this.stepsCache = { mode, steps: this.shell?.stageSteps(mode) ?? [] };
    }
    return this.stepsCache.steps;
  }

  /** Report, start list and preload plan for the range as it stands. */
  private refreshRange(): void {
    const shell = this.shell;
    if (!shell) return;
    this.stepsCache = null; // a new page format lists other pages
    this.report = shell.stageRangeReport();
    this.rangePanelIds = shell.stageRangePanelIds();
    this.preloader.load(shell.stagePreloadPlan(this.preloadWidth()), shell.stagePreloadFonts());
    this.schedulePublish();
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
