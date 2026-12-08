/**
 * The sound test's tone, for a reading whose range has no music: built here
 * instead of shipped. Part of the stage chunk (`components/stage/stage-chunk.ts`).
 */
/** The tone: 2 s of 440 Hz with soft edges, mono 16-bit WAV. */
export const STAGE_TEST_TONE_MS = 2000;
const TONE_RATE = 22050;
let toneUrl: string | null = null;

/** The test tone as a WAV file (bytes), built here instead of shipped. */
export function stageTestToneWav(durationMs = STAGE_TEST_TONE_MS, frequency = 440): Uint8Array {
  const samples = Math.round((TONE_RATE * durationMs) / 1000);
  const fade = Math.round(TONE_RATE * 0.05);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => [...text].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TONE_RATE, true);
  view.setUint32(28, TONE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const edge = Math.min(1, i / fade, (samples - 1 - i) / fade);
    const value = Math.sin((2 * Math.PI * frequency * i) / TONE_RATE) * 0.5 * edge;
    view.setInt16(44 + i * 2, Math.round(value * 0x7fff), true);
  }
  return bytes;
}

/** A URL of the test tone (made once per page). */
export function stageTestToneUrl(): string {
  if (!toneUrl) {
    const wav = stageTestToneWav();
    toneUrl = URL.createObjectURL(new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' }));
  }
  return toneUrl;
}
