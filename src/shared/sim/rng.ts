/**
 * Seeded pseudo-random number generator. Same seed => same sequence, on every machine.
 * This is the backbone of determinism: the Daily Doodle gives everyone the same seed, so everyone's
 * dungeon, enemy placement, and item rolls are identical. The sim must NEVER call Math.random().
 *
 * mulberry32: tiny, fast, good-enough distribution for a game. 32-bit state.
 */
export type Rng = {
  /** next float in [0, 1) */
  next: () => number;
  /** next integer in [0, n) */
  int: (n: number) => number;
  /** float in [min, max) */
  range: (min: number, max: number) => number;
  /** pick a random element (throws on empty array to surface bugs deterministically) */
  pick: <T>(arr: readonly T[]) => T;
  /** current raw state — lets callers snapshot/fork a generator deterministically */
  state: () => number;
};

/** Hash an arbitrary string seed (e.g. a date "2026-06-20") into a 32-bit integer. */
export const hashSeed = (str: string): number => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export const makeRng = (seed: number): Rng => {
  let a = seed >>> 0;
  const next = (): number => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const range = (min: number, max: number): number => min + next() * (max - min);
  const pick = <T>(arr: readonly T[]): T => {
    if (arr.length === 0) throw new Error('rng.pick on empty array');
    return arr[int(arr.length)]!;
  };
  return { next, int, range, pick, state: () => a >>> 0 };
};
