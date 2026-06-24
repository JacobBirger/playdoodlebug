/**
 * ENDGAME — the server-authoritative "reached The Cover" badge. SET ONLY from a re-simulated run
 * (see bankRun in ink.ts): the server replays the seed + every Input and reads the sim-derived
 * `reachedCover` itself — the client's claim is never trusted, consistent with the ink/score boundary.
 *
 * Stored per daily date (the badge is a daily achievement, matching the ephemeral leaderboard), keyed
 * by username:
 *   cover:{date}  → hash of username → "1"
 */
import { redis } from '@devvit/web/server';

const coverKey = (date: string): string => `cover:${date}`;

/** Mark `username` as having reached The Cover on `date`. Idempotent. Best-effort (never blocks a run
 *  end). Only ever called after a server re-sim confirms `reachedCover`. */
export const markReachedCover = async (date: string, username: string): Promise<void> => {
  try {
    await redis.hSet(coverKey(date), { [username]: '1' });
    // expire alongside the day's leaderboard (a couple of weeks)
    await redis.expire(coverKey(date), 60 * 60 * 24 * 21);
  } catch (err) {
    console.error(`cover badge write failed for ${username} on ${date}: ${err}`);
  }
};

/** Which of `usernames` reached The Cover on `date` — a set for the leaderboard view to flag rows. */
export const getReachedCover = async (
  date: string,
  usernames: string[]
): Promise<Set<string>> => {
  if (usernames.length === 0) return new Set();
  const vals = await redis.hMGet(coverKey(date), usernames);
  const out = new Set<string>();
  usernames.forEach((u, i) => {
    if (vals[i] === '1') out.add(u);
  });
  return out;
};
