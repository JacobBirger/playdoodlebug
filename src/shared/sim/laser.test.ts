import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { setCell, cellAt } from './world';
import { emptyInput, Cell, FoeKind, PenId, type Foe, type FoeKindId, type Input } from './types';
import { FOE } from './constants';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

const makeFoe = (kind: FoeKindId, x: number, y: number): Foe => ({
  kind,
  x,
  y,
  r: FOE.radius,
  ang: 0,
  dir: 0,
  turn: 0,
  fire: 9999, // don't shoot during the test
  phase: 0,
  shielded: false,
  marked: false,
  hp: 1,
  flameCd: 0,
  dead: false,
});

/** aim the player's turret at (x,y) and hold fire */
const fireAt = (x: number, y: number): Input => ({
  ...emptyInput(),
  fire: true,
  aimX: x,
  aimY: y,
});

const pencilBulletOn = (g: ReturnType<typeof createGame>, x: number, y: number) => {
  g.state.bullets.push({
    x,
    y,
    vx: 0,
    vy: 0,
    bnc: 0,
    life: 5,
    foe: false,
    pen: PenId.Pencil,
    pierce: 0,
    bounced: false,
    boxBounced: false,
  });
};

/** an ENEMY bullet sitting on (x,y) — used to test that it can pop a LASER-marked foe. */
const foeBulletOn = (g: ReturnType<typeof createGame>, x: number, y: number) => {
  g.state.bullets.push({
    x,
    y,
    vx: 0,
    vy: 0,
    bnc: 0,
    life: 5,
    foe: true,
    pen: PenId.Pencil,
    pierce: 0,
    bounced: false,
    boxBounced: false,
  });
};

describe('LASER POINTER', () => {
  it('marks a foe along the beam but deals no damage', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Laser;
    g.state.player.x = 4 * CELL;
    g.state.player.y = 6 * CELL;
    const foe = makeFoe(FoeKind.Scribble, 9 * CELL, 6 * CELL);
    g.state.foes = [foe];
    update(g, fireAt(9 * CELL, 6 * CELL)); // beam straight at the foe
    expect(foe.marked).toBe(true);
    expect(foe.dead).toBe(false); // the beam itself doesn't kill
    expect(g.state.laser).not.toBeNull(); // beam recorded for the renderer
  });

  it('a real bullet that kills a marked foe detonates it — clearing boxes & nearby foes', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    const cx = 9;
    const cy = 6;
    const marked = makeFoe(FoeKind.Scribble, cx * CELL + CELL / 2, cy * CELL + CELL / 2);
    marked.marked = true;
    const neighbour = makeFoe(FoeKind.Scribble, (cx + 1) * CELL + CELL / 2, cy * CELL + CELL / 2);
    g.state.foes = [marked, neighbour];
    setCell(g.state, cx + 1, cy + 1, Cell.Cardboard); // a box within the blast
    // a pencil bullet point-blank on the marked foe
    pencilBulletOn(g, marked.x, marked.y);
    update(g, emptyInput());
    expect(g.state.foes.length).toBe(0); // marked foe + neighbour both gone (blast)
    expect(cellAt(g.state, cx + 1, cy + 1)).toBe(Cell.Empty); // box cleared by the blast
  });

  it('killing an UNmarked foe does NOT explode', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    const cx = 9;
    const cy = 6;
    const target = makeFoe(FoeKind.Scribble, cx * CELL + CELL / 2, cy * CELL + CELL / 2);
    const neighbour = makeFoe(FoeKind.Scribble, (cx + 1) * CELL + CELL / 2, cy * CELL + CELL / 2);
    g.state.foes = [target, neighbour];
    pencilBulletOn(g, target.x, target.y);
    update(g, emptyInput());
    // only the directly-hit foe dies; the neighbour survives (no blast)
    expect(g.state.foes.some((f) => f === neighbour && !f.dead)).toBe(true);
  });

  it('BUFF: a marked 2-HP foe dies in ONE hit (the mark softens it)', () => {
    const g = createGame(5, COLS, ROWS, CELL);
    // a 2-HP foe, unmarked: one bullet should only chip it (survives)
    const tough = { ...makeFoe(FoeKind.BlackTank, 9 * CELL, 6 * CELL), hp: 2 };
    g.state.foes = [tough];
    pencilBulletOn(g, tough.x, tough.y);
    update(g, emptyInput());
    expect(g.state.foes.some((f) => f === tough && !f.dead)).toBe(true); // survived the first hit
    expect(tough.hp).toBe(1);
    // now MARK it and hit once more — it dies on this single hit (1-hit while marked)
    tough.marked = true;
    pencilBulletOn(g, tough.x, tough.y);
    update(g, emptyInput());
    expect(g.state.foes.some((f) => f === tough && !f.dead)).toBe(false);
  });

  it('BUFF: a marked foe can be killed (and detonated) by an ENEMY bullet too', () => {
    const g = createGame(6, COLS, ROWS, CELL);
    const cx = 9;
    const cy = 6;
    const marked = makeFoe(FoeKind.Scribble, cx * CELL + CELL / 2, cy * CELL + CELL / 2);
    marked.marked = true;
    const neighbour = makeFoe(FoeKind.Scribble, (cx + 1) * CELL + CELL / 2, cy * CELL + CELL / 2);
    g.state.foes = [marked, neighbour];
    // an ENEMY bullet sitting on the marked foe — friendly fire on the painted target
    foeBulletOn(g, marked.x, marked.y);
    update(g, emptyInput());
    expect(g.state.foes.some((f) => f === marked && !f.dead)).toBe(false); // popped by the foe bullet
    expect(g.state.foes.some((f) => f === neighbour && !f.dead)).toBe(false); // and the blast chained
  });

  it('an enemy bullet does NOT kill an UNmarked foe (only the player damages foes normally)', () => {
    const g = createGame(7, COLS, ROWS, CELL);
    const plain = makeFoe(FoeKind.Scribble, 9 * CELL, 6 * CELL);
    g.state.foes = [plain];
    foeBulletOn(g, plain.x, plain.y);
    update(g, emptyInput());
    expect(g.state.foes.some((f) => f === plain && !f.dead)).toBe(true); // unmarked ⇒ unharmed
  });

  it('holds indefinitely — no cooldown or ammo gate', () => {
    const g = createGame(4, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Laser;
    // fire for a long time; the beam should fire every frame (laser is always present when firing)
    let beamFrames = 0;
    for (let i = 0; i < 300; i++) {
      g.state.foes = [];
      update(g, fireAt(g.state.player.x + 100, g.state.player.y));
      if (g.state.laser) beamFrames++;
    }
    expect(beamFrames).toBe(300); // never gated off
  });
});
