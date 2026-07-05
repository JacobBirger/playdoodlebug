import { describe, expect, it } from 'vitest';
import { __test } from './boot';
import { ROOM_COLS, ROOM_ROWS } from '../shared/room';

const { computeDims, CELL, GRID_COLS, GRID_ROWS } = __test;

describe('fixed board dimensions', () => {
  it('the board is the authored room wrapped in a 1-cell tape border', () => {
    expect(GRID_COLS).toBe(ROOM_COLS + 2);
    expect(GRID_ROWS).toBe(ROOM_ROWS + 2);
  });

  it('is the SAME size on every viewport (phone == computer) — not sized to the screen', () => {
    const viewports = [
      [200, 150], // tiny phone
      [420, 900], // phone portrait
      [900, 420], // phone landscape
      [1280, 800], // laptop
      [4000, 3000], // huge monitor
    ] as const;
    for (const [w, h] of viewports) {
      const d = computeDims(w, h);
      expect(d.cols).toBe(GRID_COLS);
      expect(d.rows).toBe(GRID_ROWS);
      expect(d.cell).toBe(CELL);
      expect(d.w).toBe(GRID_COLS * CELL);
      expect(d.h).toBe(GRID_ROWS * CELL);
    }
  });

  it('holds the whole authored room inside its frame (no dropped edge tiles)', () => {
    // GRID = ROOM + 2 means the centred room lands with exactly a 1-cell border on every side, so an
    // authored edge cell sits right beside the wall (the editor now matches the real playfield).
    expect(GRID_COLS).toBeGreaterThanOrEqual(ROOM_COLS + 2);
    expect(GRID_ROWS).toBeGreaterThanOrEqual(ROOM_ROWS + 2);
  });
});
