/**
 * Military-rank user flair earned by depth reached (design §10, "light, earned Reddit theming").
 * Ranks climb as you push deeper into the notebook; we only ever promote (never demote).
 */
import { reddit, context } from '@devvit/web/server';
import { dateKey } from '../../shared/daily';
import { getReachedCover } from './cover';

type Rank = { minDepth: number; text: string; bg: string };

// deepest first so we can pick the highest earned rank. Thresholds track the per-floor cumulative
// depth of the 5/6/6/7 ramp (floors clear at depth 5 / 11 / 17 / 24), so the top rank = a full clear.
const RANKS: Rank[] = [
  { minDepth: 24, text: 'Field Marshal ✶✶✶✶', bg: '#d2503e' },
  { minDepth: 17, text: 'General ✶✶✶', bg: '#c99a5b' },
  { minDepth: 11, text: 'Colonel ✶✶', bg: '#8a6536' },
  { minDepth: 7, text: 'Captain ✶', bg: '#46603a' },
  { minDepth: 3, text: 'Sergeant', bg: '#5a5a5a' },
  { minDepth: 1, text: 'Private', bg: '#aebfdc' },
];

export const rankForDepth = (depth: number): Rank | null =>
  RANKS.find((r) => depth >= r.minDepth) ?? null;

/**
 * ENDGAME — set the player's flair to mark they reached THE COVER (server-validated in bankRun, never
 * client-claimed). This is the top achievement, so it takes precedence over the rank flair: a starred
 * "✸ Reached The Cover" badge. Best-effort, like the rank flair.
 */
export const setReachedCoverFlair = async (username: string): Promise<void> => {
  const subredditName = context.subredditName;
  if (!subredditName) return;
  try {
    await reddit.setUserFlair({
      subredditName,
      username,
      text: '✸ Reached The Cover',
      backgroundColor: '#d2503e', // margin red — the Cover/Student colour
      textColor: 'light',
    });
  } catch (err) {
    console.error(`cover flair update failed for ${username}: ${err}`);
  }
};

/**
 * Set the player's rank flair for the depth they reached, best-effort. Stores the best depth so we
 * never demote, and skips the Reddit call when the rank wouldn't change.
 */
export const updateFlairForDepth = async (username: string, depth: number): Promise<void> => {
  const subredditName = context.subredditName;
  if (!subredditName) return;
  const rank = rankForDepth(depth);
  if (!rank) return;
  // ENDGAME: the Cover badge outranks any depth flair — if the player reached The Cover today (the
  // server-validated badge), don't overwrite it with a rank. (bankRun sets the Cover flair.)
  try {
    const cover = await getReachedCover(dateKey(), [username]);
    if (cover.has(username)) return;
  } catch {
    /* badge read failed — fall through and set the rank flair as normal */
  }
  try {
    await reddit.setUserFlair({
      subredditName,
      username,
      text: rank.text,
      backgroundColor: rank.bg,
      textColor: 'light',
    });
  } catch (err) {
    // flair can fail (permissions, deleted user) — never block score submission on it
    console.error(`flair update failed for ${username}: ${err}`);
  }
};
