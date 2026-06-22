import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { spawnFoes, stepFoe } from './foes';
import { setCell } from './world';
import { makeRng } from './rng';
import { emptyInput, Cell, FoeKind, type Foe, type FoeKindId } from './types';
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
  fire: 9999, // don't let it shoot during the test
  phase: 0,
  shielded: kind === FoeKind.Pushpin,
  marked: false,
  hp: 1,
  dead: false,
});

/** A player bullet aimed point-blank at (x,y) so it lands on the foe this tick. */
const placeBulletOn = (g: ReturnType<typeof createGame>, x: number, y: number): void => {
  g.state.bullets.push({
    x,
    y,
    vx: 0,
    vy: 0,
    bnc: 0,
    life: 5,
    foe: false,
    pen: g.state.player.gun,
    pierce: 0,
    bounced: false,
    boxBounced: false,
  });
};

describe('Eraser foe', () => {
  it('cannot be killed by player bullets while other foes are alive', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    const ex = 4 * CELL;
    const ey = 4 * CELL;
    g.state.foes = [makeFoe(FoeKind.Eraser, ex, ey), makeFoe(FoeKind.Scribble, 8 * CELL, 8 * CELL)];
    // hammer the eraser with bullets for a while
    for (let i = 0; i < 30; i++) {
      const eraser = g.state.foes.find((f) => f.kind === FoeKind.Eraser);
      if (eraser) placeBulletOn(g, eraser.x, eraser.y);
      update(g, emptyInput());
    }
    expect(g.state.foes.some((f) => f.kind === FoeKind.Eraser)).toBe(true); // still standing
  });

  it('self-destructs once every other foe is dead, clearing the room', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    g.state.foes = [
      makeFoe(FoeKind.Eraser, 4 * CELL, 4 * CELL),
      makeFoe(FoeKind.Scribble, 8 * CELL, 8 * CELL),
    ];
    // kill the scribble directly; the eraser should detonate on the same/following tick
    const scribble = g.state.foes.find((f) => f.kind === FoeKind.Scribble)!;
    placeBulletOn(g, scribble.x, scribble.y);
    update(g, emptyInput());
    // a couple of ticks for the self-destruct + room-clear to settle
    update(g, emptyInput());
    expect(g.state.foes.length).toBe(0); // no eraser left, room is clear
  });

  it('a room of only erasers clears immediately (nothing to wait for)', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    g.state.foes = [makeFoe(FoeKind.Eraser, 5 * CELL, 5 * CELL)];
    update(g, emptyInput());
    expect(g.state.foes.length).toBe(0);
  });
});

describe('Red Tank foe', () => {
  // a red-tank shot: heavier foe bullet with one wall-bounce
  const redShot = (g: ReturnType<typeof createGame>, x: number, y: number, vx: number, vy: number) => {
    g.state.bullets.push({
      x,
      y,
      vx,
      vy,
      bnc: 1,
      life: 200,
      foe: true,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    });
    return g.state.bullets[g.state.bullets.length - 1]!;
  };

  it('only appears on the last two floors (Box Fort + Last Page)', () => {
    const seen = (floor: number): boolean => {
      const g = createGame(99, COLS, ROWS, CELL);
      // spawn many rooms' worth of foes on this floor and see if a red tank ever rolls
      for (let r = 0; r < 40; r++) {
        spawnFoes(g.state, g.rng, floor, 7);
        if (g.state.foes.some((f) => f.kind === FoeKind.RedTank)) return true;
      }
      return false;
    };
    expect(seen(0)).toBe(false); // The Margins
    expect(seen(1)).toBe(false); // Detention
    expect(seen(2)).toBe(true); // The Box Fort
    expect(seen(3)).toBe(true); // The Last Page
  });

  it('its shot ricochets off a wall once, then expires on the next wall', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    // fire straight up toward the top steel border (row 0 is Tape)
    const b = redShot(g, 5 * CELL, 3 * CELL, 0, -7);
    // run until it bounces (vy flips to positive) or it dies
    let bounced = false;
    for (let i = 0; i < 60 && g.state.bullets.length > 0; i++) {
      update(g, emptyInput());
      if (b.vy > 0) bounced = true;
    }
    expect(bounced).toBe(true); // it reflected off the top wall
    expect(b.bnc).toBe(0); // spent its single bounce
  });

  it('its shot damages a breakable box', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    setCell(g.state, 6, 6, Cell.Cardboard);
    const b = redShot(g, 4.5 * CELL, 6.5 * CELL, 8, 0); // heading right into the box
    for (let i = 0; i < 30 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    void b;
    // box took a hit (cardHp entry created) but isn't necessarily destroyed
    expect(g.state.cardHp['6,6']).toBeLessThan(3);
  });
});

describe('Black Tank foe', () => {
  // a black-tank shot: foe bullet that bounces off a wall once (bnc > 0) and breaks boxes
  const blackShot = (g: ReturnType<typeof createGame>, x: number, y: number, vx: number, vy: number) => {
    g.state.bullets.push({
      x,
      y,
      vx,
      vy,
      bnc: 1, // bounces off one wall (does NOT pierce)
      life: 200,
      foe: true,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    });
    return g.state.bullets[g.state.bullets.length - 1]!;
  };

  const placePlayerBulletOn = (g: ReturnType<typeof createGame>, f: Foe) => {
    g.state.bullets.push({
      x: f.x,
      y: f.y,
      vx: 0,
      vy: 0,
      bnc: 0,
      life: 5,
      foe: false,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    });
  };

  it('takes 2 hits to kill (survives the first bullet)', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    const bt = makeFoe(FoeKind.BlackTank, 8 * CELL, 6 * CELL);
    bt.hp = 2; // makeFoe defaults to 1; the live spawner sets 2 via foeBaseHp
    g.state.foes = [bt];
    placePlayerBulletOn(g, bt);
    update(g, emptyInput());
    expect(bt.dead).toBe(false); // survived the first hit
    expect(bt.hp).toBe(1);
    placePlayerBulletOn(g, bt);
    update(g, emptyInput());
    expect(g.state.foes.length).toBe(0); // second hit kills it
  });

  it('an ERASER shot does NOT one-shot it (pierce stops on a survivor)', () => {
    const g = createGame(9, COLS, ROWS, CELL);
    g.state.player.gun = 3; // PenId.Eraser
    const bt = makeFoe(FoeKind.BlackTank, 8 * CELL, 6 * CELL);
    bt.hp = 2;
    g.state.foes = [bt];
    // a fast eraser bullet (pierce 3) driving through the tank
    g.state.bullets.push({
      x: 7 * CELL,
      y: bt.y,
      vx: 9,
      vy: 0,
      bnc: 0,
      life: 30,
      foe: false,
      pen: 3, // PenId.Eraser
      pierce: 3,
      bounced: false,
      boxBounced: false,
    });
    for (let i = 0; i < 6 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(bt.dead).toBe(false); // survived a single eraser shot
    expect(bt.hp).toBe(1); // took exactly one point of damage
  });

  it('only appears on the last area (floor 3), at most one per room', () => {
    const tanksOn = (floor: number): number[] => {
      const g = createGame(7, COLS, ROWS, CELL);
      const counts: number[] = [];
      for (let r = 0; r < 30; r++) {
        spawnFoes(g.state, g.rng, floor, 7);
        counts.push(g.state.foes.filter((f) => f.kind === FoeKind.BlackTank).length);
      }
      return counts;
    };
    // never on earlier floors
    expect(tanksOn(2).every((c) => c === 0)).toBe(true);
    // on the last floor it shows up, and NEVER more than one in a room
    const last = tanksOn(3);
    expect(last.some((c) => c === 1)).toBe(true);
    expect(last.every((c) => c <= 1)).toBe(true);
  });

  it('its shot bounces off a wall (does not pierce through it)', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    g.state.player.y = 2 * CELL; // keep the player out of the bullet's path
    g.state.foes = []; // no foes to intercept the shot
    // clear any room cells along row 6 except the one wall we plant
    for (let x = 4; x <= 9; x++) setCell(g.state, x, 6, Cell.Empty);
    setCell(g.state, 6, 6, Cell.Tape); // a steel wall in the path
    const b = blackShot(g, 4.5 * CELL, 6.5 * CELL, 9, 0); // heading right, into the wall
    let bounced = false;
    for (let i = 0; i < 30 && g.state.bullets.length > 0; i++) {
      update(g, emptyInput());
      if (b.vx < 0) bounced = true; // reflected back off the wall
    }
    expect(bounced).toBe(true); // it bounced rather than phasing through
    expect(b.bnc).toBe(0); // spent its single bounce
  });

  it('its shot breaks a breakable box (like a normal bullet)', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    setCell(g.state, 6, 6, Cell.Cardboard);
    blackShot(g, 4.5 * CELL, 6.5 * CELL, 9, 0);
    for (let i = 0; i < 20 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(g.state.cardHp['6,6']).toBeLessThan(3); // chipped the box
  });
});

describe('Black Tank tactical AI', () => {
  // a clear arena: the tank below the player, no walls between, player moving sideways
  const setup = (seed: number) => {
    const g = createGame(seed, COLS, ROWS, CELL);
    for (let y = 3; y <= 9; y++) for (let x = 3; x <= 14; x++) setCell(g.state, x, y, Cell.Empty);
    g.state.foes = [];
    const bt = makeFoe(FoeKind.BlackTank, 8 * CELL, 8 * CELL);
    bt.hp = 2;
    bt.fire = 0; // ready to fire this step
    g.state.player.x = 8 * CELL;
    g.state.player.y = 4 * CELL;
    return { g, bt };
  };

  it('LEADS a moving target — fires ahead of where the player is now', () => {
    const { g, bt } = setup(1);
    g.state.player.pvx = 3; // player sprinting to the right
    g.state.player.pvy = 0;
    // step until it fires (aim must swing onto the led point first)
    for (let i = 0; i < 40 && g.state.bullets.length === 0; i++) stepFoe(g.state, bt, makeRng(100 + i));
    expect(g.state.bullets.length).toBeGreaterThan(0);
    const shot = g.state.bullets[0]!;
    // a shot that merely aimed AT the player would travel mostly straight up (−y); a led shot is
    // angled toward the player's right-ward motion, so it carries a clear +x component.
    expect(shot.vx).toBeGreaterThan(0.5);
  });

  it('is a WEAK dodger — usually eats a shot aimed at it', () => {
    // Fire a bullet straight at the (stationary) tank and run the full sim; a strong dodger would
    // slip most of these, a weak one takes the hit most of the time. We assert it gets hit often.
    const getsHit = (seed: number): boolean => {
      const g = createGame(seed, COLS, ROWS, CELL);
      for (let y = 3; y <= 9; y++) for (let x = 3; x <= 14; x++) setCell(g.state, x, y, Cell.Empty);
      const bt = makeFoe(FoeKind.BlackTank, 8 * CELL, 8 * CELL);
      bt.hp = 2;
      bt.fire = 9999; // don't let it shoot/affect the test
      g.state.foes = [bt];
      g.state.player.x = 8 * CELL;
      g.state.player.y = 4 * CELL; // directly above, in line
      g.state.bullets.push({
        x: bt.x,
        y: bt.y - 1.5 * CELL,
        vx: 0,
        vy: 9,
        bnc: 0,
        life: 60,
        foe: false,
        pen: 0,
        pierce: 0,
        bounced: false,
        boxBounced: false,
      });
      const hp0 = bt.hp;
      for (let i = 0; i < 14 && g.state.foes.length > 0; i++) update(g, emptyInput());
      const cur = g.state.foes.find((f) => f.kind === FoeKind.BlackTank);
      return cur === undefined || cur.hp < hp0; // dead or chipped = it got hit
    };
    let hits = 0;
    const N = 30;
    for (let seed = 1; seed <= N; seed++) if (getsHit(seed)) hits++;
    expect(hits).toBeGreaterThan(N / 2); // it eats the shot most of the time (much worse dodging)
  });

  it('will NOT fire through a wall (needs line of sight)', () => {
    const { g, bt } = setup(3);
    // drop a steel wall directly between the tank and the player (cell centres line up the column)
    setCell(g.state, 8, 6, Cell.Tape);
    g.state.player.x = 8 * CELL + CELL / 2;
    g.state.player.y = 4 * CELL + CELL / 2;
    g.state.player.pvx = 0;
    g.state.player.pvy = 0;
    for (let i = 0; i < 30; i++) {
      bt.x = 8 * CELL + CELL / 2; // hold it on the blocked column (centre of cell 8)
      bt.y = 8 * CELL + CELL / 2;
      bt.fire = 0;
      stepFoe(g.state, bt, makeRng(50));
    }
    expect(g.state.bullets.length).toBe(0); // never took a blind shot through the wall
  });
});
