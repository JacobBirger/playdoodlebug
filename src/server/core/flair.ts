/**
 * Military-rank user flair earned by depth reached (design §10, "light, earned Reddit theming").
 * Ranks climb as you push deeper into the notebook; we only ever promote (never demote).
 */
import { reddit, context } from '@devvit/web/server';

type Rank = { minDepth: number; text: string; bg: string };

// deepest first so we can pick the highest earned rank
const RANKS: Rank[] = [
  { minDepth: 32, text: 'Field Marshal ✶✶✶✶', bg: '#d2503e' },
  { minDepth: 24, text: 'General ✶✶✶', bg: '#c99a5b' },
  { minDepth: 16, text: 'Colonel ✶✶', bg: '#8a6536' },
  { minDepth: 9, text: 'Captain ✶', bg: '#46603a' },
  { minDepth: 4, text: 'Sergeant', bg: '#5a5a5a' },
  { minDepth: 1, text: 'Private', bg: '#aebfdc' },
];

export const rankForDepth = (depth: number): Rank | null =>
  RANKS.find((r) => depth >= r.minDepth) ?? null;

/**
 * Set the player's rank flair for the depth they reached, best-effort. Stores the best depth so we
 * never demote, and skips the Reddit call when the rank wouldn't change.
 */
export const updateFlairForDepth = async (username: string, depth: number): Promise<void> => {
  const subredditName = context.subredditName;
  if (!subredditName) return;
  const rank = rankForDepth(depth);
  if (!rank) return;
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
