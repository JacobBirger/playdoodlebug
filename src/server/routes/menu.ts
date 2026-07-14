import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { createPost } from '../core/post';
import { approvePendingRooms } from '../core/rooms';

export const menu = new Hono();

/** MOD ACTION: push every pending community room into the live pool (pool warm-up / curation). */
menu.post('/rooms-approve-pending', async (c) => {
  try {
    const n = await approvePendingRooms();
    return c.json<UiResponse>(
      {
        showToast:
          n > 0 ? `approved ${n} pending room${n === 1 ? '' : 's'} into rotation` : 'no pending rooms',
      },
      200
    );
  } catch (error) {
    console.error(`Error approving rooms: ${error}`);
    return c.json<UiResponse>({ showToast: 'failed to approve rooms' }, 400);
  }
});

menu.post('/post-create', async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});
