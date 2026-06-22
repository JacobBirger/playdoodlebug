/**
 * Player-drawn emblem model (Ink Ammo, Phase 5). A tiny low-res doodle pad — the player paints an
 * N×N grid of palette colours, stored compactly in Redis (`ink:emblem:{username}`) and rendered as the
 * insignia decal on the hull (and, Phase 6, on their leaderboard avatar / gallery pin / room signature).
 *
 * The LOW-RES constraint IS the first line of moderation (you can't draw anything legible-offensive at
 * 8×8); a report path (server) is the second. Kept in /shared so the pad (client), the validator
 * (both), and the renderer (client) all agree. Reuses the room-editor's cell-paint idea, not its grid.
 */

/** Emblem pad size — deliberately tiny (low-res constraint). 8×8 = 64 cells. */
export const EMBLEM_SIZE = 8;

/**
 * The palette an emblem cell may use. Index 0 is "empty" (transparent); 1..N are PALETTE keys. Stored
 * as a single base-36-ish char per cell, so an emblem is a compact fixed-length string. APPEND-ONLY:
 * these indices are serialized into Redis — never renumber, only add.
 */
export const EMBLEM_COLORS: readonly string[] = [
  'empty', // 0 — transparent
  'ink', // 1
  'margin', // 2 — red
  'scorch', // 3 — orange
  'foe', // 4 — green
  'crimson', // 5 — dark red
  'graphite', // 6 — pencil grey
  'board', // 7 — cardboard tan
  'coal', // 8 — near-black
  'paper', // 9 — cream (to "erase" over a colour as a light mark)
];

const CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const colorChar = (idx: number): string => CHARS[idx] ?? '0';
const charColor = (ch: string): number => {
  const i = CHARS.indexOf(ch);
  return i >= 0 && i < EMBLEM_COLORS.length ? i : 0;
};

/** An emblem grid: `cells[y][x]` is an index into EMBLEM_COLORS (0 = empty). */
export type Emblem = { cells: number[][] };

export const emptyEmblem = (): Emblem => ({
  cells: Array.from({ length: EMBLEM_SIZE }, () => Array<number>(EMBLEM_SIZE).fill(0)),
});

/** Serialize to a fixed-length string: row-major chars, rows joined by nothing (size is canonical). */
export const serializeEmblem = (e: Emblem): string =>
  e.cells.map((row) => row.map((c) => colorChar(c)).join('')).join('');

/** Parse a serialized emblem, clamping to the canonical size + valid colour range (defends bad input). */
export const deserializeEmblem = (data: string): Emblem => {
  const e = emptyEmblem();
  for (let y = 0; y < EMBLEM_SIZE; y++) {
    for (let x = 0; x < EMBLEM_SIZE; x++) {
      const ch = data[y * EMBLEM_SIZE + x];
      if (ch) e.cells[y]![x] = charColor(ch);
    }
  }
  return e;
};

/** Is this a syntactically valid, non-empty emblem string of the canonical size? */
export const isValidEmblemData = (data: string): boolean => {
  if (typeof data !== 'string' || data.length !== EMBLEM_SIZE * EMBLEM_SIZE) return false;
  let painted = 0;
  for (const ch of data) {
    const i = CHARS.indexOf(ch);
    if (i < 0 || i >= EMBLEM_COLORS.length) return false;
    if (i !== 0) painted++;
  }
  return painted > 0; // must have at least one painted cell
};

/** The PALETTE key for a cell colour index (or null for empty) — the renderer maps it to a hex. */
export const emblemCellColorKey = (idx: number): string | null => {
  if (idx <= 0 || idx >= EMBLEM_COLORS.length) return null;
  return EMBLEM_COLORS[idx] ?? null;
};
