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
import { ManifestService } from '../../services/manifest.service';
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

    it('a cross-fade keeps the outgoing panel at its own size, centred; the next one gets its own', () => {
      jasmine.clock().install();
      try {
        // A wide panel (16:9) followed by a tall one (9:16) on a 1000 x 500 screen.
        spyOn(TestBed.inject(ManifestService), 'getAsset').and.callFake(((id: string) =>
          id === 'wide' ? { id, width: 1600, height: 900 } : { id, width: 900, height: 1600 }) as never);
        const wide: Panel = { title: { 'en-US': 'Wide' }, layers: [{ kind: 'image', id: 'l1', assetId: 'wide', z: 0 }] } as Panel;
        const tall: Panel = { title: { 'en-US': 'Tall' }, layers: [{ kind: 'image', id: 'l2', assetId: 'tall', z: 0 }] } as Panel;
        const host = fixture.nativeElement as HTMLElement;
        Object.assign(host.style, { display: 'block', width: '1000px', height: '500px' });
        onStage();
        fixture.componentRef.setInput('viewMode', 'panel');
        fixture.componentRef.setInput('panel', wide);
        fixture.componentRef.setInput('currentPanelId', 'p-wide');
        fixture.detectChanges();
        viewport.updateFocusTransform();
        fixture.detectChanges();
        expect(viewport.panelBox).toEqual({ width: 889, height: 500 });

        fixture.componentRef.setInput('panel', tall);
        fixture.componentRef.setInput('currentPanelId', 'p-tall');
        fixture.detectChanges();
        viewport.updateFocusTransform(); // the next frame's measurement
        fixture.detectChanges();

        expect(viewport.leavingPanel).toBe(wide);
        expect(viewport.panelBox).toEqual({ width: 281, height: 500 });
        const leaving = host.querySelector<HTMLElement>('.t-frame-leave .panel-container')!;
        const entering = host.querySelector<HTMLElement>('.t-frame .panel-container')!;
        expect(leaving.getBoundingClientRect().width).toBeCloseTo(889, 0);
        expect(leaving.getBoundingClientRect().height).toBeCloseTo(500, 0);
        expect(entering.getBoundingClientRect().width).toBeCloseTo(281, 0);
        const centre = (el: HTMLElement) => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
        expect(centre(leaving)).toBeCloseTo(centre(entering), 0);
        // Balloons and frame px follow each panel's own box.
        expect(viewport.getContainerWidth()).toBe(281);
        expect(viewport.leavingBorderBox.width / viewport.leavingBorderBox.height).toBeCloseTo(889 / 500, 2);

        expect(viewport.finishTransitionNow()).toBeTrue();
        expect(viewport.leavingBox).toBeNull();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('the outgoing panel keeps the box it is shown at, even when the screen has changed since', () => {
      jasmine.clock().install();
      try {
        spyOn(TestBed.inject(ManifestService), 'getAsset').and.returnValue({ id: 'img', width: 1600, height: 900 } as never);
        const wide: Panel = { title: { 'en-US': 'Wide' }, layers: [{ kind: 'image', id: 'l1', assetId: 'img', z: 0 }] } as Panel;
        const host = fixture.nativeElement as HTMLElement;
        Object.assign(host.style, { display: 'block', width: '1000px', height: '500px' });
        onStage();
        fixture.componentRef.setInput('viewMode', 'panel');
        fixture.componentRef.setInput('panel', wide);
        fixture.componentRef.setInput('currentPanelId', 'p-wide');
        fixture.detectChanges();
        viewport.updateFocusTransform();
        expect(viewport.panelBox).toEqual({ width: 889, height: 500 });

        // Measured on this screen now it would be 1000 x 563; it is shown at 889 x 500.
        host.style.height = '600px';
        showPanel(wide, other, ['p-wide', 'p-other']);
        expect(viewport.leavingBox).toEqual({ width: 889, height: 500 });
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
