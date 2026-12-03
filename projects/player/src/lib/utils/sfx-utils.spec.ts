import type { Layer, Panel } from '../types';
import {
  SFX_SOUND_OFFSET_MAX_MS, hasTimedSfx, isSfxLayer, lastSfxShowAtMs, sfxAccessibleName, sfxBoxOf, sfxLayersOf, sfxShowAtMs,
  sfxSoundStartMs, sfxText,
} from './sfx-utils';

const sfx = (extra: Record<string, unknown> = {}): Layer => ({ kind: 'sfx', id: 'sfx-1', text: { 'en-US': 'BOOM' }, ...extra }) as Layer;
const panel = (...layers: Layer[]): Pick<Panel, 'layers'> => ({ layers });

describe('sfx-utils', () => {
  it('tells sound effects from other layers', () => {
    expect(isSfxLayer(sfx())).toBe(true);
    expect(isSfxLayer({ kind: 'text' })).toBe(false);
    expect(isSfxLayer(null)).toBe(false);
    const layers = [{ kind: 'image', id: 'bg' } as Layer, sfx({ id: 'a' }), sfx({ id: 'b' })];
    expect(sfxLayersOf(panel(...layers)).map((l) => l.id)).toEqual(['a', 'b']);
    expect(sfxLayersOf(null)).toEqual([]);
    expect(sfxLayersOf({})).toEqual([]);
  });

  it('reads showAtMs defensively', () => {
    expect(sfxShowAtMs(sfx({ showAtMs: 400 }))).toBe(400);
    expect(sfxShowAtMs(sfx({ showAtMs: 399.6 }))).toBe(400);
    expect(sfxShowAtMs(sfx({ showAtMs: -5 }))).toBe(0);
    expect(sfxShowAtMs(sfx({ showAtMs: '400' }))).toBe(0);
    expect(sfxShowAtMs(sfx({ showAtMs: NaN }))).toBe(0);
    expect(sfxShowAtMs(sfx({ showAtMs: 9e9 }))).toBe(120000);
    expect(sfxShowAtMs(sfx())).toBe(0);
    expect(sfxShowAtMs(null)).toBe(0);
  });

  it('knows whether a panel has timed sound effects and when the last one appears', () => {
    expect(hasTimedSfx(panel(sfx()))).toBe(false);
    expect(hasTimedSfx(panel(sfx(), sfx({ showAtMs: 800 })))).toBe(true);
    expect(hasTimedSfx(panel({ kind: 'text', id: 't', showAtMs: 800 } as Layer))).toBe(false);
    expect(lastSfxShowAtMs(panel(sfx({ showAtMs: 300 }), sfx({ showAtMs: 1200 }), sfx()))).toBe(1200);
    expect(lastSfxShowAtMs(panel())).toBe(0);
  });

  it('starts the sound at showAtMs + soundOffsetMs, never before the panel', () => {
    expect(sfxSoundStartMs(sfx({ showAtMs: 400, soundOffsetMs: -60 }))).toBe(340);
    expect(sfxSoundStartMs(sfx({ showAtMs: 400 }))).toBe(400);
    expect(sfxSoundStartMs(sfx({ soundOffsetMs: 250 }))).toBe(250);
    expect(sfxSoundStartMs(sfx({ showAtMs: 100, soundOffsetMs: -500 }))).toBe(0);
    expect(sfxSoundStartMs(sfx({ showAtMs: 5000, soundOffsetMs: -9999 }))).toBe(3000);
    expect(sfxSoundStartMs(sfx({ soundOffsetMs: 99999 }))).toBe(SFX_SOUND_OFFSET_MAX_MS);
    expect(sfxSoundStartMs(sfx({ showAtMs: 400, soundOffsetMs: 'soon' }))).toBe(400);
  });

  it('takes the word of the reader\'s language, else the default language, else the first', () => {
    const text = { 'en-US': 'SLAM!', 'de-DE': 'RUMMS!' };
    expect(sfxText(text, 'de-DE', 'en-US')).toBe('RUMMS!');
    expect(sfxText(text, 'de-AT', 'en-US')).toBe('RUMMS!');
    expect(sfxText(text, 'fr-FR', 'en-US')).toBe('SLAM!');
    expect(sfxText({ 'ja-JP': 'ドカーン' }, 'fr-FR', 'en-US')).toBe('ドカーン');
    expect(sfxText('BOOM', 'fr-FR', 'en-US')).toBe('BOOM');
    expect(sfxText(undefined, 'fr-FR', 'en-US')).toBe('');
    expect(sfxText({}, 'fr-FR', undefined)).toBe('');
  });

  it('names the sound effect for screen readers by its alt, else by its word', () => {
    expect(sfxAccessibleName({ alt: { 'en-US': 'A door slams', 'de-DE': 'Eine Tür knallt zu' } }, 'SLAM!', 'de-DE', 'en-US')).toBe('Eine Tür knallt zu');
    expect(sfxAccessibleName({}, 'KRA-\nKOOM', 'en-US', 'en-US')).toBe('KRA- KOOM');
  });

  it('reads the box of a layer', () => {
    expect(sfxBoxOf({ width: 700, height: 260 })).toEqual({ width: 700, height: 260 });
    expect(sfxBoxOf({ width: -1, height: 'tall' })).toEqual({ width: 0, height: 0 });
  });
});
