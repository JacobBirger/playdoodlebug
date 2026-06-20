import { describe, expect, it } from 'vitest';
import { __test } from './boot';

const { computeDims, CELL, MIN_COLS, MIN_ROWS } = __test;

describe('viewport letterbox math', () => {
  it('fills a typical desktop viewport with whole cells', () => {
    const d = computeDims(1280, 800);
    expect(d.w).toBe(d.cols * CELL);
    expect(d.h).toBe(d.rows * CELL);
    // never overflows the available space (minus the 16px gutter)
    expect(d.w).toBeLessThanOrEqual(1280 - 16);
    expect(d.h).toBeLessThanOrEqual(800 - 16);
  });

  it('never shrinks below the playable minimum on tiny viewports', () => {
    const d = computeDims(200, 150);
    expect(d.cols).toBeGreaterThanOrEqual(MIN_COLS);
    expect(d.rows).toBeGreaterThanOrEqual(MIN_ROWS);
  });

  it('caps to the max sheet size on huge viewports', () => {
    const d = computeDims(4000, 3000);
    // capped by MAX_W/MAX_H (900/680) → grid stops growing
    expect(d.w).toBeLessThanOrEqual(900);
    expect(d.h).toBeLessThanOrEqual(680);
  });
});
