/**
 * INK AMMO wallet — server-authoritative. The wallet is written ONLY here, and only after the server
 * re-simulates a run from its replay (seed + every Input) and recomputes the ink itself. The client's
 * claimed amounts are never trusted; this is the anti-cheat boundary for the competitive economy.
 *
 * Keyed by Reddit username (matching leaderboard/rooms/gallery — see INK-PLAN Q3).
 *   ink:wallet:{username}        → integer balance (INCRBY)
 *   ink:banked:{username}        → hash of replay-hash → "1" (idempotency: a run banks exactly once).
 *     Uses hSetNX (atomic set-if-absent) because Devvit's Redis exposes hashes, not sets.
 */
import { redis } from '@devvit/web/server';
import { createGame } from '../../shared/sim/state';
import { update } from '../../shared/sim/update';
import { decodeReplay, MAX_REPLAY_FRAMES } from '../../shared/sim/replay';
import { runInkFromState } from '../../shared/sim/ink';
import { computeScore } from '../../shared/sim/score';
import { Mode, Phase } from '../../shared/sim/types';
import type { BankRunResult, ReplayPoolRoom } from '../../shared/ink';
import { dateKey } from '../../shared/daily';
import { markReachedCover } from './cover';
import { setReachedCoverFlair } from './flair';
import { saveGhost } from './ghosts';

const walletKey = (username: string): string => `ink:wallet:${username}`;
const bankedKey = (username: string): string => `ink:banked:${username}`;

export const getWallet = async (username: string): Promise<number> => {
  const raw = await redis.get(walletKey(username));
  const n = raw ? Number(raw) : 0;
  return Number.isFinite(n) ? n : 0;
};

/** A cheap stable hash of the replay string — the idempotency token so one run banks exactly once. */
const hashReplay = (replay: string): string => {
  let h = 2166136261 >>> 0; // FNV-1a
  for (let i = 0; i < replay.length; i++) {
    h ^= replay.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36) + ':' + replay.length.toString(36);
};

/**
 * Re-simulate a run from its replay and bank the recomputed ink to `username`'s wallet. Returns the
 * earned amount + new balance. Idempotent: the same replay won't bank twice (a player replays the
 * Daily unlimited times, but each distinct run banks once).
 */
export const bankRun = async (
  username: string,
  replay: string,
  pool: ReplayPoolRoom[]
): Promise<BankRunResult> => {
  if (!replay) return { ok: false, reason: 'no replay (run could not be verified)' };

  let decoded;
  try {
    decoded = decodeReplay(replay);
  } catch {
    return { ok: false, reason: 'malformed replay' };
  }
  if (decoded.inputs.length === 0) return { ok: false, reason: 'empty run' };
  if (decoded.inputs.length > MAX_REPLAY_FRAMES) return { ok: false, reason: 'run too long' };

  // idempotency: claim this run's hash atomically. hSetNX returns 0 if it was already banked.
  const token = hashReplay(replay);
  const claimed = await redis.hSetNX(bankedKey(username), token, '1');
  if (claimed === 0) {
    // already banked this exact run — the badge (if any) was set on the first bank. Report it again so
    // the client can reflect it without re-crediting ink.
    return {
      ok: true,
      earned: 0,
      balance: await getWallet(username),
      alreadyBanked: true,
      reachedCover: false,
    };
  }
  // keep the banked-runs hash from growing forever; it only needs to outlive plausible re-submits
  await redis.expire(bankedKey(username), 60 * 60 * 24 * 3);

  // re-simulate. Infinite injects no community rooms; Daily replays with the pool the client played.
  const replayPool = decoded.mode === Mode.Infinite ? [] : pool;
  const game = createGame(
    decoded.seed,
    decoded.cols,
    decoded.rows,
    decoded.cell,
    replayPool,
    decoded.mode
  );
  for (const input of decoded.inputs) update(game, input);

  // the ink is computed from the REPLAYED state's kill counts × style — never from the client.
  const earned = runInkFromState(game.state);

  // ENDGAME: "reached The Cover" is read from the REPLAYED state (cleared = reached it AND won) — never
  // the client. Daily only (Infinite has no leaderboard/badge); persisted as today's daily badge.
  const reachedCover =
    decoded.mode === Mode.Daily &&
    game.state.reachedCover &&
    game.state.phase === Phase.Won;
  if (reachedCover) {
    await markReachedCover(dateKey(), username);
    await setReachedCoverFlair(username); // the Cover flair outranks the rank flair (see flair.ts)
  }

  // GHOST: keep the player's best VERIFIED Daily run of the day watchable from the leaderboard.
  // The total comes from the re-simulated state (never the client), so a stored ghost is by
  // construction a legitimate run. Best-effort — a ghost failure must never block the bank.
  if (decoded.mode === Mode.Daily) {
    const total = computeScore(game.state, game.state.phase === Phase.Won).total;
    await saveGhost(dateKey(), username, total, replay, replayPool).catch(() => {});
  }

  // bank it (atomic incr)
  const balance = await redis.incrBy(walletKey(username), earned);

  return { ok: true, earned, balance, alreadyBanked: false, reachedCover };
};
