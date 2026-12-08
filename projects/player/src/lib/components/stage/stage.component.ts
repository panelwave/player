/**
 * `pw-stage` — the player as a display for live readings (stage mode).
 *
 * Wraps `pw-player-shell` with `stage` set and adds what a reading needs
 * around it: the clicker / keyboard / touch input (StageController), the
 * curtain, the end card, the sound test and the stage events. Everything
 * else is passed through to the shell. The music volume is remembered per
 * work on the device (`utils/stage-memory.ts`). See docs/STAGE_MODE.md.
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
import { StageContextService } from '../../services/stage-context.service';
import { StageController, type StageEvent } from '../../services/stage-controller.service';
import { StageSoundTestService } from '../../services/stage-sound-test.service';
import { ManifestService } from '../../services/manifest.service';
import { loadStageMemory, saveStageMemory } from '../../utils/stage-memory';
import { uiText } from '../../utils/ui-text';
import type { LocaleCode, PanelWaveManifest } from '../../types';
import type { EntitlementSnapshot } from '../../entitlement/paywall-evaluator';
import type { StageOptions } from '../../types/stage.types';
import type { StageStep } from '../../utils/stage-steps';
import type { PwThemeOverride } from '../../services/theme.service';

const STAGE_TEXT_EN: Record<string, string> = {
  the_end: 'The end',
  made_with: 'Made with PanelWave',
  page_jump: 'Page {{n}}',
  stage_label: 'Live reading',
  step_panel: 'Panel {{n}} of {{total}}',
  step_page: 'Page {{n}} of {{total}}',
};

/** A step of the reading, as reported to the host. */
export interface StageStepEvent extends StageStep {
  /** 0-based index in the reading's step list (-1 when not listed, e.g. off the default path). */
  index: number;
  total: number;
}

@Component({
  selector: 'pw-stage',
  imports: [PlayerShellComponent],
  providers: [StageContextService, StageController, StageSoundTestService],
  templateUrl: './stage.component.html',
  styleUrls: ['./stage.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageComponent {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly translate = inject(TranslateService, { optional: true });
  readonly context = inject(StageContextService);
  readonly controller = inject(StageController);
  /** The start screen's sound test. */
  readonly soundTest = inject(StageSoundTestService);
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

  /** The shell is loaded and the reading can start. */
  @Output() ready = new EventEmitter<void>();
  /** Every step of the reading (position, index, total). */
  @Output() stageStep = new EventEmitter<StageStepEvent>();
  /** The range is over: the end card is up. */
  @Output() stageEnd = new EventEmitter<void>();
  /** The presenter asked to leave the show (`Escape`). The host decides what follows. */
  @Output() stageExit = new EventEmitter<void>();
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

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.controller.events$.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => this.onStageEvent(event));
    this.context.changes$.pipe(takeUntilDestroyed(destroyRef)).subscribe((live) => {
      this.rememberVolume(live.musicVolume);
      this.cdr.markForCheck();
    });
  }

  /** The shell's `stage` input: always on stage. Stable reference for OnPush. */
  get shellStage(): StageOptions | true {
    return this.stage && typeof this.stage === 'object' ? this.stage : true;
  }

  t(key: string, params?: Record<string, unknown>): string {
    return uiText(this.translate, 'stage.' + key, STAGE_TEXT_EN[key], params);
  }

  get workTitle(): string {
    return this.shell?.workTitle ?? '';
  }

  get ended(): boolean {
    return this.controller.ended;
  }

  /** The shell loaded the work: hand it to the controller, go to the range start. */
  onShellReady(): void {
    if (this.shell) this.controller.attach(this.shell);
    // The venue run starts with the volume the rehearsal ended on.
    const remembered = loadStageMemory(this.workId).musicVolume;
    if (remembered !== undefined) this.context.set({ musicVolume: remembered });
    this.rememberedVolume = this.context.live.musicVolume;
    this.stepsCache = null;
    this.skippedInteractions = this.shell?.stageSkippedInteractions() ?? 0;
    if (this.context.settings?.range.from) void this.controller.home();
    this.ready.emit();
    this.cdr.markForCheck();
  }

  /**
   * The shell reports a new position. Steps the controller takes are reported
   * already; this catches the moves it does not take (an option clicked in
   * the chooser) and the first position.
   */
  onShellMoved(): void {
    const position = this.shell?.stagePosition;
    if (position && !this.controller.ended) this.reportStep(position);
    this.cdr.markForCheck();
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (this.controller.handleKey(event)) {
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
    const rect = (this.host.nativeElement as HTMLElement).getBoundingClientRect();
    this.controller.pointerUp(event, { left: rect.left, width: rect.width });
    this.cdr.markForCheck();
  }

  /** Right click is *previous*: no context menu over the picture. */
  onContextMenu(event: MouseEvent): void {
    if (!this.isChrome(event)) event.preventDefault();
  }

  /**
   * Play the sound test: the reading's first music (from where the reading
   * would hear it), else a short tone. The volume keys and the start
   * screen's slider set the level it plays at.
   */
  testSound(): Promise<boolean> {
    return this.soundTest.start(this.shell?.stageSoundTestSource() ?? { kind: 'tone' });
  }

  /** Fullscreen on the stage element itself, so the curtain and the cards stay visible. */
  toggleFullscreen(): void {
    if (typeof document === 'undefined') return;
    const el = this.host.nativeElement as HTMLElement;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  }

  private onStageEvent(event: StageEvent): void {
    switch (event.type) {
      case 'step':
        this.reportStep(event.position);
        break;
      case 'end':
        this.announcement = this.t('the_end');
        this.stageEnd.emit();
        break;
      case 'fullscreen':
        this.toggleFullscreen();
        break;
      case 'exit':
        this.stageExit.emit();
        break;
      default:
        break;
    }
    this.cdr.markForCheck();
  }

  private reportStep(position: StageStep): void {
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

  /** Pointer events on stage chrome (chooser, buttons) are not steps. */
  private isChrome(event: Event): boolean {
    const target = event.target as Element | null;
    return !!target?.closest?.('button, a, input, select, textarea, .branch-chooser-container, [data-stage-ui]');
  }
}
