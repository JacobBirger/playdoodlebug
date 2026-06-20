import { describe, expect, it } from 'vitest';
import { hashSeed, makeRng } from './rng';

describe('seeded rng — determinism backbone', () => {
  it('same seed produces the same sequence', () => {
    const a = makeRng(12345);
    const b = makeRng(12345);
    const seqA = Array.from({ length: 64 }, () => a.next());
    const seqB = Array.from({ length: 64 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('different seeds diverge', () => {
    const a = makeRng(1);
    const b = makeRng(2);
    expect(a.next()).not.toBe(b.next());
  });

  it('next() stays within [0, 1)', () => {
    const r = makeRng(99);
    for (let i = 0; i < 1000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int(n) stays within [0, n)', () => {
    const r = makeRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it('hashSeed is stable for a given string (same daily seed everywhere)', () => {
    expect(hashSeed('2026-06-20')).toBe(hashSeed('2026-06-20'));
    expect(hashSeed('2026-06-20')).not.toBe(hashSeed('2026-06-21'));
  });

  it('pick throws on empty array (surfaces bugs deterministically)', () => {
    const r = makeRng(1);
    expect(() => r.pick([])).toThrow();
  });
});
