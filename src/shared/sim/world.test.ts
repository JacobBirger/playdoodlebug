import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { cellAt, hitCard, setCell } from './world';
import { emptyInput, Cell, PenId } from './types';
import { CARD_HP } from './constants';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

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
