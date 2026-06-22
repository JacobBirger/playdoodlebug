import { describe, expect, it } from 'vitest';
import {
  EMBLEM_COLORS,
  EMBLEM_SIZE,
  deserializeEmblem,
  emblemCellColorKey,
  emptyEmblem,
  isValidEmblemData,
  serializeEmblem,
} from './emblem';

describe('emblem model', () => {
  it('serialize → deserialize round-trips a painted emblem', () => {
    const e = emptyEmblem();
    e.cells[0]![0] = 1;
    e.cells[3]![4] = 5;
    e.cells[7]![7] = 9;
    const data = serializeEmblem(e);
    expect(data.length).toBe(EMBLEM_SIZE * EMBLEM_SIZE);
    const back = deserializeEmblem(data);
    expect(back.cells).toEqual(e.cells);
  });

  it('is low-res: exactly EMBLEM_SIZE² cells', () => {
    expect(serializeEmblem(emptyEmblem()).length).toBe(64); // 8×8
  });

  it('validates: rejects empty, wrong length, and bad colour chars', () => {
    expect(isValidEmblemData(serializeEmblem(emptyEmblem()))).toBe(false); // all empty → invalid
    const painted = emptyEmblem();
    painted.cells[2]![2] = 2;
    expect(isValidEmblemData(serializeEmblem(painted))).toBe(true);
    expect(isValidEmblemData('123')).toBe(false); // too short
    expect(isValidEmblemData('z'.repeat(64))).toBe(false); // 'z' is out of the colour range
  });

  it('deserialize clamps out-of-range colours to empty (defends bad input)', () => {
    const bad = 'z'.repeat(64); // all invalid → all empty
    const e = deserializeEmblem(bad);
    expect(e.cells.flat().every((c) => c === 0)).toBe(true);
  });

  it('cell colour keys map only painted cells to a palette key', () => {
    expect(emblemCellColorKey(0)).toBeNull(); // empty
    expect(emblemCellColorKey(1)).toBe(EMBLEM_COLORS[1]);
    expect(emblemCellColorKey(999)).toBeNull(); // out of range
  });
});
