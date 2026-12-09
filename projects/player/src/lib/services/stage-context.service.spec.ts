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
      cover: false,
      waiting: true,
      autoplay: false,
    });
    expect(ctx.speaksDescriptions).toBeTrue();
  });

  it('waits for the start screen unless it is switched off; the booth loop starts with autoplay', () => {
    ctx.configure(normalizeStageOptions(true));
    expect(ctx.waiting).toBeTrue();
    ctx.set({ waiting: false });
    expect(ctx.waiting).toBeFalse();

    const direct = new StageContextService();
    direct.configure(normalizeStageOptions({ startScreen: false, loop: true }));
    expect(direct.waiting).toBeFalse();
    expect(direct.live.autoplay).toBeTrue();
    // Off stage nothing waits.
    expect(new StageContextService().waiting).toBeFalse();
  });

  it('the curtain and the cover card both hide the story', () => {
    ctx.configure(normalizeStageOptions(true));
    expect(ctx.curtained).toBeFalse();
    ctx.toggle('cover');
    expect(ctx.curtained).toBeTrue();
    ctx.set({ cover: false, curtain: true });
    expect(ctx.curtained).toBeTrue();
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

  describe('sound effects on cue', () => {
    it('cue state only with cue mode on; the panel before keeps its state; null clears', () => {
      const cues: unknown[] = [];
      ctx.cueChanges$.subscribe((cue) => cues.push(cue));
      ctx.setCue({ panelId: 'p1', layers: ['a', 'b'], shown: 1 });
      expect(ctx.sfxCueState('p1', 'a')).toBeNull(); // off stage: the clock decides

      ctx.configure(normalizeStageOptions({ sfxCue: 'click' }));
      ctx.setCue({ panelId: 'p1', layers: ['a', 'b'], shown: 1 });
      expect(ctx.sfxCueState('p1', 'a')).toBeTrue();
      expect(ctx.sfxCueState('p1', 'b')).toBeFalse();
      expect(ctx.sfxCueState('p1', 'silent')).toBeNull(); // not a cue: its time as in the reader
      expect(ctx.sfxCueState('p2', 'a')).toBeNull();
      expect(ctx.sfxCueState('p1', undefined)).toBeNull();

      ctx.setCue({ panelId: 'p2', layers: ['c'], shown: 0 });
      expect(ctx.cue?.panelId).toBe('p2');
      expect(ctx.sfxCueState('p1', 'a')).toBeTrue(); // the leaving frame
      expect(ctx.sfxCueState('p2', 'c')).toBeFalse();
      ctx.setCue({ panelId: 'p2', layers: ['c'], shown: 0 }); // unchanged: no emission
      ctx.setCue(null);
      expect(ctx.sfxCueState('p1', 'a')).toBeNull();
      expect(cues.length).toBe(4); // initial null, p1, p2, null — unchanged states are not emitted
    });

    it('switching cue mode off (or leaving the stage) clears the cues', () => {
      ctx.configure(normalizeStageOptions({ sfxCue: 'click' }));
      ctx.setCue({ panelId: 'p1', layers: ['a'], shown: 0 });
      ctx.updateSettings({ sfxCue: 'timed' });
      expect(ctx.cue).toBeNull();
      ctx.updateSettings({ sfxCue: 'click' });
      ctx.setCue({ panelId: 'p1', layers: ['a'], shown: 0 });
      ctx.configure(null);
      expect(ctx.cue).toBeNull();
    });

    it('the cue entry is read once', () => {
      expect(ctx.takeCueEntry()).toBe('start');
      ctx.setCueEntry('end');
      expect(ctx.takeCueEntry()).toBe('end');
      expect(ctx.takeCueEntry()).toBe('start');
    });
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
