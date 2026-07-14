/**
 * Community room model + (de)serialization (design §10B). A player draws a room on a fixed canonical
 * graph-paper grid; we store it as a compact string in Redis and stamp it into the live play grid
 * when it's injected into someone's run — credited to the author by username.
 *
 * Authored cells reuse the sim's stable Cell ids, plus an enemy-spawn marker that isn't a terrain
 * cell (enemies are entities, not grid cells). Kept in /shared so the editor (client), the validator
 * (both), and the injector (sim) all agree.
 */
import { FLOOR_DIFFICULTY, foeValue } from './sim/constants';
import { Cell, FoeKind, type CellId, type FoeKindId } from './sim/types';

/** Canonical authoring size — every submitted room is exactly this, for portability across screens. */
export const ROOM_COLS = 15;
export const ROOM_ROWS = 11;

/**
 * What a single authored tile can be. Terrain values match Cell ids; the Enemy* values are
 * author-only markers (≥90) that become enemy spawn points (not walls) when the room is stamped in.
 * EVERY spawnable FoeKind is author-placeable (gated per area to match the sim's KINDS_BY_FLOOR);
 * only the BOSSES stay system-only. Ids are append-only (serialized into Redis room strings).
 */
export const Tile = {
  Empty: Cell.Empty,
  Cardboard: Cell.Cardboard,
  Tape: Cell.Tape,
  Glue: Cell.Glue,
  Smudge: Cell.Smudge,
  Staples: Cell.Staples,
  Tear: Cell.Tear,
  // Author-only marker (id 80, below the enemy range): where the PLAYER tank spawns. Not terrain and
  // not an enemy — the injector reads it to place the player, then treats the cell as open floor.
  // Required on newly-authored rooms; legacy rooms without it fall back to the grid centre.
  Spawn: 80,
  EnemyScribble: 90, // wandering grunt
  EnemySpiral: 91, // stationary rotating-spray turret
  EnemyPlane: 92, // diving flyer
  EnemySpitwad: 93, // pop-out shooter
  EnemyRedTank: 94, // red tank: wanders, lobs wall-bouncing box-busting shots
  // ── early-page creatures (floors 0–1), mirror foes.ts KINDS_BY_FLOOR ──
  EnemyCrumple: 95, // paper wad that rolls & ricochets; contact-only
  EnemyInkling: 96, // timid ink-blot: flees, fires only when cornered
  EnemyPaperClip: 97, // skitterer — no shot, but jabs on contact
  EnemyDoodleSprout: 98, // stationary blob that buds capped scribbles
  // ── late-page creatures (floors 2–3) ──
  EnemyStapleGun: 99, // stationary 3-shot burst turret
  EnemySmudgeWraith: 100, // stalker, invulnerable while on a smudge cell
  EnemyGlobMother: 101, // 2-HP ink glob that splits into children on death
  EnemyGlueGunner: 102, // Box Fort glue tank: harmless glue shots that slow the floor + gum the player
  // ── formerly system-only, now author-placeable (floors 2–3, mirror KINDS_BY_FLOOR) ──
  EnemyPushpin: 103, // invulnerable except the instant it pops out to fire
  EnemyEraser: 104, // support drone that rubs out the player's shots & cover
  EnemyDoodlebug: 105, // the namesake V-1: buzzes, then goes silent and dive-bombs
  EnemyBlackTank: 106, // Last Page bruiser (2 HP, tactical AI) — CAPPED AT ONE per room (see validateRoom)
} as const;
export type TileId = (typeof Tile)[keyof typeof Tile];

/** Author-only enemy markers (anything ≥ this is an enemy spawn, not terrain). */
export const ENEMY_TILE_MIN = 90;
export const isEnemyTile = (t: TileId): boolean => t >= ENEMY_TILE_MIN;

/** Terrain tiles — paintable in every area. The player-spawn marker rides along in the palette. */
export const TERRAIN_TILES: readonly TileId[] = [
  Tile.Empty,
  Tile.Cardboard,
  Tile.Tape,
  Tile.Smudge,
  Tile.Glue,
  Tile.Staples,
  Tile.Tear,
  Tile.Spawn,
];

/**
 * The four areas (= dungeon floors) a room can be authored for. A room is built for one area, and the
 * area decides which enemies the author may place (mirrors the sim's per-floor roster in foes.ts).
 * EVERY spawnable FoeKind is placeable — only BOSSES are system-only. The early-page creatures
 * (Crumple/Inkling/PaperClip/DoodleSprout) live on floors 0–1; the late roster (StapleGun/SmudgeWraith/
 * GlobMother + the pushpin/eraser/doodlebug/black tank) on floors 2–3 — exactly the sim's KINDS_BY_FLOOR
 * split (the black tank is Last-Page-only and capped at one, see SINGLETON_ENEMY_TILES).
 */
export const AREAS = [
  {
    floor: 0,
    name: 'The Margins',
    enemies: [
      Tile.EnemyScribble,
      Tile.EnemySpiral,
      Tile.EnemyCrumple,
      Tile.EnemyInkling,
      Tile.EnemyPaperClip,
      Tile.EnemyDoodleSprout,
    ] as TileId[],
  },
  {
    floor: 1,
    name: 'Detention',
    enemies: [
      Tile.EnemyScribble,
      Tile.EnemySpiral,
      Tile.EnemySpitwad,
      Tile.EnemyPlane,
      Tile.EnemyCrumple,
      Tile.EnemyInkling,
      Tile.EnemyPaperClip,
      Tile.EnemyDoodleSprout,
    ] as TileId[],
  },
  {
    floor: 2,
    name: 'The Box Fort',
    enemies: [
      Tile.EnemyScribble,
      Tile.EnemySpiral,
      Tile.EnemySpitwad,
      Tile.EnemyPlane,
      Tile.EnemyPushpin,
      Tile.EnemyDoodlebug,
      Tile.EnemyRedTank,
      Tile.EnemyStapleGun,
      Tile.EnemySmudgeWraith,
      Tile.EnemyGlueGunner, // Box Fort only — mirrors foes.ts KINDS_BY_FLOOR
    ] as TileId[],
  },
  {
    floor: 3,
    name: 'The Last Page',
    enemies: [
      Tile.EnemyScribble,
      Tile.EnemySpiral,
      Tile.EnemySpitwad,
      Tile.EnemyPlane,
      Tile.EnemyPushpin,
      Tile.EnemyEraser,
      Tile.EnemyDoodlebug,
      Tile.EnemyRedTank,
      Tile.EnemyStapleGun,
      Tile.EnemySmudgeWraith,
      Tile.EnemyGlobMother,
      Tile.EnemyBlackTank, // Last Page bruiser — capped at ONE per room (validateRoom)
    ] as TileId[],
  },
] as const;

/** Enemy tiles that may appear at most ONCE in a room (rare/heavy foes). The Black Tank is the sim's
 *  own "capped at one alive per room" bruiser (BLACK_TANK), so an author can't stack them either. */
export const SINGLETON_ENEMY_TILES: readonly TileId[] = [Tile.EnemyBlackTank];

export const DEFAULT_AREA_FLOOR = 1; // Detention — a sensible default & legacy-room fallback

/** Enemy tiles allowed for a given area floor (empty for an out-of-range floor). */
export const enemiesForFloor = (floor: number): TileId[] =>
  AREAS.find((a) => a.floor === floor)?.enemies.slice() ?? [];

/**
 * The DIFFICULTY BUDGET an authored room may spend in a given area — the same ceiling the sim's own
 * generator spends filling a room on that floor (FLOOR_DIFFICULTY's max). Authors can make a room as
 * hard as the area allows, no harder: an area's enemies cost their FOE_VALUE, and the room's total
 * may not exceed this. Out-of-range floors fall back to the default area's band.
 */
export const areaDifficultyBudget = (floor: number): number =>
  (FLOOR_DIFFICULTY[floor] ?? FLOOR_DIFFICULTY[DEFAULT_AREA_FLOOR]!)[1];

/**
 * The MINIMUM difficulty an authored room must reach in a given area — the bottom of the same band
 * (FLOOR_DIFFICULTY's min). A room can't be a pushover for its page: it must be at least as hard as
 * the easiest room the sim itself rolls there. Out-of-range floors fall back to the default area.
 */
export const areaDifficultyFloor = (floor: number): number =>
  (FLOOR_DIFFICULTY[floor] ?? FLOOR_DIFFICULTY[DEFAULT_AREA_FLOOR]!)[0];

/** Sum the FOE_VALUE of every enemy placed in a room — its total difficulty (see areaDifficultyBudget). */
export const roomDifficulty = (room: AuthoredRoom): number => {
  let total = 0;
  for (const row of room.tiles) {
    for (const t of row) {
      if (isEnemyTile(t)) total += foeValue(enemyTileToFoeKind(t));
    }
  }
  return total;
};

/** The full paint palette for an area: shared terrain + that area's allowed enemies. */
export const paintableTilesForFloor = (floor: number): TileId[] => [
  ...TERRAIN_TILES,
  ...enemiesForFloor(floor),
];

/** Back-compat: the union of every paintable tile (used where area isn't known). */
export const PAINTABLE_TILES: readonly TileId[] = [
  ...TERRAIN_TILES,
  Tile.EnemyScribble,
  Tile.EnemySpiral,
  Tile.EnemyPlane,
  Tile.EnemySpitwad,
  Tile.EnemyRedTank,
  Tile.EnemyCrumple,
  Tile.EnemyInkling,
  Tile.EnemyPaperClip,
  Tile.EnemyDoodleSprout,
  Tile.EnemyStapleGun,
  Tile.EnemySmudgeWraith,
  Tile.EnemyGlobMother,
  Tile.EnemyGlueGunner,
  Tile.EnemyPushpin,
  Tile.EnemyEraser,
  Tile.EnemyDoodlebug,
  Tile.EnemyBlackTank,
];

export type AuthoredRoom = {
  /** ROOM_ROWS × ROOM_COLS row-major tiles */
  tiles: TileId[][];
  /** the area (dungeon floor) this room is built for — gates its enemy palette + where it injects */
  floor: number;
};

/** A stored, attributed community room as it lives in Redis / travels over the wire. */
export type CommunityRoom = {
  id: string;
  author: string;
  /** compact serialized tiles */
  data: string;
  votes: number;
  approved: boolean;
  createdAt: number;
  /** the requesting user's standing vote on this room: 1, -1, or 0 (none) */
  myVote: number;
};

const TILE_TO_CHAR: Record<number, string> = {
  [Tile.Empty]: '.',
  [Tile.Cardboard]: 'c',
  [Tile.Tape]: 't',
  [Tile.Glue]: 'g',
  [Tile.Smudge]: 's',
  [Tile.Staples]: 'p',
  [Tile.Tear]: 'x',
  [Tile.Spawn]: 'S', // player spawn marker (uppercase — distinct from smudge 's')
  [Tile.EnemyScribble]: 'e',
  [Tile.EnemySpiral]: 'o',
  [Tile.EnemyPlane]: 'a',
  [Tile.EnemySpitwad]: 'w',
  [Tile.EnemyRedTank]: 'r',
  [Tile.EnemyCrumple]: 'u',
  [Tile.EnemyInkling]: 'i',
  [Tile.EnemyPaperClip]: 'l',
  [Tile.EnemyDoodleSprout]: 'd',
  [Tile.EnemyStapleGun]: 'n',
  [Tile.EnemySmudgeWraith]: 'h',
  [Tile.EnemyGlobMother]: 'm',
  [Tile.EnemyGlueGunner]: 'k',
  [Tile.EnemyPushpin]: 'z',
  [Tile.EnemyEraser]: 'v',
  [Tile.EnemyDoodlebug]: 'b',
  [Tile.EnemyBlackTank]: 'q',
};
const CHAR_TO_TILE: Record<string, TileId> = Object.fromEntries(
  Object.entries(TILE_TO_CHAR).map(([k, v]) => [v, Number(k) as TileId])
);

export const emptyRoom = (floor: number = DEFAULT_AREA_FLOOR): AuthoredRoom => ({
  tiles: Array.from({ length: ROOM_ROWS }, () => Array<TileId>(ROOM_COLS).fill(Tile.Empty)),
  floor,
});

/**
 * Serialize to a single string. Format: "<floor>|<rows>", rows joined by '/'. The "<floor>|" prefix
 * records the authored area; legacy data without it parses as the default area (deserializeRoom).
 */
export const serializeRoom = (room: AuthoredRoom): string =>
  `${room.floor}|` + room.tiles.map((row) => row.map((t) => TILE_TO_CHAR[t] ?? '.').join('')).join('/');

/** Parse a serialized room, clamping to the canonical size (defends against malformed input). */
export const deserializeRoom = (data: string): AuthoredRoom => {
  // split off the optional "<floor>|" prefix; legacy rooms (no prefix) fall back to the default area
  let floor = DEFAULT_AREA_FLOOR;
  let body = data;
  const bar = data.indexOf('|');
  if (bar >= 0) {
    const f = Number(data.slice(0, bar));
    if (Number.isInteger(f) && AREAS.some((a) => a.floor === f)) floor = f;
    body = data.slice(bar + 1);
  }
  const room = emptyRoom(floor);
  const rows = body.split('/');
  for (let y = 0; y < ROOM_ROWS; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < ROOM_COLS; x++) {
      room.tiles[y]![x] = CHAR_TO_TILE[row[x] ?? '.'] ?? Tile.Empty;
    }
  }
  return room;
};

/** The authored area floor of a serialized room (cheap parse, no full deserialize). */
export const roomFloor = (data: string): number => {
  const bar = data.indexOf('|');
  if (bar < 0) return DEFAULT_AREA_FLOOR;
  const f = Number(data.slice(0, bar));
  return Number.isInteger(f) && AREAS.some((a) => a.floor === f) ? f : DEFAULT_AREA_FLOOR;
};

export type RoomValidation = { ok: true } | { ok: false; reason: string };

/**
 * A submittable room must be playable: at least one enemy (so it can be cleared), not a solid wall
 * of tape (must be traversable), and a reasonable amount of open floor. Keeps the dungeon pool sane.
 */
export const validateRoom = (room: AuthoredRoom): RoomValidation => {
  let enemies = 0;
  let difficulty = 0;
  let open = 0;
  let solid = 0;
  let tears = 0;
  let spawns = 0;
  let blackTanks = 0;
  const allowed = new Set(enemiesForFloor(room.floor));
  const singletons = new Set(SINGLETON_ENEMY_TILES);
  const areaName = AREAS.find((a) => a.floor === room.floor)?.name ?? 'this area';
  for (const row of room.tiles) {
    for (const t of row) {
      if (isEnemyTile(t)) {
        // an enemy not in this area's roster shouldn't be here (the area gates the palette)
        if (!allowed.has(t)) {
          return { ok: false, reason: `that enemy doesn't belong in ${areaName}` };
        }
        enemies++;
        if (singletons.has(t)) blackTanks++; // rare/heavy foes capped at one per room
        difficulty += foeValue(enemyTileToFoeKind(t)); // budget, not headcount (see below)
      } else if (t === Tile.Tear) tears++;
      else if (t === Tile.Spawn) {
        spawns++;
        open++; // the spawn cell is open floor the player stands on
      } else if (t === Tile.Empty || t === Tile.Smudge) open++;
      else if (t === Tile.Tape || t === Tile.Cardboard) solid++;
    }
  }
  if (enemies < 1) return { ok: false, reason: 'place at least one enemy' };
  // The Black Tank mirrors the sim's "one alive per room" rule — an author can place at most one.
  if (blackTanks > 1) return { ok: false, reason: 'only one black tank per room' };
  if (tears < 1) return { ok: false, reason: 'place a tear — the room needs an exit' };
  if (tears > 1) return { ok: false, reason: 'place exactly one tear' };
  // The player spawn is required and unique — it's where the tank starts, and reachability runs FROM it.
  if (spawns < 1) return { ok: false, reason: 'place a player spawn — mark where the tank starts' };
  if (spawns > 1) return { ok: false, reason: 'place exactly one player spawn' };
  const total = ROOM_COLS * ROOM_ROWS;
  if (open < total * 0.35) return { ok: false, reason: 'leave more open floor to move' };
  if (solid > total * 0.5) return { ok: false, reason: 'too many walls' };

  // Gate by DIFFICULTY VALUE, not count: a room must land inside the area's own difficulty band
  // (areaDifficultyFloor..areaDifficultyBudget = the sim generator's [min,max] for this floor). So
  // it can be neither a pushover nor a wall of threat — the threat, not the headcount, is what's gated.
  // (Runs after the structural checks so "no exit"/"too many walls" surface first.)
  const budget = areaDifficultyBudget(room.floor);
  const floorMin = areaDifficultyFloor(room.floor);
  if (difficulty < floorMin) {
    return { ok: false, reason: `too easy for ${areaName} (${difficulty}/${floorMin} min)` };
  }
  if (difficulty > budget) {
    return { ok: false, reason: `too difficult for ${areaName} (${difficulty}/${budget})` };
  }

  // Anti-softlock: from the player's spawn (the authored marker) you must be able to REACH every
  // enemy AND the tear (the exit). Tape-steel and staples are hard blockers; cardboard is breakable
  // (you can shoot through it) so it counts as reachable. Prevents walling yourself in, fencing off an
  // enemy you can never clear, or hiding the exit behind steel.
  const reach = reachability(room);
  if (!reach.spawnOpen) return { ok: false, reason: "don't block your spawn — the tank can't start there" };
  if (!reach.allEnemiesReachable) {
    return { ok: false, reason: 'an enemy is walled off — every enemy must be reachable' };
  }
  if (!reach.tearReachable) {
    return { ok: false, reason: 'the tear is walled off — the exit must be reachable' };
  }
  return { ok: true };
};

/**
 * The authored player-spawn cell in ROOM coordinates, or `null` for legacy rooms that predate the
 * marker (the injector falls those back to the play-grid centre, matching the old behaviour; the
 * validator falls those back to the room centre for its reachability BFS).
 */
export const spawnCell = (room: AuthoredRoom): { x: number; y: number } | null => {
  for (let y = 0; y < ROOM_ROWS; y++) {
    for (let x = 0; x < ROOM_COLS; x++) {
      if (room.tiles[y]![x] === Tile.Spawn) return { x, y };
    }
  }
  return null;
};

/** Reachability of enemies + spawn + tear from the player spawn, treating only Tape/Staples as walls. */
const reachability = (
  room: AuthoredRoom
): { spawnOpen: boolean; allEnemiesReachable: boolean; tearReachable: boolean } => {
  const spawn = spawnCell(room) ?? { x: Math.floor(ROOM_COLS / 2), y: Math.floor(ROOM_ROWS / 2) };
  const cx = spawn.x;
  const cy = spawn.y;
  const hardWall = (t: TileId): boolean => t === Tile.Tape || t === Tile.Staples;

  if (hardWall(room.tiles[cy]![cx]!)) {
    return { spawnOpen: false, allEnemiesReachable: false, tearReachable: false };
  }

  const seen = Array.from({ length: ROOM_ROWS }, () => Array<boolean>(ROOM_COLS).fill(false));
  const stack: Array<[number, number]> = [[cx, cy]];
  seen[cy]![cx] = true;
  while (stack.length) {
    const [x, y] = stack.pop()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= ROOM_COLS || ny >= ROOM_ROWS) continue;
      if (seen[ny]![nx]) continue;
      if (hardWall(room.tiles[ny]![nx]!)) continue; // can't pass tape/staples
      seen[ny]![nx] = true;
      stack.push([nx, ny]);
    }
  }

  let allEnemiesReachable = true;
  let tearReachable = true;
  for (let y = 0; y < ROOM_ROWS; y++) {
    for (let x = 0; x < ROOM_COLS; x++) {
      const t = room.tiles[y]![x]!;
      if (isEnemyTile(t) && !seen[y]![x]) allEnemiesReachable = false;
      if (t === Tile.Tear && !seen[y]![x]) tearReachable = false;
    }
  }
  return { spawnOpen: true, allEnemiesReachable, tearReachable };
};

/** Map an enemy tile to its FoeKind id (FoeKind values are stable, append-only). */
export const enemyTileToFoeKind = (t: TileId): FoeKindId => {
  switch (t) {
    case Tile.EnemySpiral:
      return FoeKind.Spiral;
    case Tile.EnemyPlane:
      return FoeKind.Plane;
    case Tile.EnemySpitwad:
      return FoeKind.Spitwad;
    case Tile.EnemyRedTank:
      return FoeKind.RedTank;
    case Tile.EnemyCrumple:
      return FoeKind.Crumple;
    case Tile.EnemyInkling:
      return FoeKind.Inkling;
    case Tile.EnemyPaperClip:
      return FoeKind.PaperClip;
    case Tile.EnemyDoodleSprout:
      return FoeKind.DoodleSprout;
    case Tile.EnemyStapleGun:
      return FoeKind.StapleGun;
    case Tile.EnemySmudgeWraith:
      return FoeKind.SmudgeWraith;
    case Tile.EnemyGlobMother:
      return FoeKind.GlobMother;
    case Tile.EnemyGlueGunner:
      return FoeKind.GlueGunner;
    case Tile.EnemyPushpin:
      return FoeKind.Pushpin;
    case Tile.EnemyEraser:
      return FoeKind.Eraser;
    case Tile.EnemyDoodlebug:
      return FoeKind.Doodlebug;
    case Tile.EnemyBlackTank:
      return FoeKind.BlackTank;
    default:
      return FoeKind.Scribble;
  }
};

/** Tiles that become terrain in the live grid (Enemy/Tear are handled separately by the injector). */
export const tileToCell = (t: TileId): CellId | null => {
  switch (t) {
    case Tile.Cardboard:
      return Cell.Cardboard;
    case Tile.Tape:
      return Cell.Tape;
    case Tile.Glue:
      return Cell.Glue;
    case Tile.Smudge:
      return Cell.Smudge;
    case Tile.Staples:
      return Cell.Staples;
    case Tile.Empty:
      return Cell.Empty;
    default:
      return null; // Enemy marker, Tear, Spawn — not plain terrain (handled by the injector)
  }
};
