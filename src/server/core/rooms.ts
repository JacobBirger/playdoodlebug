/**
 * Community room storage + curation in Redis (design §10B). Players submit rooms; the community
 * upvotes; the top-voted approved rooms form the pool injected into everyone's runs, credited by
 * username. Storage layout:
 *   room:<id>            hash  { author, data, votes, approved, createdAt }
 *   rooms:byVotes        zset  member=id, score=votes   (curation ranking)
 *   rooms:approved       set   approved ids (the live pool)
 */
import { redis } from '@devvit/web/server';
import { deserializeRoom, validateRoom, type CommunityRoom } from '../../shared/room';
import type { PoolRoom } from '../../shared/sim/state';

const roomKey = (id: string): string => `room:${id}`;
const VOTES_ZSET = 'rooms:byVotes';
const APPROVED_SET = 'rooms:approved';

/**
 * Auto-approve threshold: rooms at/above this many net votes enter the live pool. The author's own
 * submit counts as +1, so 2 means "one other player liked it" — deliberately low so a young
 * community's pool fills fast (a mod can also bulk-approve via the subreddit menu, see
 * approvePendingRooms). validateRoom already gates quality/softlocks; votes are curation, not safety.
 */
const APPROVE_AT = 2;
/** Cap the live pool so generation stays varied but bounded. */
const POOL_CAP = 40;

const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export type SubmitResult =
  | { ok: true; id: string }
  | { ok: false; reason: string };

export const submitRoom = async (author: string, data: string): Promise<SubmitResult> => {
  const v = validateRoom(deserializeRoom(data));
  if (!v.ok) return { ok: false, reason: v.reason };

  const id = newId();
  await redis.hSet(roomKey(id), {
    author,
    data,
    votes: '1', // author's implicit upvote
    approved: 'false',
    createdAt: String(Date.now()),
  });
  await redis.zAdd(VOTES_ZSET, { member: id, score: 1 });
  return { ok: true, id };
};

const votersKey = (id: string): string => `votes:${id}`;

/**
 * Cast a vote (+1/-1) as `voter`. Each user has at most one standing vote per room (server-side, so
 * it survives closing/reopening the gallery): re-voting the same way is a no-op, flipping direction
 * adjusts the tally by the delta between old and new. Returns the new total + the voter's direction.
 */
export const voteRoom = async (
  id: string,
  voter: string,
  delta: number
): Promise<{ votes: number; myVote: number }> => {
  const author = await redis.hGet(roomKey(id), 'author');
  if (author === undefined) return { votes: 0, myVote: 0 };

  const dir = delta > 0 ? 1 : -1;
  const prev = Number((await redis.hGet(votersKey(id), voter)) ?? 0);
  if (prev === dir) return { votes: await currentVotes(id), myVote: dir }; // no double-counting

  const change = dir - prev; // e.g. -1 -> +1 changes the tally by +2
  const votes = await redis.zIncrBy(VOTES_ZSET, id, change);
  await redis.hSet(votersKey(id), { [voter]: String(dir) });
  await redis.hSet(roomKey(id), { votes: String(votes) });

  if (votes >= APPROVE_AT) {
    await redis.hSet(roomKey(id), { approved: 'true' });
    await redis.zAdd(APPROVED_SET, { member: id, score: votes });
    await trimApproved();
  }
  return { votes, myVote: dir };
};

const currentVotes = async (id: string): Promise<number> =>
  Number((await redis.hGet(roomKey(id), 'votes')) ?? 0);

const trimApproved = async (): Promise<void> => {
  const count = await redis.zCard(APPROVED_SET);
  if (count > POOL_CAP) {
    await redis.zRemRangeByRank(APPROVED_SET, 0, count - POOL_CAP - 1); // drop lowest-voted
  }
};

const readRoom = async (id: string, voter: string | null): Promise<CommunityRoom | null> => {
  const h = await redis.hGetAll(roomKey(id));
  if (!h || !h.author) return null;
  const myVote = voter ? Number((await redis.hGet(votersKey(id), voter)) ?? 0) : 0;
  return {
    id,
    author: h.author,
    data: h.data ?? '',
    votes: Number(h.votes ?? 0),
    approved: h.approved === 'true',
    createdAt: Number(h.createdAt ?? 0),
    myVote,
  };
};

/** Delete a room — author-only. Removes it from the hash, the vote ranking, and the live pool. */
export const deleteRoom = async (
  id: string,
  requester: string
): Promise<{ ok: boolean; reason?: string }> => {
  const author = await redis.hGet(roomKey(id), 'author');
  if (author === undefined) return { ok: false, reason: 'room not found' };
  if (author !== requester) return { ok: false, reason: 'you can only delete your own rooms' };
  await redis.del(roomKey(id));
  await redis.del(votersKey(id));
  await redis.zRem(VOTES_ZSET, [id]);
  await redis.zRem(APPROVED_SET, [id]);
  return { ok: true };
};

/**
 * MOD ACTION: approve every currently pending room into the live pool (subreddit menu item).
 * For warming up a fresh install/demo post — every stored room already passed validateRoom (incl.
 * reachability + difficulty band) at submit time, so this is a curation shortcut, not a safety skip.
 * Returns how many rooms were newly approved.
 */
export const approvePendingRooms = async (): Promise<number> => {
  const rows = await redis.zRange(VOTES_ZSET, 0, -1, { by: 'rank' });
  let approved = 0;
  for (const r of rows) {
    const h = await redis.hGetAll(roomKey(r.member));
    if (!h || !h.author || h.approved === 'true') continue;
    await redis.hSet(roomKey(r.member), { approved: 'true' });
    await redis.zAdd(APPROVED_SET, { member: r.member, score: r.score });
    approved++;
  }
  if (approved > 0) await trimApproved();
  return approved;
};

/** The live pool injected into runs: approved rooms, highest-voted first, capped. */
export const getApprovedPool = async (limit = POOL_CAP): Promise<PoolRoom[]> => {
  const rows = await redis.zRange(APPROVED_SET, 0, limit - 1, { reverse: true, by: 'rank' });
  const out: PoolRoom[] = [];
  for (const r of rows) {
    const room = await readRoom(r.member, null);
    if (room) out.push({ author: room.author, data: room.data });
  }
  return out;
};

/** Top submitted rooms (for the in-post browser/voting UI), highest-voted first. */
export const getTopRooms = async (
  voter: string | null,
  limit = 20
): Promise<CommunityRoom[]> => {
  const rows = await redis.zRange(VOTES_ZSET, 0, limit - 1, { reverse: true, by: 'rank' });
  const out: CommunityRoom[] = [];
  for (const r of rows) {
    const room = await readRoom(r.member, voter);
    if (room) out.push(room);
  }
  return out;
};
