import { describe, expect, it } from 'vitest';
import { generateDungeon, ENEMY_ROOMS_PER_FLOOR, FLOOR_COUNT } from './gen';
import { RoomKind } from './types';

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

  it('has 4 floors with the exact 5/7/9/11 enemy-room ramp + 1 Barracks + 1 Boss each', () => {
    const d = generateDungeon(7);
    expect(d.floors.length).toBe(FLOOR_COUNT);
    d.floors.forEach((floor, i) => {
      const enemy = floor.rooms.filter((r) => r.kind === RoomKind.Enemy).length;
      const barracks = floor.rooms.filter((r) => r.kind === RoomKind.Barracks).length;
      const boss = floor.rooms.filter((r) => r.kind === RoomKind.Boss).length;
      expect(enemy).toBe(ENEMY_ROOMS_PER_FLOOR[i]);
      expect(barracks).toBe(1);
      expect(boss).toBe(1);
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

  it('the Boss is always the last room of each floor (gates the page)', () => {
    const d = generateDungeon(123);
    for (const floor of d.floors) {
      expect(floor.rooms[floor.rooms.length - 1]!.kind).toBe(RoomKind.Boss);
    }
  });
});
