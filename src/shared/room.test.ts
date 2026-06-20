import { describe, expect, it } from 'vitest';
import {
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  emptyRoom,
  serializeRoom,
  deserializeRoom,
  validateRoom,
  type TileId,
} from './room';

const fill = (t: TileId) => {
  const r = emptyRoom();
  for (let y = 0; y < ROOM_ROWS; y++) for (let x = 0; x < ROOM_COLS; x++) r.tiles[y]![x] = t;
  return r;
};

describe('community room model', () => {
  it('round-trips through serialize/deserialize', () => {
    const r = emptyRoom();
    r.tiles[1]![1] = Tile.Cardboard;
    r.tiles[2]![3] = Tile.Tape;
    r.tiles[4]![5] = Tile.EnemyScribble;
    r.tiles[6]![7] = Tile.Smudge;
    const back = deserializeRoom(serializeRoom(r));
    expect(serializeRoom(back)).toBe(serializeRoom(r));
    expect(back.tiles[4]![5]).toBe(Tile.EnemyScribble);
  });

  it('deserialize clamps malformed/short input to the canonical size', () => {
    const r = deserializeRoom('garbage///x');
    expect(r.tiles.length).toBe(ROOM_ROWS);
    expect(r.tiles[0]!.length).toBe(ROOM_COLS);
  });

  it('rejects a room with no enemy', () => {
    const r = emptyRoom();
    expect(validateRoom(r).ok).toBe(false);
  });

  it('rejects a solid wall of tape (untraversable)', () => {
    const r = fill(Tile.Tape);
    r.tiles[5]![5] = Tile.EnemyScribble;
    expect(validateRoom(r).ok).toBe(false);
  });

  it('accepts a sensible room (open floor + a few enemies)', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[5]![5] = Tile.Cardboard;
    r.tiles[5]![6] = Tile.Cardboard;
    expect(validateRoom(r).ok).toBe(true);
  });

  it('rejects a softlock: the spawn boxed in by tape', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble; // a reachable-looking enemy elsewhere
    const cx = Math.floor(ROOM_COLS / 2);
    const cy = Math.floor(ROOM_ROWS / 2);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    for (const [dx, dy] of dirs) {
      r.tiles[cy + dy]![cx + dx] = Tile.Tape; // ring the spawn with steel
    }
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
  });

  it('rejects an enemy walled off behind tape (unreachable => unclearable)', () => {
    const r = emptyRoom();
    // wall off the top-left corner entirely with a tape box, enemy trapped inside
    for (let i = 0; i < 4; i++) {
      r.tiles[3]![i] = Tile.Tape;
      r.tiles[i]![3] = Tile.Tape;
    }
    r.tiles[1]![1] = Tile.EnemyScribble; // sealed inside the corner
    r.tiles[6]![6] = Tile.EnemyScribble; // a reachable one too
    expect(validateRoom(r).ok).toBe(false);
  });

  it('cardboard does NOT count as a softlock wall (you can shoot through it)', () => {
    const r = emptyRoom();
    const cx = Math.floor(ROOM_COLS / 2);
    const cy = Math.floor(ROOM_ROWS / 2);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const;
    for (const [dx, dy] of dirs) {
      r.tiles[cy + dy]![cx + dx] = Tile.Cardboard; // breakable ring — still escapable
    }
    r.tiles[2]![2] = Tile.EnemyScribble;
    expect(validateRoom(r).ok).toBe(true);
  });
});
