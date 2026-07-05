import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { spawnFoes, stepFoe, floorBudget, infiniteBudget, makeFoe as buildFoe } from './foes';
import { cellAt, hitsSolid, setCell, solidAt } from './world';
import { makeRng } from './rng';
import { emptyInput, Cell, FoeKind, type Foe, type FoeKindId } from './types';
import { FOE, FLOOR_DIFFICULTY, foeValue, SCORCH } from './constants';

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
  flameCd: 0,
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
        spawnFoes(g.state, g.rng, floor, 24);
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
    // clear the room's generated pillars along the bullet's path, then plant just the box
    for (let x = 4; x <= 9; x++) setCell(g.state, x, 6, Cell.Empty);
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
        spawnFoes(g.state, g.rng, floor, 24);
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
    // clear the room's generated pillars along the bullet's path, then plant just the box
    for (let x = 4; x <= 9; x++) setCell(g.state, x, 6, Cell.Empty);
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

describe('new enemies — floor gating', () => {
  // does kind `k` ever roll on `floor` across many spawns from a fixed seed?
  const appearsOn = (k: FoeKindId, floor: number): boolean => {
    const g = createGame(99, COLS, ROWS, CELL);
    for (let r = 0; r < 60; r++) {
      spawnFoes(g.state, g.rng, floor, 24);
      if (g.state.foes.some((f) => f.kind === k)) return true;
    }
    return false;
  };

  it('early creatures appear ONLY on floors 0–1 (The Margins & Detention)', () => {
    for (const k of [FoeKind.Crumple, FoeKind.Inkling, FoeKind.PaperClip, FoeKind.DoodleSprout]) {
      expect(appearsOn(k, 0)).toBe(true); // The Margins
      expect(appearsOn(k, 1)).toBe(true); // Detention
      expect(appearsOn(k, 2)).toBe(false); // The Box Fort — gone
      expect(appearsOn(k, 3)).toBe(false); // The Last Page — gone
    }
  });

  it('Staple Gun & Smudge Wraith appear on floors 2–3 only', () => {
    for (const k of [FoeKind.StapleGun, FoeKind.SmudgeWraith]) {
      expect(appearsOn(k, 0)).toBe(false);
      expect(appearsOn(k, 1)).toBe(false);
      expect(appearsOn(k, 2)).toBe(true);
      expect(appearsOn(k, 3)).toBe(true);
    }
  });

  it('Glob Mother appears only on floor 3 (The Last Page)', () => {
    expect(appearsOn(FoeKind.GlobMother, 2)).toBe(false);
    expect(appearsOn(FoeKind.GlobMother, 3)).toBe(true);
  });

  it('Glue Gunner appears ONLY on floor 2 (The Box Fort)', () => {
    expect(appearsOn(FoeKind.GlueGunner, 0)).toBe(false);
    expect(appearsOn(FoeKind.GlueGunner, 1)).toBe(false);
    expect(appearsOn(FoeKind.GlueGunner, 2)).toBe(true);
    expect(appearsOn(FoeKind.GlueGunner, 3)).toBe(false);
  });
});

describe('difficulty budget spawning', () => {
  it('floorBudget rolls within each floor band', () => {
    for (let floor = 0; floor < FLOOR_DIFFICULTY.length; floor++) {
      const [lo, hi] = FLOOR_DIFFICULTY[floor]!;
      for (let seed = 1; seed <= 40; seed++) {
        const v = floorBudget(floor, makeRng(seed));
        expect(v).toBeGreaterThanOrEqual(lo);
        expect(v).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('a spawned room spends its budget (total foe value lands in the floor band)', () => {
    for (let floor = 0; floor < FLOOR_DIFFICULTY.length; floor++) {
      const [lo, hi] = FLOOR_DIFFICULTY[floor]!;
      for (let seed = 1; seed <= 30; seed++) {
        const g = createGame(seed * 7, COLS, ROWS, CELL);
        const rng = makeRng(seed * 13);
        const budget = floorBudget(floor, rng);
        spawnFoes(g.state, rng, floor, budget);
        const total = g.state.foes.reduce((sum, f) => sum + foeValue(f.kind), 0);
        // the spender stops when it can't afford the cheapest kind, so it lands within [budget-2,
        // budget]; the floor-3 BLACK TANK swap can replace a foe with an 8-pointer (+ up to 7 over).
        const slack = floor === 3 ? 8 : 2;
        expect(total).toBeGreaterThanOrEqual(lo - 2);
        expect(total).toBeLessThanOrEqual(hi + slack);
      }
    }
  });

  it('infiniteBudget escalates per section', () => {
    expect(infiniteBudget(2, makeRng(3))).toBeGreaterThan(infiniteBudget(0, makeRng(3)));
  });
});

describe('deliberate (themed) enemy placement', () => {
  const toGrid = (px: number) => Math.floor(px / CELL);

  it('stationary emplacements (Spiral) anchor to a corner/edge, not the open middle', () => {
    // run many floor-0 rooms; whenever a Spiral spawns, it should sit in the outer ring near a wall.
    let spirals = 0;
    let nearEdge = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = createGame(seed, COLS, ROWS, CELL);
      spawnFoes(g.state, makeRng(seed * 3), 0, 18);
      for (const f of g.state.foes) {
        if (f.kind !== FoeKind.Spiral) continue;
        spirals++;
        const cx = toGrid(f.x);
        const cy = toGrid(f.y);
        // "near the edge": within 3 cells of any wall (the anchors live in the outer ring)
        if (cx <= 3 || cy <= 3 || cx >= COLS - 4 || cy >= ROWS - 4) nearEdge++;
      }
    }
    expect(spirals).toBeGreaterThan(0);
    // the vast majority of emplacements should be anchored to the perimeter, not scattered centrally
    expect(nearEdge / spirals).toBeGreaterThan(0.8);
  });

  it('hiders (Inkling) spawn on smudge cover', () => {
    let inklings = 0;
    let onSmudgeCell = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = createGame(seed, COLS, ROWS, CELL);
      spawnFoes(g.state, makeRng(seed * 5), 0, 18);
      for (const f of g.state.foes) {
        if (f.kind !== FoeKind.Inkling) continue;
        inklings++;
        if (cellAt(g.state, toGrid(f.x), toGrid(f.y)) === Cell.Smudge) onSmudgeCell++;
      }
    }
    expect(inklings).toBeGreaterThan(0);
    expect(onSmudgeCell / inklings).toBeGreaterThan(0.8); // ambushers lurk in cover
  });

  it('placement stays deterministic for a fixed seed', () => {
    const run = () => {
      const g = createGame(0xc0ffee, COLS, ROWS, CELL);
      spawnFoes(g.state, makeRng(42), 2, 24);
      return g.state.foes.map((f) => `${f.kind}:${Math.round(f.x)},${Math.round(f.y)}`).join('|');
    };
    expect(run()).toBe(run());
  });

  it('no spawned foe is buried in a wall — its whole body clears solids (no stuck tanks)', () => {
    // sweep every floor + many seeds; a foe whose BODY radius overlaps a wall would be stuck on spawn.
    for (let floor = 0; floor < 4; floor++) {
      for (let seed = 1; seed <= 80; seed++) {
        const g = createGame(seed, COLS, ROWS, CELL);
        spawnFoes(g.state, makeRng(seed * 7 + floor), floor, 26);
        for (const f of g.state.foes) {
          expect(hitsSolid(g.state, f.x, f.y, f.r)).toBe(false);
        }
      }
    }
  });
});

describe('new enemies — behavior', () => {
  // clear a horizontal band of the generated room so movement/bounce reads cleanly
  const clearBand = (g: ReturnType<typeof createGame>, row: number): void => {
    for (let x = 1; x < COLS - 1; x++) setCell(g.state, x, row, Cell.Empty);
  };

  it('Crumple ricochets off a wall instead of stopping (contact roller)', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    clearBand(g, 6);
    setCell(g.state, 9, 6, Cell.Tape); // a wall to bounce off
    const c = buildFoe(FoeKind.Crumple, 6.5 * CELL, 6.5 * CELL, g.rng);
    c.dir = 0; // rolling straight right toward the wall
    g.state.foes = [c];
    g.state.player.x = 6.5 * CELL; // park the player out of the way (above)
    g.state.player.y = 1.5 * CELL;
    let flipped = false;
    for (let i = 0; i < 200; i++) {
      stepFoe(g.state, c, g.rng);
      if (Math.cos(c.dir) < 0) flipped = true; // now heading left = it bounced
    }
    expect(flipped).toBe(true); // reversed direction off the wall
    expect(c.x).toBeLessThan(9 * CELL); // never passed through the wall
  });

  it('Inkling flees the player and holds fire until the player is close', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    clearBand(g, 6);
    const ink = buildFoe(FoeKind.Inkling, 9 * CELL, 6.5 * CELL, g.rng);
    g.state.foes = [ink];
    // player far away (>3 cells): it should not fire
    g.state.player.x = 2 * CELL;
    g.state.player.y = 6.5 * CELL;
    const startDist = Math.hypot(ink.x - g.state.player.x, ink.y - g.state.player.y);
    for (let i = 0; i < 60; i++) stepFoe(g.state, ink, g.rng);
    expect(g.state.bullets.length).toBe(0); // never shot from far away
    const endDist = Math.hypot(ink.x - g.state.player.x, ink.y - g.state.player.y);
    expect(endDist).toBeGreaterThan(startDist); // it backed away from the player
  });

  it('Staple Gun fires a 3-shot burst', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    const sg = buildFoe(FoeKind.StapleGun, 6 * CELL, 6 * CELL, g.rng);
    sg.fire = 0; // ready to open up
    g.state.foes = [sg];
    g.state.player.x = 10 * CELL;
    g.state.player.y = 6 * CELL;
    // step through one full burst window (burst * burstGap frames) and count shots
    for (let i = 0; i < 25; i++) stepFoe(g.state, sg, g.rng);
    expect(g.state.bullets.length).toBe(3); // exactly one burst of three
  });

  it('Smudge Wraith is invulnerable on a smudge cell, vulnerable in the open', () => {
    const g = createGame(4, COLS, ROWS, CELL);
    clearBand(g, 6);
    setCell(g.state, 6, 6, Cell.Smudge);
    const w = buildFoe(FoeKind.SmudgeWraith, 6.5 * CELL, 6.5 * CELL, g.rng);
    g.state.foes = [w];
    g.state.player.x = 6.5 * CELL; // keep it roughly in place (player on top of it)
    g.state.player.y = 6.5 * CELL;
    stepFoe(g.state, w, g.rng);
    expect(w.shielded).toBe(true); // standing on smudge ⇒ shielded
    // move it onto a plain cell and re-evaluate
    w.x = 9.5 * CELL;
    w.y = 6.5 * CELL;
    setCell(g.state, 9, 6, Cell.Empty);
    stepFoe(g.state, w, g.rng);
    expect(w.shielded).toBe(false); // in the open ⇒ killable
  });

  it('Doodle Sprout buds children up to its cap, then stops', () => {
    const g = createGame(5, COLS, ROWS, CELL);
    const sprout = buildFoe(FoeKind.DoodleSprout, 6 * CELL, 6 * CELL, g.rng);
    sprout.fire = 0;
    g.state.foes = [sprout];
    g.state.player.x = 10 * CELL;
    g.state.player.y = 10 * CELL;
    // run long enough to bud several times; the drain happens in updateFoes (via update)
    for (let i = 0; i < 400; i++) update(g, emptyInput());
    const scribbles = g.state.foes.filter((f) => f.kind === FoeKind.Scribble).length;
    expect(scribbles).toBeGreaterThan(0); // it budded
    expect(scribbles).toBeLessThanOrEqual(2); // never exceeds SPROUT.maxChildren alive
  });

  it('Doodle Sprout never buds a scribble inside a wall (no softlock)', () => {
    const g = createGame(8, COLS, ROWS, CELL);
    // wall the sprout in on three sides with tape; only the +x cell stays open floor
    setCell(g.state, 6, 5, Cell.Tape); // above
    setCell(g.state, 6, 7, Cell.Tape); // below
    setCell(g.state, 5, 6, Cell.Tape); // left
    setCell(g.state, 6, 6, Cell.Empty); // sprout's own cell open
    setCell(g.state, 7, 6, Cell.Empty); // the one escape lane
    const sprout = buildFoe(FoeKind.DoodleSprout, 6.5 * CELL, 6.5 * CELL, g.rng);
    sprout.fire = 0;
    g.state.foes = [sprout];
    g.state.player.x = 10 * CELL;
    g.state.player.y = 10 * CELL;
    for (let i = 0; i < 600; i++) update(g, emptyInput());
    // every budded scribble must sit on a NON-solid cell (reachable & hittable), never in the tape
    for (const f of g.state.foes) {
      if (f.kind !== FoeKind.Scribble) continue;
      expect(solidAt(g.state, f.x, f.y)).toBe(false);
    }
  });

  it('Glob Mother splits into children when killed', () => {
    const g = createGame(6, COLS, ROWS, CELL);
    const gm: Foe = { ...buildFoe(FoeKind.GlobMother, 6 * CELL, 6 * CELL, g.rng), hp: 2 };
    g.state.foes = [gm];
    g.state.player.x = 6 * CELL; // point-blank bullets land each tick
    g.state.player.y = 6 * CELL;
    // 2 HP: hit it twice; on the lethal hit it should enqueue its split children
    for (let i = 0; i < 6 && g.state.foes.some((f) => f.kind === FoeKind.GlobMother); i++) {
      const mother = g.state.foes.find((f) => f.kind === FoeKind.GlobMother);
      if (mother) {
        g.state.bullets.push({
          x: mother.x,
          y: mother.y,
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
      }
      update(g, emptyInput());
    }
    expect(g.state.foes.some((f) => f.kind === FoeKind.GlobMother)).toBe(false); // mother dead
    expect(g.state.foes.length).toBeGreaterThanOrEqual(2); // it left two children behind
  });

  it('Paper Clip, Smudge Wraith and Glob Mother hurt the player on contact but survive', () => {
    for (const kind of [FoeKind.PaperClip, FoeKind.SmudgeWraith, FoeKind.GlobMother]) {
      const g = createGame(7, COLS, ROWS, CELL);
      clearBand(g, 6);
      const f: Foe = { ...buildFoe(kind, 6 * CELL, 6.5 * CELL, g.rng), hp: 9 };
      g.state.foes = [f];
      // drop the player right on top of the foe with no i-frames
      g.state.player.x = f.x;
      g.state.player.y = f.y;
      g.state.player.inv = 0;
      const before = g.state.player.hp;
      update(g, emptyInput());
      expect(g.state.player.hp).toBe(before - 1); // contact stung
      expect(g.state.foes.some((o) => o.kind === kind && !o.dead)).toBe(true); // foe survived (no kamikaze)
    }
  });

  it('Smudge Wraith can leave its own smudge on bare floor', () => {
    const g = createGame(11, COLS, ROWS, CELL);
    clearBand(g, 6);
    const w = buildFoe(FoeKind.SmudgeWraith, 6.5 * CELL, 6.5 * CELL, g.rng);
    g.state.foes = [w];
    g.state.player.x = 6.5 * CELL; // keep it roughly in place over bare floor
    g.state.player.y = 6.5 * CELL;
    let smeared = false;
    for (let i = 0; i < 2000 && !smeared; i++) {
      const gx = Math.floor(w.x / CELL);
      const gy = Math.floor(w.y / CELL);
      stepFoe(g.state, w, g.rng);
      if (cellAt(g.state, gx, gy) === Cell.Smudge) smeared = true;
    }
    expect(smeared).toBe(true); // over time it smears smudge onto the floor
  });
});

describe('Glue Gunner foe', () => {
  const clearBand = (g: ReturnType<typeof createGame>, row: number): void => {
    for (let x = 1; x < COLS - 1; x++) setCell(g.state, x, row, Cell.Empty);
  };
  // a glue shot travelling in +x — mirrors fireGlueAt (foe bullet, glue: true, no damage)
  const glueShot = (g: ReturnType<typeof createGame>, x: number, y: number, vx: number) => {
    g.state.bullets.push({
      x,
      y,
      vx,
      vy: 0,
      bnc: 0,
      life: 200,
      foe: true,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
      glue: true,
    });
    return g.state.bullets[g.state.bullets.length - 1]!;
  };

  it('fires a slow glue shot straight at the player', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    const gg = buildFoe(FoeKind.GlueGunner, 6 * CELL, 6 * CELL, g.rng);
    gg.fire = 0; // ready to fire
    g.state.foes = [gg];
    g.state.player.x = 10 * CELL; // directly to the right
    g.state.player.y = 6 * CELL;
    stepFoe(g.state, gg, g.rng);
    expect(g.state.bullets.length).toBe(1);
    const shot = g.state.bullets[0]!;
    expect(shot.glue).toBe(true);
    expect(shot.vx).toBeGreaterThan(0); // aimed toward the player (to the right)
    expect(Math.abs(shot.vy)).toBeLessThan(0.01); // straight, no vertical component
  });

  it('its shot does NO damage but gums the player (glue timer) on a direct hit', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    clearBand(g, 6);
    g.state.foes = [];
    g.state.player.x = 8 * CELL + CELL / 2;
    g.state.player.y = 6 * CELL + CELL / 2;
    g.state.player.inv = 0;
    g.state.player.glue = 0;
    const hp0 = g.state.player.hp;
    glueShot(g, g.state.player.x - CELL, g.state.player.y, 8); // heading into the player
    for (let i = 0; i < 12 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    expect(g.state.player.hp).toBe(hp0); // no damage
    expect(g.state.player.glue).toBeGreaterThan(100); // gummed for several seconds (stickFrames)
  });

  it('its shot stamps a Glue tile on bare floor where it lands (into a wall)', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    g.state.player.y = 2 * CELL; // keep the player out of the path
    g.state.foes = [];
    clearBand(g, 6);
    setCell(g.state, 9, 6, Cell.Tape); // a wall to land against
    setCell(g.state, 8, 6, Cell.Empty); // the cell just before it — must end up glue
    glueShot(g, 5 * CELL + CELL / 2, 6 * CELL + CELL / 2, 8); // roll right into the wall
    for (let i = 0; i < 30 && g.state.bullets.length > 0; i++) update(g, emptyInput());
    // somewhere along row 6 (just before the wall) a Glue tile was stamped
    let glued = false;
    for (let x = 5; x <= 8; x++) if (cellAt(g.state, x, 6) === Cell.Glue) glued = true;
    expect(glued).toBe(true);
  });
});

describe('SCORCH vs. 2-HP foes — the flame stream does not insta-kill', () => {
  const COLS2 = 18;
  const ROWS2 = 13;
  // drop the whole SCORCH stream (many flames) on a foe THIS tick, the way the flamethrower does
  const douse = (g: ReturnType<typeof createGame>, x: number, y: number): void => {
    for (let i = 0; i < SCORCH.count; i++) {
      g.state.flames.push({ x, y, vx: 0, vy: 0, life: 6 });
    }
  };

  const NAME: Record<number, string> = {
    [FoeKind.BlackTank]: 'Black Tank',
    [FoeKind.GlobMother]: 'Glob Mother',
  };
  for (const kind of [FoeKind.BlackTank, FoeKind.GlobMother]) {
    it(`a single flame-stream tick only chips the ${NAME[kind]} (2 HP -> 1), not kills it`, () => {
      const g = createGame(3, COLS2, ROWS2, CELL);
      const f: Foe = { ...buildFoe(kind, 6 * CELL, 6 * CELL, g.rng), hp: 2, flameCd: 0 };
      g.state.foes = [f];
      g.state.player.x = 2 * CELL; // keep the player clear of the flames/foe
      g.state.player.y = 2 * CELL;
      douse(g, f.x, f.y);
      update(g, emptyInput());
      // it survived the stream — one flame hit, not many — and is now in flame i-frames
      expect(f.dead).toBe(false);
      expect(f.hp).toBe(1);
      expect(f.flameCd).toBeGreaterThan(0);
    });
  }

  it('once the flame i-frames lapse, a second stream hit finishes the 2-HP foe', () => {
    const g = createGame(3, COLS2, ROWS2, CELL);
    const f: Foe = { ...buildFoe(FoeKind.BlackTank, 6 * CELL, 6 * CELL, g.rng), hp: 2, flameCd: 0 };
    g.state.foes = [f];
    g.state.player.x = 2 * CELL;
    g.state.player.y = 2 * CELL;
    // first dousing chips to 1 and sets the cooldown
    douse(g, f.x, f.y);
    update(g, emptyInput());
    expect(f.hp).toBe(1);
    // wait out the flame i-frames, then douse again — now it dies
    for (let i = 0; i < SCORCH.foeDamageEvery + 1; i++) update(g, emptyInput());
    douse(g, f.x, f.y);
    update(g, emptyInput());
    expect(g.state.foes.some((o) => o === f && !o.dead)).toBe(false);
  });
});
