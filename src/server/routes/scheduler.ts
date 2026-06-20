/**
 * Scheduled-task endpoints. The `daily` task (cron in devvit.json) fires at midnight UTC and creates
 * that day's Daily Doodle post — the post in the feed that *is* today's shared run (design §10A).
 */
import { Hono } from 'hono';
import { createDailyPost } from '../core/post';

export const scheduler = new Hono();

scheduler.post('/daily', async (c) => {
  try {
    const post = await createDailyPost();
    return c.json({ status: 'success', postId: post.id }, 200);
  } catch (error) {
    console.error(`Error creating daily post: ${error}`);
    return c.json({ status: 'error' }, 400);
  }
});
