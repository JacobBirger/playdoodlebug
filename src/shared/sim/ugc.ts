/**
 * Stamp a community-authored room into the live play grid (design §10B). Pure + deterministic so an
 * injected room plays identically for everyone who hits it on the daily seed. The authored room is a
 * fixed canonical size; we centre it in the (viewport-sized) play grid, wrap a tape border, lay the
 * terrain, and spawn enemies at the author's markers — then credit the author on the wall.
 */
import type { Rng } from './rng';
import { FOE, foeBaseHp } from './constants';
import { Cell, type Foe, type GameState } from './types';
import {
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  deserializeRoom,
  enemyTileToFoeKind,
  isEnemyTile,
  tileToCell,
  type AuthoredRoom,
} from '../room';

/** Lay a freshly authored room into the state's grid, spawn its enemies, set the credit. */
export const stampRoom = (
  s: GameState,
  room: AuthoredRoom,
  author: string,
  rng: Rng
): void => {
  const { cols, rows } = s;
  s.grid = Array.from({ length: rows }, () => Array(cols).fill(Cell.Empty));
  s.cardHp = {};
  s.fire = {};
  s.exit = null;
  s.foes = [];

  // tape-steel border
  for (let x = 0; x < cols; x++) {
    s.grid[0]![x] = Cell.Tape;
    s.grid[rows - 1]![x] = Cell.Tape;
  }
  for (let y = 0; y < rows; y++) {
    s.grid[y]![0] = Cell.Tape;
    s.grid[y]![cols - 1] = Cell.Tape;
  }

  // centre the canonical room inside the play grid
  const offX = Math.max(1, Math.floor((cols - ROOM_COLS) / 2));
  const offY = Math.max(1, Math.floor((rows - ROOM_ROWS) / 2));

  const foes: Foe[] = [];
  let tear: { x: number; y: number } | null = null;
  for (let ry = 0; ry < ROOM_ROWS; ry++) {
    for (let rx = 0; rx < ROOM_COLS; rx++) {
      const gx = offX + rx;
      const gy = offY + ry;
      if (gx <= 0 || gy <= 0 || gx >= cols - 1 || gy >= rows - 1) continue;
      const tile = room.tiles[ry]![rx]!;
      if (isEnemyTile(tile)) {
        foes.push(makeAuthoredFoe(enemyTileToFoeKind(tile), gx, gy, s.cell, rng));
        continue;
      }
      if (tile === Tile.Tear) {
        // remember the author's exit; placed once the room is cleared (updateExit reads this)
        tear = { x: gx * s.cell + s.cell / 2, y: gy * s.cell + s.cell / 2 };
        continue;
      }
      const cell = tileToCell(tile);
      if (cell !== null && cell !== Cell.Empty) s.grid[gy]![gx] = cell;
    }
  }
  s.authoredTear = tear;

  // keep the player's spawn (room centre) clear
  const pcx = Math.floor(cols / 2);
  const pcy = Math.floor(rows / 2);
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const x = pcx + ox;
      const y = pcy + oy;
      if (x > 0 && y > 0 && x < cols - 1 && y < rows - 1) s.grid[y]![x] = Cell.Empty;
    }
  }
  s.player.x = pcx * s.cell + s.cell / 2;
  s.player.y = pcy * s.cell + s.cell / 2;

  s.foes = foes;
  s.roomAuthor = author;
};

const makeAuthoredFoe = (kind: number, gx: number, gy: number, cell: number, rng: Rng): Foe => ({
  kind: kind as Foe['kind'],
  x: gx * cell + cell / 2,
  y: gy * cell + cell / 2,
  r: FOE.radius,
  ang: rng.range(0, Math.PI * 2),
  dir: rng.range(0, Math.PI * 2),
  turn: 0,
  fire: 40 + rng.range(0, 60),
  phase: rng.range(0, Math.PI * 2),
  shielded: false,
  marked: false,
  hp: foeBaseHp(kind),
  dead: false,
});

/** Convenience: stamp from the serialized Redis form. */
export const stampSerializedRoom = (
  s: GameState,
  data: string,
  author: string,
  rng: Rng
): void => stampRoom(s, deserializeRoom(data), author, rng);
