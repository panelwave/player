/**
 * Unit tests for ViewportComponent
 * Tests for Phases 1-5: Flexible positioning, rotation, focus, performance
 */

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { ViewportComponent, PerformanceMetrics } from './viewport.component';
import { LayerRendererComponent } from '../layer-renderer/layer-renderer.component';
import { SpeechBubblesComponent } from '../overlays/speech-bubbles/speech-bubbles.component';
import { ManifestService } from '../../services/manifest.service';
import { PreloadService } from '../../services/preload.service';
import { quantizeTargetWidth, selectImageVariantForWidth } from '../../utils/image-variant-utils';
import { PaywallService } from '../../services/paywall.service';
import type { Panel, Page, PanelPlacement, PanelWaveManifest } from '../../types';
import { loadReadingArrowsRuntime } from '../../utils/reading-arrows-loader';

describe('ViewportComponent', () => {
  let component: ViewportComponent;
  let fixture: ComponentFixture<ViewportComponent>;

  const mockPanel: Panel = {
    title: { 'en-US': 'Test Panel' },
    layers: [
      { kind: 'image', id: 'layer-1', assetId: 'img-1', z: 0 },
      { kind: 'text', id: 'layer-2', text: { 'en-US': 'Test' }, x: 100, y: 100, z: 1 },
    ],
  };

  const mockPage: Page = {
    id: 'page-1',
    title: { 'en-US': 'Test Page' },
    layout: {
      format: 'bigscreen-landscape',
      canvasSize: { width: 3840, height: 2160 },
      gridHelper: { cols: 12, rows: 8, visible: true, snapEnabled: true, snapDistance: 0.01 },
      placements: [
        { panelId: 'p1', x: 0.0, y: 0.0, w: 0.5, h: 0.5, z: 0, r: 0 },
        { panelId: 'p2', x: 0.5, y: 0.0, w: 0.5, h: 0.5, z: 1, r: 0 },
        { panelId: 'p3', x: 0.0, y: 0.5, w: 0.5, h: 0.5, z: 2, r: 45 },
      ],
    },
    readingOrder: ['p1', 'p2', 'p3'],
  };

  const mockPanels: Record<string, Panel> = {
    'p1': { title: { 'en-US': 'Panel 1' }, layers: [] },
    'p2': { title: { 'en-US': 'Panel 2' }, layers: [] },
    'p3': { title: { 'en-US': 'Panel 3' }, layers: [] },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ViewportComponent],
      providers: [provideHttpClient()],
    }).compileComponents();

    fixture = TestBed.createComponent(ViewportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  describe('Initialization', () => {
    it('should create', () => {
      expect(component).toBeTruthy();
    });

    it('should have default values', () => {
      expect(component.panel).toBeNull();
      expect(component.viewMode).toBe('panel');
      expect(component.locale).toBe('en-US');
      expect(component.panX).toBe(0);
      expect(component.panY).toBe(0);
      expect(component.zoom).toBe(1);
      expect(component.reducedMotion).toBe(false);
      expect(component.interactive).toBe(true);
    });
  });

  describe('Panel Rendering', () => {
    it('should render panel when provided', async () => {
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      await fixture.whenStable();

      const panelContainer = fixture.nativeElement.querySelector('.panel-container');
      expect(panelContainer).toBeTruthy();
    });

    it('should render all layers', async () => {
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      await fixture.whenStable();

      const layers = fixture.nativeElement.querySelectorAll('pw-layer-renderer');
      expect(layers.length).toBe(2);
    });

    it('should show no-panel message when panel is null', () => {
      component.panel = null;
      fixture.detectChanges();

      const noPanel = fixture.nativeElement.querySelector('.no-panel');
      expect(noPanel).toBeTruthy();
      expect(noPanel.textContent).toContain('No panel to display');
    });
  });

  describe('Implicit speech toggle (schema 1.3)', () => {
    const panelWithBubbles: Panel = {
      title: { 'en-US': 'Talkie' },
      layers: [],
      speechBubbles: [
        { id: 'b1', text: { 'en-US': 'Hi!' }, shape: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } },
      ],
    };

    it('renders speech bubbles while speech is enabled (default)', async () => {
      fixture.componentRef.setInput('panel', panelWithBubbles);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('pw-speech-bubbles')).toBeTruthy();
    });

    it('hides all speech bubbles when speech is disabled, without any per-bubble visibleIf', async () => {
      fixture.componentRef.setInput('panel', panelWithBubbles);
      fixture.componentRef.setInput('speechEnabled', false);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('pw-speech-bubbles')).toBeNull();
    });
  });

  describe('Hotspots overlay', () => {
    const panelWithHotspots: Panel = {
      title: { 'en-US': 'Clicky' },
      layers: [],
      hotspots: [
        {
          id: 'h1',
          shape: { type: 'rect', x: 0, y: 0, w: 0.5, h: 0.5 },
          label: { 'en-US': 'Go' },
          action: { type: 'goTo', to: 'p2' },
        },
      ],
    };

    it('renders the hotspots overlay in panel view when hotspots exist', async () => {
      fixture.componentRef.setInput('panel', panelWithHotspots);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('pw-hotspots-overlay')).toBeTruthy();
    });

    it('renders no overlay when the panel has no hotspots', async () => {
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('pw-hotspots-overlay')).toBeNull();
    });

    it('renders no overlay when not interactive', async () => {
      fixture.componentRef.setInput('panel', panelWithHotspots);
      fixture.componentRef.setInput('interactive', false);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(fixture.nativeElement.querySelector('pw-hotspots-overlay')).toBeNull();
    });

    it('emits deadClick with normalized coordinates for a click on the panel container', async () => {
      fixture.componentRef.setInput('panel', panelWithHotspots);
      fixture.detectChanges();
      await fixture.whenStable();

      const spy = jasmine.createSpy();
      component.deadClick.subscribe(spy);

      const container: HTMLElement = fixture.nativeElement.querySelector('.panel-container');
      const r = container.getBoundingClientRect();
      container.dispatchEvent(
        new MouseEvent('click', {
          clientX: r.left + r.width * 0.75,
          clientY: r.top + r.height * 0.25,
          bubbles: true,
        })
      );

      expect(spy).toHaveBeenCalled();
      const evt = spy.calls.mostRecent().args[0];
      expect(evt.x).toBeCloseTo(0.75, 1);
      expect(evt.y).toBeCloseTo(0.25, 1);
    });

    it('re-emits hotspot activation with the current panel id', () => {
      const spy = jasmine.createSpy();
      component.hotspotActivate.subscribe(spy);

      component.onHotspotActivate(
        { hotspot: panelWithHotspots.hotspots![0], x: 0.2, y: 0.3 },
        'panel-9'
      );

      expect(spy).toHaveBeenCalledWith({
        hotspot: panelWithHotspots.hotspots![0],
        x: 0.2,
        y: 0.3,
        panelId: 'panel-9',
      });
    });
  });

  describe('Transform', () => {
    it('should generate correct transform style', () => {
      component.panX = 10;
      component.panY = 20;
      component.zoom = 1.5;

      const transform = component.getTransformStyle();
      // First translate centers the panel, then pan/zoom apply
      expect(transform).toBe('translate(-50%, -50%) translate(10px, 20px) scale(1.5)');
    });

    it('should return centered identity transform in reduced motion mode', () => {
      component.reducedMotion = true;
      component.panX = 10;
      component.panY = 20;
      component.zoom = 1.5;

      const transform = component.getTransformStyle();
      expect(transform).toBe('translate(-50%, -50%) scale(1)');
    });

    describe('focus rect placement (formatViews.minimalFocusRect)', () => {
      const phonePanel: Panel = {
        ...mockPanel,
        formatViews: { 'mobile-portrait': { minimalFocusRect: { x: 0.65, y: 0.1, w: 0.2, h: 0.8 } } },
      };

      /** Render the panel in panel view inside a phone-sized host. */
      const renderOnPhone = (panel: Panel): void => {
        const host = fixture.nativeElement as HTMLElement;
        host.style.cssText = 'display:block; position:relative; width:400px; height:800px;';
        fixture.componentRef.setInput('viewMode', 'panel');
        fixture.componentRef.setInput('panel', panel);
        fixture.componentRef.setInput('currentPanelId', 'p1');
        fixture.detectChanges();
        component.updateFocusTransform();
      };

      it('centers the crop on the focus rect when the panel is wider than the screen', () => {
        renderOnPhone(phonePanel);
        // Compact host (400 × 800): the 16:9 panel is enlarged so the focus rect
        // (20 % × 80 %) fills the screen → 1778 × 1000 px box; rect centre at
        // 75 %: 444.5 px right of the middle.
        expect(component.getTransformStyle()).toBe('translate(-50%, -50%) translate(-444.5px, 0px) scale(1)');
      });

      it('keeps the panel centered without a focus rect', () => {
        renderOnPhone(mockPanel);
        expect(component.getTransformStyle()).toBe('translate(-50%, -50%) translate(0px, 0px) scale(1)');
      });

      it('applies the placement in reduced-motion mode too (it is a resting position, not motion)', () => {
        renderOnPhone(phonePanel);
        component.reducedMotion = true;
        expect(component.getTransformStyle()).toBe('translate(-50%, -50%) translate(-444.5px, 0px) scale(1)');
      });

      it('adds pan and zoom on top of the placement', () => {
        renderOnPhone(phonePanel);
        component.panX = 10;
        component.panY = 20;
        component.zoom = 1.5;
        expect(component.getTransformStyle()).toBe('translate(-50%, -50%) translate(-434.5px, 20px) scale(1.5)');
      });

      it('does not apply in page view', () => {
        renderOnPhone(phonePanel);
        fixture.componentRef.setInput('viewMode', 'page');
        fixture.detectChanges();
        component.updateFocusTransform();
        expect(component.getTransformStyle()).toBe('translate(-50%, -50%) translate(0px, 0px) scale(1)');
      });
    });

    it('should reset transform', () => {
      spyOn(component.transformChange, 'emit');

      component.resetTransform();

      expect(component.transformChange.emit).toHaveBeenCalledWith({
        panX: 0,
        panY: 0,
        zoom: 1,
      });
    });
  });

  describe('View Mode', () => {
    it('should return correct class for panel view', () => {
      component.viewMode = 'panel';
      expect(component.getViewModeClass()).toBe('viewport-panel');
    });

    it('should return correct class for page view', () => {
      component.viewMode = 'page';
      expect(component.getViewModeClass()).toBe('viewport-page');
    });
  });

  describe('page fit and lettering scale', () => {
    const hostWidth = (w: number, h = 844) =>
      spyOn(fixture.nativeElement as HTMLElement, 'getBoundingClientRect').and.returnValue({ width: w, height: h } as DOMRect);
    const onePanelPage: Page = {
      id: 'm1',
      layout: { format: 'mobile-portrait', placements: [{ panelId: 'p1', x: 0.04, y: 0.3, w: 0.92, h: 0.35, z: 0 }] },
      readingOrder: ['p1'],
    } as Page;

    it('phones: fits the box of the page panels (no page margins, no letterbox)', () => {
      hostWidth(390);
      component.page = onePanelPage;
      const fit = component.pageFit;
      expect([fit.x, fit.y, fit.w, fit.h].map((v) => Math.round(v * 1000) / 1000)).toEqual([0.04, 0.3, 0.92, 0.35]);
      expect(component.stageAspect).toBeCloseTo(component.pageAspect * 0.92 / 0.35, 5);
    });

    it('wider screens: the whole page, as designed', () => {
      hostWidth(1440, 900);
      component.page = onePanelPage;
      expect(component.pageFit).toEqual({ x: 0, y: 0, w: 1, h: 1 });
      expect(component.stageAspect).toBeCloseTo(component.pageAspect, 5);
    });

    // Schema 1.13 framed placements: sample 18's square frame at the page's left
    // edge, zoomed 2× into the right half of a 16:9 image (box starts left of the page)
    const framed = {
      panelId: 'p1', x: -1.2778, y: -0.1468, w: 1.7778, h: 0.7071, vx: 0.71875, vy: 0.25, vw: 0.28125, vh: 0.5,
    } as PanelPlacement;

    it('phones: fits the frames of framed placements, not their image boxes', () => {
      hostWidth(390);
      component.page = { id: 'm2', layout: { format: 'mobile-portrait', placements: [framed] }, readingOrder: ['p1'] } as Page;
      const fit = component.pageFit;
      expect([fit.x, fit.y, fit.w, fit.h].map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0.03, 0.5, 0.354]);
    });

    it('page view positions the frame and puts the image box inside it (independent of the host width)', () => {
      const frame = component.frameOf(framed);
      expect(Math.round(frame.x * 1000) / 1000).toBe(0);
      expect(Math.round(frame.w * 1000) / 1000).toBe(0.5);
      expect(component.panelBoxStyle(framed)).toEqual({ left: '-255.556%', top: '-50%', width: '355.556%', height: '200%' });
      expect(component.panelBoxStyle({ panelId: 'p2', x: 0.1, y: 0.1, w: 0.5, h: 0.5 })).toEqual({ left: '0%', top: '0%', width: '100%', height: '100%' });
      // Bubbles, hotspots and image variants stay normalized to the BOX (no page canvas mounted here → 0)
      expect(component.getPagePanelWidth(framed)).toBe(0);
    });

    it('page view hands the frame to the balloons, so they stay inside the visible part of the box', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('speechEnabled', true);
      fixture.componentRef.setInput('panels', {
        p1: { title: { 'en-US': 'Panel 1' }, layers: [],
          speechBubbles: [{ id: 'b1', text: { 'en-US': 'Hi' }, shape: { x: 0.8, y: 0.3, w: 0.1, h: 0.1 } }] } as unknown as Panel,
      });
      fixture.componentRef.setInput('page', { id: 'm2', layout: { format: 'mobile-portrait', placements: [framed] }, readingOrder: ['p1'] } as Page);
      fixture.detectChanges();
      const bubbles = fixture.debugElement.query(By.directive(SpeechBubblesComponent)).componentInstance as SpeechBubblesComponent;
      expect([bubbles.visibleX, bubbles.visibleY, bubbles.visibleW, bubbles.visibleH]).toEqual([0.71875, 0.25, 0.28125, 0.5]);
    });

    it('tags the page canvas and itself with the page\'s reading text size (schema 1.16)', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage); // bigscreen-landscape 3840 × 2160
      fixture.detectChanges();
      const canvas = fixture.nativeElement.querySelector('.pt-frame .page-canvas') as HTMLElement;
      expect(canvas.getAttribute('data-pw-reading-px')).toBe('40');
      expect(canvas.getAttribute('data-pw-frame-w')).toBe('3840');
      expect(canvas.getAttribute('data-pw-frame-h')).toBe('2160');
      expect((fixture.nativeElement as HTMLElement).getAttribute('data-pw-reading-px')).toBe('40');
      expect(component.readingFrameOf(onePanelPage)).toEqual({ px: 16, width: 375, height: 667 });
      expect(component.readingFrameOf(null)).toBeNull();
    });

    it('page view letters paper pages (A4, US Letter) at a lower floor: 7 px instead of 9', () => {
      expect(component.pageMinLetteringPx({ id: 'a', layout: { format: 'a4-portrait', placements: [] } } as unknown as Page)).toBe(7);
      expect(component.pageMinLetteringPx({ id: 'b', layout: { format: 'us-landscape', placements: [] } } as unknown as Page)).toBe(7);
      expect(component.pageMinLetteringPx(mockPage)).toBe(9); // bigscreen
      expect(component.pageMinLetteringPx(onePanelPage)).toBe(9); // phone
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('speechEnabled', true);
      fixture.componentRef.setInput('panels', {
        p1: { title: { 'en-US': 'P' }, layers: [], speechBubbles: [{ id: 'b1', text: { 'en-US': 'Hi' }, shape: { x: 0.4, y: 0.3, w: 0.1, h: 0.1 } }] } as unknown as Panel,
      });
      fixture.componentRef.setInput('page', { id: 'a4', layout: { format: 'a4-portrait', placements: [{ panelId: 'p1', x: 0.1, y: 0.1, w: 0.8, h: 0.4 }] }, readingOrder: ['p1'] } as unknown as Page);
      fixture.detectChanges();
      const bubbles = fixture.debugElement.query(By.directive(SpeechBubblesComponent)).componentInstance as SpeechBubblesComponent;
      expect(bubbles.minLetteringPx).toBe(7);
    });

    it('hit tests and culling use the frame, not the box', () => {
      // 1000 × 1000 canvas: the frame spans x 0 … 500, y 30 … 383.6
      expect(component.isPointInRotatedPanel({ x: 250, y: 200 }, framed, 1000, 1000)).toBeTrue();
      expect(component.isPointInRotatedPanel({ x: 700, y: 200 }, framed, 1000, 1000)).toBeFalse();
      expect(component.isPointInRotatedPanel({ x: 250, y: 10 }, framed, 1000, 1000)).toBeFalse();
    });

    it('page view letters at page height / 1123, never above the screen-height scale', () => {
      hostWidth(390, 844);
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', onePanelPage);
      fixture.detectChanges();
      const canvas = fixture.nativeElement.querySelector('.pt-frame .page-canvas') as HTMLElement;
      const pageHeight = spyOnProperty(canvas, 'clientHeight', 'get').and.returnValue(600);
      expect(component.getReadingScale()).toBeCloseTo(600 / 1123, 5);
      pageHeight.and.returnValue(2000); // a page taller than the screen: capped at the screen scale
      expect(component.getReadingScale()).toBeCloseTo(844 / 1123, 5);
    });

    it('page-view panels all letter at the page\'s uniform scale (a full-width landscape panel\'s artwork scale), like the editor', () => {
      hostWidth(2560, 1300);
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', onePanelPage);
      fixture.detectChanges();
      const canvas = fixture.nativeElement.querySelector('.pt-frame .page-canvas') as HTMLElement;
      const pageWidth = spyOnProperty(canvas, 'clientWidth', 'get').and.returnValue(794);
      // An A4 page: 0.75 × 794 × 9/16 / 1123 ≈ 0.30 — a page-high panel and a small one alike.
      expect(component.getPageReadingScale({ panelId: 'p1', x: 0, y: 0, w: 1, h: 1, z: 0 })).toBeCloseTo(0.75 * 794 * 9 / 16 / 1123, 5);
      expect(component.getPageReadingScale({ panelId: 'p1', x: 0, y: 0, w: 0.25, h: 1 / 3, z: 0 })).toBeCloseTo(0.75 * 794 * 9 / 16 / 1123, 5);
      // A Bigscreen page letters at 0.6 × 2160 / 1123 ≈ 1.15 (pages wider than
      // Desktop ease to the 0.6 share), just under this 1300 px screen's 1.16.
      pageWidth.and.returnValue(3840);
      expect(component.getPageReadingScale({ panelId: 'p1', x: 0, y: 0, w: 1, h: 1, z: 0 })).toBeCloseTo(0.6 * 2160 / 1123, 5);
      // A page far larger than the screen: never above the screen scale.
      pageWidth.and.returnValue(7680);
      expect(component.getPageReadingScale({ panelId: 'p1', x: 0, y: 0, w: 1, h: 1, z: 0 })).toBeCloseTo(1300 / 1123, 5);
    });

    it('panel view letters proportionally to the panel box (the artwork as shown)', () => {
      component.viewMode = 'panel';
      const width = spyOn(component, 'getContainerWidth');
      const height = spyOn(component, 'getContainerHeight');
      // 16:9 artwork filling a 16:9 screen: the screen-height scale.
      width.and.returnValue(1920);
      height.and.returnValue(1080);
      expect(component.getPanelReadingScale()).toBeCloseTo(1080 / 1123, 5);
      // The same panel in a narrow window: balloons shrink with the artwork.
      width.and.returnValue(960);
      height.and.returnValue(540);
      expect(component.getPanelReadingScale()).toBeCloseTo(540 / 1123, 5);
      // A panorama counts as 16:9 tall.
      width.and.returnValue(1920);
      height.and.returnValue(480);
      expect(component.getPanelReadingScale()).toBeCloseTo(1080 / 1123, 5);
      // The page-view scale still follows the host box.
      hostWidth(390, 844);
      expect(component.getReadingScale()).toBeCloseTo(844 / 1123, 5);
    });
  });

  describe('page view placeholders (choices)', () => {
    it('shows a hidden panel as a grey placeholder, without its content and out of the tab order', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.componentRef.setInput('hiddenPanelIds', new Set(['p2']));
      fixture.detectChanges();

      const hidden = fixture.nativeElement.querySelector('[data-panel-id="p2"]') as HTMLElement;
      expect(hidden.querySelector('.branch-placeholder')).not.toBeNull();
      expect(hidden.querySelector('.panel-content')).toBeNull();
      expect(hidden.getAttribute('aria-hidden')).toBe('true');
      expect(hidden.getAttribute('tabindex')).toBeNull();

      const shown = fixture.nativeElement.querySelector('[data-panel-id="p1"]') as HTMLElement;
      expect(shown.querySelector('.branch-placeholder')).toBeNull();
      expect(shown.querySelector('.panel-content')).not.toBeNull();
    });
  });

  describe('reading arrows (schema 1.23)', () => {
    const pageWithArrows: Page = { ...mockPage, id: 'with-arrows', readingArrows: [{ from: 'p1' }, { from: 'p2' }] };
    const drawn = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<SVGPathElement>('.pt-frame pw-reading-arrows path'));

    // The engine is a chunk of its own: with it there, arrows are drawn at once.
    beforeAll(() => loadReadingArrowsRuntime());

    function show(inputs: Record<string, unknown> = {}): void {
      const host = fixture.nativeElement as HTMLElement;
      host.style.display = 'block';
      host.style.width = '1280px';
      host.style.height = '720px';
      for (const [name, value] of Object.entries({ viewMode: 'page', panels: mockPanels, page: pageWithArrows, ...inputs })) {
        fixture.componentRef.setInput(name, value);
      }
      fixture.detectChanges();
    }

    it('draws them on the page, in page view only', () => {
      show();
      expect(drawn().length).toBe(2);
      expect((fixture.nativeElement as HTMLElement).querySelector('.page-canvas > pw-reading-arrows')).not.toBeNull();

      show({ viewMode: 'panel', panel: mockPanel, currentPanelId: 'p1' });
      expect((fixture.nativeElement as HTMLElement).querySelector('pw-reading-arrows')).toBeNull();
    });

    it("takes the look from the work's typography settings", () => {
      spyOn(TestBed.inject(ManifestService), 'getManifest').and.returnValue({
        settings: { typography: { reading_arrow_style: { color: '#ff0000' } } },
      } as unknown as PanelWaveManifest);
      show();
      expect(drawn()[0].getAttribute('fill')).toBe('#ff0000');
    });

    it("follows the reader's choices", () => {
      show({ hiddenPanelIds: new Set(['p2']) });
      expect(drawn().length).toBe(0);
      show({ hiddenPanelIds: new Set(['p2']), unchosenPanelIds: new Set(['p2']) });
      expect(drawn().length).toBe(1);
    });

    it('keeps the arrows on the leaving page', () => {
      show({ page: { ...pageWithArrows, transitions: { out: { type: 'slide', dir: 'left', durationMs: 300 } } } });
      show({ page: mockPage });
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('.pt-frame-leave pw-reading-arrows path').length).toBe(2);
      expect(drawn().length).toBe(0);
    });

    it('are never shorter than 14 px on screen, and keep their printed size in print', () => {
      // A big screen page (3840 px) on a 320 px wide phone: 3.5 % of 2160 = 75.6 frame px would be 6.3 px.
      const host = fixture.nativeElement as HTMLElement;
      show();
      host.style.width = '320px';
      host.style.height = '640px';
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      const scale = host.querySelector('.pt-frame .page-canvas')!.getBoundingClientRect().width / 3840;
      expect(scale).toBeCloseTo(320 / 3840, 3);
      expect(component.arrowMinLength(pageWithArrows) * scale).toBeCloseTo(14, 1);

      document.documentElement.classList.add('pw-print');
      try {
        expect(component.arrowMinLength(pageWithArrows)).toBe(0);
      } finally {
        document.documentElement.classList.remove('pw-print');
      }
    });
  });

  describe('Double-click and page-view arrows', () => {
    it('emits the double-clicked panel in page view', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      const emitted: (string | null)[] = [];
      component.panelDoubleClick.subscribe((id) => emitted.push(id));

      const panel = fixture.nativeElement.querySelector('[data-panel-id="p2"]') as HTMLElement;
      panel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(emitted).toEqual(['p2']);
    });

    it('emits the current panel in panel view', () => {
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.detectChanges();
      const emitted: (string | null)[] = [];
      component.panelDoubleClick.subscribe((id) => emitted.push(id));

      (fixture.nativeElement.querySelector('.viewport-container') as HTMLElement)
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(emitted).toEqual(['p1']);
    });

    describe('double tap (touch)', () => {
      const touchAt = (el: Element, x: number, y: number) =>
        new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
      const touchStart = (el: Element, x: number, y: number) => {
        const t = touchAt(el, x, y);
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
      };
      const touchEnd = (el: Element, x: number, y: number) => {
        const t = touchAt(el, x, y);
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
      };
      const tap = (el: Element, x = 40, y = 40) => {
        touchStart(el, x, y);
        touchEnd(el, x, y);
      };
      let emitted: (string | null)[];

      function pageView(): HTMLElement {
        fixture.componentRef.setInput('viewMode', 'page');
        fixture.componentRef.setInput('panels', mockPanels);
        fixture.componentRef.setInput('page', mockPage);
        fixture.detectChanges();
        emitted = [];
        component.panelDoubleClick.subscribe((id) => emitted.push(id));
        return fixture.nativeElement.querySelector('[data-panel-id="p2"]') as HTMLElement;
      }

      it('opens the double-tapped panel in page view', () => {
        const panel = pageView();
        tap(panel);
        expect(emitted).toEqual([]);
        tap(panel, 44, 38);
        expect(emitted).toEqual(['p2']);
      });

      it('ignores the dblclick the browser may send after a handled double tap', () => {
        const panel = pageView();
        tap(panel);
        tap(panel);
        panel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        expect(emitted).toEqual(['p2']);
      });

      it('goes back to the page on a double tap in panel view', () => {
        fixture.componentRef.setInput('panel', mockPanel);
        fixture.componentRef.setInput('currentPanelId', 'p1');
        fixture.detectChanges();
        emitted = [];
        component.panelDoubleClick.subscribe((id) => emitted.push(id));
        const container = fixture.nativeElement.querySelector('.viewport-container') as HTMLElement;
        tap(container);
        tap(container);
        expect(emitted).toEqual(['p1']);
      });

      it('does not count taps far apart, or a drag, as a double tap', () => {
        const panel = pageView();
        tap(panel, 10, 10);
        tap(panel, 200, 10);
        expect(emitted).toEqual([]);

        tap(panel);
        touchStart(panel, 40, 40);
        touchEnd(panel, 90, 40);
        expect(emitted).toEqual([]);
      });

      it('does not count taps after a pinch as a double tap', () => {
        const panel = pageView();
        tap(panel);
        const a = touchAt(panel, 40, 40);
        const b = touchAt(panel, 120, 40);
        panel.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [a, b], changedTouches: [b] }));
        panel.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [a], changedTouches: [b] }));
        panel.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [a] }));
        expect(emitted).toEqual([]);
      });
    });

    it('shows the previous / next arrows at the edges in page view', () => {
      const host = fixture.nativeElement as HTMLElement;
      host.style.display = 'block';
      host.style.width = '800px';
      host.style.height = '600px';
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      const container = fixture.nativeElement.querySelector('.viewport-container') as HTMLElement;
      const rect = container.getBoundingClientRect();

      container.dispatchEvent(new MouseEvent('mousemove', { clientX: rect.left + 2, clientY: rect.top + 10 }));
      fixture.detectChanges();
      const left = fixture.nativeElement.querySelector('.nav-arrow-left') as HTMLElement;
      expect(left).toBeTruthy();
      expect(left.getAttribute('aria-label')).toBe('Previous page');

      const next = jasmine.createSpy('next');
      component.navigateNext.subscribe(next);
      container.dispatchEvent(new MouseEvent('mousemove', { clientX: rect.right - 2, clientY: rect.top + 10 }));
      fixture.detectChanges();
      (fixture.nativeElement.querySelector('.nav-arrow-right') as HTMLElement).click();
      expect(next).toHaveBeenCalled();
    });
  });

  describe('Page background color', () => {
    const container = (): HTMLElement =>
      fixture.nativeElement.querySelector('.viewport-container') as HTMLElement;

    it('paints the page canvas and the frame around it in the page color (page view)', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', { ...mockPage, visual: { background_color: '#ffffff' } });
      fixture.detectChanges();

      const canvas = fixture.nativeElement.querySelector('.page-canvas') as HTMLElement;
      expect(canvas.style.backgroundColor).toBe('rgb(255, 255, 255)');
      expect(container().style.backgroundColor).toBe('rgb(255, 255, 255)');
    });

    it('frames the panel in the color the host resolved for its page (panel view)', () => {
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.componentRef.setInput('pageBackground', '#000000');
      fixture.detectChanges();
      expect(container().style.backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('falls back to the work default page color', () => {
      const manifestService = TestBed.inject(ManifestService);
      spyOn(manifestService, 'getManifest').and.returnValue({
        settings: { typography: { default_page_bg_color: '#FFF8E1' } },
      } as unknown as PanelWaveManifest);
      expect(component.pageBackgroundOf(mockPage)).toBe('#FFF8E1');
      expect(component.pageBackgroundOf({ ...mockPage, visual: { background_color: '#123456' } })).toBe('#123456');
    });
  });

  describe('Mouse Interactions - Pan', () => {
    it('should start dragging on mouse down', () => {
      const event = new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 50 });

      component.onMouseDown(event);

      expect(component.isDragging).toBe(true);
      expect(component.dragStartX).toBe(100);
      expect(component.dragStartY).toBe(50);
    });

    it('should not start dragging on right click', () => {
      const event = new MouseEvent('mousedown', { button: 2, clientX: 100, clientY: 50 });

      component.onMouseDown(event);

      expect(component.isDragging).toBe(false);
    });

    it('should emit transform change on mouse move while dragging', () => {
      spyOn(component.transformChange, 'emit');

      component.isDragging = true;
      component.dragStartX = 100;
      component.dragStartY = 100;
      component.lastPanX = 0;
      component.lastPanY = 0;

      const event = new MouseEvent('mousemove', { clientX: 150, clientY: 120 });
      component.onMouseMove(event);

      expect(component.transformChange.emit).toHaveBeenCalledWith({
        panX: 50,
        panY: 20,
        zoom: 1,
      });
    });

    it('should not emit on mouse move when not dragging', () => {
      spyOn(component.transformChange, 'emit');

      component.isDragging = false;
      const event = new MouseEvent('mousemove', { clientX: 150, clientY: 120 });
      component.onMouseMove(event);

      expect(component.transformChange.emit).not.toHaveBeenCalled();
    });

    it('should stop dragging on mouse up', () => {
      component.isDragging = true;
      const event = new MouseEvent('mouseup');
      component.onMouseUp(event);
      expect(component.isDragging).toBe(false);
    });
  });

  describe('Mouse Interactions - Zoom', () => {
    it('should emit zoom change on wheel with ctrl', () => {
      spyOn(component.transformChange, 'emit');

      component.zoom = 1;
      const event = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true });
      spyOn(event, 'preventDefault');

      component.onWheel(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.transformChange.emit).toHaveBeenCalled();

      const call = (component.transformChange.emit as jasmine.Spy).calls.mostRecent().args[0];
      expect(call.zoom).toBeGreaterThan(1);
    });

    it('should not zoom without ctrl key', () => {
      spyOn(component.transformChange, 'emit');

      const event = new WheelEvent('wheel', { deltaY: -100, ctrlKey: false });
      component.onWheel(event);

      expect(component.transformChange.emit).not.toHaveBeenCalled();
    });

    it('should clamp zoom between 0.1 and 5', () => {
      spyOn(component.transformChange, 'emit');

      // Test max zoom
      component.zoom = 5;
      const eventUp = new WheelEvent('wheel', { deltaY: -1000, ctrlKey: true });
      component.onWheel(eventUp);

      let call = (component.transformChange.emit as jasmine.Spy).calls.mostRecent().args[0];
      expect(call.zoom).toBeLessThanOrEqual(5);

      // Test min zoom
      component.zoom = 0.1;
      const eventDown = new WheelEvent('wheel', { deltaY: 1000, ctrlKey: true });
      component.onWheel(eventDown);

      call = (component.transformChange.emit as jasmine.Spy).calls.mostRecent().args[0];
      expect(call.zoom).toBeGreaterThanOrEqual(0.1);
    });
  });

  describe('Click Events', () => {
    it('should emit viewport click with coordinates', () => {
      spyOn(component.viewportClick, 'emit');

      const container = fixture.nativeElement.querySelector('.viewport-container');
      const rect = { left: 10, top: 20 } as DOMRect;
      spyOn(container, 'getBoundingClientRect').and.returnValue(rect);

      const event = new MouseEvent('click', { clientX: 50, clientY: 70 });
      Object.defineProperty(event, 'currentTarget', { value: container, configurable: true });

      component.onViewportClick(event);

      expect(component.viewportClick.emit).toHaveBeenCalledWith({ x: 40, y: 50 });
    });
  });

  describe('Lifecycle', () => {
    it('should reset transform when panel changes', () => {
      spyOn(component, 'resetTransform');

      component.ngOnChanges({
        panel: {
          currentValue: mockPanel,
          previousValue: null,
          firstChange: false,
          isFirstChange: () => false,
        },
      });

      expect(component.resetTransform).toHaveBeenCalled();
    });

    it('should not reset transform when panel is same', () => {
      spyOn(component, 'resetTransform');

      component.ngOnChanges({
        panel: {
          currentValue: mockPanel,
          previousValue: mockPanel,
          firstChange: false,
          isFirstChange: () => false,
        },
      });

      expect(component.resetTransform).not.toHaveBeenCalled();
    });
  });

  describe('Panel-change transitions (manifest edge transitions)', () => {
    const otherPanel: Panel = { title: { 'en-US': 'Other Panel' }, layers: [] };

    const panelChange = (previousValue: Panel | null, currentValue: Panel | null) => ({
      panel: {
        currentValue,
        previousValue,
        firstChange: false,
        isFirstChange: () => false,
      },
      currentPanelId: {
        currentValue: 'p-new',
        previousValue: 'p-old',
        firstChange: false,
        isFirstChange: () => false,
      },
    });

    describe('getTransitionAnimationClasses', () => {
      it('should map fade and zoom to enter-only animations', () => {
        expect(component.getTransitionAnimationClasses({ type: 'fade' }))
          .toEqual({ enter: 't-fade-in', leave: '' });
        expect(component.getTransitionAnimationClasses({ type: 'zoom' }))
          .toEqual({ enter: 't-zoom-in', leave: '' });
      });

      it('should move both panels for slide/push (dir = direction of motion)', () => {
        expect(component.getTransitionAnimationClasses({ type: 'slide', dir: 'left' }))
          .toEqual({ enter: 't-from-right', leave: 't-to-left' });
        expect(component.getTransitionAnimationClasses({ type: 'push', dir: 'right' }))
          .toEqual({ enter: 't-from-left', leave: 't-to-right' });
        expect(component.getTransitionAnimationClasses({ type: 'slide', dir: 'up' }))
          .toEqual({ enter: 't-from-bottom', leave: 't-to-top' });
        expect(component.getTransitionAnimationClasses({ type: 'slide', dir: 'down' }))
          .toEqual({ enter: 't-from-top', leave: 't-to-bottom' });
      });

      it('should default the slide direction to left', () => {
        expect(component.getTransitionAnimationClasses({ type: 'slide' }))
          .toEqual({ enter: 't-from-right', leave: 't-to-left' });
      });

      it('should slide the new panel over a static old one for cover', () => {
        expect(component.getTransitionAnimationClasses({ type: 'cover', dir: 'left' }))
          .toEqual({ enter: 't-from-right', leave: '' });
      });

      it('should return null for cut, none, and missing transitions', () => {
        expect(component.getTransitionAnimationClasses({ type: 'cut' })).toBeNull();
        expect(component.getTransitionAnimationClasses({ type: 'none' })).toBeNull();
        expect(component.getTransitionAnimationClasses(null)).toBeNull();
        expect(component.getTransitionAnimationClasses(undefined)).toBeNull();
      });
    });

    describe('transition lifecycle', () => {
      beforeEach(() => {
        jasmine.clock().install();
      });

      afterEach(() => {
        jasmine.clock().uninstall();
      });

      it('should keep the outgoing panel in the leave frame for the transition duration', () => {
        component.transition = { type: 'slide', dir: 'left', durationMs: 250, easing: 'ease-out' };
        component.panel = otherPanel;
        component.ngOnChanges(panelChange(mockPanel, otherPanel));

        expect(component.leavingPanel).toBe(mockPanel);
        expect(component.leavingPanelId).toBe('p-old');
        expect(component.enterAnimationClass).toBe('t-from-right');
        expect(component.leaveAnimationClass).toBe('t-to-left');
        expect(component.transitionDuration).toBe('250ms');
        expect(component.transitionEasing).toBe('ease-out');

        jasmine.clock().tick(251);

        expect(component.leavingPanel).toBeNull();
        expect(component.enterAnimationClass).toBe('');
        expect(component.leaveAnimationClass).toBe('');
      });

      it('should default duration to 400ms and easing to ease', () => {
        component.transition = { type: 'fade' };
        component.ngOnChanges(panelChange(mockPanel, otherPanel));

        expect(component.transitionDuration).toBe('400ms');
        expect(component.transitionEasing).toBe('ease');
      });

      it('should swap instantly without a transition', () => {
        component.transition = null;
        component.ngOnChanges(panelChange(mockPanel, otherPanel));

        expect(component.leavingPanel).toBeNull();
        expect(component.enterAnimationClass).toBe('');
      });

      it('should swap instantly for cut transitions', () => {
        component.transition = { type: 'cut' };
        component.ngOnChanges(panelChange(mockPanel, otherPanel));

        expect(component.leavingPanel).toBeNull();
      });

      it('should swap instantly under reduced motion', () => {
        component.reducedMotion = true;
        component.transition = { type: 'slide', dir: 'left' };
        component.ngOnChanges(panelChange(mockPanel, otherPanel));

        expect(component.leavingPanel).toBeNull();
      });

      it('should not animate the very first panel (no previous value)', () => {
        component.transition = { type: 'fade' };
        component.ngOnChanges(panelChange(null, mockPanel));

        expect(component.leavingPanel).toBeNull();
      });

      it('should replace a running transition when navigating again mid-flight', () => {
        component.transition = { type: 'slide', dir: 'left', durationMs: 300 };
        component.ngOnChanges(panelChange(mockPanel, otherPanel));
        expect(component.leavingPanel).toBe(mockPanel);

        jasmine.clock().tick(150);
        component.ngOnChanges(panelChange(otherPanel, mockPanel));
        expect(component.leavingPanel).toBe(otherPanel);

        jasmine.clock().tick(301);
        expect(component.leavingPanel).toBeNull();
      });

      it('should render the leave frame while a transition runs', () => {
        fixture.componentRef.setInput('panel', mockPanel);
        fixture.componentRef.setInput('currentPanelId', 'p-old');
        fixture.detectChanges();

        fixture.componentRef.setInput('transition', { type: 'push', dir: 'left', durationMs: 300 });
        fixture.componentRef.setInput('panel', otherPanel);
        fixture.componentRef.setInput('currentPanelId', 'p-new');
        fixture.detectChanges();

        const leaveFrame = fixture.nativeElement.querySelector('.t-frame-leave');
        expect(leaveFrame).toBeTruthy();
        expect(leaveFrame.className).toContain('t-to-left');
        expect(component.leavingPanelId).toBe('p-old');

        const enterFrame = fixture.nativeElement.querySelector('.t-frame');
        expect(enterFrame.className).toContain('t-from-right');

        jasmine.clock().tick(301);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.t-frame-leave')).toBeFalsy();
      });
    });
  });

  describe('Page-change transitions (Page.transitions in/out)', () => {
    const pageA: Page = {
      ...mockPage,
      id: 'page-a',
      transitions: { out: { type: 'slide', dir: 'left', durationMs: 300, easing: 'ease-in' } },
    };
    const pageB: Page = {
      ...mockPage,
      id: 'page-b',
      transitions: { in: { type: 'slide', dir: 'left', durationMs: 500 } },
    };
    const plainPage: Page = { ...mockPage, id: 'page-plain' };

    const pageChange = (
      previousValue: Page | null,
      currentValue: Page | null,
      previousPanels?: Record<string, Panel>
    ) => ({
      page: {
        currentValue,
        previousValue,
        firstChange: false,
        isFirstChange: () => false,
      },
      ...(previousPanels
        ? {
            panels: {
              currentValue: {},
              previousValue: previousPanels,
              firstChange: false,
              isFirstChange: () => false,
            },
          }
        : {}),
    });

    beforeEach(() => {
      component.viewMode = 'page';
      jasmine.clock().install();
    });

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    describe('getPageOutAnimationClass', () => {
      it('should map out transitions to leave animations (dir = direction of motion)', () => {
        expect(component.getPageOutAnimationClass({ type: 'fade' })).toBe('t-fade-out');
        expect(component.getPageOutAnimationClass({ type: 'zoom' })).toBe('t-zoom-out');
        expect(component.getPageOutAnimationClass({ type: 'slide', dir: 'left' })).toBe('t-to-left');
        expect(component.getPageOutAnimationClass({ type: 'push', dir: 'up' })).toBe('t-to-top');
        expect(component.getPageOutAnimationClass({ type: 'cover', dir: 'down' })).toBe('t-to-bottom');
      });

      it('should return empty for cut, none, and missing transitions', () => {
        expect(component.getPageOutAnimationClass({ type: 'cut' })).toBe('');
        expect(component.getPageOutAnimationClass({ type: 'none' })).toBe('');
        expect(component.getPageOutAnimationClass(undefined)).toBe('');
      });
    });

    it('should play the old page out and the new page in with their own timings', () => {
      component.panels = mockPanels;
      component.ngOnChanges(pageChange(pageA, pageB));

      expect(component.leavingPage).toBe(pageA);
      expect(component.leavingPagePanels).toBe(mockPanels);
      expect(component.pageEnterClass).toBe('t-from-right');
      expect(component.pageLeaveClass).toBe('t-to-left');
      expect(component.pageLeaveAbove).toBe(false);
      expect(component.pageEnterDuration).toBe('500ms');
      expect(component.pageLeaveDuration).toBe('300ms');
      expect(component.pageLeaveEasing).toBe('ease-in');

      // Cleanup waits for the longer of the two animations
      jasmine.clock().tick(301);
      expect(component.leavingPage).toBe(pageA);
      jasmine.clock().tick(200);
      expect(component.leavingPage).toBeNull();
      expect(component.pageEnterClass).toBe('');
      expect(component.pageLeaveClass).toBe('');
    });

    it('should snapshot the previous panels map when it changes in the same cycle', () => {
      const oldPanels: Record<string, Panel> = { old: { title: { 'en-US': 'Old' }, layers: [] } };
      component.ngOnChanges(pageChange(pageA, pageB, oldPanels));

      expect(component.leavingPagePanels).toBe(oldPanels);
    });

    it('should stack the leave frame above for an out-effect without an in-effect', () => {
      component.ngOnChanges(pageChange(pageA, plainPage));

      expect(component.pageLeaveClass).toBe('t-to-left');
      expect(component.pageEnterClass).toBe('');
      expect(component.pageLeaveAbove).toBe(true);
    });

    it('should keep the leave frame below for an in-effect without an out-effect', () => {
      component.ngOnChanges(pageChange(plainPage, pageB));

      expect(component.pageEnterClass).toBe('t-from-right');
      expect(component.pageLeaveClass).toBe('');
      expect(component.pageLeaveAbove).toBe(false);
    });

    it('should swap instantly when neither page declares transitions', () => {
      component.ngOnChanges(pageChange(plainPage, { ...mockPage, id: 'page-plain-2' }));

      expect(component.leavingPage).toBeNull();
      expect(component.pageEnterClass).toBe('');
    });

    it('should swap instantly for cut/none page transitions', () => {
      const cutOut: Page = { ...mockPage, id: 'cut-a', transitions: { out: { type: 'cut' } } };
      const noneIn: Page = { ...mockPage, id: 'cut-b', transitions: { in: { type: 'none' } } };
      component.ngOnChanges(pageChange(cutOut, noneIn));

      expect(component.leavingPage).toBeNull();
    });

    it('should not animate the very first page or same-page updates', () => {
      component.ngOnChanges(pageChange(null, pageB));
      expect(component.leavingPage).toBeNull();

      component.ngOnChanges(pageChange(pageB, { ...pageB }));
      expect(component.leavingPage).toBeNull();
    });

    it('should not animate page changes in panel view or under reduced motion', () => {
      component.viewMode = 'panel';
      component.ngOnChanges(pageChange(pageA, pageB));
      expect(component.leavingPage).toBeNull();

      component.viewMode = 'page';
      component.reducedMotion = true;
      component.ngOnChanges(pageChange(pageA, pageB));
      expect(component.leavingPage).toBeNull();
    });

    it('should render the leaving page frame while a page transition runs', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', pageA);
      fixture.detectChanges();

      fixture.componentRef.setInput('page', pageB);
      fixture.detectChanges();

      const leaveFrame = fixture.nativeElement.querySelector('.pt-frame-leave');
      expect(leaveFrame).toBeTruthy();
      expect(leaveFrame.className).toContain('t-to-left');
      // The leaving page's three placements keep rendering during the transition
      expect(leaveFrame.querySelectorAll('.panel-container').length).toBe(3);

      const enterFrame = fixture.nativeElement.querySelector('.pt-frame');
      expect(enterFrame.className).toContain('t-from-right');

      jasmine.clock().tick(501);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.pt-frame-leave')).toBeFalsy();
    });
  });

  describe('Panel box follows the viewport container', () => {
    /** Wait `n` animation frames (the resize report, then the measurement). */
    const frames = (n: number) =>
      new Promise<void>((done) => {
        let left = n;
        const next = () => (--left <= 0 ? done() : requestAnimationFrame(next));
        requestAnimationFrame(next);
      });

    it('measures again when the container alone changes size (no window resize)', async () => {
      spyOn(TestBed.inject(ManifestService), 'getAsset').and.returnValue({ id: 'img-1', width: 1600, height: 900 } as never);
      const host = fixture.nativeElement as HTMLElement;
      Object.assign(host.style, { display: 'block', width: '1000px', height: '400px' });
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      await frames(3);
      expect(component.panelBox).toEqual({ width: 711, height: 400 });

      host.style.height = '500px';
      await frames(3);
      expect(component.panelBox).toEqual({ width: 889, height: 500 });
    });

    it('a text panel (format 1.22) takes the whole viewport, whatever its shape', async () => {
      const host = fixture.nativeElement as HTMLElement;
      Object.assign(host.style, { display: 'block', width: '390px', height: '700px' });
      const textPanel = {
        id: 'tp',
        layers: [{ id: 'tb', kind: 'displayText', texts: { title: { 'en-US': 'Snow' } } }],
      } as unknown as Panel;
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('panel', textPanel);
      fixture.detectChanges();
      await frames(3);
      const container = host.querySelector('.viewport-container') as HTMLElement;
      expect(component.panelBox).toEqual({ width: container.clientWidth, height: container.clientHeight });
      expect(component.panelAspect).toBeCloseTo(container.clientWidth / container.clientHeight, 4);

      host.style.width = '1000px';
      host.style.height = '400px';
      await frames(3);
      expect(component.panelBox).toEqual({ width: container.clientWidth, height: container.clientHeight });
    });

    it('a text panel in page view fills its frame: no crop applies, the reference follows the frame', () => {
      const textPanel = { id: 'tp', layers: [{ id: 'tb', kind: 'displayText', texts: { title: { 'en-US': 'Snow' } } }] } as unknown as Panel;
      component.panels = { tp: textPanel };
      const placement = { panelId: 'tp', x: 0.1, y: 0.1, w: 0.8, h: 0.4, vx: 0.25, vy: 0, vw: 0.5, vh: 1 } as never;
      expect(component.panelBoxStyle(placement)).toEqual({ left: '0%', top: '0%', width: '100%', height: '100%' });
      expect(component.cropOf(placement)).toEqual({ vx: 0, vy: 0, vw: 1, vh: 1 });
      const page = { id: 'pg', layout: { placements: [placement], canvasSize: { width: 1000, height: 1000 } } } as never;
      // The frame is 0.4 × 0.4 of a square page.
      expect(component.placementAspect(placement, page)).toBeCloseTo(1, 4);
      // A panel with artwork: its image box, 0.8 × 0.4, of which the frame shows a half.
      component.panels = { tp: { id: 'tp', layers: [{ id: 'bg', kind: 'image', assetId: 'a', z: 0 }] } as unknown as Panel };
      expect(component.placementAspect(placement, page)).toBeCloseTo(2, 4);
    });
  });

  describe('Panel Dimensions', () => {
    it('should return default dimensions when no panel', () => {
      component.panel = null;
      const dimensions = component.getPanelDimensions();
      expect(dimensions).toEqual({ width: 0, height: 0 });
    });

    it('should return dimensions when panel exists', () => {
      component.panel = mockPanel;
      const dimensions = component.getPanelDimensions();
      expect(dimensions.width).toBeGreaterThan(0);
      expect(dimensions.height).toBeGreaterThan(0);
    });
  });

  describe('Touch Interactions - Pan', () => {
    it('should start touch pan on single touch', () => {
      const touch = { clientX: 100, clientY: 50 } as Touch;
      const event = { touches: [touch], length: 1 } as unknown as TouchEvent;

      component.onTouchStart(event);

      expect(component.isTouching).toBe(true);
      expect(component.isPinching).toBe(false);
      expect(component.touchStartX).toBe(100);
      expect(component.touchStartY).toBe(50);
    });

    it('should emit transform change on touch move', () => {
      spyOn(component.transformChange, 'emit');

      component.isTouching = true;
      component.touchStartX = 100;
      component.touchStartY = 100;
      component.lastTouchPanX = 0;
      component.lastTouchPanY = 0;

      const touch = { clientX: 150, clientY: 120 } as Touch;
      const event = {
        touches: [touch],
        length: 1,
        preventDefault: jasmine.createSpy('preventDefault'),
      } as unknown as TouchEvent;

      component.onTouchMove(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.transformChange.emit).toHaveBeenCalledWith({
        panX: 50,
        panY: 20,
        zoom: 1,
      });
    });

    it('should stop touching on touch end', () => {
      component.isTouching = true;
      const event = { touches: [], changedTouches: [] } as unknown as TouchEvent;

      component.onTouchEnd(event);

      expect(component.isTouching).toBe(false);
    });
  });

  describe('Touch Interactions - Pinch Zoom', () => {
    it('should start pinch on two touches', () => {
      const touch1 = { clientX: 100, clientY: 100 } as Touch;
      const touch2 = { clientX: 200, clientY: 200 } as Touch;
      const event = { touches: [touch1, touch2], length: 2 } as unknown as TouchEvent;

      component.onTouchStart(event);

      expect(component.isPinching).toBe(true);
      expect(component.isTouching).toBe(false);
      expect(component.initialPinchDistance).toBeGreaterThan(0);
    });

    it('should calculate pinch distance correctly', () => {
      const touch1 = { clientX: 0, clientY: 0 } as Touch;
      const touch2 = { clientX: 30, clientY: 40 } as Touch;
      const touches = [touch1, touch2] as unknown as TouchList;

      const distance = (component as unknown as { getPinchDistance: (touches: TouchList) => number }).getPinchDistance(touches);

      expect(distance).toBe(50); // 3-4-5 triangle
    });

    it('should emit zoom change on pinch move', () => {
      spyOn(component.transformChange, 'emit');

      component.isPinching = true;
      component.initialPinchDistance = 100;
      component.lastPinchZoom = 1;
      component.zoom = 1;

      const touch1 = { clientX: 0, clientY: 0 } as Touch;
      const touch2 = { clientX: 150, clientY: 200 } as Touch;
      const event = {
        touches: [touch1, touch2],
        length: 2,
        preventDefault: jasmine.createSpy('preventDefault'),
      } as unknown as TouchEvent;

      component.onTouchMove(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.transformChange.emit).toHaveBeenCalled();

      const call = (component.transformChange.emit as jasmine.Spy).calls.mostRecent().args[0];
      expect(call.zoom).toBeGreaterThan(1); // Should be zoomed in
    });

    it('should switch from pinch to pan when one finger lifted', () => {
      component.isPinching = true;
      const touch = { clientX: 100, clientY: 100 } as Touch;
      const event = { touches: [touch], changedTouches: [], length: 1 } as unknown as TouchEvent;

      component.onTouchEnd(event);

      expect(component.isPinching).toBe(false);
      expect(component.isTouching).toBe(true);
    });
  });

  // ======================
  // PHASE 1: Flexible Positioning & Z-Index
  // ======================

  describe('Phase 1: Flexible Positioning', () => {
    beforeEach(() => {
      component.page = mockPage;
      component.panels = mockPanels;
      component.viewMode = 'page';
    });

    it('should convert normalized values to percentages', () => {
      expect(component.toPercent(0)).toBe(0);
      expect(component.toPercent(0.5)).toBe(50);
      expect(component.toPercent(1.0)).toBe(100);
      expect(component.toPercent(0.3333)).toBe(33.33);
    });

    it('should sort panels by z-index (lowest to highest)', () => {
      const sorted = component.getSortedPanels();
      
      expect(sorted.length).toBe(3);
      expect(sorted[0].panelId).toBe('p1'); // z=0
      expect(sorted[1].panelId).toBe('p2'); // z=1
      expect(sorted[2].panelId).toBe('p3'); // z=2
    });

    it('should handle panels with no z-index (default to 0)', () => {
      component.page = {
        ...mockPage,
        layout: {
          ...mockPage.layout,
          placements: [
            { panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5 }, // No z specified
            { panelId: 'p2', x: 0.5, y: 0, w: 0.5, h: 0.5, z: 1 },
          ],
        },
      };

      const sorted = component.getSortedPanels();
      expect(sorted[0].z || 0).toBe(0);
      expect(sorted[1].z).toBe(1);
    });

    it('should get panel by ID', () => {
      const panel = component.getPanel('p1');
      expect(panel).toBeTruthy();
      expect(panel?.title?.['en-US']).toBe('Panel 1');
    });

    it('should warn when panel not found', () => {
      spyOn(console, 'warn');
      const panel = component.getPanel('nonexistent');
      
      expect(panel).toBeUndefined();
      expect(console.warn).toHaveBeenCalledWith('Panel not found: nonexistent');
    });
  });

  // ======================
  // PHASE 2: Rotation & Hit Testing
  // ======================

  describe('Phase 2: Rotation Support', () => {
    it('should return none transform for non-rotated panels', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5, z: 0, r: 0
      };

      const transform = component.getPanelTransform(placement);
      expect(transform).toBe('none');
    });

    it('should return rotate transform for rotated panels', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5, z: 0, r: 45
      };

      const transform = component.getPanelTransform(placement);
      expect(transform).toBe('rotate(45deg)');
    });

    it('should handle negative rotation', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5, z: 0, r: -30
      };

      const transform = component.getPanelTransform(placement);
      expect(transform).toBe('rotate(-30deg)');
    });

    it('should return default transform origin when not specified', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5
      };

      const origin = component.getTransformOrigin(placement);
      expect(origin).toBe('center center');
    });

    it('should calculate custom transform origin', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5,
        origin: { x: 0.25, y: 0.75 }
      };

      const origin = component.getTransformOrigin(placement);
      expect(origin).toBe('25% 75%');
    });

    it('should handle top-left origin', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5,
        origin: { x: 0, y: 0 }
      };

      const origin = component.getTransformOrigin(placement);
      expect(origin).toBe('0% 0%');
    });
  });

  // ======================
  // PHASE 4: Focus & Navigation
  // ======================

  describe('Phase 4: Focus Management', () => {
    beforeEach(() => {
      component.page = mockPage;
      component.panels = mockPanels;
      component.viewMode = 'page';
    });

    it('should set focus on a panel', () => {
      spyOn(component.panelFocus, 'emit');
      
      component.focusPanel('p2');

      expect(component.focusedPanelId).toBe('p2');
      expect(component.focusedPanelIndex).toBe(1); // Second in reading order
      expect(component.panelFocus.emit).toHaveBeenCalledWith('p2');
    });

    it('should clear focus when null passed', () => {
      component.focusedPanelId = 'p1';
      component.focusedPanelIndex = 0;

      component.focusPanel(null);

      expect(component.focusedPanelId).toBeNull();
      expect(component.focusedPanelIndex).toBe(-1);
    });

    it('should check if panel is focused', () => {
      component.focusedPanelId = 'p1';

      expect(component.isPanelFocused('p1')).toBe(true);
      expect(component.isPanelFocused('p2')).toBe(false);
    });

    it('should navigate forward with Tab', () => {
      component.focusPanel('p1');

      const event = new KeyboardEvent('keydown', { key: 'Tab' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.focusedPanelId).toBe('p2');
    });

    it('should navigate backward with Shift+Tab', () => {
      component.focusPanel('p2');

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.focusedPanelId).toBe('p1');
    });

    it('should wrap around when reaching end with Tab', () => {
      component.focusPanel('p3'); // Last panel

      const event = new KeyboardEvent('keydown', { key: 'Tab' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);

      expect(component.focusedPanelId).toBe('p1'); // Wrap to first
    });

    it('should wrap around when reaching start with Shift+Tab', () => {
      component.focusPanel('p1'); // First panel

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);

      expect(component.focusedPanelId).toBe('p3'); // Wrap to last
    });

    it('should navigate forward with arrow keys', () => {
      component.focusPanel('p1');

      const event = new KeyboardEvent('keydown', { key: 'ArrowRight' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownNext(event);

      expect(component.focusedPanelId).toBe('p2');
    });

    it('should navigate backward with arrow keys', () => {
      component.focusPanel('p2');

      const event = new KeyboardEvent('keydown', { key: 'ArrowLeft' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownPrevious(event);

      expect(component.focusedPanelId).toBe('p1');
    });
  });

  // ======================
  // PHASE 5: Performance
  // ======================

  describe('Phase 5: Performance Optimization', () => {
    it('should return lazy loading strategy when enabled', () => {
      component.enableLazyLoading = true;
      expect(component.getImageLoadingStrategy()).toBe('lazy');
    });

    it('should return eager loading strategy when disabled', () => {
      component.enableLazyLoading = false;
      expect(component.getImageLoadingStrategy()).toBe('eager');
    });

    it('should return true for all panels when culling disabled', () => {
      component.enableViewportCulling = false;
      
      const placement: PanelPlacement = {
        panelId: 'p1', x: 2.0, y: 2.0, w: 0.5, h: 0.5 // Way off screen
      };

      expect(component.isPanelVisible(placement)).toBe(true);
    });

    it('should measure performance', () => {
      component.startPerformanceMeasurement();
      expect(component['performanceStartTime']).toBeGreaterThan(0);
    });

    it('should emit performance metrics', () => {
      spyOn(component.performanceMetrics, 'emit');
      
      component.page = mockPage;
      component.startPerformanceMeasurement();
      
      // Simulate some work
      const start = performance.now();
      while (performance.now() - start < 5) { /* wait 5ms */ }
      
      component.endPerformanceMeasurement();

      expect(component.performanceMetrics.emit).toHaveBeenCalled();
      
      const metrics: PerformanceMetrics = (component.performanceMetrics.emit as jasmine.Spy).calls.mostRecent().args[0];
      expect(metrics.renderTime).toBeGreaterThan(0);
      expect(metrics.panelCount).toBe(3);
    });

    it('should measure transform performance', () => {
      const duration = component.measureTransformPerformance(() => {
        // Simulate calculation
        Math.sqrt(12345);
      });

      expect(duration).toBeGreaterThanOrEqual(0);
    });

    it('should get performance stats', () => {
      component['renderCount'] = 5;
      component['visiblePanels'].add('p1');
      component['visiblePanels'].add('p2');

      const stats = component.getPerformanceStats();

      expect(stats.totalRenders).toBe(5);
      expect(stats.visiblePanelCount).toBe(2);
    });

    it('should profile memory when available', () => {
      const memory = component.profileMemory();
      
      // Memory API may not be available in test environment
      expect(memory).toBeDefined();
    });

    it('should log performance metrics to console', () => {
      spyOn(console, 'group');
      spyOn(console, 'log');
      spyOn(console, 'groupEnd');

      component.logPerformanceMetrics();

      expect(console.group).toHaveBeenCalledWith('[Performance Metrics]');
      expect(console.groupEnd).toHaveBeenCalled();
    });
  });

  // ======================
  // Integration Tests
  // ======================

  describe('Integration: Full Page Workflow', () => {
    it('should render page with all panels', () => {
      component.page = mockPage;
      component.panels = mockPanels;
      component.viewMode = 'page';
      fixture.detectChanges();

      const panels = component.getSortedPanels();
      expect(panels.length).toBe(3);
    });

    it('should handle focus and keyboard navigation in sequence', () => {
      component.page = mockPage;
      component.panels = mockPanels;
      component.viewMode = 'page';

      // Start with first panel
      component.focusPanel('p1');
      expect(component.focusedPanelId).toBe('p1');

      // Tab to next
      const tabEvent = new KeyboardEvent('keydown', { key: 'Tab' });
      spyOn(tabEvent, 'preventDefault');
      component.onKeydownTab(tabEvent);
      expect(component.focusedPanelId).toBe('p2');

      // Tab to next
      component.onKeydownTab(tabEvent);
      expect(component.focusedPanelId).toBe('p3');

      // Tab wraps around
      component.onKeydownTab(tabEvent);
      expect(component.focusedPanelId).toBe('p1');
    });

    it('should handle panel with rotation and custom origin', () => {
      const placement: PanelPlacement = {
        panelId: 'hero',
        x: 0.25, y: 0.25, w: 0.5, h: 0.5,
        z: 10, r: 45,
        origin: { x: 0.5, y: 0.5 }
      };

      expect(component.getPanelTransform(placement)).toBe('rotate(45deg)');
      expect(component.getTransformOrigin(placement)).toBe('50% 50%');
    });
  });

  // ======================
  // Accessibility Tests
  // ======================

  describe('Accessibility', () => {
    beforeEach(() => {
      component.page = mockPage;
      component.panels = mockPanels;
      component.viewMode = 'page';
    });

    it('should follow reading order for keyboard navigation', () => {
      // Reading order should be p1, p2, p3 regardless of z-index
      expect(mockPage.readingOrder).toEqual(['p1', 'p2', 'p3']);

      component.focusPanel('p1');
      
      const event = new KeyboardEvent('keydown', { key: 'Tab' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);
      expect(component.focusedPanelId).toBe('p2'); // Follows reading order, not z-index
    });

    it('should emit focus events for screen readers', () => {
      spyOn(component.panelFocus, 'emit');
      
      component.focusPanel('p2');

      expect(component.panelFocus.emit).toHaveBeenCalledWith('p2');
    });

    it('should support keyboard navigation in page view only', () => {
      component.viewMode = 'panel';
      
      const event = new KeyboardEvent('keydown', { key: 'Tab' });
      spyOn(event, 'preventDefault');
      
      component.onKeydownTab(event);

      // Should not prevent default in panel view
      expect(event.preventDefault).not.toHaveBeenCalled();
    });
  });

  // ======================
  // Edge Cases & Error Handling
  // ======================

  describe('Locked panels (x-locked)', () => {
    const lockedPanel = (): Panel =>
      ({
        title: { 'en-US': 'Paid' },
        'x-locked': true,
        // A stub carries no content, but make sure nothing leaks even if it did.
        layers: [{ kind: 'image', id: 'l1', assetId: 'img-1', z: 0 }],
        speechBubbles: [{ id: 'b1', text: { 'en-US': 'Secret' }, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }],
      } as unknown as Panel);

    it('renders the placeholder instead of layers and bubbles in panel view', () => {
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('speechEnabled', true);
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.componentRef.setInput('panel', lockedPanel());
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      const lock = host.querySelector('.pw-locked-panel');
      expect(lock).not.toBeNull();
      expect(lock?.getAttribute('role')).toBe('img');
      expect(lock?.getAttribute('aria-label')).toBe('Locked');
      expect(lock?.textContent).toContain('This panel is part of the full edition.');
      expect(host.querySelector('pw-layer-renderer')).toBeNull();
      expect(host.querySelector('pw-speech-bubbles')).toBeNull();
      expect(host.querySelector('pw-hotspots-overlay')).toBeNull();
    });

    it('renders no placeholder for an unlocked panel', () => {
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelector('.pw-locked-panel')).toBeNull();
      expect(host.querySelector('pw-layer-renderer')).not.toBeNull();
    });

    it('renders the placeholder for the leaving panel', () => {
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      // Transition state is plain component state; an input change re-checks the OnPush view.
      component.leavingPanel = lockedPanel();
      component.leavingPanelId = 'p0';
      fixture.componentRef.setInput('locale', 'de-DE');
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelectorAll('.pw-locked-panel').length).toBe(1);
      expect(host.querySelector('.t-frame-leave .pw-locked-panel')).not.toBeNull();
    });

    it('renders the placeholder only for the locked panel in page view', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('speechEnabled', true);
      fixture.componentRef.setInput('panels', { p1: lockedPanel(), p2: mockPanels['p2'], p3: mockPanels['p3'] });
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      const locks = host.querySelectorAll('.pw-locked-panel');
      expect(locks.length).toBe(1);
      expect(locks[0].closest('[data-panel-id]')?.getAttribute('data-panel-id')).toBe('p1');
      expect(host.querySelector('pw-speech-bubbles')).toBeNull();
    });

    it('makes the page-view placeholder a button that asks to unlock its panel', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', { p1: lockedPanel(), p2: mockPanels['p2'], p3: mockPanels['p3'] });
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      const activated: string[] = [];
      component.lockedPanelActivate.subscribe((id: string) => activated.push(id));
      spyOn(component.viewportClick, 'emit');

      const lock = (fixture.nativeElement as HTMLElement).querySelector('.pw-locked-panel') as HTMLElement;
      expect(lock.getAttribute('role')).toBe('button');
      expect(lock.getAttribute('tabindex')).toBe('0');
      expect(lock.getAttribute('aria-label')).toBe('Unlock this panel');

      lock.click();
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      lock.dispatchEvent(enter);
      const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      lock.dispatchEvent(space);

      expect(activated).toEqual(['p1', 'p1', 'p1']);
      expect(enter.defaultPrevented).toBeTrue();
      expect(space.defaultPrevented).toBeTrue();
      // The activation is the placeholder's: no tap-to-advance underneath.
      expect(component.viewportClick.emit).not.toHaveBeenCalled();
    });

    it('keeps the panel-view and leaving placeholders static', () => {
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.componentRef.setInput('panel', lockedPanel());
      fixture.detectChanges();
      const lock = (fixture.nativeElement as HTMLElement).querySelector('.pw-locked-panel') as HTMLElement;
      expect(lock.getAttribute('role')).toBe('img');
      expect(lock.hasAttribute('tabindex')).toBeFalse();
    });

    it('renders the placeholder for a leaving locked page panel', () => {
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      component.leavingPage = mockPage;
      component.leavingPagePanels = { p1: lockedPanel() };
      fixture.componentRef.setInput('locale', 'de-DE');
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelector('.pt-frame-leave .pw-locked-panel')).not.toBeNull();
      expect(host.querySelector('.pt-frame-leave pw-layer-renderer')).toBeNull();
    });
  });

  describe('Locked panels (paywall rules)', () => {
    /** p1 is age-gated (panel rule); p2/p3 are free. */
    const ageGated = (): PanelWaveManifest =>
      ({
        meta: { id: 'w' },
        chapters: [{ id: 'c', panels: { p1: {}, p2: {}, p3: {} }, graph: { entry: 'p1', edges: [] } }],
        paywall: { rules: [{ id: 'adult', scope: 'panel', refId: 'p1', entitlementType: 'age_gate', minimumAge: 18 }] },
      }) as unknown as PanelWaveManifest;
    const verified = { subscriptionTier: null, purchasedProductIds: [], ageVerified: true, age: 30 };

    it('shows the placeholder for an age-locked panel in page view until the age is verified', () => {
      const paywall = TestBed.inject(PaywallService);
      paywall.setManifest(ageGated());
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('speechEnabled', true);
      fixture.componentRef.setInput('panels', { ...mockPanels, p1: mockPanel });
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      const locks = host.querySelectorAll('.pw-locked-panel');
      expect(locks.length).toBe(1);
      expect(locks[0].closest('[data-panel-id]')?.getAttribute('data-panel-id')).toBe('p1');
      expect(host.querySelector('[data-panel-id="p1"] pw-layer-renderer')).toBeNull();

      paywall.setSnapshot(verified);
      fixture.detectChanges();
      expect(host.querySelector('.pw-locked-panel')).toBeNull();
      expect(host.querySelector('[data-panel-id="p1"] pw-layer-renderer')).not.toBeNull();
    });

    it('shows the placeholder for a locked current panel in panel view', () => {
      TestBed.inject(PaywallService).setManifest(ageGated());
      fixture.componentRef.setInput('viewMode', 'panel');
      fixture.componentRef.setInput('currentPanelId', 'p1');
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelector('.pw-locked-panel')).not.toBeNull();
      expect(host.querySelector('pw-layer-renderer')).toBeNull();
    });

    it('locks nothing by rules the service does not enforce (host adapter)', () => {
      const paywall = TestBed.inject(PaywallService);
      paywall.setManifest(ageGated());
      paywall.setEnforced(false);
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.pw-locked-panel')).toBeNull();
    });

    it('shows no placeholders when the work has no rules', () => {
      TestBed.inject(PaywallService).setManifest({
        meta: { id: 'w' },
        chapters: [{ id: 'c', panels: { p1: {}, p2: {}, p3: {} }, graph: { entry: 'p1', edges: [] } }],
      } as unknown as PanelWaveManifest);
      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.componentRef.setInput('page', mockPage);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.pw-locked-panel')).toBeNull();
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty page placements', () => {
      component.page = {
        ...mockPage,
        layout: { ...mockPage.layout, placements: [] },
      };

      const sorted = component.getSortedPanels();
      expect(sorted.length).toBe(0);
    });

    it('should handle null page', () => {
      component.page = null;
      
      const sorted = component.getSortedPanels();
      expect(sorted.length).toBe(0);
    });

    it('should handle focus on non-existent panel', () => {
      component.focusPanel('nonexistent');
      
      expect(component.focusedPanelId).toBe('nonexistent');
      expect(component.focusedPanelIndex).toBe(-1);
    });

    it('should handle 0 rotation as non-rotated', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5, r: 0
      };

      expect(component.getPanelTransform(placement)).toBe('none');
    });

    it('should handle undefined rotation as non-rotated', () => {
      const placement: PanelPlacement = {
        panelId: 'p1', x: 0, y: 0, w: 0.5, h: 0.5
      };

      expect(component.getPanelTransform(placement)).toBe('none');
    });
  });

  // ======================
  // Responsive image variants (spec §3.4 — page/panel view)
  // ======================

  describe('Responsive image variants (targetWidth + out-edge preload)', () => {
    const otherPanel: Panel = { title: { 'en-US': 'Other Panel' }, layers: [] };

    /** Trigger the debounced variant/preload pass directly (the 180ms timer is timing glue). */
    const settle = () =>
      (component as unknown as { onVariantSettled(): void }).onVariantSettled();

    const panelChange = (previousValue: Panel | null, currentValue: Panel | null) => ({
      panel: {
        currentValue,
        previousValue,
        firstChange: previousValue === null,
        isFirstChange: () => previousValue === null,
      },
    });

    it('binds a quantized container-width × zoom × dpr targetWidth in panel view', () => {
      spyOn(component, 'getContainerWidth').and.returnValue(800);
      fixture.componentRef.setInput('panel', mockPanel);
      fixture.componentRef.setInput('currentPanelId', 'p-current');
      fixture.componentRef.setInput('zoom', 1.5);
      fixture.detectChanges();
      settle();
      fixture.detectChanges();

      const dpr = window.devicePixelRatio || 1;
      const expected = quantizeTargetWidth(800 * 1.5 * dpr);
      expect(component.targetWidthFor('p-current')).toBe(expected);

      const renderer = fixture.debugElement.query(By.directive(LayerRendererComponent));
      expect((renderer.componentInstance as LayerRendererComponent).targetWidth).toBe(expected);
    });

    it('derives page-view targetWidth from the placement width fraction (no per-panel zoom)', () => {
      spyOn(component, 'getPagePanelWidth').and.callFake(
        (placement: PanelPlacement) => placement.w * 2000
      );
      component.viewMode = 'page';
      component.page = mockPage;
      component.panels = mockPanels;
      settle();

      const dpr = window.devicePixelRatio || 1;
      // p1 spans half the page canvas: 0.5 × 2000 css px.
      expect(component.targetWidthFor('p1')).toBe(quantizeTargetWidth(0.5 * 2000 * dpr));
    });

    it('never lowers a mounted panel targetWidth when zooming out (upgrade-only)', () => {
      spyOn(component, 'getContainerWidth').and.returnValue(1000);
      component.viewMode = 'panel';
      component.currentPanelId = 'pc';

      component.zoom = 2;
      settle();
      const atZoom2 = component.targetWidthFor('pc');
      expect(atZoom2).toBeGreaterThan(0);

      component.zoom = 0.25;
      settle();
      expect(component.targetWidthFor('pc')).toBe(atZoom2);

      component.zoom = 4;
      settle();
      expect(component.targetWidthFor('pc')).toBeGreaterThan(atZoom2);
    });

    it('resets the stored width when the panel unmounts (panel change)', () => {
      spyOn(component, 'getContainerWidth').and.returnValue(1000);
      component.viewMode = 'panel';
      component.panel = mockPanel;
      component.currentPanelId = 'p-old';
      component.zoom = 3;
      settle();
      expect(component.targetWidthFor('p-old')).toBeGreaterThan(0);

      component.currentPanelId = 'p-new';
      component.panel = otherPanel;
      component.zoom = 1;
      component.ngOnChanges(panelChange(mockPanel, otherPanel));

      // The unmounted panel starts fresh on revisit; the new one is tracked.
      expect(component.targetWidthFor('p-old')).toBe(0);
      expect(component.targetWidthFor('p-new')).toBeGreaterThan(0);
      expect(component.targetWidthFor('p-new')).toBeLessThan(3000);
    });

    it('warms out-edge targets with the current-width variant on panel change', () => {
      const preloadService = TestBed.inject(PreloadService);
      const manifestService = TestBed.inject(ManifestService);
      const addSpy = spyOn(preloadService, 'add');
      const variants = [
        { src: 'thumb.jpg', w: 256, h: 144 },
        { src: 'mid.jpg', w: 1024, h: 576 },
        { src: 'full.jpg', w: 4096, h: 2304 },
      ];
      spyOn(manifestService, 'getAsset').and.returnValue({
        id: 'img-next',
        category: 'image',
        variants,
      } as never);
      spyOn(component, 'getContainerWidth').and.returnValue(700);

      component.viewMode = 'panel';
      component.graph = { entry: 'pa', edges: [{ from: 'pa', to: 'pb' }] };
      component.panels = {
        pb: { layers: [{ id: 'bg', kind: 'image', assetId: 'img-next' }] } as unknown as Panel,
      };
      component.currentPanelId = 'pa';
      component.panel = mockPanel;
      component.ngOnChanges(panelChange(null, mockPanel));

      const dpr = window.devicePixelRatio || 1;
      const width = quantizeTargetWidth(700 * dpr);
      expect(addSpy).toHaveBeenCalled();
      const item = addSpy.calls.mostRecent().args[0];
      expect(item.priority).toBe('high');
      expect(item.panelId).toBe('pb');
      // 700 css px at zoom 1 (× dpr 1) -> quantized 768 -> mid.jpg (1024w)
      expect(item.url).toBe(selectImageVariantForWidth(variants, width)!.src);
    });

    it('warms the host look-ahead (preloadTargets) at each target’s width share, in page view too', () => {
      const preloadService = TestBed.inject(PreloadService);
      const manifestService = TestBed.inject(ManifestService);
      const addSpy = spyOn(preloadService, 'add');
      const variants = [
        { src: 'small.jpg', w: 512, h: 288 },
        { src: 'large.jpg', w: 2048, h: 1152 },
      ];
      spyOn(manifestService, 'getAsset').and.returnValue({ id: 'img', category: 'image', variants } as never);
      const art = { layers: [{ id: 'bg', kind: 'image', assetId: 'img' }] } as unknown as Panel;

      fixture.componentRef.setInput('viewMode', 'page');
      fixture.componentRef.setInput('page', mockPage);
      fixture.componentRef.setInput('panels', mockPanels);
      fixture.detectChanges();
      addSpy.calls.reset();
      const canvas = fixture.nativeElement.querySelector('.page-canvas') as HTMLElement;
      Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => 2000 });

      component.preloadTargets = [
        { panelId: 'n1', panel: art, widthFraction: 0.1 },
        { panelId: 'n2', panel: art, widthFraction: 0.9 },
      ];
      component.ngOnChanges({
        preloadTargets: { currentValue: component.preloadTargets, previousValue: [], firstChange: false, isFirstChange: () => false },
      });

      const dpr = window.devicePixelRatio || 1;
      const urls = addSpy.calls.allArgs().map(([item]) => [item.panelId, item.url]);
      expect(urls).toContain(['n1', selectImageVariantForWidth(variants, quantizeTargetWidth(200 * dpr))!.src]);
      expect(urls).toContain(['n2', selectImageVariantForWidth(variants, quantizeTargetWidth(1800 * dpr))!.src]);
    });

    it('does not preload when settings.preload.strategy is none', () => {
      const addSpy = spyOn(TestBed.inject(PreloadService), 'add');
      component.viewMode = 'panel';
      component.preload = { strategy: 'none' };
      component.graph = { entry: 'pa', edges: [{ from: 'pa', to: 'pb' }] };
      component.panels = {
        pb: { layers: [{ id: 'bg', kind: 'image', assetId: 'img-next' }] } as unknown as Panel,
      };
      component.currentPanelId = 'pa';
      component.panel = mockPanel;
      component.ngOnChanges(panelChange(null, mockPanel));

      expect(addSpy).not.toHaveBeenCalled();
    });
  });
});
