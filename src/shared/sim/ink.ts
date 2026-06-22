/**
 * INK AMMO earning — the pure, deterministic currency formula (design: server-authoritative ink).
 *
 *   run_ink = ( Σ enemy_value + Σ boss_value ) × style_multiplier
 *   enemy_value = 1  × floor_number      // F1=1, F2=2, F3=3, F4=4 …
 *   boss_value  = 10 × floor_number      // 10 / 20 / 30 / 40 …
 *   style_multiplier = 1.0 … ~2.5, normalised from the existing style score
 *
 * Floor income scales with depth so playing well/deep beats grinding floor 1 — by design no one should
 * rationally farm the first floor. This module is PURE (no DOM, no rng, no storage): the SERVER calls
 * it after replaying a run to recompute the banked total from data it trusts, so the client can never
 * dictate an ink amount. Unit-tested alongside the rest of the sim.
 */
import { STYLE_CAP, styleScore } from './score';
import type { GameState, StyleTally } from './types';

/** The inputs the ink formula needs — all sim-derived, so a server replay reproduces them exactly. */
export type RunInkRecord = {
  /** enemies killed, indexed by the floor (0-based) they died on */
  killsByFloor: number[];
  /** bosses killed, indexed by floor (0-based) */
  bossKillsByFloor: number[];
  /** the run's final style score (already the capped `styleScore` value, not the raw tally) */
  style: number;
};

/** Ink a single normal enemy is worth on a given 0-based floor: 1 × floor_number (1-indexed). */
export const enemyValue = (floor: number): number => 1 * (floor + 1);
/** Ink a boss is worth on a given 0-based floor: 10 × floor_number (1-indexed). */
export const bossValue = (floor: number): number => 10 * (floor + 1);

/**
 * Normalise the existing style score into the earning multiplier, 1.0 … 2.5. A run with no style still
 * earns its base (×1.0); a maxed-style run earns ×2.5. Linear in styleScore/STYLE_CAP; the knee can be
 * retuned in the Phase-6 balance pass without touching callers.
 */
export const STYLE_MULT_MIN = 1.0;
export const STYLE_MULT_MAX = 2.5;
export const styleMultiplier = (style: number): number => {
  const t = Math.max(0, Math.min(1, style / STYLE_CAP));
  return STYLE_MULT_MIN + (STYLE_MULT_MAX - STYLE_MULT_MIN) * t;
};

/** The base (pre-style) ink: Σ enemy_value over floors + Σ boss_value over floors. */
export const baseInk = (record: RunInkRecord): number => {
  let total = 0;
  for (let f = 0; f < record.killsByFloor.length; f++) {
    total += (record.killsByFloor[f] ?? 0) * enemyValue(f);
  }
  for (let f = 0; f < record.bossKillsByFloor.length; f++) {
    total += (record.bossKillsByFloor[f] ?? 0) * bossValue(f);
  }
  return total;
};

/**
 * The banked ink for a run: base × style multiplier, floored to a whole integer (ink is integer).
 * Banks for floors REACHED — a run that died on floor 3 still pays for the kills on floors 1–3,
 * because those kills are in `killsByFloor`. Never negative.
 */
export const computeRunInk = (record: RunInkRecord): number => {
  const ink = baseInk(record) * styleMultiplier(record.style);
  return Math.max(0, Math.floor(ink));
};

/** Build the ink record straight off a finished GameState (used by the server after replay). */
export const inkRecordFromState = (s: GameState): RunInkRecord => ({
  killsByFloor: s.killsByFloor.slice(),
  bossKillsByFloor: s.bossKillsByFloor.slice(),
  style: styleScore(s.style),
});

/** Convenience: compute a finished run's ink directly from its state (server-side). */
export const runInkFromState = (s: GameState): number => computeRunInk(inkRecordFromState(s));

/** Re-export so callers can normalise a raw tally if they only hold a StyleTally. */
export const styleFromTally = (tally: StyleTally): number => styleScore(tally);
