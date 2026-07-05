/**
 * Per-user PROGRESS in Redis: the "seen the tutorial" flag (so the first-run walkthrough shows exactly
 * once) and the DAILY STREAK (consecutive UTC days the player showed up — the come-back-tomorrow hook).
 *
 * Keyed by Reddit username, matching the leaderboard / ink / rooms convention.
 *   dbug:seen:{username}     → "1" once the tutorial has been seen or skipped
 *   dbug:streak:{username}   → "<lastDate>|<count>|<best>"  (last day played, current run, best ever)
 */
import { redis } from '@devvit/web/server';
import { dateKey } from '../../shared/daily';

const seenKey = (username: string): string => `dbug:seen:${username}`;
const streakKey = (username: string): string => `dbug:streak:${username}`;

// ── tutorial-seen flag ─────────────────────────────────────────────────────────────────────────

/** Has this user already seen (or skipped) the first-run tutorial? */
export const hasSeenTutorial = async (username: string): Promise<boolean> =>
  (await redis.get(seenKey(username))) === '1';

/** Mark the tutorial as seen — it never auto-shows again for this user. Idempotent. */
export const markTutorialSeen = async (username: string): Promise<void> => {
  await redis.set(seenKey(username), '1');
};

// ── daily streak ─────────────────────────────────────────────────────────────────────────────

export type Streak = { current: number; best: number };

/** The day before `date` (UTC), as a date key — used to detect a consecutive-day continuation. */
const prevDateKey = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dateKey(dt);
};

const decodeStreak = (raw: string | undefined): { last: string; current: number; best: number } => {
  const [last, cur, best] = (raw ?? '|0|0').split('|');
  return { last: last ?? '', current: Number(cur) || 0, best: Number(best) || 0 };
};

/** Read the player's streak without mutating it (for the menu). */
export const getStreak = async (username: string): Promise<Streak> => {
  const s = decodeStreak(await redis.get(streakKey(username)));
  const today = dateKey();
  // a streak that skipped a day is stale — surface it as broken (0) until they play today.
  const alive = s.last === today || s.last === prevDateKey(today);
  return { current: alive ? s.current : 0, best: s.best };
};

/**
 * Record that the player showed up TODAY and return the resulting streak. Called once per run-bank.
 * Same-day replays don't change it; a consecutive day increments; a gap resets to 1. `best` only grows.
 */
export const touchStreak = async (username: string): Promise<Streak> => {
  const today = dateKey();
  const s = decodeStreak(await redis.get(streakKey(username)));
  let current: number;
  if (s.last === today) current = Math.max(1, s.current); // already counted today
  else if (s.last === prevDateKey(today)) current = s.current + 1; // consecutive day → extend
  else current = 1; // first play, or a gap broke the streak
  const best = Math.max(s.best, current);
  await redis.set(streakKey(username), `${today}|${current}|${best}`);
  // streaks are personal + long-lived; expire well after a plausible lapse so stale keys don't pile up
  await redis.expire(streakKey(username), 60 * 60 * 24 * 90);
  return { current, best };
};
