import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Page, ReadingArrowStyle } from '../../../types';
import { loadReadingArrowsRuntime } from '../../../utils/reading-arrows-loader';
import { ReadingArrowsComponent } from './reading-arrows.component';

/** Two panels side by side, a wide one below (A4 portrait: 794 × 1123 frame px). */
const page = (extra: Partial<Page> = {}): Page => ({
  id: 'pg',
  layout: {
    format: 'a4-portrait',
    placements: [
      { panelId: 'p1', x: 0.05, y: 0.05, w: 0.4, h: 0.4, z: 0 },
      { panelId: 'p2', x: 0.55, y: 0.05, w: 0.4, h: 0.4, z: 9999 },
      { panelId: 'p3', x: 0.05, y: 0.55, w: 0.9, h: 0.4, z: 2 },
    ],
  },
  readingOrder: ['p1', 'p2', 'p3'],
  ...extra,
});

@Component({
  imports: [ReadingArrowsComponent],
  template: `
    <!-- Fixed: elementFromPoint needs the page in the window, wherever an earlier spec left the scroll. -->
    <div style="position: fixed; top: 0; left: 0; z-index: 100000; width: 397px; height: 561.5px">
      <div class="panel" style="position: absolute; inset: 0; z-index: 9999"></div>
      <pw-reading-arrows
        [page]="page"
        [arrowStyle]="arrowStyle"
        [hiddenPanelIds]="hidden"
        [unchosenPanelIds]="unchosen"
        [minLengthPx]="minLengthPx"></pw-reading-arrows>
    </div>
  `,
})
class HostComponent {
  page: Page = page({ readingArrows: [{ from: 'p1' }] });
  arrowStyle: ReadingArrowStyle | undefined;
  hidden: ReadonlySet<string> = new Set();
  unchosen: ReadonlySet<string> = new Set();
  minLengthPx = 0;
}

describe('ReadingArrowsComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const element = (): HTMLElement => fixture.nativeElement.querySelector('pw-reading-arrows');
  const paths = (): SVGPathElement[] => Array.from(fixture.nativeElement.querySelectorAll('pw-reading-arrows path'));

  // The engine is a chunk of its own: with it there, arrows are drawn at once.
  beforeAll(() => loadReadingArrowsRuntime());

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  function set(patch: Partial<HostComponent>): void {
    Object.assign(host, patch);
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  }

  it('draws an arrow in frame px between the two panels', () => {
    const svg = element().querySelector('svg')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 794 1123');
    expect(paths().length).toBe(1);
    // The gutter runs from 45 % to 55 % of the width, the panels share 5 % to 45 % of the height.
    expect(paths()[0].getAttribute('transform')).toBe('translate(397 280.75) rotate(0)');
    expect(paths()[0].getAttribute('d')).toMatch(/^M13\.9 0L.*Z$/);
  });

  it('draws the default look: white with a black outline that grows outward', () => {
    const path = paths()[0];
    expect(path.getAttribute('fill')).toBe('#ffffff');
    expect(path.getAttribute('stroke')).toBe('#000000');
    expect(path.getAttribute('stroke-width')).toBe('4');
    expect(path.getAttribute('stroke-linejoin')).toBe('round');
    expect(getComputedStyle(path).paintOrder).toContain('stroke');
  });

  it("takes the work's look", () => {
    set({ arrowStyle: { shape: 'triangle', line: 'hand-drawn', size: 5, color: '#ffee00', outlineColor: '#112233', outlineWidth: 0 } });
    const path = paths()[0];
    expect(path.getAttribute('fill')).toBe('#ffee00');
    expect(path.getAttribute('stroke')).toBeNull();
    // Hand-drawn: many short pieces.
    expect(path.getAttribute('d')!.split('L').length).toBeGreaterThan(10);
  });

  it('lies above every panel, lets clicks through and is hidden from assistive technology', () => {
    expect(Number(getComputedStyle(element()).zIndex)).toBeGreaterThan(9999);
    expect(element().getAttribute('aria-hidden')).toBe('true');
    const box = paths()[0].getBoundingClientRect();
    expect(box.width).toBeGreaterThan(5);
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) as HTMLElement;
    expect(hit.className).toBe('panel');
  });

  it('draws nothing for a page without arrows', () => {
    set({ page: page() });
    expect(element().querySelector('svg')).toBeNull();
    // The last panel of a page has no next one.
    set({ page: page({ readingArrows: [{ from: 'p3' }] }) });
    expect(element().querySelector('svg')).toBeNull();
  });

  it('does not show a path that is still open, and skips the one not taken', () => {
    set({ page: page({ readingArrows: [{ from: 'p1' }] }), hidden: new Set(['p2']) });
    expect(paths().length).toBe(0);
    set({ hidden: new Set(['p2']), unchosen: new Set(['p2']) });
    // On to p3, below.
    expect(paths().length).toBe(1);
    expect(paths()[0].getAttribute('transform')).toContain('rotate(90)');
  });

  it('keeps an arrow at the smallest length it is given', () => {
    set({ minLengthPx: 60 });
    expect(paths()[0].getAttribute('d')).toMatch(/^M30 0L/);
  });

  it('points at the frame of a framed panel', () => {
    const framed = page({ readingArrows: [{ from: 'p1' }] });
    // Same frame as before, cut out of a box twice as wide.
    framed.layout.placements[1] = { panelId: 'p2', x: 0.15, y: 0.05, w: 0.8, h: 0.4, z: 1, vx: 0.5, vy: 0, vw: 0.5, vh: 1 };
    set({ page: framed });
    expect(paths()[0].getAttribute('transform')).toBe('translate(397 280.75) rotate(0)');
  });

  it('computes the arrows once per page, look, branch state and size', () => {
    const first = paths()[0].getAttribute('d');
    const component = fixture.debugElement.query((d) => d.name === 'pw-reading-arrows').componentInstance as ReadingArrowsComponent;
    const arrows = component.arrows;
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(component.arrows).toBe(arrows);
    expect(paths()[0].getAttribute('d')).toBe(first);
  });
});
