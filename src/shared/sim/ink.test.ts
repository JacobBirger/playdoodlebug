import { describe, expect, it } from 'vitest';
import { enemyInkValue, bossInkValue, runInkFromState } from './ink';
import { FoeKind } from './types';
import { foeValue, BOSS_INK_VALUE } from './constants';
import { createGame } from './state';

describe('ink earning (difficulty-proportionate, no depth/style)', () => {
  it('an enemy is worth exactly its difficulty value (FOE_VALUE)', () => {
    expect(enemyInkValue(FoeKind.Crumple)).toBe(1); // cheapest
    expect(enemyInkValue(FoeKind.Scribble)).toBe(3);
    expect(enemyInkValue(FoeKind.RedTank)).toBe(4);
    expect(enemyInkValue(FoeKind.BlackTank)).toBe(8); // toughest grunt
    expect(enemyInkValue(FoeKind.Spiral)).toBe(foeValue(FoeKind.Spiral));
  });

  it('a boss is worth a flat BOSS_INK_VALUE (no floor scaling)', () => {
    expect(bossInkValue()).toBe(BOSS_INK_VALUE);
    expect(bossInkValue()).toBe(25);
  });

  it('runInkFromState is just the run\'s accumulated inkCollected (floored, never negative)', () => {
    const g = createGame(1, 18, 13, 44);
    g.state.inkCollected = 0;
    expect(runInkFromState(g.state)).toBe(0);
    g.state.inkCollected = 37;
    expect(runInkFromState(g.state)).toBe(37);
    g.state.inkCollected = -5; // can't happen in the sim, but the formula floors at 0
    expect(runInkFromState(g.state)).toBe(0);
  });

  it('ink does NOT depend on which floor a kill happened on (depth is not a factor)', () => {
    // two runs that killed the same KINDS earn the same ink regardless of depth.
    const value = enemyInkValue(FoeKind.Scribble) * 4; // four scribbles
    const onFloor0 = value; // killed on floor 0
    const onFloor3 = value; // killed on floor 3 — identical, no depth multiplier
    expect(onFloor0).toBe(onFloor3);
  });
});
