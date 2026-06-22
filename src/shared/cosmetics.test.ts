import { describe, expect, it } from 'vitest';
import {
  COSMETICS,
  COSMETIC_SLOTS,
  CosmeticSlot,
  cosmeticById,
  defaultForSlot,
  defaultLoadout,
  isFreeDefault,
} from './cosmetics';

describe('cosmetic catalog', () => {
  it('has unique ids (stable, append-only contract)', () => {
    const ids = COSMETICS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every slot has exactly one default, and a buyable item', () => {
    for (const slot of COSMETIC_SLOTS) {
      const inSlot = COSMETICS.filter((c) => c.slot === slot);
      const defaults = inSlot.filter((c) => c.kind === 'default');
      expect(defaults.length).toBe(1); // exactly one base/default look per slot
      expect(defaults[0]!.price).toBe(0); // the default is free
      expect(inSlot.some((c) => c.price > 0)).toBe(true); // at least one buyable
    }
  });

  it('defaultLoadout resolves every slot to its free default', () => {
    const lo = defaultLoadout();
    for (const slot of COSMETIC_SLOTS) {
      expect(lo[slot]).toBe(defaultForSlot(slot));
      expect(isFreeDefault(lo[slot])).toBe(true);
      expect(cosmeticById(lo[slot])?.slot).toBe(slot);
    }
  });

  it("every item's slot is a real slot and prices are non-negative integers", () => {
    const slots = new Set<string>(Object.values(CosmeticSlot));
    for (const c of COSMETICS) {
      expect(slots.has(c.slot)).toBe(true);
      expect(Number.isInteger(c.price)).toBe(true);
      expect(c.price).toBeGreaterThanOrEqual(0);
    }
  });

  it('isFreeDefault only true for price-0 items', () => {
    expect(isFreeDefault('ink_navy')).toBe(true);
    expect(isFreeDefault('ink_crimson')).toBe(false);
    expect(isFreeDefault('nonexistent')).toBe(false);
  });
});
