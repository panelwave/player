// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/seeded-noise.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Deterministic noise for hand-drawn geometry (rough panel borders, balloon
 * styles). Seeded by a string (panel id, bubble id), so every render — editor,
 * reader, print — draws the same line.
 *
 * MASTER COPY (synced to the player with `npm run sync:balloon` in
 * panelwave-cms).
 */

/** FNV-1a hash of a seed string. */
export function seedHash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32) in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Periodic smooth value noise over [0, period): `knots` random values in [-1, 1], cosine-interpolated. */
export function periodicNoise(knots: number, rnd: () => number): (s: number, period: number) => number {
  const values = Array.from({ length: knots }, () => rnd() * 2 - 1);
  return (s, period) => {
    const pos = ((((s / period) * knots) % knots) + knots) % knots;
    const i = Math.floor(pos);
    const f = pos - i;
    const a = values[i % knots];
    const b = values[(i + 1) % knots];
    const k = (1 - Math.cos(f * Math.PI)) / 2;
    return a + (b - a) * k;
  };
}
