/**
 * Daily leaderboard persistence in Redis (design §10A). One sorted set per date keyed by username,
 * scored by the run's `total`. Per-user detail (depth/seconds) lives in a parallel hash so the board
 * can render a breakdown. Only a player's BEST run of the day is kept.
 */
import { redis } from '@devvit/web/server';
import type {
  LeaderboardEntry,
  LeaderboardView,
  ScoreSubmission,
} from '../../shared/daily';
import { getProfiles } from './cosmetics';
import { getReachedCover } from './cover';

const boardKey = (date: string): string => `lb:${date}`;
const detailKey = (date: string): string => `lbd:${date}`;

type Detail = { depth: number; seconds: number; total: number };

const encodeDetail = (d: Detail): string => `${d.depth}|${d.seconds}|${d.total}`;
const decodeDetail = (raw: string | undefined): Detail => {
  const [depth, seconds, total] = (raw ?? '0|0|0').split('|').map(Number);
  return { depth: depth ?? 0, seconds: seconds ?? 0, total: total ?? 0 };
};

/**
 * Record a run for `username` on `date`, keeping only their best total. Returns the player's
 * resulting rank (1-based) and the day's player count.
 */
export const submitScore = async (
  date: string,
  username: string,
  sub: ScoreSubmission
): Promise<{ rank: number; players: number; best: boolean }> => {
  const key = boardKey(date);
  const prev = await redis.zScore(key, username);
  const best = prev === undefined || sub.total > prev;
  if (best) {
    await redis.zAdd(key, { member: username, score: sub.total });
    await redis.hSet(detailKey(date), {
      [username]: encodeDetail({ depth: sub.depth, seconds: sub.seconds, total: sub.total }),
    });
    // boards are ephemeral by date — let them expire after a couple of weeks
    await redis.expire(key, 60 * 60 * 24 * 21);
    await redis.expire(detailKey(date), 60 * 60 * 24 * 21);
  }
  const players = await redis.zCard(key);
  const rankFromTop = await redis.zRank(key, username); // ascending index
  const rank = rankFromTop === undefined ? players : players - rankFromTop;
  return { rank, players, best };
};

/** Read the top `limit` entries plus the current player's standing (if any). */
export const getLeaderboard = async (
  date: string,
  username: string | null,
  limit = 10
): Promise<LeaderboardView> => {
  const key = boardKey(date);
  const players = await redis.zCard(key);
  const rows = await redis.zRange(key, 0, limit - 1, { reverse: true, by: 'rank' });

  const detailRaw =
    rows.length > 0 ? await redis.hMGet(detailKey(date), rows.map((r) => r.member)) : [];

  const top: LeaderboardEntry[] = rows.map((r, i) => {
    const d = decodeDetail(detailRaw[i] ?? undefined);
    return {
      rank: i + 1,
      username: r.member,
      depth: d.depth,
      seconds: d.seconds,
      total: r.score,
      reachedCover: false, // filled in below from the server-validated badge set
    };
  });

  let me: LeaderboardEntry | null = null;
  if (username) {
    const score = await redis.zScore(key, username);
    if (score !== undefined) {
      const rankFromTop = await redis.zRank(key, username);
      const rank = rankFromTop === undefined ? players : players - rankFromTop;
      const d = decodeDetail((await redis.hGet(detailKey(date), username)) ?? undefined);
      me = { rank, username, depth: d.depth, seconds: d.seconds, total: score, reachedCover: false };
    }
  }

  // attach each shown player's cosmetic look so the board can render their tank avatar
  const names = top.map((e) => e.username);
  if (me) names.push(me.username);
  const profiles = await getProfiles(names);

  // ENDGAME: flag the players who reached The Cover today (server-validated badge — see core/cover.ts)
  const cover = await getReachedCover(date, names);
  for (const e of top) e.reachedCover = cover.has(e.username);
  if (me) me.reachedCover = cover.has(me.username);

  return { date, top, me, players, profiles };
};
