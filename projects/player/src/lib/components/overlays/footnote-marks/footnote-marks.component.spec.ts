/**
 * Unit tests for FootnoteMarksComponent (format 1.17): point and corner marks,
 * labels, clamping into a framed placement's window, activation.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FootnoteMarksComponent } from './footnote-marks.component';
import { resolveFootnotes, type ResolvedFootnote } from '../../../utils/footnote-marks';

const PANEL = {
  speechBubbles: [{ id: 'sb-1', text: { 'en-US': 'Hi' } }],
  footnotes: [
    { id: 'fn-point', anchor: [0.25, 0.5], text: { 'en-US': 'A **point** note.' } },
    { id: 'fn-corner-a', kind: 'source', text: { 'en-US': 'Interview.' } },
    { id: 'fn-corner-b', text: { 'en-US': 'Aside.' } },
    { id: 'fn-bubble', bubbleId: 'sb-1', text: { 'en-US': 'On the balloon.' } },
  ],
};

function notes(start = 4): ResolvedFootnote[] {
  return resolveFootnotes(PANEL, start, [], 'en-US');
}

describe('FootnoteMarksComponent', () => {
  let fixture: ComponentFixture<FootnoteMarksComponent>;
  let component: FootnoteMarksComponent;

  const marks = (): HTMLButtonElement[] => Array.from(fixture.nativeElement.querySelectorAll('button.pw-fn-mark'));

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [FootnoteMarksComponent] }).compileComponents();
    fixture = TestBed.createComponent(FootnoteMarksComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('notes', notes());
    fixture.componentRef.setInput('containerWidth', 400);
    fixture.componentRef.setInput('containerHeight', 200);
    fixture.componentRef.setInput('markSize', 20);
    fixture.componentRef.setInput('inset', 8);
    fixture.detectChanges();
  });

  it('draws one mark per point footnote and one corner mark for the rest (bubble fallback included)', () => {
    const list = marks();
    expect(list.length).toBe(2);
    const [point, corner] = list;
    expect(point.textContent?.trim()).toBe('4');
    expect(point.style.left).toBe('100px');
    expect(point.style.top).toBe('100px');
    expect(point.getAttribute('aria-label')).toBe('Footnote 4');
    expect(point.title).toBe('A point note.');
    // fn-corner-a 5, fn-corner-b 6, fn-bubble 7 (its balloon is drawn elsewhere — here it falls back).
    expect(corner.textContent?.trim()).toBe('5+');
    expect(corner.getAttribute('aria-label')).toBe('Footnotes 5, 6, 7');
    expect(corner.getAttribute('data-footnote-ids')).toBe('fn-corner-a fn-corner-b fn-bubble');
  });

  it('puts the corner mark bottom-right inside the inset, bottom-left for right-to-left works', () => {
    let corner = marks()[1];
    // Label "5+" is two characters: a 20 px disc centred at 400 - 8 - 10 = 382, 200 - 8 - 10 = 182.
    expect(parseFloat(corner.style.left)).toBeCloseTo(382, 5);
    expect(parseFloat(corner.style.top)).toBeCloseTo(182, 5);
    fixture.componentRef.setInput('rtl', true);
    fixture.detectChanges();
    corner = marks()[1];
    expect(parseFloat(corner.style.left)).toBeCloseTo(18, 5);
  });

  it('keeps marks inside a framed placement\'s visible window', () => {
    fixture.componentRef.setInput('visibleX', 0.5);
    fixture.componentRef.setInput('visibleW', 0.5);
    fixture.detectChanges();
    const [point, corner] = marks();
    // The point (x 0.25) is clamped to the window's left edge + half a mark: 0.5 * 400 + 10.
    expect(parseFloat(point.style.left)).toBeCloseTo(210, 5);
    expect(parseFloat(corner.style.left)).toBeCloseTo(382, 5);
  });

  it('emits the footnote on click without letting the click reach the panel', () => {
    const opened: string[] = [];
    component.footnoteActivate.subscribe((id) => opened.push(id));
    const parentClick = jasmine.createSpy('parentClick');
    fixture.nativeElement.addEventListener('click', parentClick);
    marks()[1].click();
    expect(opened).toEqual(['fn-corner-a']);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it('marks the open footnote as expanded', () => {
    fixture.componentRef.setInput('activeId', 'fn-corner-b');
    fixture.detectChanges();
    const [point, corner] = marks();
    expect(point.getAttribute('aria-expanded')).toBe('false');
    expect(corner.getAttribute('aria-expanded')).toBe('true');
  });

  it('is render-only when not interactive', () => {
    fixture.componentRef.setInput('interactive', false);
    fixture.detectChanges();
    const opened: string[] = [];
    component.footnoteActivate.subscribe((id) => opened.push(id));
    const [point] = marks();
    expect(point.classList).toContain('pw-fn-mark--static');
    expect(point.getAttribute('tabindex')).toBe('-1');
    point.click();
    expect(opened).toEqual([]);
  });

  it('draws nothing without a container size', () => {
    fixture.componentRef.setInput('containerWidth', 0);
    fixture.detectChanges();
    expect(marks().length).toBe(0);
  });
});
