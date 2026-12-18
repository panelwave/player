/**
 * `pw-stage-presenter` — the presenter console of a two-window reading
 * (concept §9.4), on the laptop while the stage window plays on the
 * projector.
 *
 * It runs no player: it reads the manifest for the text to read and the
 * stills, shows the state the stage window reports, and turns every button
 * and key into a command for the stage (`StageLink`), the single executor.
 * Part of the stage chunk; `pw-stage-show` renders it in the presenter role.
 */
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  EventEmitter,
  HostListener,
  Input,
  NgZone,
  OnChanges,
  Output,
  inject,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { stageText, stageTextChanges } from './stage-text';
import { ManifestService } from '../../services/manifest.service';
import { AssetUrlService } from '../../services/asset-url.service';
import type { StageWindowPlacement } from '../../services/stage-link.service';
import type { StageCommand, StageLinkState, StageLinkStatus } from '../../utils/stage-link';
import {
  stageStepDescriptions,
  stageStepScript,
  type StageScriptLine,
} from '../../utils/stage-script';
import { pageReadingOrder, type StageStep } from '../../utils/stage-steps';
import { panelThumbnailSrc, THUMBNAIL_WIDTH } from '../../utils/thumbnail-utils';
import { pageAspectRatio } from '../../utils/page-format-utils';
import { resolveLocalizedString } from '../../utils/locale-utils';
import { chapterNumberOf } from '../../utils/text-panel';
import type { AssetLookup } from '../../utils/extras-utils';
import type { Chapter, LocaleCode, PanelWaveManifest } from '../../types';
import type { StageToggle } from '../../services/stage-context.service';

/** Width the still of the next panel is asked for (device pixels). */
const STILL_WIDTH = 640;
/** Lines of the next step shown under the text to read. */
const NEXT_LINES = 3;
/** Text size steps (`Ctrl +` / `Ctrl -`). */
const FONT_SCALES = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
/** Typed page digits are forgotten after this long without Enter. */
const DIGIT_TIMEOUT_MS = 2000;
/** The elapsed time turns amber this long before the target. */
const TARGET_WARN_MS = 2 * 60_000;

const NEXT_KEYS = new Set(['PageDown', 'ArrowRight', 'ArrowDown', ' ', 'Spacebar', 'Enter', 'n', 'N']);
const PREVIOUS_KEYS = new Set(['PageUp', 'ArrowLeft', 'ArrowUp', 'Backspace', 'p', 'P']);

/** The next step's picture: a panel, or a page drawn from its placements. */
export type StagePresenterStill =
  | { kind: 'panel'; src: string }
  | { kind: 'page'; aspect: number; tiles: { src: string; x: number; y: number; w: number; h: number }[] };

/** A line in the status list. */
export interface StagePresenterNote {
  key: 'popup' | 'off' | 'waiting' | 'lost' | 'arm' | 'drag' | 'one-screen' | 'placed' | 'blocked';
  text: string;
  warning: boolean;
  /** The note offers to open the stage window (again). */
  reopen: boolean;
}

/** An entry of the jump list. */
export interface StagePresenterJump {
  index: number;
  label: string;
  /** Chapter title, when the reading spans several chapters. */
  group: string;
}

@Component({
  selector: 'pw-stage-presenter',
  templateUrl: './stage-presenter.component.html',
  styleUrls: ['./stage-presenter.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StagePresenterComponent implements OnChanges {
  private readonly translate = inject(TranslateService, { optional: true });
  private readonly manifestService = inject(ManifestService);
  private readonly assetUrl = inject(AssetUrlService);
  private readonly cdr = inject(ChangeDetectorRef);

  /** What the stage reports (null until it has). */
  @Input() state: StageLinkState | null = null;
  @Input() status: StageLinkStatus = 'off';
  /** Where the stage window went (null: not tried). */
  @Input() placement: StageWindowPlacement | null = null;
  /** The browser blocked the stage window. */
  @Input() popupBlocked = false;
  @Input() locale: LocaleCode = 'en-US';
  @Input() workTitle = '';
  /** The work's sound credits, one line each (concept §13: on the end card and here). */
  @Input() credits: readonly string[] = [];

  /** A command for the stage window. */
  @Output() command = new EventEmitter<StageCommand>();
  /** Open the stage window (again). */
  @Output() reopen = new EventEmitter<void>();

  // ── Derived from the state ────────────────────────────────────────────────
  lines: StageScriptLine[] = [];
  nextLines: StageScriptLine[] = [];
  /** The next step's sound effects ("then: sound effect …"). */
  nextSfx: string[] = [];
  descriptions: string[] = [];
  still: StagePresenterStill | null = null;
  counter = '';
  location = '';
  notes: StagePresenterNote[] = [];
  jumps: StagePresenterJump[] = [];

  // ── The console's own state ───────────────────────────────────────────────
  helpOpen = false;
  jumpOpen = false;
  creditsOpen = false;
  fontScale = 1;
  /** Target length of the reading in minutes (null: none). */
  targetMinutes: number | null = null;
  now = Date.now();
  private digits = '';
  private digitsAt = 0;
  private jumpsKey = '';

  constructor() {
    // The clock ticks outside the zone (a zone app stays stable) and steps in only to show the time.
    const zone = inject(NgZone);
    const clock = zone.runOutsideAngular(() =>
      setInterval(() => {
        zone.run(() => {
          this.now = Date.now();
          this.cdr.markForCheck();
        });
      }, 1000)
    );
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => clearInterval(clock));
    // The jump list keeps its chapter names: build it again in the language that arrived.
    stageTextChanges(this.translate)
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(() => {
        this.jumpsKey = '';
        this.derive();
        this.cdr.markForCheck();
      });
  }

  ngOnChanges(): void {
    this.derive();
  }

  t(key: string, params?: Record<string, unknown>): string {
    return stageText(this.translate, key, params);
  }

  get phase(): StageLinkState['phase'] | 'none' {
    return this.state?.phase ?? 'none';
  }

  get connected(): boolean {
    return this.status === 'connected' && !!this.state;
  }

  /** Start can be pressed: the stage is there, loaded, waiting and not refusing. */
  get canStart(): boolean {
    return this.connected && this.phase === 'waiting' && !this.state!.blocked;
  }

  get choices(): string[] {
    return this.state?.choices ?? [];
  }

  get live(): StageLinkState['live'] | null {
    return this.state?.live ?? null;
  }

  get musicPercent(): number {
    return Math.round((this.live?.musicVolume ?? 1) * 100);
  }

  get sfxPercent(): number {
    return Math.round((this.live?.sfxVolume ?? 1) * 100);
  }

  get readyLine(): string {
    const progress = this.state?.progress;
    if (!progress || progress.state === 'idle') return '';
    if (progress.state === 'failed') return this.t('ready_failed', { n: progress.failed });
    if (progress.state === 'ready') return this.t(progress.rolling ? 'ready_rolling' : 'ready_done');
    return this.t('presenter_progress', { done: progress.done, total: progress.total });
  }

  get readyShare(): number {
    const progress = this.state?.progress;
    if (!progress) return 0;
    if (progress.state === 'ready' || progress.total === 0) return 1;
    return Math.min(1, progress.done / progress.total);
  }

  get stepModeLabel(): string {
    const mode = this.state?.mode ?? 'panels';
    return this.t('steps_' + mode.split('-').join('_'));
  }

  // ── Clock ─────────────────────────────────────────────────────────────────

  get elapsedMs(): number {
    const started = this.state?.startedAt;
    return typeof started === 'number' ? Math.max(0, this.now - started) : 0;
  }

  get elapsed(): string {
    const total = Math.floor(this.elapsedMs / 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  }

  /** The last two minutes before the target (and after it). */
  get late(): boolean {
    return this.targetMinutes !== null && this.elapsedMs >= this.targetMinutes * 60_000 - TARGET_WARN_MS;
  }

  get over(): boolean {
    return this.targetMinutes !== null && this.elapsedMs > this.targetMinutes * 60_000;
  }

  get timeOfDay(): string {
    const time = new Date(this.now);
    try {
      return time.toLocaleTimeString(this.locale, { hour: '2-digit', minute: '2-digit' });
    } catch {
      return time.toTimeString().slice(0, 5);
    }
  }

  setTarget(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.targetMinutes = Number.isFinite(value) && value > 0 ? Math.min(600, Math.round(value)) : null;
  }

  // ── Commands ──────────────────────────────────────────────────────────────

  send(command: StageCommand): void {
    this.command.emit(command);
  }

  next(): void {
    if (this.phase === 'waiting') {
      if (this.canStart) this.send({ cmd: 'start' });
      return;
    }
    this.send({ cmd: 'next' });
  }

  toggle(key: StageToggle): void {
    this.send({ cmd: 'toggle', key });
  }

  onMusicVolume(event: Event): void {
    this.send({ cmd: 'volume', music: percent(event) });
  }

  onSfxVolume(event: Event): void {
    this.send({ cmd: 'volume', sfx: percent(event) });
  }

  jumpTo(index: number): void {
    this.jumpOpen = false;
    this.send({ cmd: 'step', index });
  }

  toggleJump(): void {
    this.jumpOpen = !this.jumpOpen;
    this.helpOpen = this.creditsOpen = false;
  }

  toggleHelp(): void {
    this.helpOpen = !this.helpOpen;
    this.jumpOpen = this.creditsOpen = false;
  }

  toggleCredits(): void {
    this.creditsOpen = !this.creditsOpen;
    this.helpOpen = this.jumpOpen = false;
  }

  speakerOf(line: StageScriptLine): string {
    // A text block's words read like a caption (no new UI text for them).
    if (line.kind === 'caption' || line.kind === 'text') return this.t('presenter_caption');
    if (line.kind === 'sfx') return this.t('presenter_sfx');
    return line.speaker || '–';
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const handled = event.ctrlKey || event.metaKey ? this.fontKey(event) : !event.altKey && this.key(event);
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
      this.cdr.markForCheck();
    }
  }

  /** `Ctrl +` / `Ctrl -` / `Ctrl 0`: the size of the text to read. */
  private fontKey(event: KeyboardEvent): boolean {
    if (event.altKey) return false;
    const at = FONT_SCALES.indexOf(this.fontScale);
    if (event.key === '+' || event.key === '=') this.fontScale = FONT_SCALES[Math.min(FONT_SCALES.length - 1, at + 1)];
    else if (event.key === '-' || event.key === '_') this.fontScale = FONT_SCALES[Math.max(0, at - 1)];
    else if (event.key === '0') this.fontScale = 1;
    else return false;
    return true;
  }

  /** The stage's key map, as commands. True when the key was used. */
  private key(event: KeyboardEvent): boolean {
    const key = event.key;
    if (key === 'Escape') {
      const open = this.helpOpen || this.jumpOpen || this.creditsOpen;
      this.helpOpen = this.jumpOpen = this.creditsOpen = false;
      return open;
    }
    if (event.repeat && (NEXT_KEYS.has(key) || PREVIOUS_KEYS.has(key))) return true;
    if (/^[0-9]$/.test(key)) {
      if (this.choices.length) {
        this.send({ cmd: 'choose', n: Number(key) });
        return true;
      }
      const t = Date.now();
      this.digits = (t - this.digitsAt > DIGIT_TIMEOUT_MS ? '' : this.digits) + key;
      this.digitsAt = t;
      return true;
    }
    if (key === 'Enter' && this.digits && Date.now() - this.digitsAt <= DIGIT_TIMEOUT_MS) {
      const n = Number(this.digits);
      this.digits = '';
      if (n >= 1) this.send({ cmd: 'page', n });
      return true;
    }
    this.digits = '';
    if (NEXT_KEYS.has(key)) {
      this.next();
      return true;
    }
    if (PREVIOUS_KEYS.has(key)) {
      this.send({ cmd: 'previous' });
      return true;
    }
    const volume = this.live?.musicVolume ?? 1;
    switch (key) {
      case 'b':
      case 'B':
      case '.':
        this.toggle('curtain');
        return true;
      case 'c':
      case 'C':
        if (this.phase !== 'waiting') this.toggle('cover');
        return true;
      case 'a':
      case 'A':
        this.toggle('autoplay');
        return true;
      case 'l':
      case 'L':
        this.toggle('balloons');
        return true;
      case 'k':
      case 'K':
        this.toggle('sfxLettering');
        return true;
      case 'd':
      case 'D':
        this.toggle('descriptions');
        return true;
      case 'm':
      case 'M':
        this.toggle(event.shiftKey ? 'allMuted' : 'musicMuted');
        return true;
      case '-':
      case '_':
        this.send({ cmd: 'volume', music: Math.max(0, Math.round((volume - 0.1) * 10) / 10) });
        return true;
      case '+':
      case '=':
        this.send({ cmd: 'volume', music: Math.min(1, Math.round((volume + 0.1) * 10) / 10) });
        return true;
      case 'v':
      case 'V':
        this.send({ cmd: 'stepMode' });
        return true;
      case 'Home':
        this.send({ cmd: 'home' });
        return true;
      case 'End':
        this.send({ cmd: 'end' });
        return true;
      case 'f':
      case 'F':
      case 'F5':
        this.send({ cmd: 'fullscreen' });
        return true;
      case 'j':
      case 'J':
        this.toggleJump();
        return true;
      case '?':
      case 'h':
      case 'H':
        this.toggleHelp();
        return true;
      default:
        return false;
    }
  }

  // ── What the state shows ──────────────────────────────────────────────────

  private derive(): void {
    const state = this.state;
    const manifest = this.manifestService.getManifest();
    const position = state?.position ?? null;
    const steps = state?.steps ?? [];
    const index = state?.index ?? -1;
    const next = index >= 0 ? steps[index + 1] : undefined;

    this.lines = stageStepScript(manifest, position, this.locale);
    const nextScript = stageStepScript(manifest, next, this.locale);
    this.nextLines = nextScript.filter((line) => line.kind !== 'sfx').slice(0, NEXT_LINES);
    this.nextSfx = nextScript.filter((line) => line.kind === 'sfx').map((line) => line.text);
    this.descriptions = state?.live.descriptions ? stageStepDescriptions(manifest, position, this.locale) : [];
    this.still = next ? this.stillOf(manifest, next) : null;
    this.counter = steps.length ? `${index >= 0 ? index + 1 : '–'} / ${steps.length}` : '';
    this.location = position ? this.locationOf(manifest, steps, position) : '';
    this.notes = this.notesNow();

    const jumpsKey = `${this.locale}|${state?.mode}|${steps.length}|${steps[0]?.panelId}|${steps[steps.length - 1]?.panelId}`;
    if (jumpsKey !== this.jumpsKey) {
      this.jumpsKey = jumpsKey;
      this.jumps = this.jumpList(manifest, steps);
    }
  }

  private notesNow(): StagePresenterNote[] {
    const notes: StagePresenterNote[] = [];
    const note = (key: StagePresenterNote['key'], text: string, warning = false, reopen = false) =>
      notes.push({ key, text, warning, reopen });
    if (this.popupBlocked) note('popup', this.t('presenter_popup_blocked'), true, true);
    if (this.status === 'off') {
      if (!this.popupBlocked) note('off', this.t('presenter_no_stage'), true, true);
      return notes;
    }
    if (this.status === 'waiting') {
      note('waiting', this.t('presenter_waiting'));
      return notes;
    }
    if (this.status === 'lost') {
      note('lost', this.t('presenter_lost'), true, true);
      return notes;
    }
    const state = this.state;
    if (!state) return notes;
    const before = state.phase === 'loading' || state.phase === 'waiting';
    if (this.placement === 'one-screen') note('one-screen', this.t('presenter_one_screen'), true);
    else if (this.placement === 'manual' && before && !state.fullscreen) note('drag', this.t('presenter_drag'));
    if (state.audio === 'blocked' || (before && !state.fullscreen)) note('arm', this.t('presenter_arm'), state.audio === 'blocked');
    if (state.blocked) note('blocked', this.t('presenter_blocked_start'), true);
    return notes;
  }

  /** "Chapter 2 · Page 7 · Panel 3" */
  private locationOf(manifest: PanelWaveManifest | null, steps: readonly StageStep[], position: StageStep): string {
    const chapters = manifest?.chapters ?? [];
    const chapter = chapters.find((c) => c.id === position.chapterId);
    const parts: string[] = [];
    if (chapter && chapters.length > 1) parts.push(this.chapterTitle(manifest, chapter));
    const pageIds = [...new Set(steps.map((step) => step.pageId).filter((id): id is string => !!id))];
    const pageNumber = position.pageId ? pageIds.indexOf(position.pageId) + 1 : 0;
    if (pageNumber > 0) parts.push(this.t('choice_page', { n: pageNumber }));
    const panelNumber = position.kind === 'panel' ? panelOnPage(chapter, position) : 0;
    if (panelNumber > 0) parts.push(this.t('presenter_panel', { n: panelNumber }));
    return parts.filter(Boolean).join(' · ');
  }

  /** The chapter's title, else its number ('' for one without a title that is not numbered). */
  private chapterTitle(manifest: PanelWaveManifest | null, chapter: Chapter): string {
    const fallback = manifest?.meta?.default_locale ?? this.locale;
    const title = chapter.title ? resolveLocalizedString(chapter.title, this.locale, fallback) : '';
    const n = title ? null : chapterNumberOf(manifest?.chapters, chapter.id);
    return title || (n ? this.t('presenter_chapter', { n }) : '');
  }

  /** The steps as a list to jump in, grouped by chapter when there are several. */
  private jumpList(manifest: PanelWaveManifest | null, steps: readonly StageStep[]): StagePresenterJump[] {
    const chapters = manifest?.chapters ?? [];
    const several = new Set(steps.map((step) => step.chapterId)).size > 1;
    const pageIds = [...new Set(steps.map((step) => step.pageId).filter((id): id is string => !!id))];
    return steps.map((step, index) => {
      const chapter = chapters.find((c) => c.id === step.chapterId);
      const page = step.pageId ? pageIds.indexOf(step.pageId) + 1 : 0;
      const panel = step.kind === 'panel' ? panelOnPage(chapter, step) : 0;
      const label = [
        page > 0 ? this.t('choice_page', { n: page }) : '',
        panel > 0 ? this.t('presenter_panel', { n: panel }) : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const group = several && chapter ? this.chapterTitle(manifest, chapter) : '';
      return { index, label: label || String(index + 1), group };
    });
  }

  private stillOf(manifest: PanelWaveManifest | null, step: StageStep): StagePresenterStill | null {
    const chapter = manifest?.chapters?.find((c) => c.id === step.chapterId);
    if (!chapter) return null;
    const lookup: AssetLookup = (assetId) => this.manifestService.getAsset(assetId, this.locale) as ReturnType<AssetLookup>;
    const src = (panelId: string, width: number): string =>
      this.assetUrl.resolve(panelThumbnailSrc(chapter.panels?.[panelId] ?? null, lookup, width), 'image');
    if (step.kind === 'page' && step.pageId) {
      const page = chapter.pages?.find((p) => p.id === step.pageId);
      if (page) {
        const tiles = [...(page.layout?.placements ?? [])]
          .filter((placement) => !!chapter.panels?.[placement.panelId])
          .sort((a, b) => (a.z ?? 0) - (b.z ?? 0))
          .map((placement) => ({
            src: src(placement.panelId, THUMBNAIL_WIDTH),
            x: placement.x * 100,
            y: placement.y * 100,
            w: placement.w * 100,
            h: placement.h * 100,
          }));
        return { kind: 'page', aspect: pageAspectRatio(page), tiles };
      }
    }
    return { kind: 'panel', src: src(step.panelId, STILL_WIDTH) };
  }
}

/** A panel step's number on its page (1-based; 0 when it has no page). */
function panelOnPage(chapter: Chapter | undefined, step: StageStep): number {
  const page = step.pageId ? chapter?.pages?.find((p) => p.id === step.pageId) : undefined;
  return page ? pageReadingOrder(page).indexOf(step.panelId) + 1 : 0;
}

function percent(event: Event): number {
  const value = Number((event.target as HTMLInputElement).value);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : 1;
}
