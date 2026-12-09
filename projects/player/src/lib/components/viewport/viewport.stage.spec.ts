/**
 * Viewport in stage mode (live readings, concept §7): the drift merged into
 * the current panel's animation, the outgoing panel held where it was, the
 * stage transition (fallback, Calm, None), page transitions and the fade
 * after a view switch.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import type { SimpleChanges } from '@angular/core';
import { ViewportComponent } from './viewport.component';
import { StageContextService } from '../../services/stage-context.service';
import { normalizeStageOptions } from '../../utils/stage-options';
import { STAGE_DRIFT_MS } from '../../utils/stage-drift';
import type { Page, Panel, StageOptions } from '../../types';

const change = (previousValue: unknown, currentValue: unknown) => ({
  previousValue,
  currentValue,
  firstChange: false,
  isFirstChange: () => false,
});

describe('ViewportComponent on stage', () => {
  let fixture: ComponentFixture<ViewportComponent>;
  let viewport: ViewportComponent;
  let context: StageContextService;

  const still: Panel = { title: { 'en-US': 'Still' }, layers: [] };
  const other: Panel = { title: { 'en-US': 'Other' }, layers: [] };
  const page = (id: string): Page => ({ id, layout: { placements: [] } }) as unknown as Page;

  const onStage = (options: StageOptions | true = true) => context.configure(normalizeStageOptions(options));
  /** Show `next` after `previous` in panel view (as the shell's inputs would). */
  const showPanel = (previous: Panel | null, next: Panel, ids: [string, string] = ['p-old', 'p-new']) => {
    viewport.panel = next;
    viewport.currentPanelId = ids[1];
    viewport.ngOnChanges({ panel: change(previous, next), currentPanelId: change(ids[0], ids[1]) } as SimpleChanges);
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewportComponent],
      providers: [provideHttpClient(), StageContextService],
    }).compileComponents();
    context = TestBed.inject(StageContextService);
    fixture = TestBed.createComponent(ViewportComponent);
    viewport = fixture.componentInstance;
    viewport.viewMode = 'panel';
  });

  describe('drift', () => {
    beforeEach(() => {
      viewport.panel = still;
      viewport.currentPanelId = 'p1';
    });

    it('off stage the panel keeps its own animation', () => {
      expect(viewport.panelAnimations).toBe(still.animations);
    });

    it('on stage a still panel drifts; the merged animation is the same object until something changes', () => {
      onStage();
      const animations = viewport.panelAnimations!;
      expect(animations.durationMs).toBe(STAGE_DRIFT_MS);
      expect(animations.startViewportRect).toBeDefined();
      expect(animations.endViewportRect).toBeDefined();
      expect(viewport.panelAnimations).toBe(animations);
      viewport.currentPanelId = 'p2';
      expect(viewport.panelAnimations).not.toBe(animations);
    });

    it('no drift with Quiet motion, motion None, in page view, or on a panel held still', () => {
      onStage({ drift: false });
      expect(viewport.panelAnimations).toBeUndefined();
      onStage({ motion: 'none' });
      expect(viewport.panelAnimations).toBeUndefined();
      onStage();
      viewport.viewMode = 'page';
      expect(viewport.panelAnimations).toBeUndefined();
      viewport.viewMode = 'panel';
      viewport.panel = { ...still, 'x-stage-still': true } as Panel;
      expect(viewport.panelAnimations).toBeUndefined();
    });

    it('an authored camera move plays as authored', () => {
      onStage();
      const animations = { endViewportRect: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, durationMs: 3000 };
      viewport.panel = { ...still, animations };
      expect(viewport.panelAnimations).toBe(animations);
    });
  });

  describe('transitions', () => {
    it('the stage transition where none is authored; the authored one otherwise', () => {
      onStage();
      expect(viewport.effectiveTransition).toEqual({ type: 'fade', durationMs: 600, easing: 'ease-in-out' });
      viewport.transition = { type: 'cut' };
      expect(viewport.effectiveTransition?.type).toBe('fade');
      viewport.transition = { type: 'slide', dir: 'left', durationMs: 300 };
      expect(viewport.effectiveTransition).toEqual({ type: 'slide', dir: 'left', durationMs: 300 });
    });

    it('Calm fades instead of moving; None cuts; off stage nothing changes', () => {
      viewport.transition = { type: 'slide', dir: 'left', durationMs: 300 };
      expect(viewport.effectiveTransition).toBe(viewport.transition);
      onStage({ motion: 'calm' });
      expect(viewport.effectiveTransition).toEqual({ type: 'fade', durationMs: 300, easing: 'ease-in-out' });
      onStage({ motion: 'none' });
      expect(viewport.effectiveTransition).toEqual({ type: 'cut' });
    });

    it('a panel change cross-fades; the outgoing panel holds its drift where it was', () => {
      jasmine.clock().install();
      try {
        onStage();
        viewport.panel = still;
        viewport.currentPanelId = 'p-old';
        const drifting = viewport.panelAnimations;
        showPanel(still, other);
        expect(viewport.enterAnimationClass).toBe('t-fade-in');
        expect(viewport.transitionDuration).toBe('600ms');
        expect(viewport.leavingPanel).toBe(still);
        expect(viewport.leavingAnimations).toBe(drifting);
        expect(viewport.leavingHoldMs).toBeGreaterThanOrEqual(0);
        expect(viewport.transitioning).toBeTrue();
        expect(viewport.finishTransitionNow()).toBeTrue();
        expect(viewport.leavingAnimations).toBeNull();
        expect(viewport.leavingHoldMs).toBeNull();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('off stage the outgoing panel shows its own animation, held at the end', () => {
      jasmine.clock().install();
      try {
        viewport.transition = { type: 'fade', durationMs: 300 };
        const own = { ...still, animations: { durationMs: 500, keyframes: [] } };
        showPanel(own, other);
        expect(viewport.leavingAnimations).toBe(own.animations);
        expect(viewport.leavingHoldMs).toBeNull();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('page steps: the stage transition when the pages declare none', () => {
      jasmine.clock().install();
      try {
        onStage();
        viewport.viewMode = 'page';
        viewport.page = page('B');
        viewport.ngOnChanges({ page: change(page('A'), page('B')) } as SimpleChanges);
        expect(viewport.pageEnterClass).toBe('t-fade-in');
        expect(viewport.pageEnterDuration).toBe('600ms');
        expect(viewport.pageLeaveClass).toBe('');
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('a view switch fades the new view in; a click finishes it', () => {
      jasmine.clock().install();
      try {
        onStage();
        viewport.viewMode = 'page';
        viewport.ngOnChanges({ viewMode: change('panel', 'page') } as SimpleChanges);
        expect(viewport.viewEntering).toBeTrue();
        expect(viewport.viewEnterDuration).toBe('600ms');
        expect(viewport.transitioning).toBeTrue();
        expect(viewport.finishTransitionNow()).toBeTrue();
        expect(viewport.viewEntering).toBeFalse();

        viewport.ngOnChanges({ viewMode: change('page', 'panel') } as SimpleChanges);
        jasmine.clock().tick(601);
        expect(viewport.viewEntering).toBeFalse();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('no view fade off stage or with motion None', () => {
      viewport.ngOnChanges({ viewMode: change('panel', 'page') } as SimpleChanges);
      expect(viewport.viewEntering).toBeFalse();
      onStage({ motion: 'none' });
      viewport.reducedMotion = true; // the shell's motionReduced on None
      viewport.ngOnChanges({ viewMode: change('page', 'panel') } as SimpleChanges);
      expect(viewport.viewEntering).toBeFalse();
    });
  });
});
