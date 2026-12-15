import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { PanelBodyComponent } from './panel-body.component';
import { SpeechBubblesComponent } from '../overlays/speech-bubbles/speech-bubbles.component';
import { FootnoteMarksComponent } from '../overlays/footnote-marks/footnote-marks.component';
import { LayerRendererComponent } from '../layer-renderer/layer-renderer.component';
import { PanelBorderComponent } from '../panel-border/panel-border.component';
import { PanelAnimationDirective } from '../../directives/panel-animation.directive';
import { BubbleClockDirective } from '../../directives/bubble-clock.directive';
import { ManifestService } from '../../services/manifest.service';
import type { Panel, PanelWaveManifest } from '../../types';
import type { PanelFootnoteView } from '../../utils/footnote-view';
import type { ResolvedFootnote } from '../../utils/footnote-marks';

const panel = {
  id: 'p1',
  layers: [
    { id: 'bg', kind: 'image', assetId: 'img-1', z: 0 },
    { id: 'fg', kind: 'image', assetId: 'img-2', z: 1 },
  ],
  speechBubbles: [{ id: 'b1', text: { 'en-US': 'Hello.' }, shape: { x: 0.1, y: 0.1, w: 0.3, h: 0.15 } }],
  hotspots: [{ id: 'h1', shape: { type: 'rect', x: 0.6, y: 0.5, w: 0.2, h: 0.2 }, action: { type: 'goTo', to: 'p2' } }],
  accessibility: { alt: { 'en-US': 'A rainy street at night.' } },
} as unknown as Panel;

describe('PanelBodyComponent', () => {
  let fixture: ComponentFixture<PanelBodyComponent>;
  let body: PanelBodyComponent;

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const box = (): HTMLElement => host().querySelector('.pw-body-box') as HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PanelBodyComponent],
      providers: [provideHttpClient()],
    }).compileComponents();
    TestBed.inject(ManifestService).loadManifestFromObject({
      panelwave: { version: '1.20.0' },
      meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US'], default_locale: 'en-US' },
      assets: {
        catalog: [
          { id: 'img-1', category: 'image', alt: { 'en-US': 'Street' }, variants: [{ src: 'a.jpg', w: 2048, h: 1024 }] },
          { id: 'img-2', category: 'image', alt: { 'en-US': 'Rain' }, variants: [{ src: 'b.png', w: 2048, h: 1024 }] },
        ],
      },
      chapters: [{ id: 'c1', panels: { p1: panel }, graph: { entry: 'p1', edges: [] } }],
    } as unknown as PanelWaveManifest).subscribe();
    fixture = TestBed.createComponent(PanelBodyComponent);
    body = fixture.componentInstance;
    fixture.componentRef.setInput('panel', panel);
    fixture.componentRef.setInput('panelId', 'p1');
    // A 2:1 panel zoomed 2x into a 390 px strip: box 780 x 390, window 390 wide at x 195.
    fixture.componentRef.setInput('boxWidth', 780);
    fixture.componentRef.setInput('boxHeight', 390);
    fixture.componentRef.setInput('windowWidth', 390);
    fixture.componentRef.setInput('windowX', 195);
    fixture.componentRef.setInput('visible', { x: 0.25, y: 0, w: 0.5, h: 1 });
  });

  it('the host is the window; the box sits in it shifted by the window offset', () => {
    fixture.detectChanges();
    expect(host().style.width).toBe('390px');
    expect(host().style.height).toBe('390px');
    expect(box().style.width).toBe('780px');
    expect(box().style.height).toBe('390px');
    expect(box().style.transform).toBe('translateX(-195px)');
  });

  it('without a window the host is as wide as the box and nothing is shifted', () => {
    fixture.componentRef.setInput('windowWidth', 0);
    fixture.componentRef.setInput('windowX', 0);
    fixture.detectChanges();
    expect(host().style.width).toBe('780px');
    expect(box().style.transform).toBe('');
  });

  it('renders every layer with its alt text and the box as reference', () => {
    fixture.detectChanges();
    const layers = fixture.debugElement.queryAll(By.directive(LayerRendererComponent));
    expect(layers.length).toBe(2);
    // The main image carries the panel's description; other layers their asset alt.
    expect(layers[0].componentInstance.altText).toBe('A rainy street at night.');
    expect(layers[1].componentInstance.altText).toBe('Rain');
  });

  it('keeps balloons inside the window and letters them on the box', () => {
    fixture.detectChanges();
    const bubbles = fixture.debugElement.query(By.directive(SpeechBubblesComponent)).componentInstance as SpeechBubblesComponent;
    expect(bubbles.containerWidth).toBe(780);
    expect(bubbles.containerHeight).toBe(390);
    expect([bubbles.visibleX, bubbles.visibleY, bubbles.visibleW, bubbles.visibleH]).toEqual([0.25, 0, 0.5, 1]);
    expect(bubbles.readingScale).toBe(body.readingScale);
  });

  it('hides balloons with speech off and hotspots when not interactive', () => {
    fixture.componentRef.setInput('speechEnabled', false);
    fixture.componentRef.setInput('interactive', false);
    fixture.detectChanges();
    expect(host().querySelector('pw-speech-bubbles')).toBeNull();
    expect(host().querySelector('pw-hotspots-overlay')).toBeNull();
  });

  it('passes running to the clock and the animation; the current panel loads first', () => {
    fixture.detectChanges();
    const clock = fixture.debugElement.query(By.directive(BubbleClockDirective)).injector.get(BubbleClockDirective);
    const animation = fixture.debugElement.query(By.directive(PanelAnimationDirective)).injector.get(PanelAnimationDirective);
    expect(clock.pwBubbleClockRunning).toBeFalse();
    expect(animation.pwPanelAnimationRunning).toBeFalse();
    expect(fixture.debugElement.query(By.directive(LayerRendererComponent)).componentInstance.viewActive).toBeFalse();

    fixture.componentRef.setInput('running', true);
    fixture.detectChanges();
    expect(clock.pwBubbleClockRunning).toBeTrue();
    expect(animation.pwPanelAnimationRunning).toBeTrue();
    expect(fixture.debugElement.query(By.directive(LayerRendererComponent)).componentInstance.viewActive).toBeTrue();
  });

  it('a locked panel shows the placeholder instead of its content', () => {
    fixture.componentRef.setInput('locked', true);
    fixture.detectChanges();
    expect(host().querySelector('pw-locked-panel-placeholder')).not.toBeNull();
    expect(host().querySelector('pw-layer-renderer')).toBeNull();
    expect(host().querySelector('pw-speech-bubbles')).toBeNull();
  });

  it('a content warning blurs the panel until the reader shows it', () => {
    fixture.componentRef.setInput('running', true);
    fixture.componentRef.setInput('contentWarningText', 'Violence');
    fixture.componentRef.setInput('showText', 'Show');
    fixture.detectChanges();
    expect(box().classList).toContain('pw-body-box--warned');
    expect(host().querySelector('pw-hotspots-overlay')).toBeNull();
    const clock = fixture.debugElement.query(By.directive(BubbleClockDirective)).injector.get(BubbleClockDirective);
    expect(clock.pwBubbleClockRunning).toBeFalse();
    const button = host().querySelector('.pw-body-warning__show') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Show');

    button.click();
    fixture.detectChanges();
    expect(box().classList).not.toContain('pw-body-box--warned');
    expect(host().querySelector('.pw-body-warning')).toBeNull();
    expect(clock.pwBubbleClockRunning).toBeTrue();
  });

  it('draws the border around the window, in window px unless a frame size is given', () => {
    fixture.componentRef.setInput('border', { style: 'solid', color: '#000', thickness: 2, radius: 0 });
    fixture.detectChanges();
    const border = fixture.debugElement.query(By.directive(PanelBorderComponent)).componentInstance as PanelBorderComponent;
    expect([border.width, border.height]).toEqual([390, 390]);
    fixture.componentRef.setInput('borderFrame', { width: 780, height: 780 });
    fixture.detectChanges();
    expect([border.width, border.height]).toEqual([780, 780]);
    // Corner marks sit inside the line: 6 px + 2 frame px at half scale.
    expect(body.footnoteInset).toBe(7);
  });

  it('draws footnote marks off the balloons inside the window and reports a tap', () => {
    const note = {
      id: 'fn-1', number: 1, kind: 'note', citation: '', sourceName: '', locator: '', text: 'A note.', url: null, sourceId: null,
      place: { type: 'corner' }, fallbackPlace: { type: 'corner' },
    } as unknown as ResolvedFootnote;
    const view = { bubbles: null, others: [note] } as unknown as PanelFootnoteView;
    fixture.componentRef.setInput('footnotes', view);
    fixture.detectChanges();
    const marks = fixture.debugElement.query(By.directive(FootnoteMarksComponent)).componentInstance as FootnoteMarksComponent;
    expect(marks.notes).toEqual([note]);
    expect([marks.visibleX, marks.visibleW]).toEqual([0.25, 0.5]);

    const emitted: string[] = [];
    body.footnoteActivate.subscribe((id: string) => emitted.push(id));
    marks.footnoteActivate.emit('fn-1');
    expect(emitted).toEqual(['fn-1']);

    fixture.componentRef.setInput('interactive', false);
    fixture.detectChanges();
    marks.footnoteActivate.emit('fn-1');
    expect(emitted).toEqual(['fn-1']);
  });
});
