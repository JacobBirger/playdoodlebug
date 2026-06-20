/**
 * Grid, collision, and seeded room generation. PORTED from the demo's cell/solidAt/hitsSolid/
 * moveCircle/buildRoom — but generation now takes a seeded Rng instead of Math.random(), so the
 * same seed builds the same room on every client (the Daily Doodle promise).
 */
import type { Rng } from './rng';
import { Cell, type CellId, type GameState } from './types';
import { CELL } from './constants';

/** Cell at grid coords; out-of-bounds reads as Tape (solid border) like the demo. */
export const cellAt = (s: GameState, cx: number, cy: number): CellId => {
  if (cx < 0 || cy < 0 || cx >= s.cols || cy >= s.rows) return Cell.Tape;
  return s.grid[cy]![cx]!;
};

/** Is the pixel position inside a solid (cardboard or tape) cell? */
export const solidAt = (s: GameState, px: number, py: number): boolean => {
  const t = cellAt(s, Math.floor(px / s.cell), Math.floor(py / s.cell));
  return t === Cell.Cardboard || t === Cell.Tape;
};

/** Circle-vs-solid-cells test (axis-separated movement uses this). Ported from demo hitsSolid. */
export const hitsSolid = (s: GameState, px: number, py: number, r: number): boolean => {
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = Math.floor(px / s.cell) + ox;
      const cy = Math.floor(py / s.cell) + oy;
      if (cellAt(s, cx, cy) < 1) continue;
      const rx = cx * s.cell;
      const ry = cy * s.cell;
      const nearX = Math.max(rx, Math.min(px, rx + s.cell));
      const nearY = Math.max(ry, Math.min(py, ry + s.cell));
      const dx = px - nearX;
      const dy = py - nearY;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
};

/** Axis-separated move so the body slides along walls instead of catching. Mutates obj.x/obj.y. */
export const moveCircle = (
  s: GameState,
  obj: { x: number; y: number; r: number },
  nx: number,
  ny: number
): void => {
  if (!hitsSolid(s, nx, obj.y, obj.r)) obj.x = nx;
  if (!hitsSolid(s, obj.x, ny, obj.r)) obj.y = ny;
};

export const cardKey = (cx: number, cy: number): string => `${cx},${cy}`;

/**
 * Damage a cardboard cell by one stage. Returns true if it broke this hit.
 * Particles are spawned by the caller (combat) so this stays free of cosmetic concerns.
 */
export const hitCard = (s: GameState, cx: number, cy: number): boolean => {
  const k = cardKey(cx, cy);
  const hp = (s.cardHp[k] ?? 2) - 1;
  if (hp <= 0) {
    s.grid[cy]![cx] = Cell.Empty;
    delete s.cardHp[k];
    return true;
  }
  s.cardHp[k] = hp;
  return false;
};

/**
 * Build a fresh room into the state from the seeded rng. Border is tape-steel; a handful of
 * cardboard/steel clusters scatter inward, the spawn centre kept clear. Mirrors the demo's
 * buildRoom but deterministic and side-effect-scoped to `s`.
 */
export const buildRoom = (s: GameState, rng: Rng): void => {
  const { cols, rows } = s;
  s.grid = Array.from({ length: rows }, () => Array<CellId>(cols).fill(Cell.Empty));

  // border = taped steel
  for (let x = 0; x < cols; x++) {
    s.grid[0]![x] = Cell.Tape;
    s.grid[rows - 1]![x] = Cell.Tape;
  }
  for (let y = 0; y < rows; y++) {
    s.grid[y]![0] = Cell.Tape;
    s.grid[y]![cols - 1] = Cell.Tape;
  }

  const clusters = 4 + (s.room % 3);
  for (let k = 0; k < clusters; k++) {
    const cx = 3 + rng.int(cols - 6);
    const cy = 2 + rng.int(rows - 4);
    const w = 1 + rng.int(3);
    const h = 1 + rng.int(3);
    const steel = rng.next() < 0.25;
    for (let y = cy; y < cy + h && y < rows - 1; y++) {
      for (let x = cx; x < cx + w && x < cols - 1; x++) {
        // keep the centre spawn clear
        if (Math.hypot(x - cols / 2, y - rows / 2) < 2.0) continue;
        s.grid[y]![x] = steel ? Cell.Tape : Cell.Cardboard;
      }
    }
  }

  s.cardHp = {};
  s.exit = null;
  s.player.x = (cols / 2) * s.cell;
  s.player.y = (rows / 2) * s.cell;
};

export const CELL_SIZE = CELL;
