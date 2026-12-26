/**
 * Layer Renderer Component Tests
 * Focused on video poster resolution (schema 1.1+ `AssetCatalogItemVideo.poster`).
 */

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { LayerRendererComponent } from './layer-renderer.component';
import { PrintContextService } from '../../services/print-context.service';
import { ManifestService } from '../../services/manifest.service';
import { loadSfxRuntime } from '../../utils/sfx-loader';
import type { AssetCatalogItemVideo } from '../../types';
import type { VideoLayer } from '../../types/panel.types';

describe('LayerRendererComponent', () => {
  let fixture: ComponentFixture<LayerRendererComponent>;
  let component: LayerRendererComponent;
  let manifestService: ManifestService;

  const videoLayer: VideoLayer = {
    kind: 'video',
    id: 'video-1',
    assetId: 'asset-video-1',
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerRendererComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(LayerRendererComponent);
    component = fixture.componentInstance;
    manifestService = TestBed.inject(ManifestService);
    component.layer = videoLayer;
  });

  describe('getImageSrc', () => {
    it("shows the language version of the artwork for the reader's locale", () => {
      manifestService.loadManifestFromObject({
        panelwave: { version: '1.11.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
        meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US', 'de-DE'], default_locale: 'en-US' },
        assets: {
          catalog: [
            {
              id: 'floor',
              category: 'image',
              variants: [
                { src: 'https://cdn.test/hello.png', w: 1024, h: 576 },
                { src: 'https://cdn.test/hallo.png', w: 1024, h: 576, locale: 'de-DE' },
              ],
            },
          ],
        },
        chapters: [{ id: 'c1', panels: { p1: { layers: [] } }, graph: { entry: 'p1', edges: [] } }],
      } as any).subscribe();
      component.layer = { kind: 'image', id: 'img-1', assetId: 'floor' };

      component.locale = 'de-DE';
      expect(component.getImageSrc()).toBe('https://cdn.test/hallo.png');
      component.locale = 'en-US';
      expect(component.getImageSrc()).toBe('https://cdn.test/hello.png');
    });
  });

  describe('getVideoPoster', () => {
    it('resolves the poster src from the catalog asset', () => {
      const asset: AssetCatalogItemVideo = {
        id: 'asset-video-1',
        category: 'video',
        variants: [{ src: 'clip.mp4', mime: 'video/mp4', w: 1920, h: 1080 }],
        poster: { src: 'clip-poster.jpg', mime: 'image/jpeg', w: 1920, h: 1080 },
      };
      spyOn(manifestService, 'getAsset').and.returnValue(asset);

      expect(component.getVideoPoster()).toBe('clip-poster.jpg');
    });

    it('returns an empty string when the asset has no poster', () => {
      const asset: AssetCatalogItemVideo = {
        id: 'asset-video-1',
        category: 'video',
        variants: [{ src: 'clip.mp4', mime: 'video/mp4', w: 1920, h: 1080 }],
      };
      spyOn(manifestService, 'getAsset').and.returnValue(asset);

      expect(component.getVideoPoster()).toBe('');
    });

    it('returns an empty string without crashing when the asset is not found', () => {
      spyOn(manifestService, 'getAsset').and.returnValue(null);

      expect(component.getVideoPoster()).toBe('');
    });

    it('returns an empty string for a non-video layer', () => {
      component.layer = { kind: 'image', id: 'img-1', assetId: 'asset-1' };

      expect(component.getVideoPoster()).toBe('');
    });
  });

  describe('video variant selection', () => {
    it('picks the forward (non-reverse) variant for src and streaming', () => {
      const asset: AssetCatalogItemVideo = {
        id: 'asset-video-1',
        category: 'video',
        variants: [
          { src: 'clip-rev.mp4', mime: 'video/mp4', w: 1920, h: 1080, direction: 'reverse' },
          { src: 'clip.mp4', mime: 'video/mp4', w: 1920, h: 1080, streaming: true },
        ],
      } as AssetCatalogItemVideo;
      spyOn(manifestService, 'getAsset').and.returnValue(asset);

      expect(component.getVideoSrc()).toBe('clip.mp4');
      expect(component.getVideoReverseSrc()).toBe('clip-rev.mp4');
      expect(component.getVideoStreaming()).toBeTrue();
    });

    it('falls back to the first variant when none is marked forward', () => {
      const asset: AssetCatalogItemVideo = {
        id: 'asset-video-1',
        category: 'video',
        variants: [{ src: 'only.mp4', mime: 'video/mp4', w: 1, h: 1 }],
      };
      spyOn(manifestService, 'getAsset').and.returnValue(asset);

      expect(component.getVideoSrc()).toBe('only.mp4');
      expect(component.getVideoReverseSrc()).toBe('');
    });

    it('returns the RAW direct src (URL resolution happens downstream, not double-applied)', () => {
      spyOn(manifestService, 'getAsset').and.returnValue(null);
      component.layer = { kind: 'video', id: 'v1', src: 'clip.mp4' } as unknown as VideoLayer;

      // No resolution here — pw-video-layer (AssetUrlService) owns it.
      expect(component.getVideoSrc()).toBe('clip.mp4');
    });
  });

  describe('getVideoInstanceId', () => {
    it('gives the same layer id in two panels two runtime ids (video imports use layer-video in every panel)', () => {
      component.layer = { kind: 'video', id: 'layer-video', assetId: 'a' } as VideoLayer;
      component.panelId = 'ch1-p001';
      const first = component.getVideoInstanceId();
      component.panelId = 'ch1-p002';
      const second = component.getVideoInstanceId();

      expect(first).toBe('ch1-p001/layer-video');
      expect(second).toBe('ch1-p002/layer-video');
    });

    it('keeps the bare layer id without a panel key', () => {
      component.panelId = '';
      expect(component.getVideoInstanceId()).toBe('video-1');
    });
  });

  describe('getTextStyles with styleRef presets (schema 1.3+)', () => {
    const manifestWithPresets = {
      settings: {
        typography: {
          textStyles: {
            caption: { font: 'CrimsonPro', sizePt: 14, color: '#fdf6e3', strokeColor: '#0a1a24', strokeWidth: 3 },
          },
        },
      },
    } as never;

    it('resolves a styleRef against settings.typography.textStyles', () => {
      spyOn(manifestService, 'getManifest').and.returnValue(manifestWithPresets);
      component.layer = { kind: 'text', id: 't1', text: { 'en-US': 'Hi' }, styleRef: 'caption' };

      const styles = component.getTextStyles();
      expect(styles['font-family']).toBe('CrimsonPro');
      expect(styles['font-size']).toBe('14pt');
      expect(styles['color']).toBe('#fdf6e3');
      expect(styles['-webkit-text-stroke']).toBe('3px #0a1a24');
    });

    it('lets inline style fields override the referenced preset', () => {
      spyOn(manifestService, 'getManifest').and.returnValue(manifestWithPresets);
      component.layer = {
        kind: 'text', id: 't1', text: { 'en-US': 'Hi' },
        styleRef: 'caption', style: { color: '#ff0000', sizePt: 20 },
      };

      const styles = component.getTextStyles();
      expect(styles['color']).toBe('#ff0000');
      expect(styles['font-size']).toBe('20pt');
      expect(styles['font-family']).toBe('CrimsonPro'); // still from the preset
    });

    it('lets flat editor props win over the preset', () => {
      spyOn(manifestService, 'getManifest').and.returnValue(manifestWithPresets);
      component.layer = {
        kind: 'text', id: 't1', text: { 'en-US': 'Hi' },
        styleRef: 'caption', fontSize: 22, color: '#00ff00',
      };

      const styles = component.getTextStyles();
      expect(styles['font-size']).toBe('22px');
      expect(styles['color']).toBe('#00ff00');
    });

    it('ignores an unknown styleRef', () => {
      spyOn(manifestService, 'getManifest').and.returnValue(manifestWithPresets);
      component.layer = { kind: 'text', id: 't1', text: { 'en-US': 'Hi' }, styleRef: 'does-not-exist' };

      expect(component.getTextStyles()).toEqual({});
    });

    it('applies an inline style object without any styleRef', () => {
      spyOn(manifestService, 'getManifest').and.returnValue(null);
      component.layer = {
        kind: 'text', id: 't1', text: { 'en-US': 'Hi' },
        style: { font: 'Helvetica', sizePt: 12 },
      };

      const styles = component.getTextStyles();
      expect(styles['font-family']).toBe('Helvetica');
      expect(styles['font-size']).toBe('12pt');
    });
  });
  describe('reference-space placement (panelLayers)', () => {
    // 2:1 artwork → reference space 2048 × 1024.
    const background = { kind: 'image', id: 'bg', assetId: 'art', z: 0, x: -9, y: -20 } as any;
    const inset = { kind: 'image', id: 'inset', assetId: 'art', z: 1, x: 512, y: 256, width: 1024, height: 512 } as any;
    const caption = { kind: 'text', id: 'cap', z: 2, x: 0, y: 768, width: 2048, height: 256, fontSize: 64, text: { 'en-US': 'Hi' } } as any;
    const layers = [background, inset, caption];

    beforeEach(() => {
      spyOn(manifestService, 'getAsset').and.returnValue({ id: 'art', variants: [{ src: 'a.png', w: 2000, h: 1000 }] } as any);
      spyOn(manifestService, 'getManifest').and.returnValue(null);
    });

    it('pins the background to the whole panel, ignoring its stored offset', () => {
      component.layer = background;
      component.panelLayers = layers;
      const styles = component.getLayerStyles();
      expect([styles['left'], styles['top'], styles['width'], styles['height']]).toEqual(['0%', '0%', '100%', '100%']);
    });

    it('places other layers in percent of the reference space', () => {
      component.layer = inset;
      component.panelLayers = layers;
      const styles = component.getLayerStyles();
      expect([styles['left'], styles['top'], styles['width'], styles['height']]).toEqual(['25%', '25%', '50%', '50%']);
      expect(styles['z-index']).toBe('1');
    });

    it('scales a text layer font with its box', () => {
      component.layer = caption;
      component.panelLayers = layers;
      expect(component.getLayerStyles()['container-type']).toBe('size');
      // 64 reference px in a 256 reference-px-tall box = a quarter of it.
      expect(component.getTextStyles()['font-size']).toBe('calc(64 * 100cqh / 256)');
    });

    it('keeps raw px offsets without panelLayers (legacy hosts)', () => {
      component.layer = inset;
      const styles = component.getLayerStyles();
      expect([styles['left'], styles['top'], styles['width'], styles['height']]).toEqual(['512px', '256px', '100%', '100%']);
    });
  });
});

describe('LayerRendererComponent image loading priority', () => {
  let fixture: ComponentFixture<LayerRendererComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerRendererComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(LayerRendererComponent);
    fixture.componentInstance.layer = { kind: 'image', id: 'img-1', assetId: 'asset-1' };
  });

  const img = () => fixture.nativeElement.querySelector('img.layer-image') as HTMLImageElement;

  it('loads the current panel eagerly at high priority (largest contentful paint)', () => {
    fixture.componentInstance.viewActive = true;
    fixture.detectChanges();
    expect(img().getAttribute('loading')).toBe('eager');
    expect(img().getAttribute('fetchpriority')).toBe('high');
  });

  it('keeps every other panel lazy', () => {
    fixture.componentInstance.viewActive = false;
    fixture.detectChanges();
    expect(img().getAttribute('loading')).toBe('lazy');
    expect(img().hasAttribute('fetchpriority')).toBeFalse();
  });
});

describe('LayerRendererComponent content widget layers (schema 1.10)', () => {
  let fixture: ComponentFixture<LayerRendererComponent>;
  let component: LayerRendererComponent;
  let manifestService: ManifestService;

  const widget = {
    kind: 'download' as const,
    id: 'w1',
    assetId: 'file-1',
    x: 100,
    y: 200,
    width: 400,
    height: 100,
  };
  const background = { kind: 'image' as const, id: 'bg', assetId: 'img', z: 0 };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerRendererComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(LayerRendererComponent);
    component = fixture.componentInstance;
    manifestService = TestBed.inject(ManifestService);
    spyOn(manifestService, 'getAsset').and.callFake((id: string) =>
      id === 'img'
        ? ({ id: 'img', category: 'image', variants: [{ src: 'a.webp', w: 2048, h: 1024 }] } as never)
        : null
    );
    component.layer = widget;
    component.panelLayers = [background, widget];
  });

  it('places the widget in the reference space as a size container with a clamped base font', () => {
    const styles = component.getLayerStyles();
    expect(styles['left']).toBe(`${(100 / 2048) * 100}%`);
    expect(styles['height']).toBe(`${(100 / 1024) * 100}%`);
    expect(styles['container-type']).toBe('size');
    expect(styles['container-name']).toBe('pw-widget');
    expect(styles['--pw-widget-font']).toBe('clamp(11px, calc(18 * 100cqh / 100), 20px)');
  });

  it('print: widgets keep their design-size miniature, scroll text is laid out in its real box (schema 1.16)', () => {
    document.documentElement.classList.add('pw-print');
    try {
      expect(component.printFitSize()).toEqual({ width: 400, height: 100 });
      const text = { kind: 'scrollText' as const, id: 's1', x: 0, y: 0, width: 800, height: 600, text: { 'en-US': 'x' } };
      component.layer = text;
      component.panelLayers = [background, text];
      expect(component.printFitSize()).toBeNull();
    } finally {
      document.documentElement.classList.remove('pw-print');
    }
  });

  it('is a widget, marks the wrapper and is not keyboard-clickable itself', () => {
    fixture.detectChanges();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.layer-wrapper');
    expect(component.isWidget()).toBeTrue();
    expect(wrapper.getAttribute('data-pw-widget')).toBe('download');
    expect(wrapper.classList.contains('layer-widget')).toBeTrue();
    expect(wrapper.hasAttribute('tabindex')).toBeFalse();
  });

  it('keeps clicks, presses, touches and plain wheel inside the widget', () => {
    fixture.detectChanges();
    const wrapper: HTMLElement = fixture.nativeElement.querySelector('.layer-wrapper');
    const outer = jasmine.createSpy('outer');
    fixture.nativeElement.addEventListener('click', outer);
    fixture.nativeElement.addEventListener('mousedown', outer);
    fixture.nativeElement.addEventListener('pointerdown', outer);
    fixture.nativeElement.addEventListener('touchstart', outer);
    fixture.nativeElement.addEventListener('wheel', outer);
    wrapper.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    wrapper.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    wrapper.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    wrapper.dispatchEvent(new Event('touchstart', { bubbles: true }));
    wrapper.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    expect(outer).not.toHaveBeenCalled();
    wrapper.dispatchEvent(new WheelEvent('wheel', { bubbles: true, ctrlKey: true }));
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it('does not emit layerClick for widgets', () => {
    const emitted = jasmine.createSpy('layerClick');
    component.layerClick.subscribe(emitted);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.layer-wrapper').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(emitted).not.toHaveBeenCalled();
  });

  it('honours visibleIf for widgets', () => {
    component.layer = { ...widget, visibleIf: { var: 'shown' } };
    component.variableContext = { shown: false };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.layer-wrapper')).toBeNull();

    fixture.componentRef.setInput('variableContext', { shown: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.layer-wrapper')).not.toBeNull();
  });

  it('leaves out a widget set to print: hide in a print render, and every widget in hide mode', () => {
    const ctx = TestBed.inject(PrintContextService);
    component.layer = { ...widget, print: 'hide' } as typeof widget;
    expect(component.isVisible()).toBeTrue(); // on screen it shows
    document.documentElement.classList.add('pw-print');
    try {
      expect(component.isVisible()).toBeFalse();
      component.layer = widget;
      expect(component.isVisible()).toBeTrue();
      ctx.configure({ widgets: 'hide' });
      expect(component.isVisible()).toBeFalse();
      component.layer = background;
      expect(component.isVisible()).toBeTrue(); // the artwork stays
    } finally {
      document.documentElement.classList.remove('pw-print');
      ctx.configure(undefined);
    }
  });

  it('artwork layers honour visibleIf too', () => {
    component.layer = { ...background, visibleIf: { var: 'shown' } };
    expect(component.isVisible()).toBeTrue(); // no variables yet
    component.variableContext = { shown: false };
    expect(component.isVisible()).toBeFalse();
    component.variableContext = { shown: true };
    expect(component.isVisible()).toBeTrue();
  });

  it('widgetFontSize falls back for a box without height', () => {
    expect(component.widgetFontSize(0)).toBe('14px');
  });
});

describe('LayerRendererComponent static rotation and sound effects (schema 1.18)', () => {
  let fixture: ComponentFixture<LayerRendererComponent>;
  let component: LayerRendererComponent;
  let manifestService: ManifestService;

  const background = { kind: 'image' as const, id: 'bg', assetId: 'img', z: 0 };
  const sfx = { kind: 'sfx' as const, id: 'sfx-1', z: 3, text: { 'en-US': 'Boom' }, x: 455, y: 256, width: 910, height: 256, rotation: -12 };
  const wrapper = (): HTMLElement => fixture.nativeElement.querySelector('.layer-wrapper');

  // The sound-effect chunk, as it is there once a manifest with sound effects is loaded.
  beforeAll(async () => {
    await loadSfxRuntime();
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerRendererComponent],
      providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(LayerRendererComponent);
    component = fixture.componentInstance;
    manifestService = TestBed.inject(ManifestService);
    // A 16:9 background: the reference space is 1820.44 × 1024.
    spyOn(manifestService, 'getAsset').and.returnValue({ id: 'img', category: 'image', variants: [{ src: 'a.jpg', w: 1920, h: 1080 }] } as any);
    spyOn(manifestService, 'getManifest').and.returnValue({
      meta: { default_locale: 'en-US' },
      settings: { typography: { sfx_style: { fontFamily: 'sans-serif' } } },
    } as any);
  });

  it('turns a layer by its static rotation about the centre of its box', () => {
    const text = { kind: 'text' as const, id: 't1', z: 2, text: { 'en-US': 'Hi' }, x: 100, y: 100, width: 300, height: 80, rotation: 15 };
    component.layer = text as any;
    component.panelLayers = [background, text] as any;
    expect(component.getTransformStyle()).toBe('rotate(15deg)');
    fixture.detectChanges();
    expect(wrapper().style.transform).toBe('rotate(15deg)');
    // the wrapper turns about its own centre (the default transform origin)
    expect(wrapper().style.transformOrigin).toBe('');
  });

  it('reads the rotation defensively and leaves the background unturned', () => {
    const turned = (rotation: unknown) => {
      const layer = { kind: 'image' as const, id: 'fg', assetId: 'img', z: 2, x: 0, y: 0, width: 200, height: 200, rotation };
      component.layer = layer as any;
      component.panelLayers = [background, layer] as any;
      return component.getTransformStyle();
    };
    expect(turned(-12.3456)).toBe('rotate(-12.35deg)');
    expect(turned(0)).toBe('');
    expect(turned(360)).toBe('');
    expect(turned('45')).toBe('');
    expect(turned(NaN)).toBe('');
    const bg = { ...background, rotation: 30 };
    component.layer = bg as any;
    component.panelLayers = [bg, sfx] as any;
    expect(component.getTransformStyle()).toBe('');
  });

  it('keeps the legacy transform object working next to the rotation', () => {
    const layer = { kind: 'image' as const, id: 'fg', assetId: 'img', z: 2, rotation: 10, transform: { translateX: 5, translateY: 0, scale: 2 } };
    component.layer = layer as any;
    component.panelLayers = [background, layer] as any;
    expect(component.getTransformStyle()).toBe('rotate(10deg) translate(5px, 0px) scale(2)');
  });

  it('skips a layer of a kind it does not know without an error', () => {
    component.layer = { kind: 'hologram', id: 'h1', z: 4, x: 10, y: 10, width: 100, height: 100 } as any;
    component.panelLayers = [background, component.layer] as any;
    expect(() => fixture.detectChanges()).not.toThrow();
    expect(wrapper().children.length).toBe(0);
  });

  it('draws a sound effect in its box, turned, and lets clicks pass through', () => {
    component.layer = sfx as any;
    component.panelLayers = [background, sfx] as any;
    fixture.detectChanges();
    const w = wrapper();
    expect(w.getAttribute('data-layer-kind')).toBe('sfx');
    expect(w.classList.contains('layer-sfx')).toBeTrue();
    expect(w.style.transform).toBe('rotate(-12deg)');
    expect(parseFloat(w.style.left)).toBeCloseTo(25, 1);
    expect(parseFloat(w.style.width)).toBeCloseTo(50, 1);
    expect(parseFloat(w.style.height)).toBeCloseTo(25, 1);
    const svg = w.querySelector('pw-sfx-layer svg') as SVGSVGElement;
    expect(svg).not.toBeNull();
    // the SVG's user space is the box in reference units
    expect(svg.getAttribute('viewBox')).toBe('0 0 910 256');
    expect(svg.getAttribute('aria-label')).toBe('BOOM');
    expect(component.sfxBox()).toBe(component.sfxBox());
  });

  it('hides a sound effect whose visibleIf is false', () => {
    component.layer = { ...sfx, visibleIf: { var: 'heard' } } as any;
    component.panelLayers = [background, component.layer] as any;
    component.variableContext = { heard: false } as any;
    expect(component.isVisible()).toBeFalse();
    component.variableContext = { heard: true } as any;
    expect(component.isVisible()).toBeTrue();
  });
});
