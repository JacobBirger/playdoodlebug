import { describe, expect, it } from 'vitest';
import { generateDungeon, ENEMY_ROOMS_PER_FLOOR, FLOOR_COUNT } from './gen';
import { RoomKind } from './types';

/** Floors that carry an Altar after their boss (ENDGAME): after Boss 1 (floor 0) & Boss 3 (floor 2). */
const ALTAR_FLOORS = new Set([0, 2]);
/** The last floor carries the secret Cover room after Boss 4. */
const COVER_FLOOR = FLOOR_COUNT - 1;

describe('dungeon generation', () => {
  it('same seed => byte-identical dungeon (the Daily Doodle promise)', () => {
    const a = generateDungeon(0xabcdef);
    const b = generateDungeon(0xabcdef);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('different seeds => different dungeons', () => {
    const a = generateDungeon(1);
    const b = generateDungeon(2);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('has 4 floors with the exact 5/7/9/11 enemy-room ramp + 1 Barracks + 1 Boss each (+ Altar on 0 & 2)', () => {
    const d = generateDungeon(7);
    expect(d.floors.length).toBe(FLOOR_COUNT);
    d.floors.forEach((floor, i) => {
      const enemy = floor.rooms.filter((r) => r.kind === RoomKind.Enemy).length;
      const barracks = floor.rooms.filter((r) => r.kind === RoomKind.Barracks).length;
      const boss = floor.rooms.filter((r) => r.kind === RoomKind.Boss).length;
      const altar = floor.rooms.filter((r) => r.kind === RoomKind.Altar).length;
      expect(enemy).toBe(ENEMY_ROOMS_PER_FLOOR[i]);
      expect(barracks).toBe(1);
      expect(boss).toBe(1);
      expect(altar).toBe(ALTAR_FLOORS.has(i) ? 1 : 0);
      expect(floor.surface).toBe(i);
    });
  });

  it('every Barracks offers exactly three sticky-notes', () => {
    const d = generateDungeon(99);
    for (const floor of d.floors) {
      const barracks = floor.rooms.find((r) => r.kind === RoomKind.Barracks)!;
      expect(barracks.offers).toBeDefined();
      expect(barracks.offers!.length).toBe(3);
    }
  });

  it('the Boss gates each page (Altar follows on 0 & 2; the Cover follows Boss 4 on the last floor)', () => {
    const d = generateDungeon(123);
    d.floors.forEach((floor, i) => {
      if (i === COVER_FLOOR) {
        // the secret Cover room is the last room; Boss 4 is right before it (and is the last boss)
        expect(floor.rooms[floor.rooms.length - 1]!.kind).toBe(RoomKind.Cover);
        expect(floor.rooms[floor.rooms.length - 2]!.kind).toBe(RoomKind.Boss);
      } else if (ALTAR_FLOORS.has(i)) {
        // the Altar follows the boss, so the boss is the second-to-last room and the Altar is last
        expect(floor.rooms[floor.rooms.length - 1]!.kind).toBe(RoomKind.Altar);
        expect(floor.rooms[floor.rooms.length - 2]!.kind).toBe(RoomKind.Boss);
      } else {
        expect(floor.rooms[floor.rooms.length - 1]!.kind).toBe(RoomKind.Boss);
      }
    });
  });

  it('exactly one Cover room exists, on the last floor only', () => {
    const d = generateDungeon(55);
    d.floors.forEach((floor, i) => {
      const cover = floor.rooms.filter((r) => r.kind === RoomKind.Cover).length;
      expect(cover).toBe(i === COVER_FLOOR ? 1 : 0);
    });
  });

  it('every Altar offers exactly three Pact boosts (deterministic from the seed)', () => {
    const d = generateDungeon(99);
    for (const floor of d.floors) {
      const altar = floor.rooms.find((r) => r.kind === RoomKind.Altar);
      if (!altar) continue;
      expect(altar.pactOffers).toBeDefined();
      expect(altar.pactOffers!.length).toBe(3);
      // the three boosts within one Altar are distinct stats
      const stats = altar.pactOffers!.map((o) => o.stat);
      expect(new Set(stats).size).toBe(3);
    }
  });
});
