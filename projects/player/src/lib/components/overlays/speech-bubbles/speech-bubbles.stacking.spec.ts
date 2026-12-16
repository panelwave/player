/**
 * pw-speech-bubbles bringing a balloon to the front: overlapping balloons
 * (small screens, where balloons grow to stay legible) can each be read —
 * a tap or keyboard focus lifts the balloon above the others, with its
 * footnote marks, and it stays in front across re-renders.
 */
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BUBBLE_BASE_Z, SpeechBubblesComponent } from './speech-bubbles.component';
import type { SpeechBubble } from '../../../types';
import type { BubbleFootnoteMark } from '../../../utils/footnote-view';

const caption = (id: string, text: string, x: number, y: number) =>
  ({ id, text: { 'en-US': text }, shape: { x, y, w: 0.4, h: 0.2 }, balloonConfig: { balloonType: 'rectangle', tail: { enabled: false } } }) as unknown as SpeechBubble;

const BUBBLES = [
  caption('back', 'Until now it was the bunny slope, says Dad.', 0.1, 0.5),
  caption('front', 'He has the picture from a podcast.', 0.2, 0.55),
  caption('apart', 'Elsewhere.', 0.55, 0.05),
];

describe('SpeechBubblesComponent — bringing a balloon to the front', () => {
  let fixture: ComponentFixture<SpeechBubblesComponent>;
  let component: SpeechBubblesComponent;

  const wrapper = (id: string): HTMLElement =>
    fixture.nativeElement.querySelector(`.speech-bubble-wrapper[data-bubble-id="${id}"]`);
  const z = (id: string): number => Number(wrapper(id).style.zIndex) || 0;

  const setup = (marks: ReadonlyMap<string, readonly BubbleFootnoteMark[]> | null = null): void => {
    TestBed.configureTestingModule({
      imports: [SpeechBubblesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(SpeechBubblesComponent);
    component = fixture.componentInstance;
    component.containerWidth = 400;
    component.containerHeight = 300;
    component.bubbles = BUBBLES;
    component.footnoteMarks = marks;
    fixture.detectChanges();
    tick(60);
  };

  it('stacks the balloons in DOM order until one is tapped (no z-index of their own)', fakeAsync(() => {
    setup();
    for (const id of ['back', 'front', 'apart']) {
      expect(wrapper(id).style.zIndex).toBe('');
    }
  }));

  it('a tap brings the tapped balloon in front of the others; tapping another moves that one in front', fakeAsync(() => {
    setup();
    wrapper('back').click();
    expect(z('back')).toBeGreaterThan(BUBBLE_BASE_Z);
    expect(z('back')).toBeGreaterThan(z('front'));

    wrapper('front').click();
    expect(z('front')).toBeGreaterThan(z('back'));
    expect(z('back')).toBeGreaterThan(0); // still above the balloons nobody tapped

    // Tapping the balloon in front again changes nothing.
    const before = z('front');
    wrapper('front').click();
    expect(z('front')).toBe(before);
  }));

  it('still tells the host about the tap', fakeAsync(() => {
    setup();
    const clicked: string[] = [];
    component.bubbleClick.subscribe((b) => clicked.push(b.id));
    wrapper('back').click();
    expect(clicked).toEqual(['back']);
  }));

  it('a balloon reached with the keyboard comes to the front too', fakeAsync(() => {
    setup();
    wrapper('back').dispatchEvent(new FocusEvent('focus'));
    expect(z('back')).toBeGreaterThan(z('front'));
  }));

  it('keeps the balloon in front when the balloons are rendered again (resize, fonts)', fakeAsync(() => {
    setup();
    wrapper('back').click();
    component.containerWidth = 360;
    component.ngOnChanges({ containerWidth: { currentValue: 360, previousValue: 400, firstChange: false, isFirstChange: () => false } });
    expect(z('back')).toBeGreaterThan(BUBBLE_BASE_Z);
    expect(z('front')).toBe(0);
  }));

  it('forgets balloons that are no longer shown (another panel)', fakeAsync(() => {
    setup();
    wrapper('back').click();
    component.bubbles = [caption('other', 'Next panel.', 0.1, 0.1)];
    component.renderAllBalloons();
    component.bubbles = BUBBLES;
    component.renderAllBalloons();
    expect(wrapper('back').style.zIndex).toBe('');
  }));

  it("lifts the balloon's footnote marks with it, above the balloon", fakeAsync(() => {
    setup(new Map([['back', [{ footnoteId: 'fn-1', label: '1', ariaLabel: 'Footnote 1' }]]]));
    const mark = (): HTMLElement => fixture.nativeElement.querySelector('.pw-fn-mark[data-bubble-id="back"]');
    expect(mark().style.zIndex).toBe('');
    wrapper('back').click();
    expect(Number(mark().style.zIndex)).toBe(z('back'));
    // Marks come after the balloons in the DOM: same level = on top.
    expect(wrapper('back').compareDocumentPosition(mark()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Marks drawn again (another footnote opened) keep the level.
    component.activeFootnoteId = 'fn-1';
    component.renderFootnoteMarks();
    expect(Number(mark().style.zIndex)).toBe(z('back'));
  }));
});
