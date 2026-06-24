/**
 * INK AMMO earning — the pure, deterministic currency formula (design: server-authoritative ink).
 *
 *   run_ink = Σ enemy_difficulty_value  +  25 × bosses_killed
 *
 * Ink is DIRECTLY PROPORTIONATE to the difficulty of what you kill — each enemy pays exactly its
 * FOE_VALUE points (Scribble 3, Black Tank 8, …; see constants.ts), and each boss pays a flat 25.
 * Nothing else is factored in: no depth/floor multiplier and no style multiplier. The live HUD ink
 * counter (`GameState.inkCollected`) IS this running total, so what you see in the well is exactly
 * what banks.
 *
 * This module is PURE (no DOM, no rng, no storage): the SERVER calls it after replaying a run to
 * recompute the banked total from data it trusts, so the client can never dictate an ink amount.
 * Because the sim accumulates `inkCollected` deterministically as enemies die, a server replay
 * reproduces it exactly. Unit-tested alongside the rest of the sim.
 */
import { foeValue, BOSS_INK_VALUE } from './constants';
import type { GameState, FoeKindId } from './types';

/** Ink a single enemy kill is worth: exactly its difficulty value (FOE_VALUE). */
export const enemyInkValue = (kind: FoeKindId): number => foeValue(kind);

/** Ink a boss kill is worth: a flat BOSS_INK_VALUE, regardless of floor. */
export const bossInkValue = (): number => BOSS_INK_VALUE;

/**
 * The banked ink for a run = the sim's accumulated `inkCollected` (Σ enemy difficulty values + 25 per
 * boss). It's already an integer and never negative. Banks for everything killed before death.
 */
export const runInkFromState = (s: GameState): number => Math.max(0, Math.floor(s.inkCollected));
