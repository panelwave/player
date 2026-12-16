import { homeFormatFor, parseScrollViewHostMode, scrollDeviceClass, scrollViewOffer } from './scroll-device';

describe('scroll-device', () => {
  describe('scrollDeviceClass', () => {
    it('phones by the short side, in both orientations', () => {
      expect(scrollDeviceClass(390, 844, true)).toBe('phone');
      expect(scrollDeviceClass(844, 390, true)).toBe('phone');
      // A phone-sized window without touch (a narrow desktop window) still reads as a phone.
      expect(scrollDeviceClass(375, 667, false)).toBe('phone');
    });

    it('tablets need a coarse pointer and a short side below 1100', () => {
      expect(scrollDeviceClass(820, 1180, true)).toBe('tablet');
      expect(scrollDeviceClass(1180, 820, true)).toBe('tablet');
      expect(scrollDeviceClass(1024, 1366, true)).toBe('tablet');
      expect(scrollDeviceClass(1366, 1100, true)).toBe('none');
    });

    it('foldables: folded is a phone, unfolded a tablet', () => {
      expect(scrollDeviceClass(344, 882, true)).toBe('phone');
      expect(scrollDeviceClass(673, 841, true)).toBe('tablet');
    });

    it('touch laptops and desktops are none (their primary pointer is fine)', () => {
      expect(scrollDeviceClass(1366, 768, false)).toBe('none');
      expect(scrollDeviceClass(1920, 1080, false)).toBe('none');
      expect(scrollDeviceClass(800, 700, false)).toBe('none');
    });

    it('an unmeasured viewport is none', () => {
      expect(scrollDeviceClass(0, 0, true)).toBe('none');
      expect(scrollDeviceClass(NaN, 800, true)).toBe('none');
    });
  });

  it('homeFormatFor maps device classes to their home formats', () => {
    expect(homeFormatFor('phone')).toBe('mobile-portrait');
    expect(homeFormatFor('tablet')).toBe('tablet-portrait');
    expect(homeFormatFor('none')).toBeNull();
  });

  it('parseScrollViewHostMode accepts auto, on and off only', () => {
    expect(parseScrollViewHostMode('on')).toBe('on');
    expect(parseScrollViewHostMode('off')).toBe('off');
    expect(parseScrollViewHostMode('auto')).toBe('auto');
    expect(parseScrollViewHostMode('ON')).toBeUndefined();
    expect(parseScrollViewHostMode(true)).toBeUndefined();
    expect(parseScrollViewHostMode(undefined)).toBeUndefined();
  });

  describe('scrollViewOffer', () => {
    const presets = {
      'mobile-portrait': { scrollView: true, scrollGap: 0.1 },
      'tablet-portrait': { scrollView: false },
      'flex-landscape': { scrollView: true },
    };

    it('auto: the home format preset must offer it', () => {
      expect(scrollViewOffer(presets, 'phone')).toEqual({ homeFormat: 'mobile-portrait', preset: presets['mobile-portrait'] });
      expect(scrollViewOffer(presets, 'tablet')).toBeNull();
      expect(scrollViewOffer(presets, 'none')).toBeNull();
      expect(scrollViewOffer(undefined, 'phone')).toBeNull();
    });

    it('a rotated phone keeps its home format (the active page format does not matter)', () => {
      const portrait = scrollViewOffer(presets, scrollDeviceClass(390, 844, true));
      const landscape = scrollViewOffer(presets, scrollDeviceClass(844, 390, true));
      expect(landscape).toEqual(portrait);
    });

    it('on: offered everywhere, with the home or the mobile-portrait values', () => {
      expect(scrollViewOffer(presets, 'none', 'on')).toEqual({ homeFormat: 'mobile-portrait', preset: presets['mobile-portrait'] });
      expect(scrollViewOffer({}, 'tablet', 'on')).toEqual({ homeFormat: 'tablet-portrait', preset: {} });
      expect(scrollViewOffer(presets, 'tablet', 'on')?.preset).toBe(presets['tablet-portrait']);
    });

    it('off: never offered', () => {
      expect(scrollViewOffer(presets, 'phone', 'off')).toBeNull();
    });
  });
});
