/**
 * SfxLettering (the sound-effect chunk): what must not cost anything.
 *
 * - the same word in the same style and box is laid out once;
 * - a panel that is not shown yet is not laid out;
 * - one listener on `document.fonts` for all, and a face that arrives
 *   re-draws only the sound effects lettered in it;
 * - showing, hiding and the entrance leave nothing on the element.
 */
import type { PanelWaveManifest, SfxLayer } from '../../../types';
import { BubbleClock } from '../../../utils/bubble-clock';
import { SFX_ENTER_CLASS, SFX_HIDDEN_CLASS } from './sfx-layer.component';
import {
  SFX_ENTRANCES, SfxLettering, announceSfxFonts, requestSfxFonts, sfxAccessibleName, sfxFontFamilies, sfxStyleOf,
  type SfxLetteringInput,
} from './sfx-lettering';

const manifest = {
  meta: { default_locale: 'en-US' },
  settings: {
    typography: {
      sfx_style: { fontFamily: 'sans-serif', strokeWidth: 0.07 },
      sfxStyles: {
        impact: { fill: '#FFD400', enter: 'slam', enterMs: 40 },
        whoosh: { fontFamily: "'Test Whoosh', \"Comic Neue\", sans-serif" },
      },
    },
  },
} as unknown as PanelWaveManifest;

const layer = (extra: Partial<SfxLayer> = {}): SfxLayer =>
  ({ kind: 'sfx', id: 'sfx-door', text: { 'en-US': 'Slam!' }, styleRef: 'impact', ...extra }) as SfxLayer;

const input = (extra: Partial<SfxLetteringInput> = {}): SfxLetteringInput =>
  ({ layer: layer(), locale: 'en-US', boxWidth: 700, boxHeight: 260, reducedMotion: undefined, ...extra });

const face = (family: string): FontFace => new FontFace(family, 'url(data:font/woff2;base64,AA==)');

describe('SfxLettering', () => {
  let letterings: SfxLettering[];
  let hosts: HTMLElement[];
  let layouts: jasmine.Spy;

  /** A lettering in a host of its own; `clock` null = no panel clock. */
  function make(clock: BubbleClock | null = null, reduceMotion = false): { host: HTMLElement; lettering: SfxLettering } {
    const host = newHost();
    const lettering = new SfxLettering(host, { manifest: () => manifest, clock, print: () => false, reduceMotion: () => reduceMotion });
    letterings.push(lettering);
    return { host, lettering };
  }

  function newHost(): HTMLElement {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    return host;
  }

  beforeEach(() => {
    letterings = [];
    hosts = [];
    // One grapheme split per line of a layout: the words here are one line.
    const Segmenter = (Intl as unknown as { Segmenter: { prototype: { segment(text: string): unknown } } }).Segmenter;
    layouts = spyOn(Segmenter.prototype, 'segment').and.callThrough();
  });

  afterEach(() => {
    letterings.forEach((lettering) => lettering.destroy());
    hosts.forEach((host) => host.remove());
  });

  describe('layout', () => {
    it('lays the lettering out once for the same word, style and box', () => {
      const { host, lettering } = make();
      lettering.update(input());
      const svg = host.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(layouts).toHaveBeenCalledTimes(1);

      // the panel was resolved again: new objects, the same content
      lettering.update(input({ layer: layer() }));
      lettering.update(input({ reducedMotion: true }));
      expect(layouts).toHaveBeenCalledTimes(1);
      expect(host.querySelector('svg')).toBe(svg);
    });

    it('lays out again when the word, the style, the box or the language changes', () => {
      const { host, lettering } = make();
      lettering.update(input());
      lettering.update(input({ layer: layer({ text: { 'en-US': 'Bang!' } }) }));
      expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('BANG!');
      lettering.update(input({ layer: layer({ text: { 'en-US': 'Bang!' }, style: { fill: '#E8392B' } }) }));
      expect(host.innerHTML).toContain('fill="#E8392B"');
      lettering.update(input({ layer: layer({ text: { 'en-US': 'Bang!' }, style: { fill: '#E8392B' } }), boxWidth: 500 }));
      expect(host.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 500 260');
      expect(layouts).toHaveBeenCalledTimes(4);
      lettering.update(input({ layer: layer({ text: { 'en-US': 'Slam!', 'de-DE': 'Rumms!' } }), locale: 'de-DE' }));
      expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('RUMMS!');
    });

    it('keeps the SVG in the page when a new layout gives the same drawing', () => {
      const { host, lettering } = make();
      lettering.update(input());
      const svg = host.querySelector('svg');
      lettering.fontsArrived();
      expect(layouts).toHaveBeenCalledTimes(2);
      expect(host.querySelector('svg')).toBe(svg);
    });

    it('empties the host for an empty word', () => {
      const { host, lettering } = make();
      lettering.update(input());
      lettering.update(input({ layer: layer({ text: { 'en-US': '  ' } }) }));
      expect(host.children.length).toBe(0);
    });

    it('is not laid out while its panel is not shown', () => {
      const clock = new BubbleClock();
      clock.markAllDue();
      const { host, lettering } = make(clock);
      lettering.update(input());
      expect(layouts).not.toHaveBeenCalled();
      expect(host.querySelector('svg')).toBeNull();
      expect(host.classList.contains(SFX_HIDDEN_CLASS)).toBeTrue();

      clock.start();
      expect(layouts).toHaveBeenCalledTimes(1);
      expect(host.querySelector('svg')).not.toBeNull();
      expect(host.classList.contains(SFX_HIDDEN_CLASS)).toBeFalse();

      // shown anew: hidden again, the drawing stays and follows its inputs
      clock.reset();
      expect(host.classList.contains(SFX_HIDDEN_CLASS)).toBeTrue();
      lettering.update(input({ boxWidth: 400 }));
      expect(host.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 400 260');
    });

    it('is laid out at once on a finished clock and in a print render', () => {
      const clock = new BubbleClock();
      clock.finish();
      const done = make(clock);
      done.lettering.update(input());
      expect(done.host.querySelector('svg')).not.toBeNull();

      const host = newHost();
      const printed = new SfxLettering(host, { manifest: () => manifest, clock: new BubbleClock(), print: () => true, reduceMotion: () => false });
      letterings.push(printed);
      printed.update(input({ layer: layer({ showAtMs: 5000 }) }));
      expect(host.querySelector('svg')).not.toBeNull();
      expect(host.classList.contains(SFX_HIDDEN_CLASS)).toBeFalse();
    });
  });

  describe('fonts', () => {
    it('listens to the document\'s fonts once for all sound effects', () => {
      const add = spyOn(document.fonts, 'addEventListener').and.callThrough();
      const remove = spyOn(document.fonts, 'removeEventListener').and.callThrough();
      const three = [make(), make(), make()];
      three.forEach(({ lettering }) => lettering.update(input()));
      expect(add.calls.allArgs().filter(([type]) => type === 'loadingdone').length).toBe(1);
      three.forEach(({ lettering }) => lettering.destroy());
      expect(remove.calls.allArgs().filter(([type]) => type === 'loadingdone').length).toBe(1);
    });

    it('draws again only the sound effects lettered in a face that arrives', () => {
      const plain = make();
      const whoosh = make();
      plain.lettering.update(input());
      whoosh.lettering.update(input({ layer: layer({ id: 'sfx-wind', styleRef: 'whoosh' }) }));
      expect(whoosh.lettering.families).toEqual(['test whoosh', 'comic neue', 'sans-serif']);
      layouts.calls.reset();

      document.fonts.dispatchEvent(new FontFaceSetLoadEvent('loadingdone', { fontfaces: [face('Somebody Else')] }));
      expect(layouts).not.toHaveBeenCalled();

      const arrived = face('Test Whoosh');
      document.fonts.dispatchEvent(new FontFaceSetLoadEvent('loadingdone', { fontfaces: [arrived] }));
      expect(layouts).toHaveBeenCalledTimes(1);
      // the same face reported again (by the promise of its load) is not news
      announceSfxFonts([arrived]);
      expect(layouts).toHaveBeenCalledTimes(1);
    });

    it('draws every sound effect again when the browser does not say which faces arrived', () => {
      make().lettering.update(input());
      make().lettering.update(input());
      layouts.calls.reset();
      announceSfxFonts(undefined);
      expect(layouts).toHaveBeenCalledTimes(2);
    });

    it('reads the families of a font list', () => {
      expect(sfxFontFamilies("'Bangers', \"Comic Neue\" , sans-serif")).toEqual(['bangers', 'comic neue', 'sans-serif']);
    });

    it('asks ahead for the face of each sound effect of the next panels, once', () => {
      const check = spyOn(document.fonts, 'check').and.returnValue(false);
      const load = spyOn(document.fonts, 'load').and.returnValue(Promise.resolve([]));
      const next = { layers: [{ kind: 'image', id: 'bg' }, layer({ id: 'a', text: { 'en-US': 'Krak' }, styleRef: 'whoosh' }), layer({ id: 'b', text: { 'en-US': '' } })] };
      requestSfxFonts([next, null, { layers: [] }] as never, manifest, 'en-US');
      expect(load.calls.allArgs()).toEqual([["100px 'Test Whoosh', \"Comic Neue\", sans-serif", 'KRAK']]);
      requestSfxFonts([next] as never, manifest, 'en-US');
      expect(load).toHaveBeenCalledTimes(1);

      // a face the browser has is not asked for
      check.and.returnValue(true);
      requestSfxFonts([{ layers: [layer({ id: 'c', text: { 'en-US': 'Zap' }, styleRef: 'whoosh' })] }] as never, manifest, 'en-US');
      expect(load).toHaveBeenCalledTimes(1);
    });
  });

  describe('showing', () => {
    it('touches the host only when it is shown or hidden', () => {
      const clock = new BubbleClock();
      clock.markAllDue();
      const { host, lettering } = make(clock);
      lettering.update(input());
      clock.start();
      const toggle = spyOn(host.classList, 'toggle').and.callThrough();
      for (let i = 0; i < 5; i++) {
        clock.pause();
        clock.start();
      }
      lettering.update(input());
      expect(toggle).not.toHaveBeenCalled();
    });

    it('plays the entrance as an animation that leaves nothing behind', async () => {
      const clock = new BubbleClock();
      clock.markAllDue();
      const { host, lettering } = make(clock);
      lettering.update(input());
      clock.start();
      const [animation] = host.getAnimations();
      expect(host.classList.contains(`${SFX_ENTER_CLASS}slam`)).toBeTrue();
      expect(animation.effect?.getTiming().duration).toBe(40);
      await animation.finished;
      await new Promise((resolve) => setTimeout(resolve));
      expect(host.className).not.toContain(SFX_ENTER_CLASS);
      expect(host.getAnimations().length).toBe(0);
      expect(getComputedStyle(host).transform).toBe('none');
      expect(getComputedStyle(host).opacity).toBe('1');
    });

    it('plays the entrance again when the panel is shown anew', () => {
      const clock = new BubbleClock();
      clock.markAllDue();
      const { host, lettering } = make(clock);
      lettering.update(input());
      clock.start();
      const [first] = host.getAnimations();
      clock.reset();
      expect(host.getAnimations().length).toBe(0);
      expect(host.className).not.toContain(SFX_ENTER_CLASS);
      clock.markAllDue();
      clock.start();
      const [second] = host.getAnimations();
      expect(second).toBeDefined();
      expect(second).not.toBe(first);
    });

    it('plays no entrance for readers who asked for less motion, by setting or by system', () => {
      const bySetting = new BubbleClock();
      bySetting.markAllDue();
      const a = make(bySetting);
      a.lettering.update(input({ reducedMotion: true }));
      bySetting.start();
      expect(a.host.getAnimations().length).toBe(0);

      const bySystem = new BubbleClock();
      bySystem.markAllDue();
      const b = make(bySystem, true);
      b.lettering.update(input({ reducedMotion: false }));
      bySystem.start();
      expect(b.host.getAnimations().length).toBe(0);
      expect(b.host.classList.contains(SFX_HIDDEN_CLASS)).toBeFalse();
    });

    it('has an entrance for every value of the style but "none"', () => {
      expect(Object.keys(SFX_ENTRANCES).sort()).toEqual(['fade', 'pop', 'shake', 'slam', 'wipe']);
    });
  });

  it('resolves the style: work base, then the named style, then the layer\'s own', () => {
    const style = sfxStyleOf(layer({ style: { fill: '#E8392B' } }), manifest.settings?.typography);
    expect([style.fontFamily, style.strokeWidth, style.enter, style.fill]).toEqual(['sans-serif', 0.07, 'slam', '#E8392B']);
    expect(sfxStyleOf(layer({ styleRef: 'thunder' }), manifest.settings?.typography).enter).toBe('none');
    expect(sfxStyleOf(layer(), null).fontFamily).toContain('Bangers');
  });

  it('names the sound effect for screen readers by its alt, else by its word', () => {
    expect(sfxAccessibleName({ alt: { 'en-US': 'A door slams', 'de-DE': 'Eine Tür knallt zu' } }, 'SLAM!', 'de-DE', 'en-US')).toBe('Eine Tür knallt zu');
    expect(sfxAccessibleName({}, 'KRA-\nKOOM', 'en-US', 'en-US')).toBe('KRA- KOOM');
  });
});
