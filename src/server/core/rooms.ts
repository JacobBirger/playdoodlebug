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

/** Auto-approve threshold: rooms at/above this many net votes enter the live pool. */
const APPROVE_AT = 3;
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

/** Cast a vote (+1/-1). Re-evaluates approval and keeps the approved set within POOL_CAP. */
export const voteRoom = async (id: string, delta: number): Promise<number> => {
  const exists = await redis.hGet(roomKey(id), 'author');
  if (exists === undefined) return 0;
  const votes = await redis.zIncrBy(VOTES_ZSET, id, delta > 0 ? 1 : -1);
  await redis.hSet(roomKey(id), { votes: String(votes) });

  if (votes >= APPROVE_AT) {
    await redis.hSet(roomKey(id), { approved: 'true' });
    // approved pool is a sorted set (by votes) so we can trim the weakest beyond the cap
    await redis.zAdd(APPROVED_SET, { member: id, score: votes });
    await trimApproved();
  }
  return votes;
};

const trimApproved = async (): Promise<void> => {
  const count = await redis.zCard(APPROVED_SET);
  if (count > POOL_CAP) {
    await redis.zRemRangeByRank(APPROVED_SET, 0, count - POOL_CAP - 1); // drop lowest-voted
  }
};

const readRoom = async (id: string): Promise<CommunityRoom | null> => {
  const h = await redis.hGetAll(roomKey(id));
  if (!h || !h.author) return null;
  return {
    id,
    author: h.author,
    data: h.data ?? '',
    votes: Number(h.votes ?? 0),
    approved: h.approved === 'true',
    createdAt: Number(h.createdAt ?? 0),
  };
};

/** The live pool injected into runs: approved rooms, highest-voted first, capped. */
export const getApprovedPool = async (limit = POOL_CAP): Promise<PoolRoom[]> => {
  const rows = await redis.zRange(APPROVED_SET, 0, limit - 1, { reverse: true, by: 'rank' });
  const out: PoolRoom[] = [];
  for (const r of rows) {
    const room = await readRoom(r.member);
    if (room) out.push({ author: room.author, data: room.data });
  }
  return out;
};

/** Top submitted rooms (for the in-post browser/voting UI), highest-voted first. */
export const getTopRooms = async (limit = 20): Promise<CommunityRoom[]> => {
  const rows = await redis.zRange(VOTES_ZSET, 0, limit - 1, { reverse: true, by: 'rank' });
  const out: CommunityRoom[] = [];
  for (const r of rows) {
    const room = await readRoom(r.member);
    if (room) out.push(room);
  }
  return out;
};
