import { initTRPC } from '@trpc/server';
import { transformer } from '../shared/transformer';
import { Context } from './context';
import { context, reddit } from '@devvit/web/server';
import { countDecrement, countGet, countIncrement } from './core/count';
import { getLeaderboard, submitScore } from './core/leaderboard';
import { updateFlairForDepth } from './core/flair';
import { deleteRoom, getApprovedPool, getTopRooms, submitRoom, voteRoom } from './core/rooms';
import { getRecentTanks, recordTank } from './core/gallery';
import { dateKey, seedForDate } from '../shared/daily';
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
      return { rooms, me: username ?? null };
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
        return { ok: true as const, rank, players };
      }),
  }),

  /** The Gallery wall of fallen doodlers' tanks (design §7.11). */
  gallery: t.router({
    tanks: publicProcedure.query(async () => {
      return await getRecentTanks();
    }),
  }),
});

export type AppRouter = typeof appRouter;
