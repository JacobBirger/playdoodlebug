/**
 * Grid, collision, and seeded room generation. Collision ported from the demo; generation now takes
 * a seeded Rng and a floor surface so the same seed builds the same room, and each page (§5) gets
 * its own terrain flavour.
 */
import type { Rng } from './rng';
import { Cell, isSolidCell, type CellId, type GameState } from './types';
import { CELL, CARD_HP } from './constants';

/** Cell at grid coords; out-of-bounds reads as Tape (solid border) like the demo. */
export const cellAt = (s: GameState, cx: number, cy: number): CellId => {
  if (cx < 0 || cy < 0 || cx >= s.cols || cy >= s.rows) return Cell.Tape;
  return s.grid[cy]![cx]!;
};

export const setCell = (s: GameState, cx: number, cy: number, v: CellId): void => {
  if (cx < 0 || cy < 0 || cx >= s.cols || cy >= s.rows) return;
  s.grid[cy]![cx] = v;
};

/** Is the pixel position inside a movement-blocking cell? */
export const solidAt = (s: GameState, px: number, py: number): boolean =>
  isSolidCell(cellAt(s, Math.floor(px / s.cell), Math.floor(py / s.cell)));

/** Circle-vs-solid-cells test (axis-separated movement uses this). Ported from demo hitsSolid. */
export const hitsSolid = (s: GameState, px: number, py: number, r: number): boolean => {
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = Math.floor(px / s.cell) + ox;
      const cy = Math.floor(py / s.cell) + oy;
      if (!isSolidCell(cellAt(s, cx, cy))) continue;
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

/** Damage a cardboard cell by one stage. Returns true if it broke this hit. (Boxes take 3 hits.) */
export const hitCard = (s: GameState, cx: number, cy: number): boolean => {
  const k = cardKey(cx, cy);
  const hp = (s.cardHp[k] ?? CARD_HP) - 1;
  if (hp <= 0) {
    s.grid[cy]![cx] = Cell.Empty;
    delete s.cardHp[k];
    return true;
  }
  s.cardHp[k] = hp;
  return false;
};

/** The pixel-centre of a grid cell (handy for spawn/exit placement). */
export const cellCenter = (s: GameState, cx: number, cy: number): { x: number; y: number } => ({
  x: cx * s.cell + s.cell / 2,
  y: cy * s.cell + s.cell / 2,
});

/** Carve an (2r+1)² clear pocket of Empty cells around a pixel position (keeps the border intact). */
export const clearPocket = (s: GameState, px: number, py: number, radius = 1): void => {
  const gx = Math.floor(px / s.cell);
  const gy = Math.floor(py / s.cell);
  for (let oy = -radius; oy <= radius; oy++) {
    for (let ox = -radius; ox <= radius; ox++) {
      const x = gx + ox;
      const y = gy + oy;
      if (x <= 0 || y <= 0 || x >= s.cols - 1 || y >= s.rows - 1) continue;
      s.grid[y]![x] = Cell.Empty;
      delete s.cardHp[cardKey(x, y)];
    }
  }
};

const inSpawnSafe = (cols: number, rows: number, x: number, y: number): boolean =>
  Math.hypot(x - cols / 2, y - rows / 2) < 2.0;

/**
 * Build a fresh room into the state from the seeded rng, flavoured by the floor surface (0..3).
 * Border is tape-steel; clusters of cardboard/steel scatter inward; later surfaces sprinkle the
 * extra terrain (glue, smudge, staples). The spawn centre is always kept clear.
 */
export const buildRoom = (s: GameState, rng: Rng, surface: number): void => {
  const { cols, rows } = s;
  s.grid = Array.from({ length: rows }, () => Array<CellId>(cols).fill(Cell.Empty));
  s.cardHp = {};
  s.fire = {};
  s.exit = null;

  // border = taped steel
  for (let x = 0; x < cols; x++) {
    s.grid[0]![x] = Cell.Tape;
    s.grid[rows - 1]![x] = Cell.Tape;
  }
  for (let y = 0; y < rows; y++) {
    s.grid[y]![0] = Cell.Tape;
    s.grid[y]![cols - 1] = Cell.Tape;
  }

  // wall clusters — denser & more tape on later (maze) floors
  const baseClusters = 4 + (s.roomIndex % 3);
  const clusters = baseClusters + surface; // floor 3 (cardboard maze) is busiest
  const steelChance = 0.18 + surface * 0.06;
  for (let k = 0; k < clusters; k++) {
    const cx = 3 + rng.int(cols - 6);
    const cy = 2 + rng.int(rows - 4);
    const w = 1 + rng.int(3);
    const h = 1 + rng.int(3);
    const steel = rng.next() < steelChance;
    for (let y = cy; y < cy + h && y < rows - 1; y++) {
      for (let x = cx; x < cx + w && x < cols - 1; x++) {
        if (inSpawnSafe(cols, rows, x, y)) continue;
        s.grid[y]![x] = steel ? Cell.Tape : Cell.Cardboard;
      }
    }
  }

  // extra terrain, scaling in with depth
  const scatter = (cell: CellId, n: number): void => {
    for (let i = 0; i < n; i++) {
      const x = 2 + rng.int(cols - 4);
      const y = 2 + rng.int(rows - 4);
      if (inSpawnSafe(cols, rows, x, y)) continue;
      if (s.grid[y]![x] === Cell.Empty) s.grid[y]![x] = cell;
    }
  };
  scatter(Cell.Smudge, 2 + rng.int(3)); // two-way concealment on every floor
  if (surface >= 1) scatter(Cell.Glue, 1 + rng.int(3)); // detention onward: spills
  if (surface >= 1) scatter(Cell.Staples, 1 + rng.int(2 + surface)); // pins, more with depth

  s.player.x = (cols / 2) * s.cell;
  s.player.y = (rows / 2) * s.cell;
};

export const CELL_SIZE = CELL;
