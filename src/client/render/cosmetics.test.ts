import { describe, expect, it } from 'vitest';
import { inkColor, inkShotColor } from './cosmetics';
import { PALETTE } from '../../shared/palette';
import { defaultLoadout, CosmeticSlot } from '../../shared/cosmetics';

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

  it('the Ink slot never resolves to the enemy-bullet colour (incoming fire stays readable)', () => {
    // whatever Ink is equipped, the player tracer must never collide with PALETTE.foe (enemy shots).
    for (const id of ['ink_navy', 'ink_crimson']) {
      const lo = { ...defaultLoadout(), [CosmeticSlot.Ink]: id };
      expect(inkShotColor(lo)).not.toBe(PALETTE.foe);
    }
  });
});
