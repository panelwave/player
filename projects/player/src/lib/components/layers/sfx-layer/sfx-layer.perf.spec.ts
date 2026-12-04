/**
 * Sound effects: what the lettering costs. A measurement, not a test of speed
 * — it prints numbers (`[sfx-perf] …` lines in the Karma log) and asserts only
 * the counts that must not grow again:
 *
 *   CHROME_BIN=… npx ng test player --watch=false --browsers=ChromeHeadless \
 *     --include "**\/sfx-layer.perf.spec.ts"
 *
 * Counted per scenario over PAGE sound effects mounted together (a page view):
 * - layouts:   runs of the engine's `layoutSfx` (one grapheme split per line,
 *              every word here is one line);
 * - measures:  real text measurements on the canvas (cache misses);
 * - domWrites: times the SVG of a sound effect was put into the page;
 * - ms:        wall time of the scenario in this browser (informative).
 */
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { ManifestService } from '../../../services/manifest.service';
import type { SfxLayer } from '../../../types';
import { BubbleClock } from '../../../utils/bubble-clock';
import {
  canvasSfxMeasure, clearSfxMeasureCache, layoutSfx, resolveSfxStyle, sfxPaintToSvgElement, type SfxStyle,
} from '../../../utils/comic-sfx';
import { loadSfxRuntime } from '../../../utils/sfx-loader';
import { SfxLayerComponent } from './sfx-layer.component';

const PAGE = 24;
const WORDS = ['Boom', 'Krak!', 'Whoosh', 'tap tap', 'Slam!', 'Rrrumble', 'Zzzap', 'Thud'];

const typography = {
  sfx_style: { fontFamily: 'sans-serif', strokeColor: '#111111', strokeWidth: 0.07 },
  sfxStyles: {
    impact: { fill: '#FFD400', fill2: '#FF7A00', outerStrokeColor: '#FFFFFF', outerStrokeWidth: 0.05, shadowColor: '#00000080', shadowBlur: 0.1, jitter: 0.4, enter: 'slam' },
    whoosh: { fontFamily: "'PerfFace', sans-serif", slant: 14, arc: 0.3, grow: 0.4, shadowColor: '#000000', shadowStyle: 'block', shadowX: 0.08, shadowY: 0.08 },
  },
};
const manifestMock = { getManifest: () => ({ meta: { default_locale: 'en-US' }, settings: { typography } }) };

/** Layer 0 letters in the face 'PerfFace'; the others in the work's base face. */
const makeLayers = (): SfxLayer[] =>
  Array.from({ length: PAGE }, (_, i) => ({
    kind: 'sfx', id: `sfx-${i}`, text: { 'en-US': WORDS[i % WORDS.length] }, styleRef: i === 0 ? 'whoosh' : 'impact',
  }) as SfxLayer);

@Component({
  standalone: true,
  imports: [SfxLayerComponent],
  template: `
    @for (layer of layers; track layer.id) {
      <pw-sfx-layer [layer]="layer" [locale]="locale" [boxWidth]="700" [boxHeight]="260" />
    }
    <span>{{ tick }}</span>
  `,
})
class PageHost {
  layers = makeLayers();
  locale = 'en-US';
  tick = 0;
}

interface Row { scenario: string; layouts: number; measures: number; domWrites: number; ms: number }

describe('sound effects: cost of the lettering (measurement)', () => {
  const rows: Row[] = [];
  let segment: jasmine.Spy;
  let measureText: jasmine.Spy;
  let observer: MutationObserver;
  let written = 0;

  function collect(records: MutationRecord[]): void {
    for (const record of records) {
      if ((record.target as Element).localName === 'pw-sfx-layer' && record.addedNodes.length) written++;
    }
  }

  /** Run `work` and note what it cost. */
  function measure(scenario: string, work: () => void): Row {
    collect(observer.takeRecords());
    written = 0;
    segment.calls.reset();
    measureText.calls.reset();
    const start = performance.now();
    work();
    const ms = Math.round((performance.now() - start) * 100) / 100;
    collect(observer.takeRecords());
    const row = { scenario, layouts: segment.calls.count(), measures: measureText.calls.count(), domWrites: written, ms };
    rows.push(row);
    return row;
  }

  function mount(clock?: BubbleClock): ComponentFixture<PageHost> {
    TestBed.configureTestingModule({
      imports: [PageHost],
      providers: [
        { provide: ManifestService, useValue: manifestMock },
        ...(clock ? [{ provide: BubbleClockDirective, useValue: { clock } }] : []),
      ],
    });
    const fixture = TestBed.createComponent(PageHost);
    observer.observe(fixture.nativeElement, { childList: true, subtree: true });
    return fixture;
  }

  const fontsDone = (family: string): void => {
    const face = new FontFace(family, 'url(data:font/woff2;base64,AA==)');
    document.fonts.dispatchEvent(new FontFaceSetLoadEvent('loadingdone', { fontfaces: [face] }));
  };

  // With the chunk there, as after the manifest is loaded.
  beforeAll(async () => {
    await loadSfxRuntime();
  });

  beforeEach(() => {
    const Segmenter = (Intl as unknown as { Segmenter: { prototype: { segment(input: string): unknown } } }).Segmenter;
    segment = spyOn(Segmenter.prototype, 'segment').and.callThrough();
    measureText = spyOn(CanvasRenderingContext2D.prototype, 'measureText').and.callThrough();
    written = 0;
    observer = new MutationObserver(collect);
    clearSfxMeasureCache();
  });

  afterEach(() => observer.disconnect());

  afterAll(() => {
    for (const row of rows) console.log(`[sfx-perf] ${JSON.stringify(row)}`);
  });

  it('engine: one layout and its SVG', () => {
    const style = resolveSfxStyle(typography.sfx_style, typography.sfxStyles.impact as SfxStyle);
    const input = { text: 'Rrrumble', style, width: 700, height: 260, seed: 'sfx-1', measure: canvasSfxMeasure };
    const RUNS = 300;
    let start = performance.now();
    for (let i = 0; i < RUNS; i++) { clearSfxMeasureCache(); layoutSfx(input); }
    const cold = (performance.now() - start) / RUNS;
    start = performance.now();
    for (let i = 0; i < RUNS; i++) layoutSfx(input);
    const warm = (performance.now() - start) / RUNS;
    const paint = layoutSfx(input);
    start = performance.now();
    for (let i = 0; i < RUNS; i++) sfxPaintToSvgElement(paint, 'perf', 'RRRUMBLE');
    const svg = (performance.now() - start) / RUNS;
    const us = (ms: number) => Math.round(ms * 1000);
    console.log(`[sfx-perf] ${JSON.stringify({ scenario: 'engine, per call (µs)', layoutCold: us(cold), layoutWarm: us(warm), svgString: us(svg) })}`);
    expect(paint.empty).toBeFalse();
  });

  it('a page of sound effects: mounting, and everything that must not lay out again', () => {
    const fixture = mount();
    const host = fixture.componentInstance;
    const mounted = measure(`mount ${PAGE} sound effects`, () => fixture.detectChanges());
    expect([mounted.layouts, mounted.domWrites]).toEqual([PAGE, PAGE]);

    const idle = measure('100 change detections, nothing changed', () => {
      for (let i = 0; i < 100; i++) { host.tick++; fixture.detectChanges(); }
    });
    const again = measure('20 × the same layers as new objects (panel resolved again)', () => {
      for (let i = 0; i < 20; i++) { host.layers = makeLayers(); fixture.detectChanges(); }
    });
    const unrelated = measure('10 × a font arrives that no sound effect uses', () => {
      for (let i = 0; i < 10; i++) fontsDone('Unrelated Face');
    });
    for (const row of [idle, again, unrelated]) {
      expect([row.layouts, row.measures, row.domWrites]).withContext(row.scenario).toEqual([0, 0, 0]);
    }
    // One sound effect is lettered in this face: one layout; the drawing is the same, so nothing is written.
    const face = measure('the face of one sound effect arrives', () => fontsDone('PerfFace'));
    expect([face.layouts, face.domWrites]).toEqual([1, 0]);
    // The work has the words in one language only: the same word, nothing to do.
    const language = measure('another language', () => { host.locale = 'de-DE'; fixture.detectChanges(); });
    expect([language.layouts, language.domWrites]).toEqual([0, 0]);
  });

  it('a page of sound effects on a panel that is not shown yet, then shown', () => {
    const clock = new BubbleClock();
    clock.markAllDue();
    const fixture = mount(clock);
    const waiting = measure(`mount ${PAGE} sound effects, panel not shown`, () => fixture.detectChanges());
    expect([waiting.layouts, waiting.domWrites]).toEqual([0, 0]);
    const shown = measure('the panel is shown (clock starts)', () => clock.start());
    expect([shown.layouts, shown.domWrites]).toEqual([PAGE, PAGE]);
    const paused = measure('clock paused and resumed 20 ×', () => {
      for (let i = 0; i < 20; i++) { clock.pause(); clock.start(); }
    });
    expect([paused.layouts, paused.domWrites]).toEqual([0, 0]);
    expect(fixture.nativeElement.querySelectorAll('pw-sfx-layer svg').length).toBe(PAGE);
  });
});
