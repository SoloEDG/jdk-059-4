export type Rng = { value: number };

export function makeRng(seed: number): Rng {
  return { value: seed >>> 0 };
}

export function nextFloat(rng: Rng): number {
  rng.value = (rng.value + 0x6d2b79f5) >>> 0;
  let t = rng.value;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const between = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * nextFloat(rng);

export function hash32(input: string | number): number {
  let h = typeof input === 'number' ? Math.imul(input | 0, 0x9e3779b1) : 0x811c9dc5;
  if (typeof input === 'string') {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export const formatSeed = (seed: number) => (seed >>> 0).toString(16).toUpperCase().padStart(4, '0');
