import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { buildRoom, cellAt, hitCard, setCell } from './world';
import { emptyInput, Cell, PenId, RoomKind, type GameState, type RoomKindId } from './types';
import { makeRng } from './rng';
import { CARD_HP } from './constants';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

const countCell = (s: GameState, cell: number): number => {
  let n = 0;
  for (let y = 0; y < s.rows; y++) for (let x = 0; x < s.cols; x++) if (s.grid[y]![x] === cell) n++;
  return n;
};

/** Flood-fill from the player's spawn cell over non-Tape cells; returns the reachable set size. */
const reachableFromSpawn = (s: GameState): Set<string> => {
  const start = `${Math.floor(s.player.x / s.cell)},${Math.floor(s.player.y / s.cell)}`;
  const seen = new Set<string>([start]);
  const stack = [start];
  while (stack.length > 0) {
    const [cx, cy] = stack.pop()!.split(',').map(Number) as [number, number];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue;
      const k = `${nx},${ny}`;
      if (seen.has(k)) continue;
      if (s.grid[ny]![nx] === Cell.Tape) continue; // Tape is the only impassable-here wall (cardboard breaks)
      seen.add(k);
      stack.push(k);
    }
  }
  return seen;
};

describe('cardboard boxes', () => {
  it('take 3 hits to break (CARD_HP)', () => {
    expect(CARD_HP).toBe(3);
    const g = createGame(1, COLS, ROWS, CELL);
    setCell(g.state, 5, 5, Cell.Cardboard);
    expect(hitCard(g.state, 5, 5)).toBe(false); // hit 1 — still standing
    expect(hitCard(g.state, 5, 5)).toBe(false); // hit 2 — still standing
    expect(hitCard(g.state, 5, 5)).toBe(true); // hit 3 — breaks
    expect(cellAt(g.state, 5, 5)).toBe(Cell.Empty);
  });

  it('an ERASER shot instantly clears ONE box, then the shot is spent', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Eraser;
    // two boxes in a horizontal line to the player's right
    setCell(g.state, 6, 6, Cell.Cardboard);
    setCell(g.state, 7, 6, Cell.Cardboard);
    // an eraser bullet travelling right, starting just left of the first box
    g.state.bullets.push({
      x: 5.5 * CELL,
      y: 6.5 * CELL,
      vx: 8,
      vy: 0,
      bnc: 0,
      life: 60,
      foe: false,
      pen: PenId.Eraser,
      pierce: 3,
      bounced: false,
      boxBounced: false,
    });
    // step until the bullet is gone
    for (let i = 0; i < 40 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(g.state.bullets.length).toBe(0); // the shot died on the first box
    expect(cellAt(g.state, 6, 6)).toBe(Cell.Empty); // first box erased
    expect(cellAt(g.state, 7, 6)).toBe(Cell.Cardboard); // second box untouched
  });
});

describe('buildRoom — fuller Battle-City pillar grid', () => {
  const buildAt = (seed: number, roomKind: RoomKindId, surface = 0): GameState => {
    const g = createGame(seed, COLS, ROWS, CELL);
    g.state.roomKind = roomKind;
    buildRoom(g.state, makeRng(seed >>> 0), surface);
    return g.state;
  };

  it('is deterministic: same seed ⇒ byte-identical grid', () => {
    const a = buildAt(0x1234, RoomKind.Enemy);
    const b = buildAt(0x1234, RoomKind.Enemy);
    expect(JSON.stringify(a.grid)).toBe(JSON.stringify(b.grid));
  });

  it('packs a non-boss room with many tape pillars (the ricochet surface)', () => {
    // average tape count across several seeds — the pillar grid should add a lot of indestructible
    // structure beyond the 2*(COLS+ROWS)-4 = 58-cell border.
    const border = 2 * (COLS + ROWS) - 4;
    let total = 0;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) total += countCell(buildAt(seed, RoomKind.Enemy), Cell.Tape);
    const avgInterior = total / seeds.length - border;
    expect(avgInterior).toBeGreaterThan(12); // clearly fuller than the old ~handful of clusters
  });

  it('keeps boss arenas open (no dense pillar grid)', () => {
    const border = 2 * (COLS + ROWS) - 4;
    const s = buildAt(42, RoomKind.Boss);
    expect(countCell(s, Cell.Tape) - border).toBeLessThan(12); // sparse loose clusters only
  });

  it('always leaves the spawn reachable to most of the open floor (no sealed pockets)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const kinds: RoomKindId[] = [RoomKind.Enemy, RoomKind.Boss];
      for (const kind of kinds) {
        const s = buildAt(seed, kind, seed % 4);
        const reach = reachableFromSpawn(s);
        // count open (non-tape) interior cells; nearly all must be reachable from spawn.
        let open = 0;
        for (let y = 1; y < s.rows - 1; y++)
          for (let x = 1; x < s.cols - 1; x++) if (s.grid[y]![x] !== Cell.Tape) open++;
        // at least 90% of open cells connect to the spawn — guards against carved-off pockets.
        expect(reach.size).toBeGreaterThan(open * 0.9);
      }
    }
  });
});

describe('PENCIL box ricochet', () => {
  const pencilBullet = (x: number, y: number, vx: number, vy: number) => ({
    x,
    y,
    vx,
    vy,
    bnc: 0, // no wall-bounces left: proves the bounce came from the box, not bnc
    life: 120,
    foe: false,
    pen: PenId.Pencil,
    pierce: 0,
    bounced: false,
    boxBounced: false,
  });

  it('bounces off a fresh box once (chipping it) and is then flagged spent', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    setCell(g.state, 8, 6, Cell.Cardboard);
    // start just left of the box (cell 8 spans 8*CELL..9*CELL), heading right
    const b = pencilBullet(8 * CELL - 4, 6.5 * CELL, 9, 0);
    g.state.bullets.push(b);
    for (let i = 0; i < 4 && !b.boxBounced; i++) update(g, emptyInput());
    expect(b.boxBounced).toBe(true); // it ricocheted off the box
    expect(b.vx).toBeLessThan(0); // reflected back the way it came
    expect(cellAt(g.state, 8, 6)).toBe(Cell.Cardboard); // box only chipped, not destroyed
    expect(g.state.cardHp['8,6']).toBe(CARD_HP - 1); // took its first hit
  });

  it('after a box-bounce it can no longer bounce — the next wall destroys it', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    // already-spent bullet heading into the steel border wall
    const b = pencilBullet(2 * CELL, 6.5 * CELL, -9, 0);
    b.boxBounced = true;
    g.state.bullets.push(b);
    for (let i = 0; i < 10 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(g.state.bullets.length).toBe(0); // died on the wall instead of bouncing
  });

  it('only the FIRST hit on a box bounces — an already-damaged box just eats the shot', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    setCell(g.state, 8, 6, Cell.Cardboard);
    hitCard(g.state, 8, 6); // pre-damage it (no longer pristine)
    const b = pencilBullet(8 * CELL - 4, 6.5 * CELL, 9, 0);
    g.state.bullets.push(b);
    for (let i = 0; i < 4 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(b.boxBounced).toBe(false); // no bounce off a damaged box
    expect(g.state.bullets.length).toBe(0); // it died chipping the box
  });
});
