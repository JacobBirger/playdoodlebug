import { describe, expect, it } from 'vitest';
import {
  AREAS,
  DEFAULT_AREA_FLOOR,
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  emptyRoom,
  enemiesForFloor,
  roomFloor,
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

  it('accepts a sensible room (open floor + a few enemies + a reachable tear)', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[5]![5] = Tile.Cardboard;
    r.tiles[5]![6] = Tile.Cardboard;
    r.tiles[8]![8] = Tile.Tear;
    expect(validateRoom(r).ok).toBe(true);
  });

  it('rejects a room with no tear (no exit)', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/tear|exit/i);
  });

  it('rejects more than one tear', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[4]![4] = Tile.Tear;
    r.tiles[6]![6] = Tile.Tear;
    expect(validateRoom(r).ok).toBe(false);
  });

  it('rejects a tear walled off behind tape (exit unreachable)', () => {
    const r = emptyRoom();
    r.tiles[6]![8] = Tile.EnemyScribble; // reachable enemy out in the open
    // box the tear into the top-left corner with tape
    for (let i = 0; i < 4; i++) {
      r.tiles[3]![i] = Tile.Tape;
      r.tiles[i]![3] = Tile.Tape;
    }
    r.tiles[1]![1] = Tile.Tear; // sealed inside the corner
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/tear|exit/i);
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

  it('serialize encodes the authored area; deserialize round-trips it', () => {
    const r = emptyRoom(2); // The Box Fort
    r.tiles[2]![2] = Tile.EnemyRedTank; // allowed in floor 2
    r.tiles[5]![5] = Tile.Tear;
    const data = serializeRoom(r);
    expect(data.startsWith('2|')).toBe(true);
    expect(roomFloor(data)).toBe(2);
    expect(deserializeRoom(data).floor).toBe(2);
  });

  it('legacy data without an area prefix falls back to the default area', () => {
    // an old room string (just rows, no "<floor>|")
    const legacy = Array.from({ length: ROOM_ROWS }, () => '.'.repeat(ROOM_COLS)).join('/');
    expect(roomFloor(legacy)).toBe(DEFAULT_AREA_FLOOR);
    expect(deserializeRoom(legacy).floor).toBe(DEFAULT_AREA_FLOOR);
  });

  it('the red tank is allowed in the box fort / last page but not the margins / detention', () => {
    expect(enemiesForFloor(0)).not.toContain(Tile.EnemyRedTank); // The Margins
    expect(enemiesForFloor(1)).not.toContain(Tile.EnemyRedTank); // Detention
    expect(enemiesForFloor(2)).toContain(Tile.EnemyRedTank); // The Box Fort
    expect(enemiesForFloor(3)).toContain(Tile.EnemyRedTank); // The Last Page
  });

  it('rejects a room with an enemy not allowed in its area', () => {
    const r = emptyRoom(1); // Detention — no red tanks here
    r.tiles[2]![2] = Tile.EnemyRedTank;
    r.tiles[5]![5] = Tile.Tear;
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/belong|Detention/i);
  });

  it('accepts the same red-tank room once its area is the box fort', () => {
    const r = emptyRoom(2);
    r.tiles[2]![2] = Tile.EnemyRedTank;
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[8]![8] = Tile.Tear;
    expect(validateRoom(r).ok).toBe(true);
  });

  it('every area lists at least one placeable enemy', () => {
    for (const a of AREAS) expect(a.enemies.length).toBeGreaterThan(0);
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
    r.tiles[8]![8] = Tile.Tear;
    expect(validateRoom(r).ok).toBe(true);
  });
});
