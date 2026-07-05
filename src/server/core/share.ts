/**
 * SHARE a run — post the player's result as a Reddit comment on the game post (the comment-section is
 * where a Reddit game grows). Posted AS THE USER (devvit.json grants SUBMIT_COMMENT asUser), on the
 * current post. Rate-limited to one share per run via an idempotency token so a double-tap can't spam.
 */
import { reddit, context, redis } from '@devvit/web/server';

export type ShareInput = {
  depth: number;
  seconds: number;
  won: boolean;
  reachedCover: boolean;
  total: number;
  /** the player's own one-line share text (from shareLine) — the flavour line */
  line: string;
  /** a stable token for this run (the replay hash) so the same run only comments once */
  token: string;
};

export type ShareResult = { ok: true } | { ok: false; reason: string };

/** Compact score for the comment body (mirrors the HUD's compact format). */
const compact = (n: number): string => {
  const f = (v: number, s: string): string => {
    const t = v.toFixed(1);
    return (t.endsWith('.0') ? t.slice(0, -2) : t) + s;
  };
  if (n >= 1_000_000_000) return f(n / 1_000_000_000, 'B');
  if (n >= 1_000_000) return f(n / 1_000_000, 'M');
  if (n >= 1_000) return f(n / 1_000, 'K');
  return String(n);
};

const sharedKey = (username: string): string => `dbug:shared:${username}`;

const body = (s: ShareInput): string => {
  const badge = s.reachedCover ? ' ✸ **reached The Cover**' : s.won ? ' 🔔 cleared the notebook' : '';
  const outcome = s.reachedCover
    ? 'scribbled out the Student'
    : s.won
      ? 'reached The Hand'
      : `crumpled at depth ${s.depth}`;
  return (
    `**DOODLEBUG** — ${s.line}${badge}\n\n` +
    `> score **${compact(s.total)}** · depth **${s.depth}** · ${s.seconds}s · ${outcome}\n\n` +
    `*a war doodled in the margins — play the post and beat my run.*`
  );
};

export const shareRun = async (username: string, s: ShareInput): Promise<ShareResult> => {
  const postId = context.postId;
  if (!postId) return { ok: false, reason: 'not in a post' };

  // idempotency: one comment per distinct run (the replay-hash token). hSetNX = set-if-absent.
  const claimed = await redis.hSetNX(sharedKey(username), s.token, '1');
  if (claimed === 0) return { ok: false, reason: 'already shared this run' };
  await redis.expire(sharedKey(username), 60 * 60 * 24 * 3);

  try {
    await reddit.submitComment({ id: postId, text: body(s), runAs: 'USER' });
    return { ok: true };
  } catch (err) {
    // roll back the idempotency claim so the player can retry a failed share
    await redis.hDel(sharedKey(username), [s.token]);
    console.error(`share comment failed for ${username}: ${err}`);
    return { ok: false, reason: 'could not post the comment' };
  }
};
