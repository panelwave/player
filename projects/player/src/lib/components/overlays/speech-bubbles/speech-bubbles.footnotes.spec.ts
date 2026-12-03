/**
 * pw-speech-bubbles with footnote marks on balloons (format 1.17): the mark
 * sits just outside the balloon body, outside the balloon's role="img"
 * wrapper, at a constant size, waits with a timed balloon and opens its
 * footnote.
 */
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { SpeechBubblesComponent } from './speech-bubbles.component';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { BubbleClock } from '../../../utils/bubble-clock';
import type { SpeechBubble } from '../../../types';
import type { BubbleFootnoteMark } from '../../../utils/footnote-view';

const bubbles = [
  { id: 'caption', text: { 'en-US': 'In 1890 the light reached forty kilometres.' }, shape: { x: 0.05, y: 0.2, w: 0.5, h: 0.2 }, balloonConfig: { balloonType: 'narrator' } },
  { id: 'later', text: { 'en-US': 'Later that night the lamps went out over the whole river.' }, shape: { x: 0.45, y: 0.55, w: 0.35, h: 0.25 }, showAtMs: 1000 },
] as unknown as SpeechBubble[];

const MARKS = new Map<string, BubbleFootnoteMark[]>([
  ['caption', [
    { footnoteId: 'fn-1', label: '1', ariaLabel: 'Source 1', title: 'Harbour 2019, p. 45' },
    { footnoteId: 'fn-2', label: '2', ariaLabel: 'Footnote 2' },
  ]],
  ['later', [{ footnoteId: 'fn-3', label: '3', ariaLabel: 'Footnote 3' }]],
]);

describe('SpeechBubblesComponent — footnote marks', () => {
  let fixture: ComponentFixture<SpeechBubblesComponent>;
  let component: SpeechBubblesComponent;
  let now: number;
  let clock: BubbleClock;

  const marks = (): HTMLButtonElement[] => Array.from(fixture.nativeElement.querySelectorAll('button.pw-fn-mark'));
  const mark = (id: string): HTMLButtonElement => fixture.nativeElement.querySelector(`button.pw-fn-mark[data-footnote-ids="${id}"]`);

  const setup = (): void => {
    TestBed.configureTestingModule({
      imports: [SpeechBubblesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: BubbleClockDirective, useValue: { clock } }],
    });
    fixture = TestBed.createComponent(SpeechBubblesComponent);
    component = fixture.componentInstance;
    component.containerWidth = 400;
    component.containerHeight = 300;
    component.bubbles = bubbles;
    component.footnoteMarks = MARKS;
    component.footnoteMarkSize = 18;
    fixture.detectChanges();
    tick(60);
  };

  beforeEach(() => {
    now = 0;
    clock = new BubbleClock(() => now);
  });

  it('draws the marks next to the balloons, not inside their role="img" wrapper', fakeAsync(() => {
    setup();
    expect(marks().length).toBe(3);
    for (const m of marks()) {
      expect(m.closest('.speech-bubble-wrapper')).toBeNull();
      expect(m.style.getPropertyValue('--pw-fn-size')).toBe('18px');
    }
    expect(mark('fn-1').textContent).toBe('1');
    expect(mark('fn-1').getAttribute('aria-label')).toBe('Source 1');
    expect(mark('fn-1').title).toBe('Harbour 2019, p. 45');
    fixture.destroy();
    flush();
  }));

  /** The caption's drawn box (its SVG) in container px. */
  const captionBox = (): DOMRect => {
    const svg = fixture.nativeElement.querySelector('.speech-bubble-wrapper[data-bubble-id="caption"] svg') as SVGElement;
    const host = (fixture.nativeElement.querySelector('.speech-bubbles-container') as HTMLElement).getBoundingClientRect();
    const r = svg.getBoundingClientRect();
    return new DOMRect(r.left - host.left, r.top - host.top, r.width, r.height);
  };

  /** A balloon's lettering (the text block in its foreignObject) in container px. */
  const textBox = (bubbleId: string): DOMRect => {
    const text = fixture.nativeElement.querySelector(`.speech-bubble-wrapper[data-bubble-id="${bubbleId}"] foreignObject div div`) as HTMLElement;
    const host = (fixture.nativeElement.querySelector('.speech-bubbles-container') as HTMLElement).getBoundingClientRect();
    const r = text.getBoundingClientRect();
    return new DOMRect(r.left - host.left, r.top - host.top, r.width, r.height);
  };

  /** Distance from a mark's centre to a rect (0 inside). */
  const gap = (m: HTMLButtonElement, r: DOMRect): number => {
    const x = parseFloat(m.style.left);
    const y = parseFloat(m.style.top);
    return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  };

  it('keeps every mark off the lettering, on a caption and on a round balloon', fakeAsync(() => {
    setup();
    for (const id of ['fn-1', 'fn-2']) expect(gap(mark(id), textBox('caption'))).toBeGreaterThan(9);
    expect(gap(mark('fn-3'), textBox('later'))).toBeGreaterThan(9);
    fixture.destroy();
    flush();
  }));

  it('rows the caption\'s marks just above its top so the numbers read left to right, the last at the top-right corner', fakeAsync(() => {
    setup();
    const wrapper = fixture.nativeElement.querySelector('.speech-bubble-wrapper[data-bubble-id="caption"]') as HTMLElement;
    const left = parseFloat(wrapper.style.left);
    const x1 = parseFloat(mark('fn-1').style.left);
    const y1 = parseFloat(mark('fn-1').style.top);
    const x2 = parseFloat(mark('fn-2').style.left);
    expect(x1).toBeGreaterThan(left);
    // On the drawn box's top edge, above the lettering.
    expect(y1 + 9).toBeLessThanOrEqual(textBox('caption').top);
    expect(y1).toBeLessThan(captionBox().top + captionBox().height / 2);
    expect(x1).toBeLessThan(x2);
    expect(parseFloat(mark('fn-2').style.top)).toBeCloseTo(y1, 5);
    // Tab order follows the numbers too.
    expect(marks().slice(0, 2).map((m) => m.textContent)).toEqual(['1', '2']);
    fixture.destroy();
    flush();
  }));

  it('rows the marks under a caption hung from the top edge', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [SpeechBubblesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: BubbleClockDirective, useValue: { clock } }],
    });
    fixture = TestBed.createComponent(SpeechBubblesComponent);
    component = fixture.componentInstance;
    component.containerWidth = 400;
    component.containerHeight = 300;
    component.bubbles = [{ ...bubbles[0], shape: { x: 0.05, y: 0, w: 0.5, h: 0.2 } } as SpeechBubble];
    component.footnoteMarks = MARKS;
    component.footnoteMarkSize = 18;
    fixture.detectChanges();
    tick(60);
    const box = captionBox();
    for (const id of ['fn-1', 'fn-2']) expect(parseFloat(mark(id).style.top)).toBeGreaterThan(box.top + box.height / 2);
    fixture.destroy();
    flush();
  }));

  it('mirrors the row for right-to-left works: the numbers read right to left', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [SpeechBubblesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: BubbleClockDirective, useValue: { clock } }],
    });
    fixture = TestBed.createComponent(SpeechBubblesComponent);
    component = fixture.componentInstance;
    component.containerWidth = 400;
    component.containerHeight = 300;
    component.bubbles = bubbles;
    component.footnoteMarks = MARKS;
    component.footnoteMarkSize = 18;
    component.rtl = true;
    fixture.detectChanges();
    tick(60);
    expect(parseFloat(mark('fn-1').style.left)).toBeGreaterThan(parseFloat(mark('fn-2').style.left));
    fixture.destroy();
    flush();
  }));

  it('opens the footnote on click, without counting as a balloon click', fakeAsync(() => {
    setup();
    const opened: string[] = [];
    const balloonClicks: unknown[] = [];
    component.footnoteActivate.subscribe((id) => opened.push(id));
    component.bubbleClick.subscribe((b) => balloonClicks.push(b));
    mark('fn-2').click();
    expect(opened).toEqual(['fn-2']);
    expect(balloonClicks).toEqual([]);
    fixture.destroy();
    flush();
  }));

  it('waits with a timed balloon and appears with it', fakeAsync(() => {
    setup();
    clock.start();
    component['applyClock']();
    expect(mark('fn-3').classList).toContain('pw-fn-mark--pending');
    expect(mark('fn-3').getAttribute('tabindex')).toBe('-1');
    now += 1000;
    tick(1000);
    expect(mark('fn-3').classList).not.toContain('pw-fn-mark--pending');
    expect(mark('fn-3').hasAttribute('tabindex')).toBeFalse();
    fixture.destroy();
    flush();
  }));

  it('redraws only the marks when they change, and marks the open one expanded', fakeAsync(() => {
    setup();
    const wrapperBefore = fixture.nativeElement.querySelector('.speech-bubble-wrapper');
    fixture.componentRef.setInput('activeFootnoteId', 'fn-1');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.speech-bubble-wrapper')).toBe(wrapperBefore);
    expect(mark('fn-1').getAttribute('aria-expanded')).toBe('true');
    fixture.componentRef.setInput('footnoteMarks', null);
    fixture.detectChanges();
    expect(marks().length).toBe(0);
    fixture.destroy();
    flush();
  }));

  it('draws render-only marks when not interactive', fakeAsync(() => {
    setup();
    fixture.componentRef.setInput('footnoteMarksInteractive', false);
    fixture.detectChanges();
    const opened: string[] = [];
    component.footnoteActivate.subscribe((id) => opened.push(id));
    expect(mark('fn-1').classList).toContain('pw-fn-mark--static');
    mark('fn-1').click();
    expect(opened).toEqual([]);
    fixture.destroy();
    flush();
  }));
});
