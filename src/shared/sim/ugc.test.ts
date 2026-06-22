import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, type PoolRoom } from './state';
import { stampSerializedRoom } from './ugc';
import { update } from './update';
import { makeRng } from './rng';
import { emptyInput } from './types';
import { emptyRoom, serializeRoom, Tile } from '../room';

const COLS = 20;
const ROWS = 15;
const CELL = 44;

const sampleRoom = (): string => {
  const r = emptyRoom();
  r.tiles[2]![2] = Tile.EnemyScribble;
  r.tiles[3]![6] = Tile.EnemyScribble;
  r.tiles[5]![5] = Tile.Cardboard;
  r.tiles[5]![6] = Tile.Tape;
  r.tiles[8]![8] = Tile.Tear;
  return serializeRoom(r);
};

describe('UGC injection', () => {
  it('stampSerializedRoom lays terrain, spawns enemies, sets the credit + the author tear', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    stampSerializedRoom(game.state, sampleRoom(), 'snoozer', makeRng(7));
    expect(game.state.roomAuthor).toBe('snoozer');
    expect(game.state.foes.length).toBe(2); // two enemy markers (tear is not a foe)
    expect(game.state.authoredTear).not.toBeNull(); // the author's exit was captured
    expect(game.state.grid[0]![0]).toBe(2); // border is tape
  });

  it('the exit appears at the AUTHORED tear once a community room is cleared', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    stampSerializedRoom(game.state, sampleRoom(), 'snoozer', makeRng(7));
    const tear = game.state.authoredTear!;
    game.state.foes = []; // simulate a clear
    update(game, emptyInput());
    expect(game.state.exit).not.toBeNull();
    expect(game.state.exit!.x).toBe(tear.x);
    expect(game.state.exit!.y).toBe(tear.y);
  });

  it('preserves the authored enemy KIND through serialize -> inject (incl. the red tank)', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemySpiral; // FoeKind 1
    r.tiles[4]![4] = Tile.EnemyPlane; // FoeKind 2
    r.tiles[6]![6] = Tile.EnemyRedTank; // FoeKind 7
    const game = createGame(1, COLS, ROWS, CELL);
    stampSerializedRoom(game.state, serializeRoom(r), 'author', makeRng(3));
    const kinds = game.state.foes.map((f) => f.kind).sort((a, b) => a - b);
    expect(kinds).toEqual([1, 2, 7]);
  });

  it('a run with a community pool stays deterministic for the same seed', () => {
    const pool: PoolRoom[] = [{ author: 'a', data: sampleRoom() }];
    const run = () => {
      const g = createGame(0xc0de, COLS, ROWS, CELL, pool);
      // walk several enemy rooms so injection has chances to fire
      for (let i = 0; i < 4; i++) {
        g.state.roomIndex = i;
        loadCurrentRoom(g);
      }
      return g.state;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it('an empty pool never injects (rooms generate normally)', () => {
    const g = createGame(5, COLS, ROWS, CELL, []);
    let credited = 0;
    for (let i = 0; i < 5; i++) {
      g.state.roomIndex = i;
      loadCurrentRoom(g);
      if (g.state.roomAuthor) credited++;
    }
    expect(credited).toBe(0);
  });

  it('floor 1 room 1 is never a community room (clean opening)', () => {
    const pool: PoolRoom[] = [{ author: 'a', data: sampleRoom() }];
    // try several seeds; the very first room must never be authored
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const g = createGame(seed, COLS, ROWS, CELL, pool);
      expect(g.state.roomAuthor).toBeNull();
    }
  });

  it('a community room only injects on the AREA (floor) it was authored for', () => {
    // a room built for The Box Fort (floor 2)
    const r = emptyRoom(2);
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[6]![8] = Tile.Tear;
    const pool: PoolRoom[] = [{ author: 'boxer', data: serializeRoom(r) }];

    const sawAuthorOn = (floor: number): boolean => {
      // sweep seeds + every enemy room on this floor; the ~35% chance fires plenty over the sweep
      for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
        const g = createGame(seed, COLS, ROWS, CELL, pool);
        g.state.floor = floor;
        const rooms = g.state.dungeon.floors[floor]!.rooms;
        for (let i = 0; i < rooms.length; i++) {
          g.state.roomIndex = i;
          loadCurrentRoom(g);
          if (g.state.roomAuthor === 'boxer') return true;
        }
      }
      return false;
    };

    expect(sawAuthorOn(0)).toBe(false); // never on The Margins
    expect(sawAuthorOn(1)).toBe(false); // never on Detention
    expect(sawAuthorOn(2)).toBe(true); // appears on The Box Fort (its authored area)
  });
});
