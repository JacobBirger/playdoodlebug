/**
 * ENDGAME — The Altar's Red-Pen Pact (Phase 1). Tests the deterministic offer generation, the
 * Press-Harder ≥1/run guarantee, the heart-cost rule (never below 1), and the boss-only damage-up.
 */
import { describe, expect, it } from 'vitest';
import { generateDungeon } from './gen';
import { createGame, loadCurrentRoom, takePact, canTakePact, resolvePactOffers } from './state';
import { RoomKind, Stat, type PactOffer } from './types';
import { CELL, PACT, bossHitDamage } from './constants';

/** Pull a dungeon's two Altars (floors 0 & 2) and resolve their pools exactly as loadCurrentRoom
 *  does — threading `pressHarderOffered` from the first Altar into the second (the guarantee path). */
const resolvedAltarOffers = (seed: number): { altar1: PactOffer[]; altar2: PactOffer[] } => {
  const d = generateDungeon(seed);
  const plan1 = d.floors[0]!.rooms.find((r) => r.kind === RoomKind.Altar)!;
  const plan2 = d.floors[2]!.rooms.find((r) => r.kind === RoomKind.Altar)!;
  const altar1 = resolvePactOffers(plan1.pactOffers!, false, 0);
  const offered1 = altar1.some((o) => o.stat === Stat.PressHarder);
  const altar2 = resolvePactOffers(plan2.pactOffers!, offered1, 2);
  return { altar1, altar2 };
};

const hasPress = (offers: PactOffer[]): boolean => offers.some((o) => o.stat === Stat.PressHarder);

describe('Red-Pen Pact — offer generation', () => {
  it('same seed => byte-identical Pact offers (shared daily)', () => {
    const a = resolvedAltarOffers(0xc0ffee);
    const b = resolvedAltarOffers(0xc0ffee);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('each Altar offers three distinct stats, each granting PACT.boostLevels', () => {
    const { altar1, altar2 } = resolvedAltarOffers(7);
    for (const offers of [altar1, altar2]) {
      expect(offers.length).toBe(3);
      expect(new Set(offers.map((o) => o.stat)).size).toBe(3);
      for (const o of offers) expect(o.levels).toBe(PACT.boostLevels);
    }
  });

  it('PRESS HARDER is guaranteed at least once across the two Altars, for every seed', () => {
    for (let seed = 0; seed < 400; seed++) {
      const { altar1, altar2 } = resolvedAltarOffers(seed);
      expect(hasPress(altar1) || hasPress(altar2)).toBe(true);
    }
  });

  it('the guarantee is enforced ONLY when needed — the 2nd Altar forces it iff the 1st lacked it', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { altar1, altar2 } = resolvedAltarOffers(seed);
      if (!hasPress(altar1)) {
        // it had to be forced into the second Altar
        expect(hasPress(altar2)).toBe(true);
      }
    }
  });
});

describe('Red-Pen Pact — taking a boost', () => {
  // a deterministic game whose first room we don't care about — we drive the Pact API directly.
  const freshGame = () => createGame(0x1234, 17, 13, CELL);

  it('applies the chosen boost and pays exactly one heart (a recoverable strikethrough)', () => {
    const game = freshGame();
    game.state.pactOffers = [{ stat: Stat.MoveSpeed, levels: PACT.boostLevels }];
    game.state.roomKind = RoomKind.Altar;
    const hp0 = game.state.player.hp;
    takePact(game, 0);
    expect(game.state.player.stats[Stat.MoveSpeed]).toBe(PACT.boostLevels);
    expect(game.state.player.hp).toBe(hp0 - PACT.heartCost);
    expect(game.state.pactsTaken).toBe(1);
    expect(game.state.pactOffers.length).toBe(0); // one Pact per Altar visit
  });

  it('can NEVER take the player below 1 heart (greyed at 1 hp)', () => {
    const game = freshGame();
    game.state.player.hp = 1;
    game.state.pactOffers = [{ stat: Stat.FireRate, levels: PACT.boostLevels }];
    expect(canTakePact(game)).toBe(false);
    takePact(game, 0);
    // no boost applied, no heart spent, still offered
    expect(game.state.player.stats[Stat.FireRate]).toBe(0);
    expect(game.state.player.hp).toBe(1);
    expect(game.state.pactsTaken).toBe(0);
    expect(game.state.pactOffers.length).toBe(1);
  });
});

describe('Red-Pen Pact — both Altars present offers', () => {
  it('the SECOND Altar still has its 3 offers after a Pact was taken at the first (regression)', () => {
    const game = createGame(0xbeef, 17, 13, CELL);
    const loadAltar = (floor: number): void => {
      game.state.floor = floor;
      const rooms = game.state.dungeon.floors[floor]!.rooms;
      game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Altar);
      loadCurrentRoom(game);
    };
    // first Altar (floor 0): offers present, take one
    loadAltar(0);
    expect(game.state.pactOffers.length).toBe(3);
    takePact(game, 0);
    expect(game.state.pactsTaken).toBe(1);
    // second Altar (floor 2): offers must be freshly populated, NOT hidden by the prior take
    loadAltar(2);
    expect(game.state.pactOffers.length).toBe(3);
  });
});

describe('PRESS HARDER — boss-only damage-up', () => {
  it('scales a player hit vs. a boss; default 1 with no levels', () => {
    expect(bossHitDamage(0)).toBe(1);
    expect(bossHitDamage(PACT.boostLevels)).toBeGreaterThan(1);
    // monotonic in level
    expect(bossHitDamage(2)).toBeGreaterThanOrEqual(bossHitDamage(1));
  });
});
