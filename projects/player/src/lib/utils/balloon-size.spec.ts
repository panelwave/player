import {
  BALLOON_SIZE_MIN_LETTERING_PX,
  balloonSizeFloorPx,
  balloonSizeToggleOffered,
  chosenBalloonSize,
  effectiveBalloonSize,
  nextBalloonSize,
  parseBalloonSize,
  parseBalloonSizeHostMode,
} from './balloon-size';

describe('balloon-size', () => {
  const panel = { panelView: true, phone: false };

  it('parses sizes and host modes, rejecting anything else', () => {
    expect(parseBalloonSize('large')).toBe('large');
    expect(parseBalloonSize('extra-large')).toBe('extra-large');
    expect(parseBalloonSize('huge')).toBeUndefined();
    expect(parseBalloonSize(null)).toBeUndefined();
    expect(parseBalloonSizeHostMode('auto')).toBe('auto');
    expect(parseBalloonSizeHostMode('normal')).toBe('normal');
    expect(parseBalloonSizeHostMode('xl')).toBeUndefined();
  });

  it('cycles Normal → Large → Extra large → Normal', () => {
    expect(nextBalloonSize('normal')).toBe('large');
    expect(nextBalloonSize('large')).toBe('extra-large');
    expect(nextBalloonSize('extra-large')).toBe('normal');
  });

  it('floors: 9 / 18 / 26 px', () => {
    expect(balloonSizeFloorPx('normal')).toBe(9);
    expect(balloonSizeFloorPx('large')).toBe(18);
    expect(balloonSizeFloorPx('extra-large')).toBe(26);
    expect(BALLOON_SIZE_MIN_LETTERING_PX.large).toBe(18);
  });

  describe('chosenBalloonSize (§22.3, first match wins)', () => {
    it('the host input wins over everything', () => {
      expect(chosenBalloonSize({ host: 'extra-large', workDefault: 'normal', workOffersToggle: true, stored: 'large' })).toBe('extra-large');
      expect(chosenBalloonSize({ host: 'normal', workDefault: 'large', workOffersToggle: false })).toBe('normal');
    });

    it('auto: the reader\'s stored choice, then the work default, then normal', () => {
      expect(chosenBalloonSize({ host: 'auto', workDefault: 'large', workOffersToggle: true, stored: 'extra-large' })).toBe('extra-large');
      expect(chosenBalloonSize({ workDefault: 'large', workOffersToggle: true })).toBe('large');
      expect(chosenBalloonSize({ workOffersToggle: true })).toBe('normal');
      expect(chosenBalloonSize({ workDefault: 'bogus', workOffersToggle: true, stored: 'bogus' })).toBe('normal');
    });

    it('with the switch hidden the work default applies and the stored choice is ignored', () => {
      expect(chosenBalloonSize({ workDefault: 'large', workOffersToggle: false, stored: 'extra-large' })).toBe('large');
      expect(chosenBalloonSize({ workOffersToggle: false, stored: 'extra-large' })).toBe('normal');
    });
  });

  describe('effectiveBalloonSize', () => {
    const big = { workOffersToggle: true, stored: 'extra-large' };

    it('panel view off phones gets the chosen size', () => {
      expect(effectiveBalloonSize(big, panel)).toBe('extra-large');
    });

    it('phones and other views keep normal balloons, whatever is chosen', () => {
      expect(effectiveBalloonSize(big, { panelView: true, phone: true })).toBe('normal');
      expect(effectiveBalloonSize(big, { panelView: false, phone: false })).toBe('normal');
      expect(effectiveBalloonSize({ host: 'large', workOffersToggle: true }, { panelView: true, phone: true })).toBe('normal');
    });
  });

  describe('balloonSizeToggleOffered', () => {
    it('off phones when the work offers it and the host leaves it to the reader', () => {
      expect(balloonSizeToggleOffered({ workOffersToggle: true, phone: false })).toBeTrue();
      expect(balloonSizeToggleOffered({ workOffersToggle: true, host: 'auto', phone: false })).toBeTrue();
    });

    it('never on phones, with the work switch hidden, a fixed host size, stage or print', () => {
      expect(balloonSizeToggleOffered({ workOffersToggle: true, phone: true })).toBeFalse();
      expect(balloonSizeToggleOffered({ workOffersToggle: false, phone: false })).toBeFalse();
      expect(balloonSizeToggleOffered({ workOffersToggle: true, host: 'large', phone: false })).toBeFalse();
      expect(balloonSizeToggleOffered({ workOffersToggle: true, phone: false, excluded: true })).toBeFalse();
    });
  });
});
