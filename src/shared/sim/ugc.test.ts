import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, type PoolRoom } from './state';
import { stampSerializedRoom } from './ugc';
import { makeRng } from './rng';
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
  return serializeRoom(r);
};

describe('UGC injection', () => {
  it('stampSerializedRoom lays terrain, spawns enemies, and sets the author credit', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    stampSerializedRoom(game.state, sampleRoom(), 'snoozer', makeRng(7));
    expect(game.state.roomAuthor).toBe('snoozer');
    expect(game.state.foes.length).toBe(2); // two enemy markers
    // border is tape
    expect(game.state.grid[0]![0]).toBe(2);
  });

  it('preserves the authored enemy KIND through serialize -> inject', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemySpiral; // FoeKind 1
    r.tiles[4]![4] = Tile.EnemyPlane; // FoeKind 2
    const game = createGame(1, COLS, ROWS, CELL);
    stampSerializedRoom(game.state, serializeRoom(r), 'author', makeRng(3));
    const kinds = game.state.foes.map((f) => f.kind).sort();
    expect(kinds).toEqual([1, 2]);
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
});
