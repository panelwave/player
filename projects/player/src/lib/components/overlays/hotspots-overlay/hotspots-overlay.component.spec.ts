/**
 * Unit tests for HotspotsOverlayComponent
 */

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HotspotsOverlayComponent } from './hotspots-overlay.component';
import type { Hotspot } from '../../../types';

const HS: Hotspot[] = [
  {
    id: 'hs-rect',
    shape: { type: 'rect', x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
    label: { 'en-US': 'Door', 'de-DE': 'Tür' },
    action: { type: 'setVariables', mutations: [{ op: 'set', var: 'v', value: 1 }] },
  },
  {
    id: 'hs-hidden',
    shape: { type: 'circle', cx: 0.5, cy: 0.5, r: 0.1 },
    label: { 'en-US': 'Secret' },
    visibleIf: { '==': [{ var: 'hasKey' }, true] },
    action: { type: 'goTo', to: 'p2' },
  },
];

describe('HotspotsOverlayComponent', () => {
  let fixture: ComponentFixture<HotspotsOverlayComponent>;
  let component: HotspotsOverlayComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HotspotsOverlayComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(HotspotsOverlayComponent);
    component = fixture.componentInstance;
    component.hotspots = HS;
    component.containerWidth = 1000;
    component.containerHeight = 500;
    component.context = { hasKey: false };
    component.ngOnChanges();
    fixture.detectChanges();
  });

  it('renders a denormalized rect for a visible hotspot', () => {
    const rect: SVGRectElement | null = fixture.nativeElement.querySelector('rect');
    expect(rect).toBeTruthy();
    expect(rect!.getAttribute('x')).toBe('100'); // 0.1 * 1000
    expect(rect!.getAttribute('y')).toBe('100'); // 0.2 * 500
    expect(rect!.getAttribute('width')).toBe('300');
    expect(rect!.getAttribute('height')).toBe('200');
  });

  it('filters hotspots whose visibleIf evaluates false', () => {
    expect(fixture.nativeElement.querySelectorAll('.hotspot-shape').length).toBe(1);
  });

  it('shows a conditional hotspot once its condition holds', () => {
    fixture.componentRef.setInput('context', { hasKey: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.hotspot-shape').length).toBe(2);
    const circle: SVGCircleElement | null = fixture.nativeElement.querySelector('circle');
    expect(circle).toBeTruthy();
    expect(circle!.getAttribute('cx')).toBe('500');
    expect(circle!.getAttribute('cy')).toBe('250');
    expect(circle!.getAttribute('r')).toBe('100'); // r normalized to WIDTH
  });

  it('resolves the label for the active locale with base-language fallback', () => {
    component.locale = 'de-AT';
    component.ngOnChanges();
    expect(component.resolveLabel(HS[0])).toBe('Tür');
  });

  it('emits normalized coordinates on keyboard activation (shape centroid)', () => {
    const spy = jasmine.createSpy();
    component.hotspotActivate.subscribe(spy);
    component.activateByKeyboard(HS[0]);
    expect(spy).toHaveBeenCalledWith({ hotspot: HS[0], x: 0.25, y: 0.4 }); // rect center
  });

  it('does not emit when not interactive', () => {
    const spy = jasmine.createSpy();
    component.hotspotActivate.subscribe(spy);
    component.interactive = false;
    component.activateByKeyboard(HS[0]);
    expect(spy).not.toHaveBeenCalled();
  });

  describe('choice buttons', () => {
    const choice = (id: string, to: string, y: number): Hotspot => ({
      id,
      shape: { type: 'rect', x: 0.2, y, w: 0.6, h: 0.08 },
      label: { 'en-US': `Go ${to}`, 'de-DE': `Nach ${to}` },
      action: { type: 'goTo', to },
    });

    it('shows the labels of a decision (goTo hotspots to 2+ panels) as button text', () => {
      fixture.componentRef.setInput('hotspots', [choice('a', 'p8', 0.78), choice('b', 'p9', 0.88)]);
      fixture.componentRef.setInput('locale', 'de-DE');
      fixture.detectChanges();
      const labels = Array.from(fixture.nativeElement.querySelectorAll('.hotspot-label')).map((e) => (e as HTMLElement).textContent?.trim());
      expect(labels).toEqual(['Nach p8', 'Nach p9']);
      expect(fixture.nativeElement.querySelectorAll('.hotspot-shape.choice').length).toBe(2);
    });

    it('keeps goTo hotspots to a single panel (a detour) invisible areas', () => {
      fixture.componentRef.setInput('hotspots', [choice('a', 'p8', 0.78), choice('b', 'p8', 0.88)]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.hotspot-label').length).toBe(0);
      expect(component.choiceText(component.hotspots[0])).toBe('');
    });

    it('Hotspot.display wins over the automatic rule (schema 1.7.0)', () => {
      // A choice whose artwork paints its own buttons, and a labelled single hotspot.
      fixture.componentRef.setInput('hotspots', [
        { ...choice('a', 'p8', 0.78), display: 'area' },
        choice('b', 'p9', 0.88),
        { ...choice('c', 'p8', 0.1), id: 'c', display: 'button' },
      ]);
      fixture.detectChanges();
      expect([...component.choiceIds].sort()).toEqual(['b', 'c']);
    });

    it('a lone hotspot shows its label only with display: button', () => {
      fixture.componentRef.setInput('hotspots', [{ ...choice('door', 'p2', 0.4), display: 'button' }]);
      fixture.detectChanges();
      const labels = Array.from(fixture.nativeElement.querySelectorAll('.hotspot-label')).map((e) => (e as HTMLElement).textContent?.trim());
      expect(labels).toEqual(['Go p2']);
    });

    it('sizes the label to the button height within readable bounds', () => {
      expect(component.choiceFontSize(choice('a', 'p8', 0.78))).toBeCloseTo(Math.max(9, Math.min(18, 0.08 * 500 * 0.42)), 5);
      expect(component.boundsOf({ type: 'circle', cx: 0.5, cy: 0.5, r: 0.1 })).toEqual({ x: 400, y: 150, width: 200, height: 200 });
    });

    // A button 80 × 60 px (container 1000 × 500): by its height alone the label would get 18 px.
    const small = (label: string, w: number, h: number): Hotspot => ({
      id: 'small',
      shape: { type: 'rect', x: 0.1, y: 0.1, w, h },
      label: { 'en-US': label },
      action: { type: 'goTo', to: 'p8' },
    });

    it('shrinks the label until its longest word fits the button width', () => {
      // "Drachenhöhle" (12 letters) plus 0.6 em padding on both sides fits 80 px only at about 11 px or less.
      const px = component.choiceFontSize(small('Die Drachenhöhle', 0.08, 0.12));
      expect(px).toBeLessThanOrEqual(11);
      expect(px).toBeGreaterThanOrEqual(9);
    });

    it('shrinks the label until all its lines fit the button height', () => {
      // 120 × 40 px: at 16.8 px (the height rule) the label wraps to 3 lines of 19 px — taller than the button.
      const px = component.choiceFontSize(small('The cave without a dragon', 0.12, 0.08));
      expect(px).toBeLessThanOrEqual(12);
      expect(px).toBeGreaterThanOrEqual(9);
    });

    it('keeps the largest size for a short label on a wide button', () => {
      expect(component.choiceFontSize(small('Go', 0.6, 0.08))).toBeCloseTo(0.08 * 500 * 0.42, 5);
      expect(component.choiceFontSize(small('Go', 0.6, 0.2))).toBe(18);
    });

    it('breaks a word that is too long even at the smallest size, instead of clipping it', () => {
      fixture.componentRef.setInput('hotspots', [choice('a', 'p8', 0.78), choice('b', 'p9', 0.88)]);
      fixture.detectChanges();
      const label = fixture.nativeElement.querySelector('.hotspot-label') as HTMLElement;
      expect(getComputedStyle(label).overflowWrap).toBe('anywhere');
    });
  });
});

describe('HotspotsOverlayComponent choice labels lettered as bubbles', () => {
  let fixture: ComponentFixture<HotspotsOverlayComponent>;

  const choice = (id: string, to: string, y: number, label: string): Hotspot => ({
    id,
    shape: { type: 'rect', x: 0.2, y, w: 0.6, h: 0.08 },
    label: { 'en-US': label },
    action: { type: 'goTo', to },
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HotspotsOverlayComponent] }).compileComponents();
    fixture = TestBed.createComponent(HotspotsOverlayComponent);
    fixture.componentRef.setInput('containerWidth', 1000);
    fixture.componentRef.setInput('containerHeight', 500);
    fixture.componentRef.setInput('interactive', true);
  });

  it('keeps a choice whose label is already a speech bubble an invisible area (no second label)', () => {
    fixture.componentRef.setInput('hotspots', [choice('a', 'p8', 0.78, 'Sit down for two minutes'), choice('b', 'p9', 0.88, 'Push through')]);
    fixture.componentRef.setInput('bubbles', [
      { id: 'c1', text: { 'en-US': 'Sit down for two minutes' }, shape: { x: 0.2, y: 0.78, w: 0.3, h: 0.05 }, styleRef: 'choice' },
    ]);
    fixture.detectChanges();
    const labels = Array.from(fixture.nativeElement.querySelectorAll('.hotspot-label')).map((e) => (e as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['Push through']);
    expect(fixture.nativeElement.querySelectorAll('.hotspot-shape.choice').length).toBe(1);
  });

  it('an explicit display: button still draws its label next to a bubble', () => {
    fixture.componentRef.setInput('hotspots', [{ ...choice('a', 'p8', 0.78, 'Push through'), display: 'button' }, choice('b', 'p9', 0.88, 'Wait')]);
    fixture.componentRef.setInput('bubbles', [{ id: 'c1', text: { 'en-US': 'push through' }, shape: { x: 0, y: 0, w: 0.1, h: 0.1 } }]);
    fixture.detectChanges();
    const labels = Array.from(fixture.nativeElement.querySelectorAll('.hotspot-label')).map((e) => (e as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['Push through', 'Wait']);
  });
});

describe('HotspotsOverlayComponent selected hotspots', () => {
  let fixture: ComponentFixture<HotspotsOverlayComponent>;

  const option = (id: string, value: string, y: number): Hotspot => ({
    id,
    shape: { type: 'rect', x: 0.2, y, w: 0.6, h: 0.08 },
    label: { 'en-US': `Pick ${value}` },
    display: 'button',
    action: { type: 'setVariables', mutations: [{ op: 'set', var: 'pick', value }] },
  });
  const goTo = (id: string, to: string, y: number): Hotspot => ({
    id,
    shape: { type: 'rect', x: 0.2, y, w: 0.6, h: 0.08 },
    label: { 'en-US': `Go ${to}` },
    action: { type: 'goTo', to },
  });
  const selected = (): string[] =>
    Array.from(fixture.nativeElement.querySelectorAll('.hotspot-shape.selected')).map((g) =>
      (g as Element).getAttribute('aria-label') ?? ''
    );

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HotspotsOverlayComponent] }).compileComponents();
    fixture = TestBed.createComponent(HotspotsOverlayComponent);
    fixture.componentRef.setInput('containerWidth', 1000);
    fixture.componentRef.setInput('containerHeight', 500);
  });

  it('marks the setVariables option the variables still reflect, with a check badge and aria-pressed', () => {
    fixture.componentRef.setInput('hotspots', [option('a', 'tea', 0.7), option('b', 'coffee', 0.8)]);
    fixture.componentRef.setInput('context', { pick: 'coffee' });
    fixture.detectChanges();
    expect(selected()).toEqual(['Pick coffee']);
    expect(fixture.nativeElement.querySelectorAll('.hotspot-check').length).toBe(1);
    const groups = fixture.nativeElement.querySelectorAll('.hotspot-shape');
    expect(groups[0].getAttribute('aria-pressed')).toBe('false');
    expect(groups[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('moves the selection when the variable changes (options are mutually exclusive)', () => {
    fixture.componentRef.setInput('hotspots', [option('a', 'tea', 0.7), option('b', 'coffee', 0.8)]);
    fixture.componentRef.setInput('context', { pick: 'coffee' });
    fixture.detectChanges();
    fixture.componentRef.setInput('context', { pick: 'tea' });
    fixture.detectChanges();
    expect(selected()).toEqual(['Pick tea']);
  });

  it('shows nothing selected before the reader chose', () => {
    fixture.componentRef.setInput('hotspots', [option('a', 'tea', 0.7), option('b', 'coffee', 0.8)]);
    fixture.componentRef.setInput('context', {});
    fixture.detectChanges();
    expect(selected()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.hotspot-check')).toBeNull();
  });

  it('marks the goTo choice that led to the chosen target (aria-current)', () => {
    fixture.componentRef.setInput('hotspots', [goTo('a', 'p8', 0.7), goTo('b', 'p9', 0.8)]);
    fixture.componentRef.setInput('context', {});
    fixture.componentRef.setInput('chosenTarget', 'p9');
    fixture.detectChanges();
    expect(selected()).toEqual(['Go p9']);
    const groups = fixture.nativeElement.querySelectorAll('.hotspot-shape');
    expect(groups[1].getAttribute('aria-current')).toBe('true');
    expect(groups[1].getAttribute('aria-pressed')).toBeNull();
  });

  it('a selected invisible area drops the pulse indicator', () => {
    fixture.componentRef.setInput('hotspots', [{ ...option('a', 'tea', 0.7), display: 'area' }]);
    fixture.componentRef.setInput('context', { pick: 'tea' });
    fixture.detectChanges();
    const g: Element = fixture.nativeElement.querySelector('.hotspot-shape');
    expect(g.classList).toContain('selected');
    expect(g.classList).not.toContain('indicator');
  });

  it('places the check badge inside the top-right corner of the shape', () => {
    const b = fixture.componentInstance.checkBadge(option('a', 'tea', 0.7));
    // bounds: x 200, y 350, w 600, h 40 → r = 40 * 0.18 = 7.2, pad = 2.88
    expect(b.r).toBeCloseTo(7.2, 5);
    expect(b.cx).toBeCloseTo(800 - 7.2 - 2.88, 5);
    expect(b.cy).toBeCloseTo(350 + 7.2 + 2.88, 5);
  });
});
