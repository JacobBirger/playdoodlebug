import { describe, expect, it } from 'vitest';
import { inkColor, inkShotColor } from './cosmetics';
import { PALETTE } from '../../shared/palette';
import { COSMETICS, defaultLoadout, CosmeticSlot } from '../../shared/cosmetics';

describe('Ink slot colour resolution (projectile-safety rule)', () => {
  it('defaults preserve the original look: navy hull line, graphite tracer', () => {
    expect(inkColor(undefined)).toBe(PALETTE.ink);
    expect(inkShotColor(undefined)).toBe(PALETTE.graphite);
    const def = defaultLoadout();
    expect(inkColor(def)).toBe(PALETTE.ink);
    expect(inkShotColor(def)).toBe(PALETTE.graphite);
  });

  it('a coloured Ink tints the hull line AND the player tracer to match', () => {
    const lo = { ...defaultLoadout(), [CosmeticSlot.Ink]: 'ink_crimson' };
    expect(inkColor(lo)).toBe(PALETTE.crimson);
    expect(inkShotColor(lo)).toBe(PALETTE.crimson);
  });

  it('the Ink slot never resolves the TRACER to the enemy-bullet colour (incoming fire stays readable)', () => {
    // sweep EVERY ink in the catalog: no equipped ink may tint the player tracer enemy-green.
    const inks = COSMETICS.filter((c) => c.slot === CosmeticSlot.Ink);
    expect(inks.length).toBeGreaterThan(2); // Phase 4 added several
    for (const ink of inks) {
      const lo = { ...defaultLoadout(), [CosmeticSlot.Ink]: ink.id };
      expect(inkShotColor(lo)).not.toBe(PALETTE.foe);
    }
  });

  it('the green felt-tip colours the hull green but keeps a SAFE (non-green) tracer', () => {
    const lo = { ...defaultLoadout(), [CosmeticSlot.Ink]: 'ink_forest' };
    expect(inkColor(lo)).toBe(PALETTE.foe); // hull line is army-green
    expect(inkShotColor(lo)).not.toBe(PALETTE.foe); // but the tracer is NOT (safety rule)
  });
});
