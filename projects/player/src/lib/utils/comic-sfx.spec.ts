// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/comic-sfx.spec.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

import {
  DEFAULT_SFX_STYLE, ResolvedSfxStyle, SFX_ARC_RADIANS, SFX_BLOCK_MAX_COPIES, SFX_NOMINAL_SIZE, SfxMeasure, SfxPaint, SfxStyle,
  canvasSfxMeasure, clearSfxMeasureCache, diffSfxStyle, layoutSfx, parseHexAlpha, resolveSfxStyle, sanitizeSfxStyle, sfxGraphemes,
  sfxHasGradient, sfxHasOuterStroke, sfxHasShadow, sfxIsRunScript, sfxLines, sfxNaturalSize, sfxPaintToSvg, sfxPaintToSvgElement,
} from './comic-sfx';

/**
 * A fixed-pitch test face: every letter advances 60 and inks 50 × 70 above
 * the baseline (5 in from each side); a space advances 30 and inks nothing.
 * `pairs` shortens the advance of a pair, like a kerning pair does.
 */
function fakeMeasure(pairs: Record<string, number> = {}): SfxMeasure {
  return (text) => {
    const chars = Array.from(text);
    let width = 0;
    chars.forEach((ch, i) => {
      width += ch === ' ' ? 30 : 60;
      if (i > 0) width += pairs[chars[i - 1] + ch] ?? 0;
    });
    const inked = chars.some((ch) => ch !== ' ');
    return inked ? { width, left: -5, right: width - 5, ascent: 70, descent: 0 } : { width, left: 0, right: 0, ascent: 0, descent: 0 };
  };
}

/** A style without outline and shadow, so the ink is the letters alone. */
const bare = (extra: SfxStyle = {}): ResolvedSfxStyle => resolveSfxStyle({ strokeWidth: 0 }, extra);
const lay = (text: string, style: ResolvedSfxStyle, width = 1000, height = 1000, extra: Partial<Parameters<typeof layoutSfx>[0]> = {}): SfxPaint =>
  layoutSfx({ text, style, width, height, seed: 'sfx-1', measure: fakeMeasure(), ...extra });

/** Where a layout point lands in the box. */
const toBox = (p: SfxPaint, x: number, y: number): [number, number] => {
  const [a, b, c, d, e, f] = p.matrix;
  return [a * x + c * y + e, b * x + d * y + f];
};

describe('comic-sfx', () => {
  describe('style cascade', () => {
    it('starts from the format defaults', () => {
      expect(resolveSfxStyle()).toEqual({ ...DEFAULT_SFX_STYLE });
      expect(resolveSfxStyle().fontFamily).toBe("'Bangers', 'Comic Neue', sans-serif");
      expect(resolveSfxStyle().strokeWidth).toBe(0.08);
      expect(resolveSfxStyle().shadowColor).toBeUndefined();
    });

    it('lets later levels win field by field', () => {
      const style = resolveSfxStyle(
        { fontFamily: "'Anton', sans-serif", strokeColor: '#111111', strokeWidth: 0.07 },
        { fill: '#FFFFFF', slant: 14 },
        { fill: '#E8392B' },
        null,
        undefined,
      );
      expect(style.fontFamily).toBe("'Anton', sans-serif");
      expect(style.strokeColor).toBe('#111111');
      expect(style.strokeWidth).toBe(0.07);
      expect(style.slant).toBe(14);
      expect(style.fill).toBe('#E8392B');
      expect(style.lineHeight).toBe(0.9);
    });

    it('drops what is not a valid style field and clamps numbers to their ranges', () => {
      const dirty = {
        strokeWidth: 3, arc: -7, enterMs: 2500.6, jitter: 'lots', fill: 'yellow', fill2: '#abc', shadowColor: '#00000080',
        fontFamily: "'Bangers'; background:url(x)", writingMode: 'diagonal', enter: 'explode', lineJoin: 'miter', sparkle: 1, uppercase: 'yes',
      } as unknown as SfxStyle;
      expect(sanitizeSfxStyle(dirty)).toEqual({ strokeWidth: 0.5, arc: -1, enterMs: 2000, fill2: '#abc', shadowColor: '#00000080', lineJoin: 'miter' });
      expect(sanitizeSfxStyle(null)).toEqual({});
      expect(resolveSfxStyle(dirty).fill).toBe(DEFAULT_SFX_STYLE.fill);
    });

    it('refuses font families that could leave their declaration', () => {
      for (const bad of ['a;b', 'a{b', 'a<b', 'a\\b', 'a\nb', 'x'.repeat(201), '   ']) {
        expect(sanitizeSfxStyle({ fontFamily: bad }).fontFamily).withContext(JSON.stringify(bad)).toBeUndefined();
      }
      expect(sanitizeSfxStyle({ fontFamily: "  'Road Rage', 'Comic Neue', sans-serif " }).fontFamily).toBe("'Road Rage', 'Comic Neue', sans-serif");
    });

    it('diffs an edited style against its base', () => {
      const base = resolveSfxStyle({ fill: '#FFD400', strokeWidth: 0.07 });
      expect(diffSfxStyle(base, { ...base })).toEqual({});
      expect(diffSfxStyle(base, { ...base, fill: '#ffd400' })).toEqual({});
      expect(diffSfxStyle(base, { ...base, fill: '#E8392B', jitter: 0.4, strokeWidth: 0.07 })).toEqual({ fill: '#E8392B', jitter: 0.4 });
      expect(diffSfxStyle(base, { shadowColor: '#000000' })).toEqual({ shadowColor: '#000000' });
    });

    it('knows which features a style switches on', () => {
      expect(sfxHasShadow(resolveSfxStyle())).toBe(false);
      expect(sfxHasShadow(resolveSfxStyle({ shadowColor: '#000000' }))).toBe(true);
      expect(sfxHasShadow(resolveSfxStyle({ shadowColor: '#00000000' }))).toBe(false);
      expect(sfxHasShadow(resolveSfxStyle({ shadowColor: '#000000', shadowX: 0, shadowY: 0 }))).toBe(false);
      expect(sfxHasShadow(resolveSfxStyle({ shadowColor: '#000000', shadowX: 0, shadowY: 0, shadowBlur: 0.2 }))).toBe(true);
      expect(sfxHasShadow(resolveSfxStyle({ shadowColor: '#000000', shadowX: 0, shadowY: 0, shadowBlur: 0.2, shadowStyle: 'block' }))).toBe(false);
      expect(sfxHasGradient(resolveSfxStyle({ fill: '#FFD400', fill2: '#ffd400' }))).toBe(false);
      expect(sfxHasGradient(resolveSfxStyle({ fill: '#FFD400', fill2: '#FF7A00' }))).toBe(true);
      expect(sfxHasOuterStroke(resolveSfxStyle({ outerStrokeColor: '#FFFFFF' }))).toBe(false);
      expect(sfxHasOuterStroke(resolveSfxStyle({ outerStrokeColor: '#FFFFFF', outerStrokeWidth: 0.05 }))).toBe(true);
      expect(parseHexAlpha('#11223380')).toEqual({ color: '#112233', opacity: 0.502 });
      expect(parseHexAlpha('#abc')).toEqual({ color: '#abc', opacity: 1 });
    });
  });

  describe('text', () => {
    it('letters in capitals unless the style says otherwise', () => {
      expect(sfxLines('Straße boom', { uppercase: true })).toEqual(['STRASSE BOOM']);
      expect(sfxLines('tap tap', { uppercase: false })).toEqual(['tap tap']);
    });

    it('breaks only at explicit line breaks and drops blank lines at the ends', () => {
      expect(sfxLines('\n\nkra-\r\nkoom!  \n\n', { uppercase: true })).toEqual(['KRA-', 'KOOM!']);
      expect(sfxLines('a\n\nb', { uppercase: false })).toEqual(['a', '', 'b']);
      expect(sfxLines('   ', { uppercase: true })).toEqual([]);
      expect(sfxLines(Array(20).fill('x').join('\n'), { uppercase: false }).length).toBe(8);
    });

    it('splits into letters as a reader counts them', () => {
      expect(sfxGraphemes('ドドド')).toEqual(['ド', 'ド', 'ド']);
      const eAcute = 'e' + String.fromCharCode(0x301);   // e + combining acute: one letter, two code points
      expect(sfxGraphemes(eAcute + 'a')).toEqual([eAcute, 'a']);
      expect(sfxGraphemes('A👍🏽B')).toEqual(['A', '👍🏽', 'B']);
    });

    it('recognises scripts that have to stay one run', () => {
      expect(sfxIsRunScript('بوم')).toBe(true);
      expect(sfxIsRunScript('בום')).toBe(true);
      expect(sfxIsRunScript('धड़ाम')).toBe(true);
      expect(sfxIsRunScript('BOOM')).toBe(false);
      expect(sfxIsRunScript('ドカーン')).toBe(false);
      expect(sfxIsRunScript('쾅')).toBe(false);
      expect(sfxIsRunScript('БУМ')).toBe(false);
    });
  });

  describe('layout', () => {
    it('places letters by their advances, centred on the line', () => {
      const p = lay('BOOM', bare());
      expect(p.empty).toBe(false);
      expect(p.glyphs.map((g) => g.text)).toEqual(['B', 'O', 'O', 'M']);
      expect(p.glyphs.map((g) => g.x)).toEqual([-90, -30, 30, 90]);
      expect(p.glyphs.every((g) => g.y === 0 && g.rotate === 0 && g.scale === 1)).toBe(true);
      expect(p.fontSize).toBe(SFX_NOMINAL_SIZE);
      expect(p.ink).toEqual({ x: -115, y: -70, width: 230, height: 70 });
    });

    it('keeps kerning pairs: an advance is the difference of two prefix widths', () => {
      const p = layoutSfx({ text: 'AVA', style: bare(), width: 1000, height: 1000, measure: fakeMeasure({ AV: -12, VA: -8 }) });
      // The pairs pull V 12 and the second A 8 closer: letters start at 0, 48 and 100, the line is 160 wide.
      expect(p.glyphs.map((g) => g.x)).toEqual([-50, -2, 50]);
    });

    it('does not draw white space but keeps its room', () => {
      const p = lay('A B', bare());
      expect(p.glyphs.map((g) => g.text)).toEqual(['A', 'B']);
      expect(p.glyphs[1].x - p.glyphs[0].x).toBe(90);
    });

    it('fits the ink into the box, evenly and centred', () => {
      const p = lay('BOOM', bare(), 920, 560);   // ink 230 × 70 → scale 4 fills the width
      expect(p.matrix).toEqual([4, 0, 0, 4, 460, 420]);
      expect(toBox(p, p.ink.x, p.ink.y)).toEqual([0, 140]);
      expect(toBox(p, p.ink.x + p.ink.width, p.ink.y + p.ink.height)).toEqual([920, 420]);
      expect(p.emSize).toBe(400);
    });

    it('stretches the ink to the box in both directions when asked', () => {
      const p = lay('BOOM', bare(), 920, 560, { fit: 'stretch' });
      expect(toBox(p, p.ink.x, p.ink.y)).toEqual([0, 0]);
      expect(toBox(p, p.ink.x + p.ink.width, p.ink.y + p.ink.height)).toEqual([920, 560]);
      expect(p.matrix[0]).toBe(4);
      expect(p.matrix[3]).toBe(8);
    });

    it('fits a longer word of another language into the same box at a smaller size', () => {
      const short = lay('BOOM', bare(), 920, 560);
      const long = lay('KRAWUMMS', bare(), 920, 560);
      expect(long.emSize).toBeLessThan(short.emSize);
      expect(toBox(long, long.ink.x + long.ink.width, 0)[0]).toBeCloseTo(920, 3);
    });

    it('counts outlines into the ink that is fitted', () => {
      const plain = sfxNaturalSize('BOOM', bare(), fakeMeasure());
      const outlined = sfxNaturalSize('BOOM', resolveSfxStyle({ strokeWidth: 0.1, outerStrokeColor: '#FFFFFF', outerStrokeWidth: 0.05 }), fakeMeasure());
      expect(plain).toEqual({ width: 230, height: 70 });
      expect(outlined).toEqual({ width: 260, height: 100 });
      // an outer outline without a colour is not drawn and takes no room
      expect(sfxNaturalSize('BOOM', resolveSfxStyle({ strokeWidth: 0.1, outerStrokeWidth: 0.05 }), fakeMeasure())).toEqual({ width: 250, height: 90 });
    });

    it('counts the shadow into the ink', () => {
      const s = sfxNaturalSize('BOOM', bare({ shadowColor: '#000000', shadowX: 0.2, shadowY: 0.1 }), fakeMeasure());
      expect(s).toEqual({ width: 250, height: 80 });
      const blurred = sfxNaturalSize('BOOM', bare({ shadowColor: '#000000', shadowX: 0.2, shadowY: 0.1, shadowBlur: 0.1 }), fakeMeasure());
      expect(blurred).toEqual({ width: 260, height: 90 });
    });

    it('puts further lines below, centred', () => {
      const p = lay('KRA\nKOOOM', bare());
      const first = p.glyphs.filter((g) => g.y === 0), second = p.glyphs.filter((g) => g.y === 90);
      expect(first.length).toBe(3);
      expect(second.length).toBe(5);
      expect(first[0].x + first[2].x).toBe(0);
      expect(second[0].x + second[4].x).toBe(0);
      expect(lay('A\nB', bare({ lineHeight: 1.5 })).glyphs[1].y).toBe(150);
    });

    it('bends the baseline: an arch drops the ends and turns the letters outward', () => {
      const p = lay('BOOOM', bare({ arc: 1 }));
      const [a, , c, , e] = p.glyphs;
      expect(c.x).toBe(0);
      expect(c.rotate).toBe(0);
      expect(a.rotate).toBeLessThan(0);
      expect(e.rotate).toBe(-a.rotate);
      expect(a.y).toBeGreaterThan(c.y);
      expect(e.y).toBe(a.y);
      // the line (300 wide) spans a third of a circle; the outer letters sit 120 of its 300 from the middle
      expect(e.rotate).toBeCloseTo((((120 / 300) * SFX_ARC_RADIANS) * 180) / Math.PI, 2);
      const valley = lay('BOOOM', bare({ arc: -1 }));
      expect(valley.glyphs[0].y).toBeLessThan(valley.glyphs[2].y);
      expect(valley.glyphs[4].rotate).toBe(-e.rotate);
    });

    it('swings the baseline with wave', () => {
      const p = lay('BOOOM', bare({ wave: 1 }));
      expect(p.glyphs.map((g) => g.y)).toEqual([0, -25, 0, 25, 0]);
      expect(lay('B', bare({ wave: 1 })).glyphs[0].y).toBe(0);
    });

    it('lets letters grow along the word and keeps them centred on the line', () => {
      const p = lay('BOOOM', bare({ grow: 1 }));
      const scales = p.glyphs.map((g) => g.scale);
      expect(scales[4] / scales[0]).toBeCloseTo(2, 3);
      expect(scales[2]).toBe(1);
      expect(scales[0] * scales[4]).toBeCloseTo(1, 3);
      // middle of the ink (35 above the baseline at scale 1) stays on one line
      p.glyphs.forEach((g) => expect(g.y - 35 * g.scale).toBeCloseTo(-35, 2));
      const shrinking = lay('BOOOM', bare({ grow: -1 }));
      expect(shrinking.glyphs[4].scale / shrinking.glyphs[0].scale).toBeCloseTo(0.5, 3);
    });

    it('shears the whole word with slant and still fits it', () => {
      const p = lay('BOOM', bare({ slant: 20 }), 920, 560);
      const k = Math.tan((20 * Math.PI) / 180);
      expect(p.matrix[2]).toBeCloseTo(-k * p.matrix[0], 5);
      expect(p.ink.width).toBeCloseTo(230 + 70 * k, 6);
      expect(toBox(p, -115, 0)[0]).toBeCloseTo(0, 2);              // bottom-left corner of the ink
      expect(toBox(p, 115, -70)[0]).toBeCloseTo(920, 2);           // top-right corner leans out to the right edge
    });

    it('shakes the letters the same way for the same seed', () => {
      const style = bare({ jitter: 1 });
      const a = lay('BOOM', style, 1000, 1000, { seed: 'sfx-door' });
      const b = lay('BOOM', style, 1000, 1000, { seed: 'sfx-door' });
      const c = lay('BOOM', style, 1000, 1000, { seed: 'sfx-tap' });
      expect(a).toEqual(b);
      expect(a.glyphs.map((g) => g.rotate)).not.toEqual(c.glyphs.map((g) => g.rotate));
      const still = lay('BOOM', bare());
      a.glyphs.forEach((g, i) => {
        expect(Math.abs(g.rotate)).toBeLessThanOrEqual(8);
        expect(Math.abs(g.x - still.glyphs[i].x)).toBeLessThanOrEqual(6);
        expect(Math.abs(g.y - still.glyphs[i].y)).toBeLessThanOrEqual(6);
      });
      expect(a.glyphs.some((g) => g.rotate !== 0)).toBe(true);
    });

    it('stacks the letters of vertical writing, columns from right to left', () => {
      const p = lay('ドカン\nドン', bare({ writingMode: 'vertical' }));
      const first = p.glyphs.slice(0, 3), second = p.glyphs.slice(3);
      expect(new Set(first.map((g) => g.x)).size).toBe(1);
      expect(first.map((g) => g.y)).toEqual([85, 185, 285]);        // ink centred in cells of one em
      expect(second[0].x).toBe(first[0].x - 90);
      expect(p.ink.height).toBe(270);
    });

    it('lays long-vowel marks and dashes down in vertical writing', () => {
      const p = lay('ドーン', bare({ writingMode: 'vertical' }));
      expect(p.glyphs.map((g) => g.rotate)).toEqual([0, 90, 0]);
      // the turned mark is still centred in its cell (cell centre y = 150, column x = 0)
      const bar = p.glyphs[1];
      const [cx, cy] = [bar.x + 35, bar.y];                          // ink centre (0, −35) turned a quarter → (35, 0)
      expect([cx, cy]).toEqual([0, 150]);
    });

    it('draws joined scripts as one run and ignores the per-letter fields for them', () => {
      const p = lay('بوم', bare({ arc: 1, wave: 1, grow: 1, jitter: 1 }));
      expect(p.glyphs.length).toBe(1);
      expect(p.glyphs[0]).toEqual({ text: 'بوم', x: 0, y: 0, rotate: 0, scale: 1 });
      const vertical = lay('بوم', bare({ writingMode: 'vertical' }));
      expect(vertical.glyphs.length).toBe(1);
    });

    it('has nothing to draw for no text, white space or an empty box', () => {
      for (const p of [lay('', bare()), lay('  \n ', bare()), lay('BOOM', bare(), 0, 100), lay('BOOM', bare(), 100, 0)]) {
        expect(p.empty).toBe(true);
        expect(p.glyphs).toEqual([]);
        expect(p.groups).toEqual([]);
        expect(sfxPaintToSvg(p, 'x')).toBe('');
      }
    });
  });

  describe('paint list', () => {
    it('paints outline behind fill: stroke of twice the width, then the fill', () => {
      const p = lay('BOOM', resolveSfxStyle({ strokeWidth: 0.08, strokeColor: '#111111', fill: '#FFD400' }));
      expect(p.groups.length).toBe(1);
      expect(p.groups[0]).toEqual({
        role: 'lettering', opacity: 1, blur: 0,
        ops: [{ dx: 0, dy: 0, stroke: '#111111', strokeWidth: 16 }, { dx: 0, dy: 0, fill: '#FFD400' }],
      });
    });

    it('puts a second outline around the first', () => {
      const p = lay('BOOM', resolveSfxStyle({ strokeWidth: 0.08, outerStrokeColor: '#FFFFFF', outerStrokeWidth: 0.05 }));
      expect(p.groups[0].ops.map((op) => [op.stroke ?? op.fill, op.strokeWidth])).toEqual([['#FFFFFF', 26], ['#000000', 16], ['#FFD400', undefined]]);
    });

    it('leaves the outline out at width 0', () => {
      expect(lay('BOOM', bare()).groups[0].ops).toEqual([{ dx: 0, dy: 0, fill: '#FFD400' }]);
    });

    it('draws a drop shadow as one layer behind the lettering, with opacity and blur', () => {
      const p = lay('BOOM', resolveSfxStyle({ shadowColor: '#11223380', shadowX: 0.1, shadowY: 0.05, shadowBlur: 0.2 }));
      expect(p.groups.map((g) => g.role)).toEqual(['shadow', 'lettering']);
      expect(p.groups[0]).toEqual({
        role: 'shadow', opacity: 0.502, blur: 10,
        ops: [{ dx: 10, dy: 5, fill: '#112233', stroke: '#112233', strokeWidth: 16 }],
      });
    });

    it('sweeps a block shadow in small steps and never blurs it', () => {
      const p = lay('BOOM', resolveSfxStyle({ shadowColor: '#111111', shadowStyle: 'block', shadowX: 0.07, shadowY: 0.07, shadowBlur: 0.5 }));
      const shadow = p.groups[0];
      expect(shadow.blur).toBe(0);
      expect(shadow.ops.length).toBe(14);                            // 9.9 units in steps of at most 0.75
      expect(shadow.ops[shadow.ops.length - 1]).toEqual(jasmine.objectContaining({ dx: 7, dy: 7 }));
      expect(shadow.ops[0].dx).toBeCloseTo(0.5, 3);
      const far = lay('BOOM', resolveSfxStyle({ shadowColor: '#111111', shadowStyle: 'block', shadowX: 1, shadowY: 1 }));
      expect(far.groups[0].ops.length).toBe(SFX_BLOCK_MAX_COPIES);
    });

    it('runs one gradient across the whole word', () => {
      const p = lay('BOOM', bare({ fill: '#FFD400', fill2: '#FF7A00', fillAngle: 0 }));
      expect(p.gradient).toEqual(['#FFD400', '#FF7A00']);
      expect(p.groups[0].ops[0].fill).toBe('gradient');
      // left to right over the letters' ink (−115 … 115): each letter gets the line in its own coordinates
      expect(p.glyphs[0].gradient).toEqual([-25, -35, 205, -35]);
      expect(p.glyphs[3].gradient).toEqual([-205, -35, 25, -35]);
      const down = lay('BOOM', bare({ fill: '#FFD400', fill2: '#FF7A00' }));       // 90° = top to bottom
      expect(down.glyphs[0].gradient).toEqual([90, -70, 90, 0]);
      expect(lay('BOOM', bare()).gradient).toBeNull();
    });
  });

  describe('SVG painter', () => {
    const style = resolveSfxStyle({
      fontFamily: "'Road Rage', \"Comic Neue\", sans-serif", strokeWidth: 0.08, lineJoin: 'miter',
      fill2: '#FF7A00', shadowColor: '#00000080', shadowBlur: 0.1,
    });
    const svg = sfxPaintToSvg(lay('A<&"B', style, 400, 200), 'sfx door/1');

    it('wraps everything in the layout matrix and names the face once', () => {
      expect(svg).toMatch(/^<g transform="matrix\([-0-9. ]+\)" font-family="'Road Rage', &quot;Comic Neue&quot;, sans-serif" font-size="100"/);
      expect(svg).toContain('text-anchor="middle"');
      expect(svg).toContain('stroke-linejoin="miter"');
      expect(svg).toContain('stroke-miterlimit="4"');
    });

    it('escapes the text and makes ids safe', () => {
      expect(svg).toContain('>&lt;</text>');
      expect(svg).toContain('>&amp;</text>');
      expect(svg).toContain('>&quot;</text>');
      expect(svg).toContain('id="sfx_door_1-g"');
      expect(svg).not.toContain('sfx door/1');
    });

    it('draws every pass over the shared letter group, shadow first', () => {
      const shadowAt = svg.indexOf('class="pw-sfx-shadow"'), letteringAt = svg.indexOf('class="pw-sfx-lettering"');
      expect(shadowAt).toBeGreaterThan(0);
      expect(letteringAt).toBeGreaterThan(shadowAt);
      expect(svg).toMatch(/<g class="pw-sfx-shadow" opacity="0\.502" filter="url\(#sfx_door_1-b0\)"><use href="#sfx_door_1-g" transform="translate\(6 6\)" fill="#000000" stroke="#000000" stroke-width="16"\/><\/g>/);
      expect(svg).toMatch(/<filter id="sfx_door_1-b0" filterUnits="userSpaceOnUse"[^>]*><feGaussianBlur stdDeviation="5"\/><\/filter>/);
      expect(svg).toContain('<use href="#sfx_door_1-g" fill="none" stroke="#000000" stroke-width="16"/>');
    });

    it('gives each letter its part of the gradient', () => {
      expect((svg.match(/<linearGradient /g) ?? []).length).toBe(5);
      expect(svg).toContain('fill="url(#sfx_door_1-f0)"');
      expect(svg).toContain('<stop offset="0" stop-color="#FFD400"/><stop offset="1" stop-color="#FF7A00"/>');
    });

    it('builds a complete svg element that does not clip', () => {
      const el = sfxPaintToSvgElement(lay('BOOM', bare(), 400, 200), 'a', 'Sound effect: BOOM');
      expect(el).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" class="pw-sfx" viewBox="0 0 400 200"/);
      expect(el).toContain('overflow="visible"');
      expect(el).toContain('role="img" aria-label="Sound effect: BOOM"');
      expect(sfxPaintToSvgElement(lay('BOOM', bare(), 400, 200), 'a')).toContain('aria-hidden="true"');
    });
  });

  describe('canvasSfxMeasure', () => {
    it('measures with a canvas and caches per font and text', () => {
      clearSfxMeasureCache();
      const m = canvasSfxMeasure('BOOM', 'sans-serif', 100);
      expect(m.width).toBeGreaterThan(100);
      expect(m.ascent).toBeGreaterThan(40);
      expect(m.left + m.right).toBeGreaterThan(100);
      expect(canvasSfxMeasure('BOOM', 'sans-serif', 100)).toBe(m);
      clearSfxMeasureCache();
      expect(canvasSfxMeasure('BOOM', 'sans-serif', 100)).not.toBe(m);
      const space = canvasSfxMeasure(' ', 'sans-serif', 100);
      expect(space.width).toBeGreaterThan(0);
      expect(space.left + space.right).toBeCloseTo(0, 6);
    });

    it('lays a real word out as wide as the browser sets it in one run', () => {
      const p = layoutSfx({ text: 'AVATAR WAVE', style: bare({ fontFamily: 'serif' }), width: 2000, height: 400, measure: canvasSfxMeasure });
      const run = canvasSfxMeasure('AVATAR WAVE', 'serif', 100);
      // letters' ink spans what the run's ink spans
      expect(p.ink.width).toBeCloseTo(run.left + run.right, 0);
    });
  });
});
