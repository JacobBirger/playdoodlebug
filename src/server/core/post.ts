import { reddit } from '@devvit/web/server';
import { dateKey } from '../../shared/daily';

/** A manually-created post (menu action / app install). */
export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'DOODLEBUG — a war doodled in the margins',
  });
};

/** The scheduled Daily Doodle post: one dated, shared run for everyone that day. */
export const createDailyPost = async () => {
  const date = dateKey();
  return await reddit.submitCustomPost({
    title: `DOODLEBUG — Daily Doodle for ${date}`,
  });
};
