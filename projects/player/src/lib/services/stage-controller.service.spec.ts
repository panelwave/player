import { TestBed, fakeAsync, flushMicrotasks, tick as advance } from '@angular/core/testing';
import {
  StageController,
  STAGE_AUTOPLAY_CUE_MS,
  STAGE_BOUNCE_MS,
  type StageEvent,
  type StageHost,
} from './stage-controller.service';
import { StageContextService } from './stage-context.service';
import { stageSfxCues } from '../utils/stage-steps';
import { normalizeStageOptions } from '../utils/stage-options';
import { buildStageSteps, resolveStageRef, type StageStep } from '../utils/stage-steps';
import type { BranchChoice } from '../components/modals/branch-chooser/branch-chooser.component';
import type { Page, PanelWaveManifest, StageOptions, StageRef, StageStepMode } from '../types';
import type { ViewMode } from '../types/player.types';

/** One chapter, a → b → c → d → e on three pages: P1 [a, b], P2 [c, d], P3 [e]. */
const PAGES: Page[] = [
  { id: 'P1', layout: { placements: [{ panelId: 'a' }, { panelId: 'b' }] } },
  { id: 'P2', layout: { placements: [{ panelId: 'c' }, { panelId: 'd' }] } },
  { id: 'P3', layout: { placements: [{ panelId: 'e' }] } },
] as unknown as Page[];
const PANELS = ['a', 'b', 'c', 'd', 'e'];
const MANIFEST = {
  chapters: [
    {
      id: 'c1',
      panels: Object.fromEntries(PANELS.map((id) => [id, {}])),
      graph: { entry: 'a', edges: PANELS.slice(1).map((to, i) => ({ from: PANELS[i], to })) },
      pages: PAGES,
    },
  ],
} as unknown as PanelWaveManifest;

const pageOf = (panelId: string): Page => PAGES.find((p) => p.layout!.placements!.some((x) => x.panelId === panelId))!;

/** The player, as the controller sees it: a linear work, an optional decision after one panel. */
class FakeHost implements StageHost {
  viewMode: ViewMode = 'panel';
  transitionRunning = false;
  branchChooserVisible = false;
  branchChoices: BranchChoice[] = [
    { edge: { from: 'b', to: 'c' }, label: 'Left', index: 0 },
    { edge: { from: 'b', to: 'd' }, label: 'Right', index: 1 },
  ] as BranchChoice[];
  /** Panel after which the reader chooses (null: no decision). */
  decisionAfter: string | null = null;
  index = 0;
  readonly calls: string[] = [];
  chosen: BranchChoice | null = null;
  /** Sound effects on cue: the cued layers per panel, and the sounds fired. */
  cues: Record<string, string[]> = {};
  readonly fired: string[] = [];
  /** Set to sync the cue state like the shell does when the panel or the view changes. */
  context: StageContextService | null = null;
  /** Author timing of every step (autoplay). */
  dwellMs = 3000;

  get panelId(): string {
    return PANELS[this.index];
  }
  get currentPage(): Page {
    return pageOf(this.panelId);
  }
  get stagePosition(): StageStep {
    const pageId = this.currentPage.id;
    return { kind: this.viewMode === 'page' ? 'page' : 'panel', chapterId: 'c1', panelId: this.panelId, pageId };
  }

  finishTransitionNow(): boolean {
    const was = this.transitionRunning;
    this.transitionRunning = false;
    this.calls.push('finish');
    return was;
  }
  async navigateNext(): Promise<void> {
    await Promise.resolve();
    this.calls.push('next');
    this.index = Math.min(this.index + 1, PANELS.length - 1);
    this.syncCue();
  }
  async navigatePrevious(): Promise<void> {
    await Promise.resolve();
    this.calls.push('previous');
    this.index = Math.max(this.index - 1, 0);
    this.syncCue();
  }
  async navigateToNextPage(): Promise<void> {
    await Promise.resolve();
    this.calls.push('nextPage');
    if (this.decisionOnPage()) {
      this.branchChooserVisible = true;
      return;
    }
    const next = PAGES[PAGES.indexOf(this.currentPage) + 1];
    if (next) this.index = PANELS.indexOf(next.layout!.placements![0].panelId);
  }
  async navigateToPreviousPage(): Promise<void> {
    await Promise.resolve();
    this.calls.push('previousPage');
    const before = PAGES[PAGES.indexOf(this.currentPage) - 1];
    if (before) this.index = PANELS.indexOf(before.layout!.placements![0].panelId);
  }
  peekNextPanel(): Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'> | 'decision' | null {
    if (this.decisionAfter === this.panelId) return 'decision';
    const next = PANELS[this.index + 1];
    return next ? { chapterId: 'c1', panelId: next, pageId: pageOf(next).id } : null;
  }
  peekNextPage(): Pick<StageStep, 'chapterId' | 'panelId' | 'pageId'> | 'decision' | null {
    if (this.decisionOnPage()) return 'decision';
    const next = PAGES[PAGES.indexOf(this.currentPage) + 1];
    return next ? { chapterId: 'c1', panelId: next.layout!.placements![0].panelId, pageId: next.id } : null;
  }
  showView(mode: 'page' | 'panel'): boolean {
    if (this.viewMode !== mode) this.calls.push('view:' + mode);
    this.viewMode = mode;
    this.syncCue();
    return true;
  }
  fireStageSfx(panelId: string, layerId: string): boolean {
    this.fired.push(`${panelId}:${layerId}`);
    return true;
  }
  /** As the shell's syncStageCue: a new panel starts its cues at the start (or the end, stepping back). */
  syncCue(): void {
    const context = this.context;
    if (!context) return;
    if (!context.cuesSfx || this.viewMode !== 'panel') {
      context.setCue(null);
      return;
    }
    if (context.cue?.panelId === this.panelId) return;
    const layers = stageSfxCues({ layers: (this.cues[this.panelId] ?? []).map((id) => ({ kind: 'sfx', id, assetId: 'snd' })) } as never);
    context.setCue({ panelId: this.panelId, layers, shown: context.takeCueEntry() === 'end' ? layers.length : 0 });
  }
  async goToStageStep(step: Pick<StageStep, 'kind' | 'chapterId' | 'panelId' | 'pageId'>): Promise<void> {
    await Promise.resolve();
    this.calls.push(`goto:${step.kind}:${step.panelId}`);
    this.index = PANELS.indexOf(step.panelId);
    this.viewMode = step.kind;
  }
  onShowBranches(): void {
    this.calls.push('branches');
    this.branchChooserVisible = true;
  }
  async onBranchChosen(choice: BranchChoice): Promise<void> {
    await Promise.resolve();
    this.chosen = choice;
    this.branchChooserVisible = false;
    this.decisionAfter = null;
    this.index = PANELS.indexOf(choice.edge.to);
  }
  dismissBranchChooser(): void {
    this.calls.push('dismiss');
    this.branchChooserVisible = false;
  }
  stageSteps(mode: StageStepMode): StageStep[] {
    return buildStageSteps(MANIFEST, { mode, pageFormat: null });
  }
  resolveStageRef(ref: StageRef | null | undefined) {
    return resolveStageRef(MANIFEST, ref);
  }
  stageDwellMs(): number {
    return this.dwellMs;
  }

  private decisionOnPage(): boolean {
    return !!this.decisionAfter && pageOf(this.decisionAfter) === this.currentPage;
  }
}

const key = (k: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...init });
const pointer = (type: string, init: PointerEventInit) => new PointerEvent(type, { pointerId: 1, ...init });

describe('StageController', () => {
  let context: StageContextService;
  let controller: StageController;
  let host: FakeHost;
  let clock: number;
  let events: StageEvent[];

  /** Start a reading past the start screen; every step waits out the bounce guard unless a test says otherwise. */
  const setup = (options: StageOptions | true = true) => {
    context.configure(normalizeStageOptions({ startScreen: false, ...(options === true ? {} : options) }));
    controller.attach(host);
  };
  const tick = (ms = STAGE_BOUNCE_MS + 1) => (clock += ms);
  const next = async () => {
    tick();
    await controller.next();
  };
  const previous = async () => {
    tick();
    await controller.previous();
  };
  const press = (k: string, init: KeyboardEventInit = {}) => {
    tick();
    return controller.handleKey(key(k, init));
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [StageContextService, StageController] });
    context = TestBed.inject(StageContextService);
    controller = TestBed.inject(StageController);
    host = new FakeHost();
    clock = 10_000;
    controller.now = () => clock;
    events = [];
    controller.events$.subscribe((event) => events.push(event));
  });

  describe('panels (default)', () => {
    beforeEach(() => setup());

    it('steps panel by panel and reports each step', async () => {
      await next();
      await next();
      expect(host.panelId).toBe('c');
      expect(events.map((e) => (e.type === 'step' ? e.position.panelId : e.type))).toEqual(['b', 'c']);
    });

    it('drops a second step within the bounce window (a clicker double fire)', async () => {
      await next();
      tick(STAGE_BOUNCE_MS - 50);
      await controller.next();
      expect(host.panelId).toBe('b');
    });

    it('queues nothing while a step is under way', async () => {
      tick();
      const first = controller.next();
      tick();
      const second = controller.next();
      await Promise.all([first, second]);
      expect(host.calls.filter((c) => c === 'next').length).toBe(1);
    });

    it('a click during a transition finishes it instead of moving on', async () => {
      host.transitionRunning = true;
      await next();
      expect(host.calls).toEqual(['finish']);
      expect(host.panelId).toBe('a');
      await next();
      expect(host.panelId).toBe('b');
    });

    it('shows the end card after the last panel; previous goes back into the story', async () => {
      host.index = 4;
      await next();
      expect(controller.ended).toBeTrue();
      expect(events.map((e) => e.type)).toEqual(['end']);
      await next(); // nothing after the end
      expect(controller.ended).toBeTrue();
      await previous();
      expect(controller.ended).toBeFalse();
      expect(host.panelId).toBe('e');
      expect(events.map((e) => e.type)).toEqual(['end', 'resume']);
    });

    it('opens the chooser at a decision, waits for a choice, and a digit chooses', async () => {
      host.index = 1;
      host.decisionAfter = 'b';
      await next();
      expect(host.calls).toEqual(['branches']);
      expect(events).toContain({ type: 'choices', choices: host.branchChoices }); // read out by the stage
      await next(); // the chooser is up: next does nothing
      expect(host.panelId).toBe('b');
      expect(press('2')).toBeTrue();
      await settle();
      expect(host.chosen?.label).toBe('Right');
      expect(host.panelId).toBe('d');
    });

    it('previous at an open chooser closes it', async () => {
      host.branchChooserVisible = true;
      await previous();
      expect(host.calls).toEqual(['dismiss']);
      expect(host.branchChooserVisible).toBeFalse();
    });

    it('the console chooses by number, only while the chooser is open', async () => {
      await controller.chooseNumber(1); // no chooser: nothing
      expect(host.chosen).toBeNull();
      host.index = 1;
      host.branchChooserVisible = true;
      await controller.chooseNumber(3); // there is no third option
      expect(host.chosen).toBeNull();
      await controller.chooseNumber(2);
      expect(host.chosen?.label).toBe('Right');
      expect(host.panelId).toBe('d');
    });

    it('the console jumps to a step of its list, out of the end card too; not before Start', async () => {
      host.index = 4;
      await next();
      expect(controller.ended).toBeTrue();
      tick();
      await controller.jumpToStep({ kind: 'panel', chapterId: 'c1', panelId: 'b', pageId: 'P1' });
      expect(controller.ended).toBeFalse();
      expect(host.panelId).toBe('b');
      expect(host.calls.slice(-1)).toEqual(['goto:panel:b']);

      context.configure(null);
      context.configure(normalizeStageOptions({})); // a new reading: the start screen
      controller.attach(host);
      expect(context.waiting).toBeTrue();
      tick();
      await controller.jumpToStep({ kind: 'panel', chapterId: 'c1', panelId: 'd', pageId: 'P2' });
      expect(host.panelId).toBe('b');
    });

    it('Home and End go to the first and the last step', async () => {
      host.index = 2;
      press('End');
      await settle();
      expect(host.panelId).toBe('e');
      press('Home');
      await settle();
      expect(host.panelId).toBe('a');
      expect(host.viewMode).toBe('panel');
    });
  });

  describe('range', () => {
    it('ends at range.to (a panel)', async () => {
      setup({ range: { to: { panelId: 'c' } } });
      host.index = 1;
      await next();
      expect(host.panelId).toBe('c');
      await next();
      expect(controller.ended).toBeTrue();
      expect(host.panelId).toBe('c');
    });

    it('starts at range.from (a page, page steps)', async () => {
      setup({ steps: 'pages', range: { from: { pageId: 'P2' } } });
      await controller.home();
      expect(host.calls).toEqual(['goto:page:c']);
      expect(host.viewMode).toBe('page');
    });

    it('booth loop: the end restarts the reading, no end card', async () => {
      setup({ loop: true });
      host.index = 4;
      await next();
      await settle();
      expect(controller.ended).toBeFalse();
      expect(host.panelId).toBe('a');
      expect(events.map((e) => e.type)).toEqual(['restart', 'step']);
    });
  });

  describe('pages', () => {
    beforeEach(() => {
      setup({ steps: 'pages' });
      host.viewMode = 'page';
    });

    it('steps page by page and ends after the last page', async () => {
      await next();
      expect(host.currentPage.id).toBe('P2');
      await next();
      expect(host.currentPage.id).toBe('P3');
      await next();
      expect(controller.ended).toBeTrue();
    });

    it('a decision on the page opens the chooser', async () => {
      host.decisionAfter = 'b';
      await next();
      expect(host.calls).toEqual(['nextPage']);
      expect(host.branchChooserVisible).toBeTrue();
      expect(controller.ended).toBeFalse();
    });

    it('previous goes back a page', async () => {
      host.index = 2;
      await previous();
      expect(host.calls).toEqual(['previousPage']);
      expect(host.currentPage.id).toBe('P1');
    });
  });

  describe('page then panels', () => {
    beforeEach(() => {
      setup({ steps: 'page-then-panels' });
      host.viewMode = 'page';
    });

    it('shows each page whole, then its panels', async () => {
      const seen: string[] = [];
      for (let i = 0; i < 6; i++) {
        await next();
        seen.push(`${host.viewMode}:${host.viewMode === 'page' ? host.currentPage.id : host.panelId}`);
      }
      expect(seen).toEqual(['panel:a', 'panel:b', 'page:P2', 'panel:c', 'panel:d', 'page:P3']);
    });

    it('back from a page’s first panel shows the page; back from a page, the last panel before it', async () => {
      host.index = 2;
      host.viewMode = 'panel';
      await previous();
      expect(host.viewMode).toBe('page');
      expect(host.currentPage.id).toBe('P2');
      await previous();
      expect(host.viewMode).toBe('panel');
      expect(host.panelId).toBe('b');
      await previous();
      expect(host.panelId).toBe('a');
      expect(host.viewMode).toBe('panel');
      await previous();
      expect(host.viewMode).toBe('page');
      expect(host.currentPage.id).toBe('P1');
    });
  });

  describe('keys', () => {
    beforeEach(() => setup());

    it('next and previous keys (clicker and keyboard)', async () => {
      for (const k of ['PageDown', 'ArrowRight', ' ', 'n']) {
        expect(press(k)).toBeTrue();
        await settle();
      }
      expect(host.panelId).toBe('e');
      for (const k of ['PageUp', 'ArrowLeft', 'Backspace', 'P']) {
        expect(press(k)).toBeTrue();
        await settle();
      }
      expect(host.panelId).toBe('a');
    });

    it('swallows key repeat (a held clicker button)', async () => {
      expect(press('ArrowRight', { repeat: true })).toBeTrue();
      await settle();
      expect(host.panelId).toBe('a');
    });

    it('curtain: B drops it; the next key only lifts it', async () => {
      press('b');
      expect(context.live.curtain).toBeTrue();
      expect(press('ArrowRight')).toBeTrue();
      await settle();
      expect(context.live.curtain).toBeFalse();
      expect(host.panelId).toBe('a');
      press('.');
      expect(context.live.curtain).toBeTrue();
    });

    it('live toggles: L, K, D, M, Shift+M, volume', () => {
      press('L');
      press('k');
      press('d');
      press('m');
      press('M', { shiftKey: true });
      press('-');
      expect(context.live).toEqual(
        jasmine.objectContaining({
          balloons: true,
          sfxLettering: false,
          descriptions: true,
          musicMuted: true,
          allMuted: true,
        })
      );
      expect(context.live.musicVolume).toBeCloseTo(0.9, 5);
    });

    it('V cycles the step mode: panels → page then panels → pages → panels', () => {
      press('v');
      expect(context.settings?.steps).toBe('page-then-panels');
      press('V');
      expect(context.settings?.steps).toBe('pages');
      expect(host.viewMode).toBe('page');
      press('v');
      expect(context.settings?.steps).toBe('panels');
      expect(host.viewMode).toBe('panel');
    });

    it('digits then Enter jump to a page; typed digits expire', async () => {
      press('2');
      expect(controller.pendingDigits).toBe('2');
      press('Enter');
      await settle();
      expect(host.calls).toEqual(['goto:panel:c']);
      expect(controller.pendingDigits).toBe('');
      press('3');
      tick(3000);
      press('Enter'); // the digits expired: Enter is next again
      await settle();
      expect(host.calls).toEqual(['goto:panel:c', 'next']);
      expect(host.panelId).toBe('d');
    });

    it('chrome requests: F / F5 fullscreen, S presenter, ? help, Escape exit', () => {
      for (const k of ['f', 'F5', 'S', '?', 'Escape']) expect(press(k)).toBeTrue();
      expect(events.map((e) => e.type)).toEqual(['fullscreen', 'fullscreen', 'presenter', 'help', 'exit']);
    });

    it('C shows the cover card; the next key or click only lifts it', async () => {
      press('c');
      expect(context.live.cover).toBeTrue();
      expect(context.curtained).toBeTrue();
      expect(press('PageDown')).toBeTrue();
      await settle();
      expect(context.live.cover).toBeFalse();
      expect(host.panelId).toBe('a');
      press('C');
      tick();
      controller.pointerDown(pointer('pointerdown', { pointerType: 'mouse', button: 0 }));
      controller.pointerUp(pointer('pointerup', { pointerType: 'mouse', button: 0 }), { left: 0, width: 900 });
      await settle();
      expect(context.live.cover).toBeFalse();
      expect(host.panelId).toBe('a');
    });

    it('Escape is the chooser’s while it is open', () => {
      host.branchChooserVisible = true;
      expect(press('Escape')).toBeFalse();
      expect(events).toEqual([]);
    });

    it('leaves modified keys, form fields and unknown keys alone', () => {
      expect(press('ArrowRight', { ctrlKey: true })).toBeFalse();
      expect(press('r', { metaKey: true })).toBeFalse();
      expect(press('q')).toBeFalse();
      const input = document.createElement('input');
      const event = key('ArrowRight');
      Object.defineProperty(event, 'target', { value: input });
      expect(controller.handleKey(event)).toBeFalse();
    });

    it('does nothing off stage', () => {
      context.configure(null);
      expect(press('ArrowRight')).toBeFalse();
    });

    it('leaves the start screen its own keys: no steps while it waits', async () => {
      context.configure(null); // a new reading, with its start screen
      context.configure(normalizeStageOptions(true));
      expect(context.waiting).toBeTrue();
      expect(press('ArrowRight')).toBeFalse();
      expect(press('b')).toBeFalse();
      tick();
      await controller.next();
      expect(host.calls).toEqual([]);
      context.set({ waiting: false });
      expect(press('ArrowRight')).toBeTrue();
      await settle();
      expect(host.panelId).toBe('b');
    });
  });

  describe('begin (the start screen’s Start)', () => {
    it('shows the story at range.from and reports that first step once the start screen is gone', async () => {
      context.configure(normalizeStageOptions({ range: { from: { panelId: 'c' } } }));
      controller.attach(host);
      expect(context.waiting).toBeTrue();
      context.set({ cover: true });
      await controller.begin();
      expect(context.waiting).toBeFalse();
      expect(context.live.cover).toBeFalse();
      expect(host.panelId).toBe('c');
      const steps = events.filter((e) => e.type === 'step');
      expect(steps[steps.length - 1]).toEqual({ type: 'step', position: jasmine.objectContaining({ panelId: 'c' }) });
    });

    it('without a range start the story starts where the player stands; the next click steps at once', async () => {
      context.configure(normalizeStageOptions(true));
      controller.attach(host);
      host.index = 1;
      await controller.begin();
      expect(host.calls).toEqual([]);
      expect(events).toEqual([{ type: 'step', position: jasmine.objectContaining({ panelId: 'b' }) }]);
      await controller.next(); // no bounce wait after Start
      expect(host.panelId).toBe('c');
    });
  });

  describe('autoplay', () => {
    beforeEach(() => {
      // Autoplay steps on its own: the bounce guard reads the (fake) wall clock.
      controller.now = () => Date.now();
    });

    it('A switches it on: each step advances after its dwell; off, nothing moves', fakeAsync(() => {
      setup();
      host.dwellMs = 2000;
      press('a');
      expect(context.live.autoplay).toBeTrue();
      advance(1999);
      flushMicrotasks();
      expect(host.panelId).toBe('a');
      advance(1);
      flushMicrotasks();
      expect(host.panelId).toBe('b');
      advance(2000);
      flushMicrotasks();
      expect(host.panelId).toBe('c');
      press('A');
      advance(10_000);
      flushMicrotasks();
      expect(host.panelId).toBe('c');
    }));

    it('pauses under the curtain and resumes with a full dwell when it lifts', fakeAsync(() => {
      setup({ loop: true });
      expect(context.live.autoplay).toBeTrue();
      advance(1500);
      context.set({ curtain: true });
      advance(10_000);
      flushMicrotasks();
      expect(host.panelId).toBe('a');
      context.set({ curtain: false });
      advance(2999);
      flushMicrotasks();
      expect(host.panelId).toBe('a');
      advance(1);
      flushMicrotasks();
      expect(host.panelId).toBe('b');
      controller.attach(null);
      context.configure(null);
      advance(10_000);
    }));

    it('does not run on the start screen', fakeAsync(() => {
      context.configure(normalizeStageOptions({ loop: true }));
      controller.attach(host);
      advance(10_000);
      flushMicrotasks();
      expect(host.calls).toEqual([]);
      context.configure(null);
    }));

    it('booth loop: restarts at the range end and takes the first option at a decision', fakeAsync(() => {
      host.decisionAfter = 'b';
      host.dwellMs = 1000; // before the loop starts: its first wait is armed on attach
      setup({ loop: true, range: { to: { panelId: 'd' } } });
      advance(1000); // a → b
      flushMicrotasks();
      advance(1000); // b: the decision opens the chooser
      flushMicrotasks();
      expect(host.branchChooserVisible).toBeTrue();
      advance(1000); // nobody chooses at a booth: the first option
      flushMicrotasks();
      expect(host.chosen?.label).toBe('Left');
      expect(host.panelId).toBe('c');
      advance(1000); // c → d
      flushMicrotasks();
      expect(host.panelId).toBe('d');
      advance(1000); // d is the range end: start over
      flushMicrotasks();
      expect(host.panelId).toBe('a');
      expect(events.some((e) => e.type === 'restart')).toBeTrue();
      expect(controller.ended).toBeFalse();
      context.configure(null);
      advance(10_000);
    }));

    it('a reading on autoplay waits at a decision for the presenter', fakeAsync(() => {
      setup();
      host.decisionAfter = 'b';
      host.dwellMs = 1000;
      press('a');
      advance(2000);
      flushMicrotasks();
      expect(host.branchChooserVisible).toBeTrue();
      advance(10_000);
      flushMicrotasks();
      expect(host.chosen).toBeNull();
      context.configure(null);
      advance(10_000);
    }));

    it('steps through the cues of a panel before moving on', fakeAsync(() => {
      host.context = context;
      host.cues = { a: ['boom'] };
      setup({ sfxCue: 'click', loop: true });
      host.syncCue();
      controller.attach(host); // the shell attaches once the panel (and its cues) are there
      advance(STAGE_AUTOPLAY_CUE_MS);
      flushMicrotasks();
      expect(host.fired).toEqual(['a:boom']);
      expect(host.panelId).toBe('a');
      advance(3000);
      flushMicrotasks();
      expect(host.panelId).toBe('b');
      context.configure(null);
      advance(10_000);
    }));
  });

  describe('pointer', () => {
    const box = { left: 0, width: 900 };
    const click = (down: PointerEventInit, up: PointerEventInit = {}) => {
      tick();
      controller.pointerDown(pointer('pointerdown', down));
      controller.pointerUp(pointer('pointerup', { ...down, ...up }), box);
    };

    beforeEach(() => {
      setup();
      host.index = 2;
    });

    it('mouse: left button next, right button previous', async () => {
      click({ pointerType: 'mouse', button: 0, clientX: 100 });
      await settle();
      expect(host.panelId).toBe('d');
      click({ pointerType: 'mouse', button: 2, clientX: 800 });
      await settle();
      expect(host.panelId).toBe('c');
    });

    it('touch: a tap in the left third is previous, elsewhere next', async () => {
      click({ pointerType: 'touch', clientX: 100, clientY: 300 });
      await settle();
      expect(host.panelId).toBe('b');
      click({ pointerType: 'touch', clientX: 600, clientY: 300 });
      await settle();
      expect(host.panelId).toBe('c');
    });

    it('touch: swipe left is next, swipe right previous', async () => {
      click({ pointerType: 'touch', clientX: 500, clientY: 300 }, { clientX: 380 });
      await settle();
      expect(host.panelId).toBe('d');
      click({ pointerType: 'touch', clientX: 100, clientY: 300 }, { clientX: 220 });
      await settle();
      expect(host.panelId).toBe('c');
    });

    it('a click on the curtain only lifts it; clicks wait for the chooser', async () => {
      context.set({ curtain: true });
      click({ pointerType: 'mouse', button: 0 });
      await settle();
      expect(context.live.curtain).toBeFalse();
      expect(host.panelId).toBe('c');
      host.branchChooserVisible = true;
      click({ pointerType: 'mouse', button: 0 });
      await settle();
      expect(host.panelId).toBe('c');
    });
  });

  describe('sound effects on cue', () => {
    beforeEach(() => {
      host.context = context;
      host.cues = { a: ['bang', 'crash'], c: ['door'] };
    });

    it('next shows each sound effect of the panel and fires its sound, then moves on', async () => {
      setup({ sfxCue: 'click' });
      host.syncCue();
      expect(context.cue).toEqual({ panelId: 'a', layers: ['bang', 'crash'], shown: 0 });
      await next();
      expect(host.fired).toEqual(['a:bang']);
      expect(host.panelId).toBe('a');
      expect(context.sfxCueState('a', 'bang')).toBeTrue();
      expect(context.sfxCueState('a', 'crash')).toBeFalse();
      expect(events.filter((e) => e.type === 'cue').length).toBe(1);
      await next();
      expect(host.fired).toEqual(['a:bang', 'a:crash']);
      await next();
      expect(host.panelId).toBe('b');
      // The panel before keeps its state while its frame leaves.
      expect(context.sfxCueState('a', 'crash')).toBeTrue();
    });

    it('a cue step also waits out the bounce guard and a running transition', async () => {
      setup({ sfxCue: 'click' });
      host.syncCue();
      host.transitionRunning = true;
      await next();
      expect(host.fired).toEqual([]);
      await controller.next(); // within 250 ms: a clicker double fire
      expect(host.fired).toEqual([]);
      await next();
      expect(host.fired).toEqual(['a:bang']);
    });

    it('previous hides the last one shown without a sound; stepping back into a panel shows its cues as given', async () => {
      setup({ sfxCue: 'click' });
      host.syncCue();
      await next(); // bang
      await next(); // crash
      await next(); // b
      await previous(); // back on a: both shown, nothing fired again
      expect(host.panelId).toBe('a');
      expect(context.cue).toEqual({ panelId: 'a', layers: ['bang', 'crash'], shown: 2 });
      await previous();
      expect(context.cue?.shown).toBe(1);
      expect(host.panelId).toBe('a');
      await previous();
      await previous();
      expect(context.cue?.shown).toBe(0);
      expect(host.panelId).toBe('a');
      expect(host.fired).toEqual(['a:bang', 'a:crash']);
      // Forward into a panel: its cues start at the start again.
      await next(); // bang again
      await next();
      await next(); // b
      await next(); // c
      expect(context.cue).toEqual({ panelId: 'c', layers: ['door'], shown: 0 });
    });

    it('timed sound effects and page view have no cue steps', async () => {
      setup();
      host.syncCue();
      expect(context.cue).toBeNull();
      await next();
      expect(host.panelId).toBe('b');
      expect(context.sfxCueState('a', 'bang')).toBeNull();

      setup({ sfxCue: 'click', steps: 'pages' });
      host.index = 0;
      host.showView('page');
      expect(context.cue).toBeNull();
      expect(context.sfxCueState('a', 'bang')).toBeNull();
    });
  });
});
