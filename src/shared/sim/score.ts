/**
 * Run scoring for the Daily Doodle leaderboard (design §10A). Depth dominates (how far you got),
 * time rewards speed, and a "style" bonus rewards expressive play (variety of pens, ricochet kills,
 * terrain ignited). Pure — computed from a finished GameState so client and server agree.
 *
 * The single leaderboard number is depth-dominant so a deeper run always outranks a shallower one,
 * with time + style as tie-breakers within the same depth band.
 */
import type { GameState, StyleTally } from './types';

export type RunScore = {
  /** enemy rooms cleared */
  depth: number;
  /** total sim ticks elapsed (60 = 1s) */
  ticks: number;
  /** seconds, rounded */
  seconds: number;
  /** the style sub-score */
  style: number;
  /** whether the run reached the ending */
  won: boolean;
  /** ENDGAME: whether the run cleared The Cover (reached it AND won) — the top score path + the badge */
  reachedCover: boolean;
  /** the single sortable leaderboard value */
  total: number;
  /** final tank build for the Gallery wall */
  stats: number[];
  pens: number[];
};

const DEPTH_BAND = 1_000_000; // each cleared room outranks any time/style within a shallower run
const TIME_BUDGET = 200_000; // points available to fast runs, decaying with time
/** ceiling on the style contribution — also the denominator the ink multiplier normalises against. */
export const STYLE_CAP = 50_000;

/**
 * ENDGAME — clearing THE COVER (reaching it AND winning) is the top score source in the game. It adds
 * a band well above the maximum any normal run can reach: even a full clear of every page tops out at
 * (MAX_DEPTH + win) × DEPTH_BAND ≈ 33 bands, so a Cover clear at 100 bands is provably unbeatable by
 * any non-Cover route. This is the "top of the mountain" reward.
 */
export const COVER_BAND = 100 * DEPTH_BAND;

/** Count set bits — how many distinct pens were fired. */
const penVariety = (mask: number): number => {
  let n = 0;
  let m = mask;
  while (m) {
    n += m & 1;
    m >>= 1;
  }
  return n;
};

export const styleScore = (style: StyleTally): number => {
  const variety = penVariety(style.pensUsed); // 0..4
  const raw =
    variety * 4000 +
    style.ricochetKills * 600 +
    style.terrainIgnited * 120 +
    style.flashyKills * 250;
  return Math.min(STYLE_CAP, raw);
};

export const computeScore = (s: GameState, won: boolean): RunScore => {
  const ticks = s.tick;
  const seconds = Math.round(ticks / 60);
  const style = styleScore(s.style);
  // ENDGAME: clearing The Cover = reached it AND won. It's the top score path (see COVER_BAND).
  const reachedCover = s.reachedCover && won;
  // time bonus decays so faster clears score higher; floored at 0
  const timeBonus = Math.max(0, TIME_BUDGET - ticks * 8);
  const total =
    s.depth * DEPTH_BAND + timeBonus + style + (won ? DEPTH_BAND : 0) + (reachedCover ? COVER_BAND : 0);
  return {
    depth: s.depth,
    ticks,
    seconds,
    style,
    won,
    reachedCover,
    total,
    stats: s.player.stats.slice(),
    pens: s.player.pens.slice(),
  };
};

/** A short, shareable one-liner for the end-of-run screen. */
export const shareLine = (score: RunScore): string => {
  if (score.reachedCover) return `reached THE COVER and scribbled out the Student in ${score.seconds}s.`;
  if (score.won) return `cleared the notebook in ${score.seconds}s — the hand never stood a chance.`;
  return `made it ${score.depth} room${score.depth === 1 ? '' : 's'} deep before crumpling.`;
};
