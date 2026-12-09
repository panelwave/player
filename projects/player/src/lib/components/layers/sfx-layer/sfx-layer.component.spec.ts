/**
 * SfxLayerComponent with the sound-effect chunk loaded: the engine's SVG in
 * the host, the style cascade from the manifest, and the wait on the panel
 * clock (hidden until due, entrance when it appears, shown at once without a
 * clock), and the stage cue (sound effects on the presenter's click). The
 * lettering itself is covered in sfx-lettering.spec.ts.
 */
import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { ManifestService } from '../../../services/manifest.service';
import { StageContextService } from '../../../services/stage-context.service';
import { normalizeStageOptions } from '../../../utils/stage-options';
import type { SfxLayer } from '../../../types';
import { BubbleClock } from '../../../utils/bubble-clock';
import type { ResolvedSfxStyle } from '../../../utils/comic-sfx';
import { loadSfxRuntime } from '../../../utils/sfx-loader';
import { SFX_ENTER_CLASS, SFX_HIDDEN_CLASS, SfxLayerComponent } from './sfx-layer.component';

const typography = {
  sfx_style: { fontFamily: 'sans-serif', strokeColor: '#111111', strokeWidth: 0.07 },
  sfxStyles: {
    impact: { fill: '#FFD400', fill2: '#FF7A00', enter: 'slam', enterMs: 300 },
    soft: { uppercase: false, fill: '#111111', strokeWidth: 0 },
  },
};
const manifestMock = {
  getManifest: () => ({ meta: { default_locale: 'en-US' }, settings: { typography } }),
};

const layer = (extra: Partial<SfxLayer> = {}): SfxLayer =>
  ({ kind: 'sfx', id: 'sfx-door', text: { 'en-US': 'Slam!', 'de-DE': 'Rumms!' }, styleRef: 'impact', ...extra }) as SfxLayer;

@Component({
  standalone: true,
  imports: [SfxLayerComponent],
  template: `<pw-sfx-layer [layer]="layer" [panelId]="panelId" [locale]="locale" [boxWidth]="700" [boxHeight]="260" [reducedMotion]="reducedMotion" />`,
})
class PlainHost {
  layer = layer();
  panelId = 'p1';
  locale = 'en-US';
  reducedMotion = false;
}

describe('SfxLayerComponent', () => {
  const providers = [{ provide: ManifestService, useValue: manifestMock }];
  const sfxEl = (fixture: ComponentFixture<unknown>): HTMLElement => fixture.nativeElement.querySelector('pw-sfx-layer');
  /** The resolved style the layer is drawn in. */
  const styleOf = (fixture: ComponentFixture<unknown>): ResolvedSfxStyle =>
    (fixture.debugElement.children[0].componentInstance as unknown as { lettering: { resolvedStyle(): ResolvedSfxStyle } }).lettering.resolvedStyle();

  // With the chunk there, a sound effect is drawn in the pass that renders it.
  beforeAll(async () => {
    await loadSfxRuntime();
  });

  describe('drawing', () => {
    let fixture: ComponentFixture<PlainHost>;

    beforeEach(() => {
      TestBed.configureTestingModule({ imports: [PlainHost], providers });
      fixture = TestBed.createComponent(PlainHost);
    });

    it('draws the lettering as SVG in the layer box, capitals by default, named for screen readers', () => {
      fixture.detectChanges();
      const svg = sfxEl(fixture).querySelector('svg') as SVGSVGElement;
      expect(svg.getAttribute('viewBox')).toBe('0 0 700 260');
      expect(svg.getAttribute('role')).toBe('img');
      expect(svg.getAttribute('aria-label')).toBe('SLAM!');
      const letters = Array.from(svg.querySelectorAll('defs > g > text')).map((t) => t.textContent);
      expect(letters).toEqual(['S', 'L', 'A', 'M', '!']);
      expect(svg.getAttribute('overflow')).toBe('visible');
    });

    it('resolves the style: work base, then the named style, then the layer\'s own', () => {
      fixture.componentInstance.layer = layer({ style: { fill: '#E8392B', fill2: '#E8392B' } });
      fixture.detectChanges();
      const style = styleOf(fixture);
      expect(style.fontFamily).toBe('sans-serif');
      expect(style.strokeWidth).toBe(0.07);
      expect(style.enter).toBe('slam');
      expect(style.fill).toBe('#E8392B');
      // the layer's own flat fill replaces the style's gradient
      expect(sfxEl(fixture).innerHTML).not.toContain('linearGradient');
      expect(sfxEl(fixture).innerHTML).toContain('fill="#E8392B"');
    });

    it('draws the base style for an unknown styleRef', () => {
      fixture.componentInstance.layer = layer({ styleRef: 'thunder' });
      fixture.detectChanges();
      expect(styleOf(fixture).enter).toBe('none');
      expect(sfxEl(fixture).querySelector('svg')).not.toBeNull();
    });

    it('letters the word of the reader\'s language and falls back to the default language', () => {
      fixture.componentInstance.locale = 'de-DE';
      fixture.detectChanges();
      expect(sfxEl(fixture).querySelector('svg')?.getAttribute('aria-label')).toBe('RUMMS!');
      fixture.componentInstance.locale = 'fr-FR';
      fixture.detectChanges();
      expect(sfxEl(fixture).querySelector('svg')?.getAttribute('aria-label')).toBe('SLAM!');
    });

    it('keeps lower case when the style says so, and uses alt as the name', () => {
      fixture.componentInstance.layer = layer({ styleRef: 'soft', text: { 'en-US': 'tap\ntap' }, alt: { 'en-US': 'Footsteps' } });
      fixture.detectChanges();
      const svg = sfxEl(fixture).querySelector('svg') as SVGSVGElement;
      expect(svg.getAttribute('aria-label')).toBe('Footsteps');
      expect(Array.from(svg.querySelectorAll('defs > g > text')).map((t) => t.textContent).join('')).toBe('taptap');
    });

    it('draws nothing for an empty word', () => {
      fixture.componentInstance.layer = layer({ text: { 'en-US': '   ' } });
      fixture.detectChanges();
      expect(sfxEl(fixture).children.length).toBe(0);
    });

    it('is shown at once without a panel clock, without entrance', () => {
      fixture.componentInstance.layer = layer({ showAtMs: 5000 });
      fixture.detectChanges();
      expect(sfxEl(fixture).classList.contains(SFX_HIDDEN_CLASS)).toBe(false);
      expect(sfxEl(fixture).className).not.toContain(SFX_ENTER_CLASS);
    });
  });

  describe('on the panel clock', () => {
    let fixture: ComponentFixture<PlainHost>;
    let clock: BubbleClock;
    let now: number;
    const hidden = () => sfxEl(fixture).classList.contains(SFX_HIDDEN_CLASS);
    /** Let the panel clock and the timers run for `ms`. */
    const pass = (ms: number) => { now += ms; tick(ms); };

    beforeEach(() => {
      now = 1000;
      clock = new BubbleClock(() => now);
      TestBed.configureTestingModule({
        imports: [PlainHost],
        providers: [...providers, { provide: BubbleClockDirective, useValue: { clock } }],
      });
      fixture = TestBed.createComponent(PlainHost);
      fixture.componentInstance.layer = layer({ showAtMs: 400 });
    });

    it('waits hidden until the panel is shown and its time has come, then appears with its entrance', fakeAsync(() => {
      fixture.detectChanges();
      expect(hidden()).toBe(true);
      expect(sfxEl(fixture).getAttribute('aria-hidden')).toBe('true');

      clock.start();
      expect(hidden()).toBe(true);
      pass(398);
      expect(hidden()).toBe(true);
      pass(2);
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).hasAttribute('aria-hidden')).toBe(false);
      expect(sfxEl(fixture).classList.contains(`${SFX_ENTER_CLASS}slam`)).toBe(true);
      expect(sfxEl(fixture).getAnimations().map((animation) => animation.effect?.getTiming().duration)).toEqual([300]);
    }));

    it('holds its time while the clock is paused', fakeAsync(() => {
      fixture.detectChanges();
      clock.start();
      pass(200);
      clock.pause();
      pass(5000);
      expect(hidden()).toBe(true);
      clock.start();
      pass(150);
      expect(hidden()).toBe(true);
      pass(50);
      expect(hidden()).toBe(false);
    }));

    it('appears only once the panel is shown, also when it is not timed', fakeAsync(() => {
      fixture.componentInstance.layer = layer();
      clock.markAllDue();
      fixture.detectChanges();
      expect(clock.state).toBe('waiting');
      expect(hidden()).toBe(true);
      clock.start();
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).classList.contains(`${SFX_ENTER_CLASS}slam`)).toBe(true);
    }));

    it('hides again when the panel is shown anew', fakeAsync(() => {
      fixture.detectChanges();
      clock.start();
      pass(450);
      expect(hidden()).toBe(false);
      clock.reset();
      expect(hidden()).toBe(true);
      clock.start();
      pass(450);
      expect(hidden()).toBe(false);
    }));

    it('stays shown when the lettering is drawn again (another language)', fakeAsync(() => {
      fixture.detectChanges();
      clock.start();
      pass(450);
      fixture.componentInstance.locale = 'de-DE';
      fixture.detectChanges();
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).querySelector('svg')?.getAttribute('aria-label')).toBe('RUMMS!');
    }));

    it('is shown at once and without entrance on a finished clock (static copy, print, reduced motion)', fakeAsync(() => {
      clock.finish();
      fixture.detectChanges();
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).className).not.toContain(SFX_ENTER_CLASS);
    }));

    it('appears without entrance for readers who prefer reduced motion', fakeAsync(() => {
      fixture.componentInstance.reducedMotion = true;
      fixture.detectChanges();
      clock.start();
      pass(450);
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).className).not.toContain(SFX_ENTER_CLASS);
    }));
  });

  describe('on cue (stage mode, sound effects on the presenter’s click)', () => {
    let fixture: ComponentFixture<PlainHost>;
    let clock: BubbleClock;
    let now: number;
    let stage: StageContextService;
    const hidden = () => sfxEl(fixture).classList.contains(SFX_HIDDEN_CLASS);
    const pass = (ms: number) => { now += ms; tick(ms); };
    const cue = (shown: number) => stage.setCue({ panelId: 'p1', layers: ['sfx-door'], shown });

    beforeEach(() => {
      now = 1000;
      clock = new BubbleClock(() => now);
      stage = new StageContextService();
      stage.configure(normalizeStageOptions({ sfxCue: 'click' }));
      TestBed.configureTestingModule({
        imports: [PlainHost],
        providers: [...providers, { provide: BubbleClockDirective, useValue: { clock } }, { provide: StageContextService, useValue: stage }],
      });
      fixture = TestBed.createComponent(PlainHost);
      fixture.componentInstance.layer = layer({ showAtMs: 400, assetId: 'snd' });
    });

    it('waits for its click whatever the clock says, appears with its entrance on it, hides again on the step back', fakeAsync(() => {
      cue(0);
      fixture.detectChanges();
      clock.start();
      pass(5000);
      expect(hidden()).toBe(true);

      cue(1);
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).classList.contains(`${SFX_ENTER_CLASS}slam`)).toBe(true);

      cue(0); // previous
      expect(hidden()).toBe(true);
      cue(1);
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).classList.contains(`${SFX_ENTER_CLASS}slam`)).toBe(true);
    }));

    it('a panel entered with its cues given shows them without an entrance', fakeAsync(() => {
      cue(1);
      fixture.detectChanges();
      clock.start();
      expect(hidden()).toBe(false);
      expect(sfxEl(fixture).className).not.toContain(SFX_ENTER_CLASS);
    }));

    it('without a cue state (another panel, page view, timed) the panel clock decides as in the reader', fakeAsync(() => {
      stage.setCue({ panelId: 'p2', layers: ['sfx-door'], shown: 0 });
      fixture.detectChanges();
      clock.start();
      pass(400);
      expect(hidden()).toBe(false);
    }));
  });
});
