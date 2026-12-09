/**
 * Stage mode input and stepping (live readings): the clicker key map, mouse
 * and touch, the bounce guard, the three step modes, the range end, jumps
 * and the live toggles. Provided by `pw-stage`; drives the player through
 * the narrow {@link StageHost} interface (implemented by `pw-player-shell`).
 *
 * Click discipline (concept §6.3): a second step within 250 ms is dropped;
 * a click during a transition finishes it instead of moving on; nothing
 * queues while a step is under way; a click that lifts the curtain only
 * lifts it.
 *
 * Sound effects on cue (concept §8.3): on a panel shown full screen, each
 * sound effect with a sound is a step of its own — *next* shows the next one
 * and fires its sound, *previous* hides the last one shown (no sound). A
 * panel entered by stepping back shows its cues as given.
 *
 * Autoplay (`A`, on from the start in the booth loop): each step advances on
 * its own after its dwell (the panel's author timing, `stageDwellMs`); a cue
 * after {@link STAGE_AUTOPLAY_CUE_MS}. Paused under the curtain, the cover
 * card and the start screen. In the booth loop a decision takes its first
 * option (nobody is there to choose); in a reading the chooser waits.
 */
import { DestroyRef, Injectable, inject } from '@angular/core';
import { Subject } from 'rxjs';
import type { Page } from '../types/manifest.types';
import type { ViewMode } from '../types/player.types';
import type { StageRef, StageStepMode } from '../types/stage.types';
import type { BranchChoice } from '../components/modals/branch-chooser/branch-chooser.component';
import { StageContextService, type StageCueState } from './stage-context.service';
import {
  pageReadingOrder,
  reachedRangeEnd,
  type ResolvedStageRef,
  type StageStep,
} from '../utils/stage-steps';

type StageTarget = Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'>;

/** What the controller needs from the player. `pw-player-shell` implements it. */
export interface StageHost {
  readonly viewMode: ViewMode;
  readonly stagePosition: StageStep | null;
  readonly transitionRunning: boolean;
  readonly branchChooserVisible: boolean;
  readonly branchChoices: readonly BranchChoice[];
  readonly currentPage?: Page;
  finishTransitionNow(): boolean;
  navigateNext(): Promise<void>;
  navigatePrevious(): Promise<void>;
  navigateToNextPage(): Promise<void>;
  navigateToPreviousPage(): Promise<void>;
  peekNextPanel(): StageTarget | 'decision' | null;
  peekNextPage(): StageTarget | 'decision' | null;
  showView(mode: 'page' | 'panel'): boolean;
  goToStageStep(step: StageTarget & Pick<StageStep, 'kind'>): Promise<void>;
  onShowBranches(): void;
  onBranchChosen(choice: BranchChoice): Promise<void>;
  dismissBranchChooser(): void;
  /** Cue mode: play the sound of a sound effect of the shown panel now. */
  fireStageSfx(panelId: string, layerId: string): boolean;
  /** Every step of the reading (scope and active page format applied). */
  stageSteps(mode: StageStepMode): StageStep[];
  resolveStageRef(ref: StageRef | null | undefined): ResolvedStageRef | null;
  /** How long autoplay stays on the current step (author timing). */
  stageDwellMs(): number;
}

/** Things the stage chrome (`pw-stage`) reacts to. */
export type StageEvent =
  | { type: 'step'; position: StageStep }
  | { type: 'cue'; cue: StageCueState }
  /** The chooser opened at a decision (the stage announces the options). */
  | { type: 'choices'; choices: readonly BranchChoice[] }
  | { type: 'end' }
  | { type: 'resume' }
  | { type: 'restart' }
  | { type: 'exit' }
  | { type: 'fullscreen' }
  | { type: 'presenter' }
  | { type: 'help' };

/** A second step within this many ms is a clicker double fire: dropped. */
export const STAGE_BOUNCE_MS = 250;
/** Typed page digits are forgotten after this long without Enter. */
export const STAGE_DIGIT_TIMEOUT_MS = 2000;
/** A touch that travels this far sideways is a swipe, not a tap. */
export const STAGE_SWIPE_PX = 50;
/** Autoplay: time between two sound-effect cues of a panel. */
export const STAGE_AUTOPLAY_CUE_MS = 1500;
/** Autoplay never steps faster than this, whatever the dwell says. */
export const STAGE_AUTOPLAY_MIN_MS = 1000;

const NEXT_KEYS = new Set(['PageDown', 'ArrowRight', 'ArrowDown', ' ', 'Spacebar', 'Enter', 'n', 'N']);
const PREVIOUS_KEYS = new Set(['PageUp', 'ArrowLeft', 'ArrowUp', 'Backspace', 'p', 'P']);
const STEP_MODES: readonly StageStepMode[] = ['panels', 'page-then-panels', 'pages'];

@Injectable()
export class StageController {
  private readonly context = inject(StageContextService);
  private host: StageHost | null = null;

  private readonly eventSubject = new Subject<StageEvent>();
  /** Steps, the end, and requests the chrome answers (fullscreen, exit, …). */
  readonly events$ = this.eventSubject.asObservable();

  /** The end card is up (the range is over). */
  ended = false;
  private busy = false;
  /** The booth loop reached the range end: restart after the current step. */
  private restartPending = false;
  private lastStepAt = Number.NEGATIVE_INFINITY;
  private digits = '';
  private digitsAt = 0;
  private pointer: { id: number; x: number; y: number; type: string; button: number } | null = null;

  private autoplayTimer: ReturnType<typeof setTimeout> | null = null;
  /** What autoplay last armed on (autoplay, start screen, curtain): a change re-arms it. */
  private autoplayKey = '';

  /** Clock for the bounce guard (tests replace it). */
  now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  constructor() {
    const subscription = this.context.changes$.subscribe(() => {
      const key = this.autoplayStateKey();
      if (key === this.autoplayKey) return;
      this.autoplayKey = key;
      this.armAutoplay();
    });
    inject(DestroyRef, { optional: true })?.onDestroy(() => {
      subscription.unsubscribe();
      this.clearAutoplay();
    });
  }

  attach(host: StageHost | null): void {
    this.host = host;
    this.armAutoplay();
  }

  /** Digits typed for a page jump (shown by the chrome while typing). */
  get pendingDigits(): string {
    return this.digits;
  }

  // ── Keyboard ──────────────────────────────────────────────────────────────

  /**
   * Handle a key. Returns true when the key belongs to the stage (the
   * caller prevents its default — `F5` must not reload, `Space` not scroll).
   */
  handleKey(event: KeyboardEvent): boolean {
    // The start screen has keys of its own (pw-stage).
    if (!this.context.active || !this.host || this.context.waiting) return false;
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const key = event.key;

    if (this.context.curtained) {
      // Any key lifts the curtain (or the cover card) — and only lifts it.
      if (key === 'Shift') return false;
      this.context.set({ curtain: false, cover: false });
      return true;
    }
    if (event.repeat && (NEXT_KEYS.has(key) || PREVIOUS_KEYS.has(key))) return true;

    // Digits: a choice in the chooser, else a page number for Enter.
    if (/^[0-9]$/.test(key)) {
      if (this.host.branchChooserVisible) {
        const choice = this.host.branchChoices[Number(key) - 1];
        if (choice) void this.choose(choice);
        return true;
      }
      const t = this.now();
      this.digits = (t - this.digitsAt > STAGE_DIGIT_TIMEOUT_MS ? '' : this.digits) + key;
      this.digitsAt = t;
      return true;
    }
    if (key === 'Enter' && this.digits && this.now() - this.digitsAt <= STAGE_DIGIT_TIMEOUT_MS) {
      const page = Number(this.digits);
      this.digits = '';
      void this.jumpToPage(page);
      return true;
    }
    this.digits = '';

    if (NEXT_KEYS.has(key)) {
      void this.next();
      return true;
    }
    if (PREVIOUS_KEYS.has(key)) {
      void this.previous();
      return true;
    }
    switch (key) {
      case 'b':
      case 'B':
      case '.':
        this.context.set({ curtain: true });
        return true;
      case 'c':
      case 'C':
        this.context.set({ cover: true });
        return true;
      case 'a':
      case 'A':
        this.context.toggle('autoplay');
        return true;
      case 'l':
      case 'L':
        this.context.toggle('balloons');
        return true;
      case 'k':
      case 'K':
        this.context.toggle('sfxLettering');
        return true;
      case 'd':
      case 'D':
        this.context.toggle('descriptions');
        return true;
      case 'm':
      case 'M':
        this.context.toggle(event.shiftKey ? 'allMuted' : 'musicMuted');
        return true;
      case '-':
      case '_':
        this.context.nudgeMusicVolume(-1);
        return true;
      case '+':
      case '=':
        this.context.nudgeMusicVolume(1);
        return true;
      case 'v':
      case 'V':
        this.cycleStepMode();
        return true;
      case 'Home':
        void this.home();
        return true;
      case 'End':
        void this.end();
        return true;
      case 'f':
      case 'F':
      case 'F5':
        this.emit({ type: 'fullscreen' });
        return true;
      case 's':
      case 'S':
        this.emit({ type: 'presenter' });
        return true;
      case '?':
      case 'h':
      case 'H':
        this.emit({ type: 'help' });
        return true;
      case 'Escape':
        // An open chooser closes first (it has its own Escape); else leave the show.
        if (this.host.branchChooserVisible) return false;
        this.emit({ type: 'exit' });
        return true;
      default:
        return false;
    }
  }

  // ── Pointer ───────────────────────────────────────────────────────────────

  /** Pointer down on the stage (not on chrome). */
  pointerDown(event: PointerEvent): void {
    this.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, type: event.pointerType, button: event.button };
  }

  /**
   * Pointer up on the stage: mouse left = next, right = previous; touch / pen
   * tap in the left third = previous, elsewhere next; a sideways swipe moves
   * like the reader (swipe left = next). `width` / `left` describe the stage box.
   */
  pointerUp(event: PointerEvent, box: { left: number; width: number }): void {
    const down = this.pointer;
    this.pointer = null;
    if (!down || down.id !== event.pointerId || !this.context.active || this.context.waiting) return;
    if (this.context.curtained) {
      this.context.set({ curtain: false, cover: false });
      return;
    }
    if (this.host?.branchChooserVisible) return;
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    if (down.type === 'mouse') {
      if (down.button === 0) void this.next();
      else if (down.button === 2) void this.previous();
      return;
    }
    if (Math.abs(dx) > STAGE_SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      void (dx < 0 ? this.next() : this.previous());
      return;
    }
    const x = event.clientX - box.left;
    void (box.width > 0 && x < box.width / 3 ? this.previous() : this.next());
  }

  // ── Steps ─────────────────────────────────────────────────────────────────

  /**
   * Start the reading (the start screen's *Start*): the story appears on the
   * step the reading starts on — `range.from`, else where the player stands —
   * and the first step is reported once it shows. Nothing was drawn or heard
   * under the start screen, so motion, sound effects and music begin now.
   */
  async begin(): Promise<void> {
    const host = this.host;
    if (!host || !this.context.active) return;
    this.ended = false;
    this.restartPending = false;
    this.digits = '';
    this.lastStepAt = Number.NEGATIVE_INFINITY;
    if (this.context.settings?.range.from) await this.home();
    this.context.set({ waiting: false, curtain: false, cover: false });
    const position = host.stagePosition;
    if (position) this.emit({ type: 'step', position });
    this.armAutoplay();
  }

  /** One step forward (end card at the range end; booth loop: restart). */
  async next(): Promise<void> {
    const host = this.host;
    if (!host || !this.context.active || this.context.waiting) return;
    if (this.context.curtained) {
      this.context.set({ curtain: false, cover: false });
      return;
    }
    if (this.ended) {
      if (this.context.settings?.loop) await this.restart();
      return;
    }
    if (host.branchChooserVisible || this.busy || this.bounced()) return;
    if (host.transitionRunning && host.finishTransitionNow()) return;
    if (this.cueForward(host)) return;

    await this.run(async () => {
      const settings = this.context.settings!;
      const mode = settings.steps;
      const position = host.stagePosition;
      if (!position) return;
      const to = host.resolveStageRef(settings.range.to);

      if (position.kind === 'page' && host.viewMode === 'page') {
        if (mode === 'page-then-panels') {
          // The page as a whole was shown: now its first panel full screen.
          host.showView('panel');
          return;
        }
        const peek = host.peekNextPage();
        if (peek === 'decision') {
          await host.navigateToNextPage(); // opens the chooser
          this.announceChoices(host);
          return;
        }
        if (!peek || reachedRangeEnd(mode, position, peek, to)) return this.finish();
        await host.navigateToNextPage();
        return;
      }

      const peek = host.peekNextPanel();
      if (peek === 'decision') {
        host.onShowBranches();
        this.announceChoices(host);
        return;
      }
      if (!peek || reachedRangeEnd(mode, position, peek, to)) return this.finish();
      const turnsPage =
        host.viewMode === 'panel' && mode !== 'panels' && !!peek.pageId && peek.pageId !== position.pageId;
      await host.navigateNext();
      // page-then-panels (and pages without a page view yet): a new page is shown whole first.
      if (turnsPage) host.showView('page');
    });
  }

  /** One step back (from the end card: back into the story). */
  async previous(): Promise<void> {
    const host = this.host;
    if (!host || !this.context.active || this.context.waiting) return;
    if (this.context.curtained) {
      this.context.set({ curtain: false, cover: false });
      return;
    }
    if (this.ended) {
      this.ended = false;
      this.emit({ type: 'resume' });
      this.armAutoplay();
      return;
    }
    if (host.branchChooserVisible) {
      host.dismissBranchChooser();
      return;
    }
    if (this.busy || this.bounced()) return;
    if (this.cueBack(host)) return;

    // A panel entered by stepping back shows its cues as given.
    this.context.setCueEntry('end');
    await this.run(async () => {
      const mode = this.context.settings!.steps;
      const position = host.stagePosition;
      if (!position) return;
      if (host.viewMode === 'page') {
        if (mode !== 'page-then-panels') {
          await host.navigateToPreviousPage();
          return;
        }
        // From a page step: the last panel of the page before.
        const before = host.stagePosition?.pageId;
        await host.navigateToPreviousPage();
        const page = host.currentPage;
        if (!page || page.id === before) return;
        const order = pageReadingOrder(page);
        const last = order[order.length - 1];
        if (last) await host.goToStageStep({ kind: 'panel', chapterId: host.stagePosition!.chapterId, panelId: last, pageId: page.id });
        return;
      }
      if (mode === 'page-then-panels' && host.viewMode === 'panel' && position.pageId) {
        // The first panel of a page steps back to the page as a whole.
        const page = host.currentPage?.id === position.pageId ? host.currentPage : null;
        const first = page ? pageReadingOrder(page)[0] : this.firstPanelOfPage(position);
        if (first === position.panelId && host.showView('page')) return;
      }
      await host.navigatePrevious();
    });
  }

  /** A choice in the stage chooser (digit or click). */
  async choose(choice: BranchChoice): Promise<void> {
    const host = this.host;
    if (!host || this.busy) return;
    await this.run(() => host.onBranchChosen(choice));
  }

  /** Option `n` (1-based) of the open chooser (the presenter console). */
  async chooseNumber(n: number): Promise<void> {
    const host = this.host;
    if (!host?.branchChooserVisible) return;
    const choice = host.branchChoices[n - 1];
    if (choice) await this.choose(choice);
  }

  /** First step of the range. */
  async home(): Promise<void> {
    const step = this.rangeStart();
    if (!step || !this.host || this.busy) return;
    this.ended = false;
    await this.run(() => this.host!.goToStageStep(step));
  }

  /** Last step of the range. */
  async end(): Promise<void> {
    const step = this.rangeLast();
    if (!step || !this.host || this.busy) return;
    this.ended = false;
    await this.run(() => this.host!.goToStageStep(step));
  }

  /** Booth loop: back to the first step, the end card never stays. */
  async restart(): Promise<void> {
    this.ended = false;
    this.emit({ type: 'restart' });
    await this.home();
  }

  /** Jump to page `n` (1-based) of the reading, as in slide tools: digits, then Enter. */
  async jumpToPage(n: number): Promise<void> {
    const host = this.host;
    if (!host || this.busy || !Number.isInteger(n) || n < 1) return;
    const pages = host.stageSteps('pages').filter((step) => step.kind === 'page');
    const page = pages[n - 1];
    if (!page) return;
    const mode = this.context.settings?.steps ?? 'panels';
    this.ended = false;
    await this.run(() => host.goToStageStep(mode === 'panels' ? { ...page, kind: 'panel' } : page));
  }

  /** Go to a step of the reading's step list (the presenter console's jump list). */
  async jumpToStep(step: StageStep): Promise<void> {
    const host = this.host;
    if (!host || this.busy || !this.context.active || this.context.waiting) return;
    this.ended = false;
    await this.run(() => host.goToStageStep(step));
  }

  /** `V`: panels → page then panels → pages → panels. */
  cycleStepMode(): void {
    const settings = this.context.settings;
    const host = this.host;
    if (!settings || !host) return;
    const steps = STEP_MODES[(STEP_MODES.indexOf(settings.steps) + 1) % STEP_MODES.length];
    this.context.updateSettings({ steps });
    if (steps === 'panels') host.showView('panel');
    else if (steps === 'pages') host.showView('page');
  }

  private announceChoices(host: StageHost): void {
    if (host.branchChooserVisible) this.emit({ type: 'choices', choices: host.branchChoices });
  }

  // ── Sound effects on cue ──────────────────────────────────────────────────

  /** The cue state of the panel shown full screen, when cue mode is on. */
  private shownCue(host: StageHost): StageCueState | null {
    const cue = this.context.cue;
    if (!cue || !this.context.cuesSfx || host.viewMode !== 'panel') return null;
    return host.stagePosition?.panelId === cue.panelId ? cue : null;
  }

  /** Show the panel's next sound effect and fire its sound. False when none is left. */
  private cueForward(host: StageHost): boolean {
    const cue = this.shownCue(host);
    if (!cue || cue.shown >= cue.layers.length) return false;
    const next = { ...cue, shown: cue.shown + 1 };
    this.context.setCue(next);
    host.fireStageSfx(cue.panelId, cue.layers[cue.shown]);
    this.emit({ type: 'cue', cue: next });
    this.armAutoplay();
    return true;
  }

  /** Hide the last sound effect shown (its sound is not replayed). False when none is shown. */
  private cueBack(host: StageHost): boolean {
    const cue = this.shownCue(host);
    if (!cue || cue.shown === 0) return false;
    const next = { ...cue, shown: cue.shown - 1 };
    this.context.setCue(next);
    this.emit({ type: 'cue', cue: next });
    this.armAutoplay();
    return true;
  }

  // ── Autoplay ──────────────────────────────────────────────────────────────

  /** (Re)start the wait for the next automatic step; clears it when autoplay cannot run now. */
  private armAutoplay(): void {
    this.clearAutoplay();
    const host = this.host;
    const live = this.context.live;
    if (!host || !this.context.active || !live.autoplay || this.context.waiting || this.context.curtained || this.ended) {
      return;
    }
    const cue = this.shownCue(host);
    const ms = cue && cue.shown < cue.layers.length ? STAGE_AUTOPLAY_CUE_MS : host.stageDwellMs();
    this.autoplayTimer = setTimeout(() => {
      this.autoplayTimer = null;
      void this.autoplayStep();
    }, Math.max(STAGE_AUTOPLAY_MIN_MS, Number.isFinite(ms) ? ms : 0));
  }

  private async autoplayStep(): Promise<void> {
    const host = this.host;
    if (!host) return;
    if (host.branchChooserVisible) {
      // The booth loop has nobody to choose: the first option. A reading waits for the presenter.
      const first = host.branchChoices[0];
      if (this.context.settings?.loop && first) await this.choose(first);
      return;
    }
    await this.next();
    // A step that did not move (a decision opened its chooser) waits once more.
    if (!this.autoplayTimer && !this.busy) this.armAutoplay();
  }

  private clearAutoplay(): void {
    if (this.autoplayTimer !== null) clearTimeout(this.autoplayTimer);
    this.autoplayTimer = null;
  }

  private autoplayStateKey(): string {
    const live = this.context.live;
    return `${this.context.active}|${live.autoplay}|${this.context.waiting}|${this.context.curtained}`;
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private bounced(): boolean {
    const t = this.now();
    if (t - this.lastStepAt < STAGE_BOUNCE_MS) return true;
    this.lastStepAt = t;
    return false;
  }

  /** Run one step; inputs while it runs are dropped, then the new position is announced. */
  private async run(step: () => Promise<void> | void): Promise<void> {
    this.busy = true;
    try {
      await step();
    } finally {
      this.busy = false;
      // A panel entered after this step starts its cues at the start again.
      this.context.setCueEntry('start');
    }
    if (this.restartPending) {
      // Booth loop: the range ended inside this step; start over once it is released.
      this.restartPending = false;
      await this.restart();
      return;
    }
    const position = this.host?.stagePosition;
    if (position && !this.ended) this.emit({ type: 'step', position });
    this.armAutoplay();
  }

  private finish(): void {
    if (this.context.settings?.loop) {
      this.restartPending = true;
      return;
    }
    this.ended = true;
    this.clearAutoplay();
    this.emit({ type: 'end' });
  }

  private firstPanelOfPage(position: StageStep): string | undefined {
    const step = this.host?.stageSteps('pages').find((s) => s.kind === 'page' && s.pageId === position.pageId);
    return step?.panelId;
  }

  /** The step a reading starts on: `range.from`, else the first step of the work / scope. */
  private rangeStart(): (StageTarget & Pick<StageStep, 'kind'>) | null {
    const host = this.host;
    const settings = this.context.settings;
    if (!host || !settings) return null;
    const mode = settings.steps;
    const kind: StageStep['kind'] = mode === 'panels' ? 'panel' : 'page';
    const from = host.resolveStageRef(settings.range.from);
    const steps = host.stageSteps(mode);
    if (from?.panelId) {
      // A start panel: shown full screen, or (page steps) its page as a whole.
      return {
        kind: mode === 'pages' && from.pageId ? 'page' : 'panel',
        chapterId: from.chapterId,
        panelId: from.panelId,
        ...(from.pageId ? { pageId: from.pageId } : {}),
      };
    }
    const match = steps.find((step) =>
      from ? (from.pageId ? step.pageId === from.pageId : step.chapterId === from.chapterId) : true
    );
    return match ? { ...match, kind: match.pageId ? kind : 'panel' } : null;
  }

  /** The last step of the range: `range.to`, else the last step of the work / scope. */
  private rangeLast(): (StageTarget & Pick<StageStep, 'kind'>) | null {
    const host = this.host;
    const settings = this.context.settings;
    if (!host || !settings) return null;
    const mode = settings.steps;
    const steps = host.stageSteps(mode);
    const to = host.resolveStageRef(settings.range.to);
    if (!to) return steps[steps.length - 1] ?? null;
    if (to.panelId && mode !== 'pages') {
      return { kind: 'panel', chapterId: to.chapterId, panelId: to.panelId, ...(to.pageId ? { pageId: to.pageId } : {}) };
    }
    const matches = steps.filter((step) =>
      to.pageId ? step.pageId === to.pageId : step.chapterId === to.chapterId
    );
    return matches[matches.length - 1] ?? null;
  }

  private emit(event: StageEvent): void {
    this.eventSubject.next(event);
  }
}
