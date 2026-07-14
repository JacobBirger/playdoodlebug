/**
 * GHOST REPLAYS — the day's best verified run per player, watchable from the leaderboard.
 *
 * Saved ONLY from `bankRun` (core/ink.ts), i.e. only after the server has re-simulated the submitted
 * replay itself — so a stored ghost is by construction a legitimate, reproducible run (the same
 * anti-cheat boundary the ink economy uses; nothing client-claimed is stored). The community pool the
 * run was played against is stored alongside the replay, because the client re-sim needs it verbatim.
 *
 *   ghost:{date}:{username} → JSON { total, replay, pool }   (best total wins; 21-day expiry like lb:)
 */
import { redis } from '@devvit/web/server';
import type { ReplayPoolRoom } from '../../shared/ink';

const ghostKey = (date: string, username: string): string => `ghost:${date}:${username}`;

export type StoredGhost = {
  /** the re-simulated run's total score — the "keep only the best run" comparator */
  total: number;
  /** the encoded input replay (sim/replay.ts format) */
  replay: string;
  /** the community-room pool the run was played against (must match for the client re-sim) */
  pool: ReplayPoolRoom[];
};

export const getGhost = async (date: string, username: string): Promise<StoredGhost | null> => {
  const raw = await redis.get(ghostKey(date, username));
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as StoredGhost;
    if (typeof g.replay !== 'string' || typeof g.total !== 'number' || !Array.isArray(g.pool)) {
      return null;
    }
    return g;
  } catch {
    return null;
  }
};

/** Store `replay` as `username`'s watchable ghost for `date` if it beats their stored best. */
export const saveGhost = async (
  date: string,
  username: string,
  total: number,
  replay: string,
  pool: ReplayPoolRoom[]
): Promise<void> => {
  const existing = await getGhost(date, username);
  if (existing && existing.total >= total) return;
  const key = ghostKey(date, username);
  await redis.set(key, JSON.stringify({ total, replay, pool } satisfies StoredGhost));
  await redis.expire(key, 60 * 60 * 24 * 21); // ghosts are ephemeral by date, like the boards
};
