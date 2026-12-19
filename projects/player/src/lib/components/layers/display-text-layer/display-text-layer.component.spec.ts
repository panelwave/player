/**
 * DisplayTextLayerComponent with the text block chunk loaded: the engine's
 * SVG in the host (a reference box, or the host's own size for a text
 * panel), the style cascade and the placeholders from the manifest, the
 * accessible copy, a language switch, and the entrance on the panel's
 * PanelAnimationDirective. The engine itself is covered in display-text.spec.ts.
 */
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PanelAnimationDirective } from '../../../directives/panel-animation.directive';
import { ManifestService } from '../../../services/manifest.service';
import type { DisplayTextLayer } from '../../../types';
import { loadDisplayTextRuntime } from '../../../utils/display-text-loader';
import { DISPLAY_TEXT_WAITING_CLASS, DisplayTextLayerComponent } from './display-text-layer.component';
import { buildDisplayCopy, displayEntranceKeyframes, displayFontFamilies } from './display-text-lettering';

const manifest = {
  meta: { title: { 'en-US': 'Night Train', 'de-DE': 'Nachtzug' }, default_locale: 'en-US' },
  chapters: [
    { id: 'pro', numbered: false, title: { 'en-US': 'Before' }, panels: { h0: {} } },
    { id: 'c1', title: { 'en-US': 'Snow', 'de-DE': 'Schnee' }, panels: { h1: {} } },
  ],
  settings: {
    typography: {
      display_style: { headingFont: 'sans-serif', textFont: 'serif', ground: '#101010', ink: '#F0F0F0' },
      displayStyles: { quote: { ground: '#F4EFE6', ink: '#222222' }, fades: { enter: 'fade', enterMs: 300 } },
    },
  },
};
const manifestMock = {
  getManifest: () => manifest,
  getPanel: (id: string) => (id === 'h0' ? { chapterId: 'pro' } : id === 'h1' ? { chapterId: 'c1' } : null),
  getAsset: () => null,
};

const heading = (extra: Partial<DisplayTextLayer> = {}): DisplayTextLayer =>
  ({
    id: 'tb',
    kind: 'displayText',
    purpose: 'chapter',
    texts: {
      kicker: { 'en-US': 'Chapter {chapter.number}', 'de-DE': 'Kapitel {chapter.number}' },
      title: { 'en-US': '{chapter.title}' },
      subtitle: { 'en-US': 'Munich, *winter* 1987', 'de-DE': 'München, *Winter* 1987' },
    },
    ...extra,
  }) as DisplayTextLayer;

@Component({
  standalone: true,
  imports: [DisplayTextLayerComponent, PanelAnimationDirective],
  template: `
    <!-- Fixed in the corner: the entrance waits for the panel to be SHOWN (IntersectionObserver),
         and in the full suite other fixtures can push an in-flow host out of view. -->
    <div style="position: fixed; top: 0; left: 0" [style.width.px]="width" [style.height.px]="height"
         [pwPanelAnimation]="null" [pwPanelAnimationKey]="panelId" [pwPanelAnimationRunning]="running"
         [pwPanelAnimationReducedMotion]="reduced">
      <pw-display-text-layer [layer]="layer" [panelId]="panelId" [locale]="locale" [boxWidth]="900" [boxHeight]="300"
                             [fill]="fill" [reducedMotion]="reduced" />
    </div>`,
})
class Host {
  layer = heading();
  panelId = 'h1';
  locale = 'en-US';
  fill = false;
  width = 400;
  height = 600;
  running = true;
  reduced = false;
}

const frames = (n = 2) => new Promise<void>((resolve) => {
  const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(n);
});

describe('DisplayTextLayerComponent', () => {
  let fixture: ComponentFixture<Host>;
  const el = (): HTMLElement => fixture.nativeElement.querySelector('pw-display-text-layer');
  const svg = (): SVGSVGElement | null => el().querySelector('svg');
  const copy = (): HTMLElement => el().querySelector('.pw-display-copy') as HTMLElement;

  beforeAll(async () => {
    await loadDisplayTextRuntime();
  });

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host], providers: [{ provide: ManifestService, useValue: manifestMock }] });
    fixture = TestBed.createComponent(Host);
  });

  it('sets a block with a box in its reference box, hidden from screen readers, with a ground only where its style names one', () => {
    fixture.detectChanges();
    expect(svg()?.querySelector('.pw-display-ground')).toBeNull();
    fixture.componentInstance.layer = heading({ style: { groundOpacity: 0.8 } });
    fixture.detectChanges();
    const root = svg() as SVGSVGElement;
    expect(root.getAttribute('viewBox')).toBe('0 0 900 300');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('.pw-display-ground rect')?.getAttribute('fill')).toBe('#101010');
    const words = Array.from(root.querySelectorAll('.pw-display-line text')).map((t) => t.textContent).join(' ').toLowerCase();
    expect(words).toContain('snow');
    expect(words).toContain('1');
  });

  it('writes a heading for screen readers: kicker and title as one, the rest as paragraphs, marks as em', () => {
    fixture.detectChanges();
    const head = copy().querySelector('[role="heading"]') as HTMLElement;
    expect(head.getAttribute('aria-level')).toBe('2');
    expect(head.textContent).toBe('Chapter 1: Snow');
    const p = copy().querySelector('p') as HTMLElement;
    expect(p.textContent).toBe('Munich, winter 1987');
    expect(p.querySelector('em')?.textContent).toBe('winter');
  });

  it('in a chapter that is not numbered leaves the kicker out whole', () => {
    fixture.componentInstance.panelId = 'h0';
    fixture.detectChanges();
    expect(copy().querySelector('[role="heading"]')?.textContent).toBe('Before');
  });

  it('a language switch sets the type again', () => {
    fixture.detectChanges();
    const before = svg()?.outerHTML;
    fixture.componentInstance.locale = 'de-DE';
    fixture.detectChanges();
    expect(copy().querySelector('[role="heading"]')?.textContent).toBe('Kapitel 1: Schnee');
    expect(svg()?.outerHTML).not.toBe(before);
    expect(Array.from(svg()!.querySelectorAll('text')).map((t) => t.textContent).join(' ').toLowerCase()).toContain('schnee');
  });

  it('a text panel block is set for its host size and again when that changes', async () => {
    fixture.componentInstance.fill = true;
    fixture.componentInstance.layer = heading({ styleRef: 'quote' });
    fixture.detectChanges();
    await frames();
    expect(svg()?.getAttribute('viewBox')).toBe('0 0 400 600');
    fixture.componentInstance.width = 640;
    fixture.componentInstance.height = 360;
    fixture.detectChanges();
    await frames(3);
    expect(svg()?.getAttribute('viewBox')).toBe('0 0 640 360');
    expect(svg()?.querySelector('.pw-display-ground rect')?.getAttribute('fill')).toBe('#F4EFE6');
  });

  describe('entrance (opt-in)', () => {
    it('without an entrance the words show at once, also before the panel is current', () => {
      fixture.componentInstance.running = false;
      fixture.detectChanges();
      expect(el().classList.contains(DISPLAY_TEXT_WAITING_CLASS)).toBeFalse();
    });

    it('with an entrance the words wait for the panel to be shown and come in with it; the ground is drawn', async () => {
      fixture.componentInstance.layer = heading({ styleRef: 'fades', style: { groundOpacity: 1 } });
      fixture.componentInstance.running = false;
      fixture.detectChanges();
      expect(el().classList.contains(DISPLAY_TEXT_WAITING_CLASS)).toBeTrue();
      expect(svg()?.querySelector('.pw-display-ground')).not.toBeNull();
      fixture.componentInstance.running = true;
      fixture.detectChanges();
      for (let i = 0; i < 20 && el().classList.contains(DISPLAY_TEXT_WAITING_CLASS); i++) await frames(1);
      expect(el().classList.contains(DISPLAY_TEXT_WAITING_CLASS)).toBeFalse();
      const line = svg()!.querySelector('.pw-display-line') as SVGGElement;
      expect(line.getAnimations().length).toBeGreaterThan(0);
    });

    it('with reduced motion shows the end state at once, without an animation', () => {
      fixture.componentInstance.layer = heading({ styleRef: 'fades' });
      fixture.componentInstance.running = false;
      fixture.componentInstance.reduced = true;
      fixture.detectChanges();
      expect(el().classList.contains(DISPLAY_TEXT_WAITING_CLASS)).toBeFalse();
      expect((svg()!.querySelector('.pw-display-line') as SVGGElement).getAnimations().length).toBe(0);
    });
  });
});

describe('display-text-lettering helpers', () => {
  it('buildDisplayCopy: a quote is a blockquote with its attribution in a footer', () => {
    const container = document.createElement('div');
    buildDisplayCopy(container, [
      { role: 'body', text: 'Not all those who **wander** are lost.' },
      { role: 'attribution', text: 'J. R. R. Tolkien' },
    ], 'quote');
    const quote = container.querySelector('blockquote') as HTMLElement;
    expect(quote.querySelector('p')?.textContent).toBe('Not all those who wander are lost.');
    expect(quote.querySelector('strong')?.textContent).toBe('wander');
    expect(quote.querySelector('footer')?.textContent).toBe('J. R. R. Tolkien');
  });

  it('buildDisplayCopy: other purposes are paragraphs; the numeral only when it is all there is', () => {
    const container = document.createElement('div');
    buildDisplayCopy(container, [{ role: 'title', text: 'Meanwhile …' }, { role: 'number', text: '3' }], 'intertitle');
    expect(Array.from(container.children).map((c) => [c.tagName, c.textContent])).toEqual([['P', 'Meanwhile …']]);
    buildDisplayCopy(container, [{ role: 'number', text: '3' }], undefined);
    expect(container.textContent).toBe('3');
    // Markup in the words is text, never elements.
    buildDisplayCopy(container, [{ role: 'body', text: '<img src=x onerror=alert(1)>' }], 'note');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('buildDisplayCopy: a kicker that ends in punctuation is not followed by a colon', () => {
    const container = document.createElement('div');
    buildDisplayCopy(container, [{ role: 'kicker', text: 'Part one.' }, { role: 'title', text: 'Winter' }], 'part');
    expect(container.querySelector('[role="heading"]')?.textContent).toBe('Part one. Winter');
  });

  it('displayFontFamilies reads the families of font shorthands', () => {
    expect(displayFontFamilies(["100px 'Anton', 'Arial Narrow', sans-serif", "italic 700 100px 'Crimson Text Bold Italic', serif"]))
      .toEqual(['anton', 'arial narrow', 'sans-serif', 'crimson text bold italic', 'serif']);
  });

  it('displayEntranceKeyframes: fade is opacity only; rise and lines also rise', () => {
    expect(displayEntranceKeyframes('fade', 10).every((k) => k['transform'] === undefined)).toBeTrue();
    expect(displayEntranceKeyframes('rise', 10)[0]['transform']).toBe('translate(0px, 10px)');
  });
});
