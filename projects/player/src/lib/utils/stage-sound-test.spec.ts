import { stageSoundTestSource } from './stage-sound-test';
import { STAGE_TEST_TONE_MS, stageTestToneUrl, stageTestToneWav } from './stage-test-tone';
import type { PanelWaveManifest } from '../types';

/** One chapter, 3 s per panel: p1 0–3, p2 3–6, p3 6–9, p4 9–12 (one page). */
function work(options: { tracks?: unknown[]; audio?: Record<string, unknown[]> } = {}): PanelWaveManifest {
  const ids = ['p1', 'p2', 'p3', 'p4'];
  return {
    chapters: [
      {
        id: 'c1',
        panels: Object.fromEntries(ids.map((id) => [id, { audio: options.audio?.[id] }])),
        pages: [{ id: 'pg', layout: { format: 'f', placements: [] }, readingOrder: ids }],
        sequenceAudioTracks: options.tracks ?? [],
      },
    ],
  } as unknown as PanelWaveManifest;
}
const track = (over: Record<string, unknown>) => ({ id: 't', friendlyId: 't', assetId: 'song', role: 'music', startTime: 0, duration: 0, ...over });
const OPTS = { format: 'f', defaultPanelMs: 3000 };

describe('stage-sound-test', () => {
  it('plays the first music of the range from where the reading would hear it', () => {
    const manifest = work({
      tracks: [track({ id: 'rain', assetId: 'rain', role: 'ambient' }), track({ id: 'm', assetId: 'song', startTime: 1500, volume: 0.6 })],
    });
    expect(stageSoundTestSource(manifest, OPTS)).toEqual({ kind: 'track', assetId: 'song', offsetMs: 0, volume: 0.6 });
    // A reading from p2 hears it 1.5 s in.
    expect(stageSoundTestSource(manifest, { ...OPTS, fromPanelId: 'p2' })).toEqual(
      jasmine.objectContaining({ assetId: 'song', offsetMs: 1500 })
    );
  });

  it('only what the range sounds: a track after the range end does not count; ambience when there is no music', () => {
    const manifest = work({ tracks: [track({ id: 'late', startTime: 9000 }), track({ id: 'rain', assetId: 'rain', role: 'ambient' })] });
    expect(stageSoundTestSource(manifest, { ...OPTS, toPanelId: 'p2' })).toEqual(jasmine.objectContaining({ assetId: 'rain' }));
    expect(stageSoundTestSource(manifest, { ...OPTS, fromPanelId: 'p4' })).toEqual(jasmine.objectContaining({ assetId: 'song' }));
  });

  it('falls back to panel music (own role or the asset role), then to the tone', () => {
    const panelMusic = work({ audio: { p2: [{ assetId: 'click', role: 'sfx' }, { assetId: 'theme' }], p3: [{ assetId: 'tune', role: 'music', gain: 1.5 }] } });
    expect(stageSoundTestSource(panelMusic, OPTS)).toEqual({ kind: 'track', assetId: 'tune', offsetMs: 0, volume: 1.5 });
    expect(stageSoundTestSource(panelMusic, { ...OPTS, assetRole: (id) => (id === 'theme' ? 'music' : undefined) })).toEqual(
      jasmine.objectContaining({ assetId: 'theme' })
    );
    expect(stageSoundTestSource(work(), OPTS)).toEqual({ kind: 'tone' });
    expect(stageSoundTestSource(null, OPTS)).toEqual({ kind: 'tone' });
  });

  it('builds the tone as a 2 s mono 16-bit WAV with soft edges', () => {
    const wav = stageTestToneWav();
    const view = new DataView(wav.buffer);
    const text = (offset: number) => String.fromCharCode(...wav.slice(offset, offset + 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    const rate = view.getUint32(24, true);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(40, true) / 2 / rate).toBeCloseTo(STAGE_TEST_TONE_MS / 1000, 3);
    expect(view.getInt16(44, true)).toBe(0); // starts silent: no click
    expect(stageTestToneUrl()).toMatch(/^blob:/);
    expect(stageTestToneUrl()).toBe(stageTestToneUrl());
  });
});
