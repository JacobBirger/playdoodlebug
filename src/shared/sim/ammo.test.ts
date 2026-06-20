import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { emptyInput, PenId, Stat, type Input } from './types';
import { PENCIL_CLIP_BASE, clipSize, reloadFrames } from './constants';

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
    const wait = reloadFrames(0) + 2;
    for (let i = 0; i < wait; i++) update(g, emptyInput());
    expect(g.state.player.reload).toBe(0);
    expect(g.state.player.ammo).toBe(PENCIL_CLIP_BASE);
    // and you can fire again
    const before = g.state.bullets.length;
    update(g, fireInput());
    expect(g.state.bullets.length).toBeGreaterThan(before);
  });

  it('ClipSize stat increases the magazine; Reload stat shortens the reload', () => {
    expect(clipSize(2)).toBeGreaterThan(clipSize(0));
    expect(reloadFrames(3)).toBeLessThan(reloadFrames(0));
  });

  it('only PENCIL uses the magazine (SCORCH ignores ammo/reload)', () => {
    const g = createGame(3, COLS, ROWS, CELL);
    g.state.player.gun = PenId.Scorch;
    g.state.player.ammo = 0;
    g.state.player.reload = 0;
    const before = g.state.flames.length;
    update(g, fireInput());
    expect(g.state.flames.length).toBeGreaterThan(before); // fired despite 0 PENCIL ammo
  });

  it('a bigger ClipSize reloads to the larger magazine', () => {
    const g = createGame(4, COLS, ROWS, CELL);
    g.state.player.stats[Stat.ClipSize] = 2;
    g.state.player.ammo = 0;
    g.state.player.reload = 1; // about to finish
    update(g, emptyInput());
    expect(g.state.player.ammo).toBe(clipSize(2));
  });
});
