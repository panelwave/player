/**
 * `pw-stage-start` — the stage's start screen, the soundcheck (concept §9.1):
 * is everything loaded, does anything stand in the way, how should the
 * reading run. Presentational: `pw-stage` owns the state, applies and
 * remembers the choices and answers the outputs.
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
  ViewChild,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { stageFormatLabel, stageText } from './stage-text';
import type { StageLiveState, StageSettings } from '../../types/stage.types';
import type { StageChoices } from '../../utils/stage-memory';
import type { StageRangeReport } from '../../utils/stage-report';
import type { StagePreloadProgress } from '../../services/stage-preloader.service';

/** A place the reading can start at (the *Start at* list). */
export interface StageStartOption {
  /** `''` = where the link points; else `page:<id>` / `chapter:<id>`. */
  value: string;
  label: string;
  /** The chapter it belongs to (option group). */
  group?: string;
}

/** A line of the checks list. */
export interface StageStartCheck {
  key: string;
  text: string;
  /** Start is refused while this stands. */
  blocking: boolean;
}

interface OptionGroup {
  label: string;
  options: StageStartOption[];
}

@Component({
  selector: 'pw-stage-start',
  templateUrl: './stage-start.component.html',
  styleUrls: ['./stage-start.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageStartComponent implements AfterViewInit, OnChanges, OnDestroy {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly zone = inject(NgZone);

  @Input() workTitle = '';
  /** The creator line (names from `meta.creators`). */
  @Input() creators = '';
  /** The work's cover, dimmed behind the screen. */
  @Input() coverUrl = '';
  @Input() settings: StageSettings | null = null;
  @Input() live: StageLiveState | null = null;
  @Input() report: StageRangeReport | null = null;
  /** Hotspots of the work that do not run on stage. */
  @Input() skippedInteractions = 0;
  @Input() startOptions: readonly StageStartOption[] = [];
  @Input() startValue = '';
  /** The work's page formats (the choice shows with two or more). */
  @Input() formats: readonly string[] = [];
  @Input() progress: StagePreloadProgress | null = null;
  @Input() fullscreenAvailable = true;
  /** The sound test plays (the button stops it; the meter moves). */
  @Input() soundTesting = false;
  /** The output level, 0–1, for the meter. */
  @Input() level: (() => number) | null = null;
  /** *Open presenter window* is offered (two windows: console here, stage on the projector). */
  @Input() presenterAvailable = false;
  /** Why the presenter window is not offered, or what went wrong opening it ('' = nothing to say). */
  @Input() presenterNote = '';

  /** Start the reading. */
  @Output() start = new EventEmitter<void>();
  /** One choice changed. */
  @Output() choose = new EventEmitter<StageChoices>();
  /** *Start at* changed (a {@link StageStartOption} value). */
  @Output() startAt = new EventEmitter<string>();
  /** Music volume, 0–1. */
  @Output() volume = new EventEmitter<number>();
  /** Play or stop the sound test. */
  @Output() soundTest = new EventEmitter<void>();
  /** Show the cover only (the room fills). */
  @Output() coverOnly = new EventEmitter<void>();
  /** Open the presenter window (this window becomes the console). */
  @Output() presenter = new EventEmitter<void>();
  /** Answer the age check. */
  @Output() ageCheck = new EventEmitter<void>();
  /** Load the failed files again. */
  @Output() retry = new EventEmitter<void>();

  @ViewChild('startButton') private startButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('firstAction') private firstAction?: ElementRef<HTMLButtonElement>;
  @ViewChild('meterFill') private meterFill?: ElementRef<HTMLElement>;

  checks: StageStartCheck[] = [];
  groups: OptionGroup[] = [];
  private meterFrame = 0;

  readonly stepModes = ['panels', 'page-then-panels', 'pages'] as const;
  readonly motionLevels = ['full', 'calm', 'none'] as const;
  readonly transitions = ['fade', 'cut', 'slide'] as const;

  ngOnChanges(): void {
    this.checks = this.buildChecks();
    this.groups = this.buildGroups();
    if (this.soundTesting) this.runMeter();
    else this.stopMeter();
  }

  ngAfterViewInit(): void {
    // Enter or Space starts; a blocked start puts the first thing to do first.
    const target = this.blocked ? this.firstAction ?? this.startButton : this.startButton;
    target?.nativeElement.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    this.stopMeter();
  }

  t(key: string, params?: Record<string, unknown>): string {
    return stageText(this.translate, key, params);
  }

  formatLabel(format: string): string {
    return stageFormatLabel(this.translate, format);
  }

  /** Start is refused (locked panels, an age check to answer, an empty range). */
  get blocked(): boolean {
    return this.checks.some((check) => check.blocking);
  }

  get ageToAnswer(): boolean {
    return (this.report?.ageLocked.length ?? 0) > 0;
  }

  /** The state line of the ready bar. */
  get readyLine(): string {
    const p = this.progress;
    if (!p || p.state === 'idle' || p.state === 'loading') return this.t('ready_loading');
    if (p.state === 'failed') return this.t('ready_failed', { n: p.failed });
    return this.t(p.rolling ? 'ready_rolling' : 'ready_done');
  }

  get readyState(): string {
    return this.progress?.state ?? 'loading';
  }

  /** Share of files done, 0–1 (the bar). */
  get readyShare(): number {
    const p = this.progress;
    if (!p) return 0;
    const total = p.images.total + p.sounds.total + p.fonts.total;
    if (total === 0) return p.state === 'ready' ? 1 : 0;
    return Math.min(1, (p.images.done + p.sounds.done + p.fonts.done) / total);
  }

  /** The host's transition is not one the screen offers (zoom, push …): shown as given. */
  get givenTransition(): string | null {
    const type = this.settings?.transition.type;
    return type && !(this.transitions as readonly string[]).includes(type) ? type : null;
  }

  get volumePercent(): number {
    return Math.round((this.live?.musicVolume ?? 1) * 100);
  }

  get describedPanels(): number {
    return this.report?.described ?? 0;
  }

  pick(key: 'steps' | 'pageFormat' | 'motion' | 'transition' | 'sfxCue' | 'musicOnEnd' | 'surround', event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value) this.choose.emit({ [key]: value } as StageChoices);
  }

  flag(key: 'drift' | 'descriptions' | 'loop', event: Event): void {
    this.choose.emit({ [key]: (event.target as HTMLInputElement).checked } as StageChoices);
  }

  pickStart(event: Event): void {
    this.startAt.emit((event.target as HTMLSelectElement).value);
  }

  onVolume(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(value)) this.volume.emit(Math.min(1, Math.max(0, value / 100)));
  }

  onStart(): void {
    if (!this.blocked) this.start.emit();
  }

  private buildChecks(): StageStartCheck[] {
    const report = this.report;
    const checks: StageStartCheck[] = [];
    if (report && report.panels === 0) checks.push({ key: 'empty', text: this.t('check_empty'), blocking: true });
    if (report && report.locked > 0) {
      checks.push({ key: 'locked', text: this.t('check_locked', { n: report.locked }), blocking: true });
    }
    if (report && report.ageLocked.length > 0) {
      checks.push({ key: 'age', text: this.t('check_age', { n: report.ageLocked.length }), blocking: true });
    }
    if (this.skippedInteractions > 0) {
      checks.push({ key: 'interactions', text: this.t('check_interactions'), blocking: false });
    }
    if (report && report.contentWarnings.length > 0) {
      checks.push({
        key: 'warnings',
        text: this.t('check_warnings', { list: report.contentWarnings.join(', ') }),
        blocking: false,
      });
    }
    if (this.settings?.motionFromSystem) checks.push({ key: 'motion', text: this.t('check_motion'), blocking: false });
    if (!this.fullscreenAvailable) checks.push({ key: 'fullscreen', text: this.t('check_fullscreen'), blocking: false });
    if (report && report.videos > 0) {
      checks.push({ key: 'videos', text: this.t('check_videos', { n: report.videos }), blocking: false });
    }
    return checks;
  }

  private buildGroups(): OptionGroup[] {
    const groups: OptionGroup[] = [];
    for (const option of this.startOptions) {
      const label = option.group ?? '';
      let group = groups[groups.length - 1];
      if (!group || group.label !== label) {
        group = { label, options: [] };
        groups.push(group);
      }
      group.options.push(option);
    }
    return groups;
  }

  /** The level meter: a frame loop outside Angular writing the bar's width. */
  private runMeter(): void {
    if (this.meterFrame || typeof requestAnimationFrame === 'undefined') return;
    this.zone.runOutsideAngular(() => {
      const frame = (): void => {
        const level = this.level?.() ?? 0;
        const fill = this.meterFill?.nativeElement;
        if (fill) fill.style.transform = `scaleX(${Math.min(1, Math.max(0, level))})`;
        this.meterFrame = requestAnimationFrame(frame);
      };
      this.meterFrame = requestAnimationFrame(frame);
    });
  }

  private stopMeter(): void {
    if (this.meterFrame && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.meterFrame);
    this.meterFrame = 0;
    const fill = this.meterFill?.nativeElement;
    if (fill) fill.style.transform = 'scaleX(0)';
  }
}
