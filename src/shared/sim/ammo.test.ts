import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { emptyInput, PenId, Stat, type Input } from './types';
import { PENCIL_CLIP_BASE, clipSize, reloadFrames, SCORCH } from './constants';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

const fireInput = (): Input => ({ ...emptyInput(), fire: true, aimX: 9999, aimY: 0 });

/** Fire until the clip empties (holding fire); returns the number of rounds spent. */
const emptyTheClip = (game: ReturnType<typeof createGame>) => {
  let shots = 0;
  for (let i = 0; i < 600; i++) {
    const before = game.state.player.ammo;
    update(game, fireInput());
    if (game.state.player.ammo < before) shots++; // a round was consumed this tick
    if (game.state.player.reload > 0) break; // clip just emptied -> reload started
  }
  return shots;
};

describe('PENCIL magazine', () => {
  it('starts with a full clip', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    expect(g.state.player.ammo).toBe(PENCIL_CLIP_BASE);
  });

  it('firing the whole clip triggers a reload, and you cannot fire mid-reload', () => {
    const g = createGame(1, COLS, ROWS, CELL);
    const shots = emptyTheClip(g);
    expect(shots).toBe(PENCIL_CLIP_BASE);
    expect(g.state.player.reload).toBeGreaterThan(0);
    expect(g.state.player.ammo).toBe(0);
    // holding fire during reload consumes no ammo (can't fire)
    update(g, fireInput());
    expect(g.state.player.ammo).toBe(0);
  });

  it('reload refills the clip — ammo is unlimited overall', () => {
    const g = createGame(2, COLS, ROWS, CELL);
    emptyTheClip(g);
    const wait = reloadFrames(PenId.Pencil, 0) + 2;
    for (let i = 0; i < wait; i++) update(g, emptyInput());
    expect(g.state.player.reload).toBe(0);
    expect(g.state.player.ammo).toBe(PENCIL_CLIP_BASE);
    // and you can fire again
    const before = g.state.bullets.length;
    update(g, fireInput());
    expect(g.state.bullets.length).toBeGreaterThan(before);
  });

  it('ClipSize stat increases the magazine; Reload stat shortens the reload', () => {
    expect(clipSize(PenId.Pencil, 2)).toBeGreaterThan(clipSize(PenId.Pencil, 0));
    expect(reloadFrames(PenId.Pencil, 3)).toBeLessThan(reloadFrames(PenId.Pencil, 0));
  });

  it('non-magazine pens ignore ammo/reload (SCORCH fires regardless)', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Scorch;
    g.state.player.ammo = 0;
    g.state.player.reload = 0;
    const before = g.state.flames.length;
    update(g, fireInput());
    expect(g.state.flames.length).toBeGreaterThan(before); // fired despite 0 PENCIL ammo
  });

  it('R manually triggers a reload of a partial clip', () => {
    const g = createGame(5, COLS, ROWS, CELL);
    // fire a couple of rounds so the clip is partial (but not empty)
    update(g, fireInput());
    update(g, fireInput());
    expect(g.state.player.ammo).toBeLessThan(PENCIL_CLIP_BASE);
    expect(g.state.player.reload).toBe(0);
    update(g, { ...emptyInput(), reload: true });
    expect(g.state.player.reload).toBeGreaterThan(0);
    // let it finish — clip comes back full
    const wait = reloadFrames(PenId.Pencil, 0) + 2;
    for (let i = 0; i < wait; i++) update(g, emptyInput());
    expect(g.state.player.ammo).toBe(PENCIL_CLIP_BASE);
  });

  it('R is a no-op when the clip is already full or mid-reload', () => {
    const g = createGame(6, COLS, ROWS, CELL);
    expect(g.state.player.ammo).toBe(PENCIL_CLIP_BASE);
    update(g, { ...emptyInput(), reload: true });
    expect(g.state.player.reload).toBe(0); // full clip: nothing to reload
  });

  it('a bigger ClipSize reloads to the larger magazine', () => {
    const g = createGame(4, COLS, ROWS, CELL);
    g.state.player.stats[Stat.ClipSize] = 2;
    g.state.player.ammo = 0;
    g.state.player.reload = 1; // about to finish
    update(g, emptyInput());
    expect(g.state.player.ammo).toBe(clipSize(PenId.Pencil, 2));
  });

  it('the ERASER pen fires from a fixed 5-round clip with a ~1s reload', () => {
    const g = createGame(7, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Eraser;
    g.state.player.pens = [PenId.Eraser];
    g.state.player.ammo = clipSize(PenId.Eraser, 0);
    expect(g.state.player.ammo).toBe(5);
    // empty the clip
    let shots = 0;
    for (let i = 0; i < 300 && g.state.player.reload === 0; i++) {
      const before = g.state.player.ammo;
      update(g, fireInput());
      if (g.state.player.ammo < before) shots++;
    }
    expect(shots).toBe(5);
    expect(g.state.player.reload).toBe(60); // flat ~1s reload, unaffected by stats
    const wait = reloadFrames(PenId.Eraser, 0) + 2;
    for (let i = 0; i < wait; i++) update(g, emptyInput());
    expect(g.state.player.ammo).toBe(5); // refilled to the eraser clip
  });
});

describe('SCORCH fuel meter', () => {
  const withScorch = (seed: number) => {
    const g = createGame(seed, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Scorch;
    g.state.player.pens = [PenId.Scorch];
    return g;
  };
  // step one frame in an isolated arena (no foes/their shots) so the fuel meter is what's measured
  const step = (g: ReturnType<typeof createGame>, input: Input) => {
    g.state.foes = [];
    g.state.bullets = g.state.bullets.filter((b) => !b.foe);
    update(g, input);
  };

  it('drains ~1 fuel per frame held and runs dry after fuelMax frames', () => {
    const g = withScorch(1);
    expect(g.state.player.fuel).toBe(SCORCH.fuelMax);
    for (let i = 0; i < SCORCH.fuelMax; i++) step(g, fireInput());
    expect(g.state.player.fuel).toBe(0);
    expect(g.state.player.fuelLock).toBe(true); // locked once empty
    // holding fire on an empty/locked tank produces no new flame
    const flames = g.state.flames.length;
    step(g, fireInput());
    expect(g.state.flames.length).toBeLessThanOrEqual(flames);
  });

  it('recharges over ~3s (the cooldown), and a full tank clears the lock', () => {
    const g = withScorch(2);
    for (let i = 0; i < SCORCH.fuelMax; i++) step(g, fireInput()); // empty it
    expect(g.state.player.fuelLock).toBe(true);
    // empty→full takes fuelMax/rechargeRate frames (= 180 = ~3s at rechargeRate 1)
    const need = Math.ceil(SCORCH.fuelMax / SCORCH.rechargeRate);
    for (let i = 0; i < need - 1; i++) step(g, emptyInput());
    expect(g.state.player.fuelLock).toBe(true); // not full yet ⇒ still locked
    step(g, emptyInput()); // the topping-up frame
    expect(g.state.player.fuel).toBe(SCORCH.fuelMax);
    expect(g.state.player.fuelLock).toBe(false);
    // a shorter hold refuels proportionally sooner: 1 frame spent ⇒ 1 recharge tick restores it
    step(g, fireInput());
    expect(g.state.player.fuel).toBe(SCORCH.fuelMax - 1);
    step(g, emptyInput());
    expect(g.state.player.fuel).toBe(SCORCH.fuelMax);
  });
});
