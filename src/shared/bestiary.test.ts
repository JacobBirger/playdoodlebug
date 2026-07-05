import { describe, expect, it } from 'vitest';
import { BEASTS, BOSSES, PAGE_NAMES } from './bestiary';
import { FoeKind, BossKind } from './sim/types';
import { foeValue, BOSS_INK_VALUE } from './sim/constants';

describe('bestiary catalog', () => {
  it('covers EVERY FoeKind exactly once', () => {
    const kinds = BEASTS.map((b) => b.kind);
    const all = Object.values(FoeKind);
    expect(new Set(kinds).size).toBe(kinds.length); // no dupes
    for (const k of all) expect(kinds).toContain(k);
    expect(kinds.length).toBe(all.length);
  });

  it('lists every boss EXCEPT the secret endgame ones (Student + Monument)', () => {
    const kinds = new Set(BOSSES.map((b) => b.kind));
    const all = Object.values(BossKind);
    const hidden = new Set<number>([BossKind.Student, BossKind.Monument]); // kept a mystery
    for (const k of all) {
      if (hidden.has(k)) expect(kinds.has(k)).toBe(false);
      else expect(kinds.has(k)).toBe(true);
    }
    // exactly "all bosses minus the two hidden endgame bosses"
    expect(kinds.size).toBe(all.length - hidden.size);
  });

  it("each enemy's value matches the sim's FOE_VALUE (single source of truth)", () => {
    for (const b of BEASTS) expect(b.value).toBe(foeValue(b.kind));
  });

  it('every boss is worth the flat BOSS_INK_VALUE', () => {
    for (const b of BOSSES) expect(b.value).toBe(BOSS_INK_VALUE);
  });

  it('every entry has a name, a blurb, and at least one page', () => {
    for (const e of [...BEASTS, ...BOSSES]) {
      expect(e.name.length).toBeGreaterThan(0);
      expect(e.blurb.length).toBeGreaterThan(0);
      expect(e.floors.length).toBeGreaterThan(0);
      for (const f of e.floors) expect(f).toBeGreaterThanOrEqual(0);
      for (const f of e.floors) expect(f).toBeLessThan(PAGE_NAMES.length);
    }
  });
});
