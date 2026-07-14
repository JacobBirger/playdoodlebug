import { describe, expect, it } from 'vitest';
import {
  AREAS,
  DEFAULT_AREA_FLOOR,
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  PAINTABLE_TILES,
  areaDifficultyBudget,
  emptyRoom,
  enemiesForFloor,
  enemyTileToFoeKind,
  isEnemyTile,
  roomDifficulty,
  roomFloor,
  serializeRoom,
  deserializeRoom,
  validateRoom,
  type TileId,
} from './room';
import { FoeKind } from './sim/types';

const fill = (t: TileId) => {
  const r = emptyRoom();
  for (let y = 0; y < ROOM_ROWS; y++) for (let x = 0; x < ROOM_COLS; x++) r.tiles[y]![x] = t;
  return r;
};

// Player spawn is REQUIRED on every submittable room; drop one on the centre for the fixtures that
// need to pass the spawn gate (so the later checks — difficulty, reachability — are what's exercised).
const CX = Math.floor(ROOM_COLS / 2);
const CY = Math.floor(ROOM_ROWS / 2);
const withSpawn = <T extends { tiles: TileId[][] }>(r: T, x = CX, y = CY): T => {
  r.tiles[y]![x] = Tile.Spawn;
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
    const r = emptyRoom(); // Detention: needs to land in the [15..22]-pt band
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[3]![10] = Tile.EnemyScribble;
    r.tiles[7]![3] = Tile.EnemyScribble;
    r.tiles[7]![11] = Tile.EnemyScribble; // 5 × 3 = 15 pts, the band's floor
    r.tiles[5]![5] = Tile.Cardboard;
    r.tiles[5]![6] = Tile.Cardboard;
    r.tiles[8]![8] = Tile.Tear;
    withSpawn(r);
    expect(validateRoom(r).ok).toBe(true);
  });

  it('caps difficulty by VALUE not headcount — over the area budget is rejected', () => {
    const r = emptyRoom(); // Detention, budget 22; scribbles are 3 pts each
    r.tiles[8]![8] = Tile.Tear;
    withSpawn(r);
    // 8 scribbles = 24 pts > 22 budget (and only 8 enemies, well under any old count cap)
    const spots: Array<[number, number]> = [
      [1, 1],
      [1, 3],
      [1, 5],
      [1, 7],
      [1, 9],
      [1, 11],
      [1, 13],
      [3, 1],
    ];
    for (const [y, x] of spots) r.tiles[y]![x] = Tile.EnemyScribble;
    expect(roomDifficulty(r)).toBeGreaterThan(areaDifficultyBudget(r.floor));
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/difficult/i);
  });

  it('accepts a room right at the area difficulty budget', () => {
    const r = emptyRoom(); // budget 22; 7 scribbles = 21 pts, just under
    r.tiles[8]![8] = Tile.Tear;
    withSpawn(r);
    const spots: Array<[number, number]> = [
      [1, 1],
      [1, 3],
      [1, 5],
      [1, 7],
      [1, 9],
      [1, 11],
      [1, 13],
    ];
    for (const [y, x] of spots) r.tiles[y]![x] = Tile.EnemyScribble;
    expect(roomDifficulty(r)).toBeLessThanOrEqual(areaDifficultyBudget(r.floor));
    expect(validateRoom(r).ok).toBe(true);
  });

  it('a higher-tier area allows a tougher room than a lower one', () => {
    expect(areaDifficultyBudget(3)).toBeGreaterThan(areaDifficultyBudget(0));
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

  it('rejects a room with no player spawn', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[2]![6] = Tile.EnemyScribble;
    r.tiles[2]![10] = Tile.EnemyScribble;
    r.tiles[4]![4] = Tile.EnemyScribble;
    r.tiles[4]![8] = Tile.EnemyScribble; // 15 pts — clears everything BUT the spawn
    r.tiles[8]![8] = Tile.Tear;
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/spawn/i);
  });

  it('rejects more than one player spawn', () => {
    const r = emptyRoom();
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[2]![6] = Tile.EnemyScribble;
    r.tiles[2]![10] = Tile.EnemyScribble;
    r.tiles[4]![4] = Tile.EnemyScribble;
    r.tiles[4]![8] = Tile.EnemyScribble; // 15 pts
    r.tiles[8]![8] = Tile.Tear;
    r.tiles[5]![5] = Tile.Spawn;
    r.tiles[5]![9] = Tile.Spawn; // a second one
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/spawn/i);
  });

  it('reachability originates from the AUTHORED spawn, not the room centre', () => {
    // enemies + tear clustered in the bottom-right; a spawn placed there can reach them, but a wall
    // between that cluster and the room centre means a CENTRE spawn could not. So this only passes
    // because reachability starts from the authored spawn.
    const r = emptyRoom();
    // vertical tape wall down column 7 (the centre column) — splits the room left/right
    for (let y = 0; y < ROOM_ROWS; y++) r.tiles[y]![CX] = Tile.Tape;
    // everything the player must reach lives on the RIGHT half
    r.tiles[2]![10] = Tile.EnemyScribble;
    r.tiles[3]![11] = Tile.EnemyScribble;
    r.tiles[4]![12] = Tile.EnemyScribble;
    r.tiles[6]![10] = Tile.EnemyScribble;
    r.tiles[7]![12] = Tile.EnemyScribble; // 15 pts
    r.tiles[8]![11] = Tile.Tear;
    r.tiles[5]![11] = Tile.Spawn; // spawn on the RIGHT half, with the cluster
    expect(validateRoom(r).ok).toBe(true);
  });

  it('rejects a tear walled off behind tape (exit unreachable)', () => {
    const r = emptyRoom();
    r.tiles[6]![8] = Tile.EnemyScribble; // reachable enemies out in the open (clear the difficulty floor)
    r.tiles[6]![10] = Tile.EnemyScribble;
    r.tiles[6]![12] = Tile.EnemyScribble;
    r.tiles[8]![8] = Tile.EnemyScribble;
    r.tiles[8]![10] = Tile.EnemyScribble; // 5 × 3 = 15 pts, so reachability is the only failure
    withSpawn(r); // spawn in the open centre — the tear is what's unreachable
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
    const r = emptyRoom(2); // The Box Fort: band [20..25] pts
    r.tiles[2]![2] = Tile.EnemyRedTank; // 4
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[3]![10] = Tile.EnemyScribble;
    r.tiles[6]![3] = Tile.EnemyScribble;
    r.tiles[6]![7] = Tile.EnemyScribble;
    r.tiles[6]![11] = Tile.EnemyScribble;
    r.tiles[9]![6] = Tile.EnemyScribble; // 6 × 3 = 18, +4 = 22 pts
    r.tiles[8]![8] = Tile.Tear;
    withSpawn(r);
    expect(validateRoom(r).ok).toBe(true);
  });

  it('every area lists at least one placeable enemy', () => {
    for (const a of AREAS) expect(a.enemies.length).toBeGreaterThan(0);
  });

  it('round-trips the new enemy markers through serialize/deserialize', () => {
    const r = emptyRoom(0); // The Margins — early creatures live here
    r.tiles[1]![1] = Tile.EnemyCrumple;
    r.tiles[2]![2] = Tile.EnemyInkling;
    r.tiles[3]![3] = Tile.EnemyPaperClip;
    r.tiles[4]![4] = Tile.EnemyDoodleSprout;
    const back = deserializeRoom(serializeRoom(r));
    expect(back.tiles[1]![1]).toBe(Tile.EnemyCrumple);
    expect(back.tiles[2]![2]).toBe(Tile.EnemyInkling);
    expect(back.tiles[3]![3]).toBe(Tile.EnemyPaperClip);
    expect(back.tiles[4]![4]).toBe(Tile.EnemyDoodleSprout);
  });

  it('every paintable tile has a distinct serialization char (no silent collisions)', () => {
    const chars = PAINTABLE_TILES.map((t) => {
      const r = emptyRoom();
      r.tiles[0]![0] = t;
      return serializeRoom(r).split('|')[1]!.charAt(0);
    });
    // each tile must serialize to a unique, non-fallback char
    expect(new Set(chars).size).toBe(PAINTABLE_TILES.length);
  });

  it('early creatures are placeable on floors 0–1 only; late ones on 2–3 only', () => {
    const early = [Tile.EnemyCrumple, Tile.EnemyInkling, Tile.EnemyPaperClip, Tile.EnemyDoodleSprout];
    const late = [Tile.EnemyStapleGun, Tile.EnemySmudgeWraith];
    for (const t of early) {
      expect(enemiesForFloor(0)).toContain(t);
      expect(enemiesForFloor(1)).toContain(t);
      expect(enemiesForFloor(2)).not.toContain(t);
      expect(enemiesForFloor(3)).not.toContain(t);
    }
    for (const t of late) {
      expect(enemiesForFloor(0)).not.toContain(t);
      expect(enemiesForFloor(1)).not.toContain(t);
      expect(enemiesForFloor(2)).toContain(t);
      expect(enemiesForFloor(3)).toContain(t);
    }
    // the Glob Mother is the floor-3 finisher only
    expect(enemiesForFloor(2)).not.toContain(Tile.EnemyGlobMother);
    expect(enemiesForFloor(3)).toContain(Tile.EnemyGlobMother);
  });

  it('validateRoom accepts a new enemy in its area and rejects it in the wrong one', () => {
    // a Staple Gun belongs in the Box Fort (floor 2), not the Margins (floor 0)
    const ok = emptyRoom(2); // Box Fort band [20..25]
    ok.tiles[2]![2] = Tile.EnemyStapleGun; // 3
    ok.tiles[3]![6] = Tile.EnemyScribble;
    ok.tiles[3]![10] = Tile.EnemyScribble;
    ok.tiles[6]![3] = Tile.EnemyScribble;
    ok.tiles[6]![7] = Tile.EnemyScribble;
    ok.tiles[6]![11] = Tile.EnemyScribble;
    ok.tiles[9]![6] = Tile.EnemyScribble; // 6 × 3 = 18, +3 = 21 pts
    ok.tiles[8]![8] = Tile.Tear;
    withSpawn(ok);
    expect(validateRoom(ok).ok).toBe(true);

    const bad = emptyRoom(0);
    bad.tiles[2]![2] = Tile.EnemyStapleGun; // not allowed in The Margins
    bad.tiles[8]![8] = Tile.Tear;
    expect(validateRoom(bad).ok).toBe(false);
  });

  it('enemyTileToFoeKind maps the new markers to their FoeKind ids', () => {
    expect(enemyTileToFoeKind(Tile.EnemyCrumple)).toBe(FoeKind.Crumple);
    expect(enemyTileToFoeKind(Tile.EnemyInkling)).toBe(FoeKind.Inkling);
    expect(enemyTileToFoeKind(Tile.EnemyPaperClip)).toBe(FoeKind.PaperClip);
    expect(enemyTileToFoeKind(Tile.EnemyDoodleSprout)).toBe(FoeKind.DoodleSprout);
    expect(enemyTileToFoeKind(Tile.EnemyStapleGun)).toBe(FoeKind.StapleGun);
    expect(enemyTileToFoeKind(Tile.EnemySmudgeWraith)).toBe(FoeKind.SmudgeWraith);
    expect(enemyTileToFoeKind(Tile.EnemyGlobMother)).toBe(FoeKind.GlobMother);
  });

  it('all new enemy markers are recognized as enemy tiles', () => {
    for (const t of [
      Tile.EnemyCrumple,
      Tile.EnemyInkling,
      Tile.EnemyPaperClip,
      Tile.EnemyDoodleSprout,
      Tile.EnemyStapleGun,
      Tile.EnemySmudgeWraith,
      Tile.EnemyGlobMother,
    ]) {
      expect(isEnemyTile(t)).toBe(true);
    }
  });

  it('every spawnable FoeKind (except bosses) is author-placeable in some area', () => {
    // gather every enemy tile across all areas, map to FoeKind, and assert it covers the whole roster
    const placeableKinds = new Set<number>();
    for (const a of AREAS) for (const t of a.enemies) placeableKinds.add(enemyTileToFoeKind(t));
    const allKinds = Object.values(FoeKind);
    for (const k of allKinds) expect(placeableKinds.has(k)).toBe(true);
    expect(placeableKinds.size).toBe(allKinds.length);
  });

  it('the formerly system-only foes are now placeable (pushpin/eraser/doodlebug/black tank)', () => {
    expect(enemiesForFloor(2)).toContain(Tile.EnemyPushpin);
    expect(enemiesForFloor(3)).toContain(Tile.EnemyPushpin);
    expect(enemiesForFloor(2)).toContain(Tile.EnemyDoodlebug);
    expect(enemiesForFloor(3)).toContain(Tile.EnemyDoodlebug);
    // eraser + black tank are Last-Page-only (mirrors the sim's KINDS_BY_FLOOR / BLACK_TANK.floor)
    expect(enemiesForFloor(2)).not.toContain(Tile.EnemyEraser);
    expect(enemiesForFloor(3)).toContain(Tile.EnemyEraser);
    expect(enemiesForFloor(2)).not.toContain(Tile.EnemyBlackTank);
    expect(enemiesForFloor(3)).toContain(Tile.EnemyBlackTank);
  });

  it('enemyTileToFoeKind maps the formerly-system-only markers', () => {
    expect(enemyTileToFoeKind(Tile.EnemyPushpin)).toBe(FoeKind.Pushpin);
    expect(enemyTileToFoeKind(Tile.EnemyEraser)).toBe(FoeKind.Eraser);
    expect(enemyTileToFoeKind(Tile.EnemyDoodlebug)).toBe(FoeKind.Doodlebug);
    expect(enemyTileToFoeKind(Tile.EnemyBlackTank)).toBe(FoeKind.BlackTank);
  });

  it('accepts exactly ONE black tank in the Last Page', () => {
    const r = emptyRoom(3); // Last Page band [22..26]; black tank is 8 pts
    r.tiles[2]![2] = Tile.EnemyBlackTank; // 8
    r.tiles[3]![6] = Tile.EnemyScribble;
    r.tiles[3]![10] = Tile.EnemyScribble;
    r.tiles[6]![3] = Tile.EnemyScribble;
    r.tiles[6]![7] = Tile.EnemyScribble;
    r.tiles[6]![11] = Tile.EnemyScribble;
    r.tiles[9]![6] = Tile.EnemyScribble; // 6 × 3 = 18, +8 = 26 pts, inside [22..26]
    r.tiles[8]![8] = Tile.Tear;
    withSpawn(r);
    expect(validateRoom(r).ok).toBe(true);
  });

  it('rejects a SECOND black tank in the same room', () => {
    const r = emptyRoom(3);
    r.tiles[2]![2] = Tile.EnemyBlackTank; // 8
    r.tiles[2]![6] = Tile.EnemyBlackTank; // 8 → two of them
    r.tiles[6]![6] = Tile.EnemyScribble;
    r.tiles[6]![10] = Tile.EnemyScribble;
    r.tiles[8]![8] = Tile.Tear;
    const v = validateRoom(r);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/one black tank/i);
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
    r.tiles[cy]![cx] = Tile.Spawn; // spawn at the centre, inside the breakable ring
    r.tiles[2]![2] = Tile.EnemyScribble;
    r.tiles[2]![6] = Tile.EnemyScribble;
    r.tiles[2]![10] = Tile.EnemyScribble;
    r.tiles[8]![2] = Tile.EnemyScribble;
    r.tiles[8]![12] = Tile.EnemyScribble; // 5 × 3 = 15 pts, Detention's floor
    r.tiles[8]![8] = Tile.Tear;
    expect(validateRoom(r).ok).toBe(true);
  });
});
