/**
 * Shared Daily Doodle helpers + wire types used by both client and server.
 * The daily seed is derived purely from the UTC date, so everyone playing "today" gets the same
 * four pages — the basis of the shared leaderboard (design §10A).
 */
import { hashSeed } from './sim/rng';
import type { CosmeticProfile } from './ink';

/** Today's date key in UTC, e.g. "2026-06-20". Stable for all players on the same calendar day. */
export const dateKey = (now: Date = new Date()): string => {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/** The deterministic dungeon seed for a given date key. */
export const seedForDate = (key: string): number => hashSeed(`doodlebug:${key}`);

export type DailyInfo = {
  date: string;
  seed: number;
  username: string | null;
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  depth: number;
  seconds: number;
  total: number;
  /** ENDGAME: this player reached The Cover today (server-validated badge). Drives the leaderboard flair. */
  reachedCover: boolean;
};

export type LeaderboardView = {
  date: string;
  top: LeaderboardEntry[];
  /** the current player's standing, if they've submitted today */
  me: LeaderboardEntry | null;
  /** total players on today's board */
  players: number;
  /** username → cosmetic look, for rendering each row's tank avatar (Ink Ammo surfacing) */
  profiles: Record<string, CosmeticProfile>;
};

/** A run result the client submits to the server (leaderboard fields). */
export type ScoreSubmission = {
  depth: number;
  seconds: number;
  style: number;
  won: boolean;
  total: number;
};

/** A snapshot of how a player's tank ended up — drawn on the Gallery wall, credited. */
export type TankBuild = {
  username: string;
  depth: number;
  won: boolean;
  /** stat levels [move, fire, shot, range, bounce] */
  stats: number[];
  /** equipped pen ids */
  pens: number[];
  /** the author's current cosmetic look, attached at read time so the pin shows their tank + emblem */
  profile?: CosmeticProfile;
};
