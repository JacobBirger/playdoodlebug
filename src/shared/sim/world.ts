/**
 * Grid, collision, and seeded room generation. Collision ported from the demo; generation now takes
 * a seeded Rng and a floor surface so the same seed builds the same room, and each page (§5) gets
 * its own terrain flavour.
 */
import type { Rng } from './rng';
import { Cell, RoomKind, isSolidCell, type CellId, type GameState, type Player } from './types';
import { CELL, CARD_HP, PLAYER } from './constants';

/**
 * Apply one point of damage to the player and grant i-frames — the single entry point for ALL player
 * damage (margin, fire, bullets, contact, boss bodies). ENDGAME: over-cap "lamination" layers absorb
 * the hit FIRST (popping a glossy taped sheet), so hp is only lost once lamination is spent. Callers
 * still gate on `p.inv <= 0` (i-frames) before calling, exactly as before.
 */
export const hurtPlayer = (p: Player): void => {
  if (p.lamination > 0) p.lamination--;
  else p.hp--;
  p.inv = PLAYER.invFrames;
};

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

/** Stamp a small rectangle of cells (clamped inside the border, never over the spawn pocket). */
const stampRect = (
  s: GameState,
  cx: number,
  cy: number,
  w: number,
  h: number,
  cell: CellId
): void => {
  const { cols, rows } = s;
  for (let y = cy; y < cy + h && y < rows - 1; y++) {
    for (let x = cx; x < cx + w && x < cols - 1; x++) {
      if (x < 1 || y < 1) continue;
      if (inSpawnSafe(cols, rows, x, y)) continue;
      s.grid[y]![x] = cell;
    }
  }
};

/**
 * The legacy loose-cluster terrain (a handful of small cardboard/steel rectangles). Kept for BOSS
 * arenas, which stay open & readable rather than getting the fuller Battle-City pillar grid.
 */
const scatterClusters = (s: GameState, rng: Rng, surface: number): void => {
  const { cols, rows } = s;
  const baseClusters = 4 + (s.roomIndex % 3);
  const clusters = baseClusters + surface; // floor 3 (cardboard maze) is busiest
  const steelChance = 0.18 + surface * 0.06;
  for (let k = 0; k < clusters; k++) {
    const cx = 3 + rng.int(cols - 6);
    const cy = 2 + rng.int(rows - 4);
    const w = 1 + rng.int(3);
    const h = 1 + rng.int(3);
    const steel = rng.next() < steelChance;
    stampRect(s, cx, cy, w, h, steel ? Cell.Tape : Cell.Cardboard);
  }
};

/**
 * Battle-City–style fill: a regular lattice of indestructible tape pillars with clear ricochet
 * lanes between them. Pillars sit on a fixed stride so the grid always reads as evenly-spaced,
 * with an rng-gated skip so it looks hand-drawn and leaves diagonal gaps (never a sealed pocket).
 * Lanes are kept ≥1 cell wide (stride ≥ pillar size + 1) so the tank & ground foes always weave
 * through. Denser on later floors via a smaller skip chance.
 */
const fillPillars = (s: GameState, rng: Rng, surface: number): void => {
  const { cols, rows } = s;
  const stride = 3; // pillar every 3 cells ⇒ 1-cell lanes between 1-wide pillars
  const inset = 2;
  // more structure with depth: ~38% omitted on floor 0 → ~22% on the deepest floor.
  const skipChance = Math.max(0.22, 0.38 - surface * 0.05);
  for (let gy = inset; gy < rows - inset; gy += stride) {
    for (let gx = inset; gx < cols - inset; gx += stride) {
      if (inSpawnSafe(cols, rows, gx, gy)) continue;
      if (rng.next() < skipChance) continue;
      // occasionally fatten a pillar to a 2×1 / 1×2 bar (still leaves the perpendicular lane open)
      const r = rng.next();
      if (r < 0.18) stampRect(s, gx, gy, 2, 1, Cell.Tape);
      else if (r < 0.36) stampRect(s, gx, gy, 1, 2, Cell.Tape);
      else s.grid[gy]![gx] = Cell.Tape;
    }
  }
};

/**
 * Build a fresh room into the state from the seeded rng, flavoured by the floor surface (0..3).
 * Border is tape-steel. Non-boss rooms get a Battle-City pillar grid (more indestructible tape so
 * the ricochet pens shine) plus an occasional maze corridor or dense cluster for variety; BOSS
 * arenas keep the old open loose-cluster terrain. Later surfaces sprinkle extra terrain (glue,
 * smudge, staples). The spawn centre is always kept clear.
 */
export const buildRoom = (s: GameState, rng: Rng, surface: number): void => {
  const { cols, rows } = s;
  s.grid = Array.from({ length: rows }, () => Array<CellId>(cols).fill(Cell.Empty));
  s.cardHp = {};
  s.fire = {};
  s.exit = null;
  s.finishExit = null; // the optional "finish the run" tear (only re-placed in the Boss-4 room)

  // border = taped steel
  for (let x = 0; x < cols; x++) {
    s.grid[0]![x] = Cell.Tape;
    s.grid[rows - 1]![x] = Cell.Tape;
  }
  for (let y = 0; y < rows; y++) {
    s.grid[y]![0] = Cell.Tape;
    s.grid[y]![cols - 1] = Cell.Tape;
  }

  if (s.roomKind === RoomKind.Boss) {
    // Boss arena: stay open & readable — keep the legacy loose clusters, no pillar grid.
    scatterClusters(s, rng, surface);
  } else {
    // Standard room: the fuller Battle-City pillar grid…
    fillPillars(s, rng, surface);
    // …with occasional (rare, rng-gated) variety so most stages are pure pillars.
    const variety = rng.next();
    if (variety < 0.15) {
      // maze corridor: a few connected tape segments forming a winding passage. Each run leaves
      // the perpendicular lane open (it's a 1-wide wall), so nothing is sealed off.
      let cx = 2 + rng.int(cols - 4);
      let cy = 2 + rng.int(rows - 4);
      const legs = 2 + rng.int(3);
      for (let leg = 0; leg < legs; leg++) {
        const horiz = leg % 2 === 0;
        const len = 2 + rng.int(3);
        for (let i = 0; i < len; i++) {
          if (!inSpawnSafe(cols, rows, cx, cy)) s.grid[cy]![cx] = Cell.Tape;
          if (horiz) cx = Math.min(cols - 2, cx + 1);
          else cy = Math.min(rows - 2, cy + 1);
        }
      }
    } else if (variety < 0.3) {
      // one extra dense cluster (mixed tape/cardboard rectangle) in the lanes.
      const cx = 3 + rng.int(cols - 6);
      const cy = 2 + rng.int(rows - 4);
      const w = 2 + rng.int(2);
      const h = 2 + rng.int(2);
      stampRect(s, cx, cy, w, h, rng.next() < 0.5 ? Cell.Tape : Cell.Cardboard);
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
