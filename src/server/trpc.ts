import { initTRPC } from '@trpc/server';
import { transformer } from '../shared/transformer';
import { Context } from './context';
import { context, reddit } from '@devvit/web/server';
import { countDecrement, countGet, countIncrement } from './core/count';
import { getLeaderboard, submitScore } from './core/leaderboard';
import { updateFlairForDepth } from './core/flair';
import { deleteRoom, getApprovedPool, getTopRooms, submitRoom, voteRoom } from './core/rooms';
import { getRecentTanks, recordTank } from './core/gallery';
import { bankRun, getWallet } from './core/ink';
import { getGhost } from './core/ghosts';
import { getStreak, touchStreak, hasSeenTutorial, markTutorialSeen } from './core/progress';
import { shareRun } from './core/share';
import {
  buyCosmetic,
  equipCosmetic,
  getProfiles,
  getShop,
  reportEmblem,
  saveEmblem,
} from './core/cosmetics';
import { EMBLEM_SIZE } from '../shared/emblem';
import { dateKey, seedForDate } from '../shared/daily';
import { MAX_REPLAY_FRAMES } from '../shared/sim/replay';
import { COSMETIC_SLOTS, type CosmeticSlotId } from '../shared/cosmetics';
import { z } from 'zod';

/**
 * Initialization of tRPC backend
 * Should be done only once per backend!
 */
const t = initTRPC.context<Context>().create({
  transformer,
});

/**
 * Export reusable router and procedure helpers
 * that can be used throughout the router
 */
export const router = t.router;
export const publicProcedure = t.procedure;

export const appRouter = t.router({
  init: t.router({
    get: publicProcedure.query(async () => {
      const [count, username] = await Promise.all([
        countGet(),
        reddit.getCurrentUsername(),
      ]);

      return {
        count,
        postId: context.postId,
        username,
      };
    }),
  }),
  counter: t.router({
    increment: publicProcedure
      .input(z.number().optional())
      .mutation(async ({ input }) => {
        const { postId } = context;
        return {
          count: await countIncrement(input),
          postId,
          type: 'increment',
        };
      }),
    decrement: publicProcedure
      .input(z.number().optional())
      .mutation(async ({ input }) => {
        const { postId } = context;
        return {
          count: await countDecrement(input),
          postId,
          type: 'decrement',
        };
      }),
    get: publicProcedure.query(async () => {
      return await countGet();
    }),
  }),

  /** Daily Doodle: today's shared seed + the player's identity + the live community-room pool. */
  daily: t.router({
    get: publicProcedure.query(async () => {
      const date = dateKey();
      const [username, pool] = await Promise.all([
        reddit.getCurrentUsername(),
        getApprovedPool(),
      ]);
      return { date, seed: seedForDate(date), username: username ?? null, pool };
    }),
  }),

  /**
   * The feed splash card's live data — kept to ONE light query so the inline view stays snappy:
   * today's date, the current top 3, how many doodlers have run today, and the viewer's streak.
   * This is what makes the feed post read differently every day (the Hook, visible before a tap).
   */
  splash: t.router({
    get: publicProcedure.query(async () => {
      const date = dateKey();
      const username = await reddit.getCurrentUsername();
      const [board, streak] = await Promise.all([
        getLeaderboard(date, null, 3),
        username ? getStreak(username) : Promise.resolve({ current: 0, best: 0 }),
      ]);
      return {
        date,
        username: username ?? null,
        top: board.top.map((e) => ({ username: e.username, depth: e.depth, total: e.total })),
        players: board.players,
        streak: streak.current,
      };
    }),
  }),

  /** Community rooms: submit, vote, browse (design §10B). */
  rooms: t.router({
    submit: publicProcedure.input(z.object({ data: z.string().max(400) })).mutation(async ({ input }) => {
      const username = await reddit.getCurrentUsername();
      if (!username) return { ok: false as const, reason: 'sign in to submit' };
      return await submitRoom(username, input.data);
    }),
    vote: publicProcedure
      .input(z.object({ id: z.string(), delta: z.number() }))
      .mutation(async ({ input }) => {
        const username = await reddit.getCurrentUsername();
        if (!username) return { votes: 0, myVote: 0 };
        return await voteRoom(input.id, username, input.delta);
      }),
    top: publicProcedure.query(async () => {
      const username = await reddit.getCurrentUsername();
      const rooms = await getTopRooms(username ?? null);
      // attach each room author's cosmetic look so their signature shows their tank avatar + emblem
      const profiles = await getProfiles(rooms.map((r) => r.author));
      return { rooms, me: username ?? null, profiles };
    }),
    delete: publicProcedure.input(z.object({ id: z.string() })).mutation(async ({ input }) => {
      const username = await reddit.getCurrentUsername();
      if (!username) return { ok: false as const, reason: 'sign in to delete' };
      return await deleteRoom(input.id, username);
    }),
  }),

  /** Leaderboard read + run submission. */
  leaderboard: t.router({
    get: publicProcedure.input(z.string().optional()).query(async ({ input }) => {
      const date = input ?? dateKey();
      const username = await reddit.getCurrentUsername();
      return await getLeaderboard(date, username ?? null);
    }),
    submit: publicProcedure
      .input(
        z.object({
          depth: z.number().int().min(0).max(64),
          seconds: z.number().int().min(0).max(60 * 60 * 6),
          style: z.number().int().min(0),
          won: z.boolean(),
          total: z.number().int().min(0),
          build: z
            .object({
              stats: z.array(z.number().int()).max(8),
              pens: z.array(z.number().int()).max(4),
            })
            .optional(),
        })
      )
      .mutation(async ({ input }) => {
        const date = dateKey();
        const username = await reddit.getCurrentUsername();
        if (!username) return { ok: false as const, rank: 0, players: 0 };
        const { rank, players } = await submitScore(date, username, input);
        await updateFlairForDepth(username, input.depth);
        if (input.build) {
          await recordTank({
            username,
            depth: input.depth,
            won: input.won,
            stats: input.build.stats,
            pens: input.build.pens,
          });
        }
        // the daily streak counts a real Daily run — extend/reset it and report the result.
        const streak = await touchStreak(username);
        return { ok: true as const, rank, players, streak };
      }),
  }),

  /**
   * GHOST REPLAYS: fetch a player's best verified run of the day (stored by bankRun after the
   * server's own re-sim) so the client can replay it deterministically — "watch this run".
   */
  replay: t.router({
    get: publicProcedure
      .input(z.object({ username: z.string().min(1).max(64) }))
      .query(async ({ input }) => {
        return await getGhost(dateKey(), input.username);
      }),
  }),

  /** Per-user progress: the first-run tutorial flag + the daily streak (the come-back-tomorrow hook). */
  progress: t.router({
    get: publicProcedure.query(async () => {
      const username = await reddit.getCurrentUsername();
      if (!username) return { seenTutorial: true, streak: { current: 0, best: 0 } }; // signed-out: no tutorial
      const [seenTutorial, streak] = await Promise.all([
        hasSeenTutorial(username),
        getStreak(username),
      ]);
      return { seenTutorial, streak };
    }),
    seenTutorial: publicProcedure.mutation(async () => {
      const username = await reddit.getCurrentUsername();
      if (username) await markTutorialSeen(username);
      return { ok: true as const };
    }),
  }),

  /** Share a finished run as a Reddit comment on the post (posted as the user; one per run). */
  share: t.router({
    run: publicProcedure
      .input(
        z.object({
          depth: z.number().int().min(0).max(64),
          seconds: z.number().int().min(0).max(60 * 60 * 6),
          won: z.boolean(),
          reachedCover: z.boolean(),
          total: z.number().int().min(0),
          line: z.string().max(200),
          token: z.string().min(1).max(64),
        })
      )
      .mutation(async ({ input }) => {
        const username = await reddit.getCurrentUsername();
        if (!username) return { ok: false as const, reason: 'sign in to share' };
        return await shareRun(username, input);
      }),
  }),

  /** The Gallery wall of fallen doodlers' tanks (design §7.11). */
  gallery: t.router({
    tanks: publicProcedure.query(async () => {
      return await getRecentTanks();
    }),
  }),

  /**
   * INK AMMO — the cosmetic currency. `bank` is server-authoritative: it re-simulates the submitted
   * run (seed + input replay) and recomputes the ink from the replayed kill counts × style. The client
   * never sends an ink amount. `wallet` reads the balance.
   */
  ink: t.router({
    wallet: publicProcedure.query(async () => {
      const username = await reddit.getCurrentUsername();
      if (!username) return { balance: 0 };
      return { balance: await getWallet(username) };
    }),
    bank: publicProcedure
      .input(
        z.object({
          // an RLE replay is far shorter than the raw frame count; cap generously to bound work.
          replay: z.string().max(MAX_REPLAY_FRAMES * 24),
          pool: z
            .array(z.object({ author: z.string().max(64), data: z.string().max(400) }))
            .max(64)
            .default([]),
        })
      )
      .mutation(async ({ input }) => {
        const username = await reddit.getCurrentUsername();
        if (!username) return { ok: false as const, reason: 'sign in to bank ink' };
        return await bankRun(username, input.replay, input.pool);
      }),

    /** The stationery-stall shop snapshot: balance + owned + equipped loadout. */
    shop: publicProcedure.query(async () => {
      const username = await reddit.getCurrentUsername();
      if (!username) return null; // signed-out: the UI shows a sign-in prompt
      return await getShop(username);
    }),

    /** Buy a cosmetic (server validates ink + ownership, debits atomically). */
    buy: publicProcedure.input(z.object({ id: z.string().max(48) })).mutation(async ({ input }) => {
      const username = await reddit.getCurrentUsername();
      if (!username) return { ok: false as const, reason: 'sign in to shop' };
      return await buyCosmetic(username, input.id);
    }),

    /** Equip an owned cosmetic into its slot (server validates ownership + slot). */
    equip: publicProcedure
      .input(z.object({ slot: z.enum(COSMETIC_SLOTS as [string, ...string[]]), id: z.string().max(48) }))
      .mutation(async ({ input }) => {
        const username = await reddit.getCurrentUsername();
        if (!username) return { ok: false as const, reason: 'sign in to equip' };
        return await equipCosmetic(username, input.slot as CosmeticSlotId, input.id);
      }),

    /** Save the player's drawn emblem (validated low-res N×N grid). */
    saveEmblem: publicProcedure
      .input(z.object({ data: z.string().length(EMBLEM_SIZE * EMBLEM_SIZE) }))
      .mutation(async ({ input }) => {
        const username = await reddit.getCurrentUsername();
        if (!username) return { ok: false as const, reason: 'sign in to save an emblem' };
        return await saveEmblem(username, input.data);
      }),

    /** Report another player's drawn emblem (light moderation — clears it). */
    reportEmblem: publicProcedure
      .input(z.object({ user: z.string().max(64) }))
      .mutation(async ({ input }) => {
        const me = await reddit.getCurrentUsername();
        if (!me) return { ok: false as const };
        return await reportEmblem(input.user);
      }),
  }),
});

export type AppRouter = typeof appRouter;
