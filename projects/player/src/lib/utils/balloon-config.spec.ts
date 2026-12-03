import { DEFAULT_BALLOON_CONFIG, PAGE_LETTERING_FACTOR, balloonConfigToRenderOptions, mergeBalloonConfig, pageLetteringFactor, pageLetteringScale } from './balloon-config';

describe('balloonConfigToRenderOptions — balloon styles (schema 1.17)', () => {
  it('defaults to a solid line, a crisp edge and an opaque fill', () => {
    const o = balloonConfigToRenderOptions(DEFAULT_BALLOON_CONFIG);
    expect(o['strokeStyle']).toBe('solid');
    expect(o['fillFade']).toBe(0);
    expect(o['fillOpacity']).toBe(1);
  });

  it('passes the style fields through the cascade and keeps strokeWidth 0', () => {
    const cfg = mergeBalloonConfig(DEFAULT_BALLOON_CONFIG, { strokeStyle: 'brush', fillFade: 10, fillOpacity: 0.5, strokeWidth: 0 });
    const o = balloonConfigToRenderOptions(cfg);
    expect(o['strokeStyle']).toBe('brush');
    expect(o['fillFade']).toBe(10);
    expect(o['fillOpacity']).toBe(0.5);
    expect(o['strokeWidth']).toBe(0);
  });
});

describe('pageLetteringScale', () => {
  it('letters pages up to Desktop width at three quarters of panel view', () => {
    expect(PAGE_LETTERING_FACTOR).toBe(0.75);
    expect(pageLetteringScale(794)).toBeCloseTo(0.75 * 794 * 9 / 16 / 1123, 9); // A4 ≈ 0.30
    expect(pageLetteringScale(1920)).toBeCloseTo(0.75 * 1080 / 1123, 9);       // Desktop ≈ 0.72
  });

  it('eases to 0.6 for pages wider than Desktop (Bigscreen ≈ 1.15), like the CMS editor', () => {
    expect(pageLetteringFactor(2880)).toBeCloseTo(0.675, 9);
    expect(pageLetteringScale(3840)).toBeCloseTo(0.6 * 2160 / 1123, 9);
    expect(pageLetteringFactor(7680)).toBe(0.6);
  });
});
