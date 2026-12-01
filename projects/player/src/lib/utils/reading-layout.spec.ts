import { READING_MEASURE_EM, readingColumns, readingStyleRatio, readingTextFramePx } from './reading-layout';

describe('reading layout (format 1.16)', () => {
  it('sizes body text per page format, book size on paper', () => {
    expect(readingTextFramePx('a4-portrait', { width: 794, height: 1123 })).toBe(14);
    expect(readingTextFramePx('mobile-portrait', { width: 375, height: 667 })).toBe(16);
    expect(readingTextFramePx('desktop-landscape', { width: 1920, height: 1080 })).toBe(20);
    expect(readingTextFramePx('bigscreen-landscape', { width: 3840, height: 2160 })).toBe(40);
    // unknown format: from the shorter side, 14–40
    expect(readingTextFramePx('custom', { width: 1920, height: 1080 })).toBe(20);
    expect(readingTextFramePx(undefined, { width: 300, height: 200 })).toBe(14);
    expect(readingTextFramePx(null, { width: 0, height: 0 })).toBe(16);
  });

  it('a text style\'s sizePt counts against 10.5 pt', () => {
    expect(readingStyleRatio(10.5)).toBe(1);
    expect(readingStyleRatio(11)).toBeCloseTo(11 / 10.5, 6);
    expect(readingStyleRatio(undefined)).toBe(1);
    expect(readingStyleRatio(0)).toBe(1);
  });

  it('a wide landscape box gets two columns of at most ~70 characters, centred', () => {
    // Desktop Homer box: 1700 × 480 at 20 px → two columns of 33 em (660 px) + 50 px gap
    const cols = readingColumns({ width: 1700, height: 480 }, 20);
    expect(cols.columns).toBe(2);
    expect(cols.gap).toBe(50);
    expect(cols.width).toBe(2 * READING_MEASURE_EM * 20 + 50);
    // A4 landscape box: 1000 × 420 at 14 px → two full 33 em columns (959 px), centred
    const a4 = readingColumns({ width: 1000, height: 420 }, 14);
    expect(a4.columns).toBe(2);
    expect(a4.width).toBe(2 * READING_MEASURE_EM * 14 + 35);
    // A narrower landscape box: the two columns share its width
    expect(readingColumns({ width: 800, height: 400 }, 14).width).toBe(800);
  });

  it('portrait boxes get one column: narrower than a wide page, the full width on a phone', () => {
    expect(readingColumns({ width: 700, height: 780 }, 14)).toEqual({ columns: 1, width: READING_MEASURE_EM * 14, gap: 35 });
    expect(readingColumns({ width: 340, height: 500 }, 16).width).toBe(340);
  });

  it('a landscape box too narrow for two readable columns stays one column; maxColumns 1 forces one', () => {
    expect(readingColumns({ width: 600, height: 300 }, 16).columns).toBe(1);
    expect(readingColumns({ width: 1700, height: 480 }, 20, 1)).toEqual({ columns: 1, width: READING_MEASURE_EM * 20, gap: 50 });
  });
});
