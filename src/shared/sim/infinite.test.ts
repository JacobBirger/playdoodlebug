import { describe, expect, it } from 'vitest';
import { createGame, advanceRoom, takeOffer, loadCurrentRoom } from './state';
import { buildInfiniteSection, INFINITE_STAGES } from './gen';
import { infiniteBudget } from './foes';
import { makeRng } from './rng';
import { Mode, Phase, RoomKind } from './types';
import { PLAYER } from './constants';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

const infiniteGame = (seed = 1) => createGame(seed, COLS, ROWS, CELL, [], Mode.Infinite);

describe('Infinite Notebook generation', () => {
  it('a section is 9 stages, then a boss, then an item room', () => {
    const sec = buildInfiniteSection(123, 0);
    expect(sec.rooms.length).toBe(INFINITE_STAGES + 2);
    const kinds = sec.rooms.map((r) => r.kind);
    expect(kinds.slice(0, INFINITE_STAGES).every((k) => k === RoomKind.Enemy)).toBe(true);
    expect(kinds[INFINITE_STAGES]).toBe(RoomKind.Boss);
    expect(kinds[INFINITE_STAGES + 1]).toBe(RoomKind.Item);
  });

  it('the item room offers a heal, a pen and a stat', () => {
    const sec = buildInfiniteSection(7, 0);
    const item = sec.rooms[INFINITE_STAGES + 1]!;
    const types = (item.offers ?? []).map((o) => o.type).sort();
    expect(types).toEqual(['heal', 'pen', 'stat']);
  });

  it('a fresh infinite game starts on section 0 with one section generated', () => {
    const g = infiniteGame();
    expect(g.state.mode).toBe(Mode.Infinite);
    expect(g.state.dungeon.floors.length).toBe(1);
    expect(g.state.floor).toBe(0);
  });

  it('never ends (Won) — it appends a new harder section when one is cleared', () => {
    const g = infiniteGame();
    // blow through the whole first section by force-advancing every room
    const firstLen = g.state.dungeon.floors[0]!.rooms.length;
    for (let i = 0; i < firstLen; i++) {
      // resolve barracks/item rooms by taking the first offer; else just advance
      if (g.state.phase === Phase.Barracks) takeOffer(g, g.state.offers[0]!);
      else advanceRoom(g);
    }
    expect(g.state.phase).not.toBe(Phase.Won); // there is no winning the infinite notebook
    expect(g.state.floor).toBe(1); // moved into the next section
    expect(g.state.dungeon.floors.length).toBe(2); // which was generated on demand
  });

  it('later sections carry a bigger difficulty budget (escalating difficulty)', () => {
    // same rng seed isolates the per-section ramp from the random in-band roll
    expect(infiniteBudget(1, makeRng(5))).toBeGreaterThan(infiniteBudget(0, makeRng(5)));
    expect(infiniteBudget(3, makeRng(9))).toBeGreaterThan(infiniteBudget(1, makeRng(9)));
  });
});

describe('Infinite Notebook item room', () => {
  it('heal restores 1 hp, capped at the max', () => {
    const g = infiniteGame();
    g.state.player.hp = 1;
    takeOffer(g, { type: 'heal' });
    expect(g.state.player.hp).toBe(2);
    // already full → stays capped
    g.state.player.hp = PLAYER.startHp;
    // jump to an item room so takeOffer has somewhere to advance to without throwing
    g.state.roomIndex = 0;
    loadCurrentRoom(g);
    takeOffer(g, { type: 'heal' });
    expect(g.state.player.hp).toBe(PLAYER.startHp);
  });
});
