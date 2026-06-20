/**
 * Community room model + (de)serialization (design §10B). A player draws a room on a fixed canonical
 * graph-paper grid; we store it as a compact string in Redis and stamp it into the live play grid
 * when it's injected into someone's run — credited to the author by username.
 *
 * Authored cells reuse the sim's stable Cell ids, plus an enemy-spawn marker that isn't a terrain
 * cell (enemies are entities, not grid cells). Kept in /shared so the editor (client), the validator
 * (both), and the injector (sim) all agree.
 */
import { Cell, type CellId } from './sim/types';

/** Canonical authoring size — every submitted room is exactly this, for portability across screens. */
export const ROOM_COLS = 15;
export const ROOM_ROWS = 11;

/**
 * What a single authored tile can be. Terrain values match Cell ids; ENEMY is an author-only marker
 * that becomes an enemy spawn point (not a wall) when the room is stamped into play.
 */
export const Tile = {
  Empty: Cell.Empty,
  Cardboard: Cell.Cardboard,
  Tape: Cell.Tape,
  Glue: Cell.Glue,
  Smudge: Cell.Smudge,
  Staples: Cell.Staples,
  Tear: Cell.Tear,
  Enemy: 90, // author marker — never written into the live grid as terrain
} as const;
export type TileId = (typeof Tile)[keyof typeof Tile];

export const PAINTABLE_TILES: readonly TileId[] = [
  Tile.Empty,
  Tile.Cardboard,
  Tile.Tape,
  Tile.Smudge,
  Tile.Glue,
  Tile.Staples,
  Tile.Enemy,
];

export type AuthoredRoom = {
  /** ROOM_ROWS × ROOM_COLS row-major tiles */
  tiles: TileId[][];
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
};

const TILE_TO_CHAR: Record<number, string> = {
  [Tile.Empty]: '.',
  [Tile.Cardboard]: 'c',
  [Tile.Tape]: 't',
  [Tile.Glue]: 'g',
  [Tile.Smudge]: 's',
  [Tile.Staples]: 'p',
  [Tile.Tear]: 'x',
  [Tile.Enemy]: 'e',
};
const CHAR_TO_TILE: Record<string, TileId> = Object.fromEntries(
  Object.entries(TILE_TO_CHAR).map(([k, v]) => [v, Number(k) as TileId])
);

export const emptyRoom = (): AuthoredRoom => ({
  tiles: Array.from({ length: ROOM_ROWS }, () => Array<TileId>(ROOM_COLS).fill(Tile.Empty)),
});

/** Serialize to a single string: rows joined by '/'. Compact + human-debuggable. */
export const serializeRoom = (room: AuthoredRoom): string =>
  room.tiles.map((row) => row.map((t) => TILE_TO_CHAR[t] ?? '.').join('')).join('/');

/** Parse a serialized room, clamping to the canonical size (defends against malformed input). */
export const deserializeRoom = (data: string): AuthoredRoom => {
  const room = emptyRoom();
  const rows = data.split('/');
  for (let y = 0; y < ROOM_ROWS; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < ROOM_COLS; x++) {
      room.tiles[y]![x] = CHAR_TO_TILE[row[x] ?? '.'] ?? Tile.Empty;
    }
  }
  return room;
};

export type RoomValidation = { ok: true } | { ok: false; reason: string };

/**
 * A submittable room must be playable: at least one enemy (so it can be cleared), not a solid wall
 * of tape (must be traversable), and a reasonable amount of open floor. Keeps the dungeon pool sane.
 */
export const validateRoom = (room: AuthoredRoom): RoomValidation => {
  let enemies = 0;
  let open = 0;
  let solid = 0;
  for (const row of room.tiles) {
    for (const t of row) {
      if (t === Tile.Enemy) enemies++;
      else if (t === Tile.Empty || t === Tile.Smudge) open++;
      else if (t === Tile.Tape || t === Tile.Cardboard) solid++;
    }
  }
  if (enemies < 1) return { ok: false, reason: 'place at least one enemy' };
  if (enemies > 12) return { ok: false, reason: 'too many enemies (max 12)' };
  const total = ROOM_COLS * ROOM_ROWS;
  if (open < total * 0.35) return { ok: false, reason: 'leave more open floor to move' };
  if (solid > total * 0.5) return { ok: false, reason: 'too many walls' };
  return { ok: true };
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
      return null; // Enemy marker, Tear — not plain terrain
  }
};
