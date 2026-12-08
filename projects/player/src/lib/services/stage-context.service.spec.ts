import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StageContextService, provideStageContext } from './stage-context.service';
import { normalizeStageOptions } from '../utils/stage-options';
import type { StageLiveState } from '../types/stage.types';

describe('StageContextService', () => {
  let ctx: StageContextService;
  let seen: StageLiveState[];

  beforeEach(() => {
    ctx = new StageContextService();
    seen = [];
    ctx.changes$.subscribe((s) => seen.push(s));
  });

  it('is off until configured: everything shown, nothing hidden', () => {
    expect(ctx.active).toBeFalse();
    expect(ctx.settings).toBeNull();
    expect(ctx.showsBalloons).toBeTrue();
    expect(ctx.showsSfxLettering).toBeTrue();
    expect(ctx.hidesWidgets).toBeFalse();
    expect(ctx.hidesFootnotes).toBeFalse();
    expect(ctx.hidesHotspots).toBeFalse();
    expect(ctx.speaksDescriptions).toBeFalse();
    expect(ctx.motion).toBeNull();
  });

  it('applies the stage rules when configured', () => {
    ctx.configure(normalizeStageOptions(true));
    expect(ctx.active).toBeTrue();
    expect(ctx.showsBalloons).toBeFalse();
    expect(ctx.showsSfxLettering).toBeTrue();
    expect(ctx.hidesWidgets).toBeTrue();
    expect(ctx.hidesFootnotes).toBeTrue();
    expect(ctx.hidesHotspots).toBeTrue();
    expect(ctx.speaksDescriptions).toBeFalse();
    expect(ctx.motion).toBe('full');
    expect(ctx.live.musicVolume).toBe(1);
  });

  it('seeds the live state from the settings', () => {
    ctx.configure(normalizeStageOptions({ balloons: true, sfxLettering: false, descriptions: true, music: { volume: 0.4 } }));
    expect(ctx.live).toEqual({
      balloons: true,
      sfxLettering: false,
      descriptions: true,
      musicMuted: false,
      allMuted: false,
      musicVolume: 0.4,
      sfxVolume: 1,
      curtain: false,
    });
    expect(ctx.speaksDescriptions).toBeTrue();
  });

  it('toggles and emits; toggles are no-ops off stage', () => {
    ctx.toggle('balloons');
    expect(ctx.live.balloons).toBeTrue();
    expect(seen.length).toBe(1);

    ctx.configure(normalizeStageOptions(true));
    const before = seen.length;
    ctx.toggle('balloons');
    expect(ctx.showsBalloons).toBeTrue();
    ctx.toggle('sfxLettering');
    expect(ctx.showsSfxLettering).toBeFalse();
    ctx.toggle('curtain');
    expect(ctx.live.curtain).toBeTrue();
    expect(seen.length).toBe(before + 3);
  });

  it('does not emit when nothing changed', () => {
    ctx.configure(normalizeStageOptions(true));
    const before = seen.length;
    ctx.set({ balloons: false, curtain: false });
    expect(seen.length).toBe(before);
  });

  it('nudges the music volume in tenths, clamped to 0–1', () => {
    ctx.configure(normalizeStageOptions({ music: { volume: 0.95 } }));
    ctx.nudgeMusicVolume(1);
    expect(ctx.live.musicVolume).toBe(1);
    ctx.nudgeMusicVolume(-3);
    expect(ctx.live.musicVolume).toBeCloseTo(0.7, 5);
    ctx.nudgeMusicVolume(-20);
    expect(ctx.live.musicVolume).toBe(0);
    ctx.set({ musicVolume: Number.NaN, sfxVolume: 7 });
    expect(ctx.live.musicVolume).toBe(1);
    expect(ctx.live.sfxVolume).toBe(1);
  });

  it('keeps live toggles when the settings change, except where the setting itself changed', () => {
    ctx.configure(normalizeStageOptions(true));
    ctx.toggle('balloons'); // presenter shows balloons
    ctx.toggle('musicMuted');
    ctx.configure(normalizeStageOptions({ steps: 'pages' })); // step mode changed
    expect(ctx.live.balloons).toBeTrue();
    expect(ctx.live.musicMuted).toBeTrue();
    ctx.configure(normalizeStageOptions({ steps: 'pages', sfxLettering: false })); // a start-screen choice
    expect(ctx.live.sfxLettering).toBeFalse();
    expect(ctx.live.balloons).toBeTrue();
  });

  it('switching off resets to the reader state', () => {
    ctx.configure(normalizeStageOptions(true));
    ctx.toggle('allMuted');
    ctx.configure(null);
    expect(ctx.active).toBeFalse();
    expect(ctx.live.allMuted).toBeFalse();
    expect(ctx.showsBalloons).toBeTrue();
    expect(seen[seen.length - 1].allMuted).toBeFalse();
  });

  describe('provideStageContext', () => {
    @Component({ selector: 'pw-test-inner', template: '', providers: [provideStageContext()] })
    class InnerComponent {
      readonly ctx = inject(StageContextService);
    }

    @Component({ selector: 'pw-test-outer', template: '<pw-test-inner />', imports: [InnerComponent], providers: [StageContextService] })
    class OuterComponent {
      readonly ctx = inject(StageContextService);
    }

    it('shares the enclosing stage context, else creates one per player', () => {
      const outer = TestBed.createComponent(OuterComponent);
      outer.detectChanges();
      const inner = outer.debugElement.children[0].componentInstance as InnerComponent;
      expect(inner.ctx).toBe(outer.componentInstance.ctx);

      const a = TestBed.createComponent(InnerComponent).componentInstance.ctx;
      const b = TestBed.createComponent(InnerComponent).componentInstance.ctx;
      expect(a).not.toBe(b);
    });
  });
});
