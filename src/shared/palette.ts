/**
 * The Aesthetic Contract palette — single source of truth for every colour in the game.
 * Hand-drawn ballpoint doodles on aged graph paper. No colour appears anywhere outside this list.
 * Shared (not client) so the room editor / server-side validation can reason about cell colours too.
 */
export const PALETTE = {
  paper: '#f3efe1', // aged notebook cream
  grid: '#aebfdc', // printed graph blue
  gridStrong: '#8fa3c9',
  margin: '#d2503e', // red margin rule
  ink: '#1f2a52', // ballpoint navy — the player
  graphite: '#5a5a5a', // pencil
  board: '#c99a5b', // cardboard
  boardLine: '#8a6536',
  tape: '#d8d2b6', // masking tape (steel)
  scorch: '#e2622a',
  foe: '#46603a', // army-doodle green
  crimson: '#8c1d2c', // dark Harvard red — the RED TANK enemy
  laser: '#ff3b30', // bright laser-pointer red — the LASER POINTER beam & enemy marks
  coal: '#1a1a1a', // near-black ballpoint — the BLACK TANK enemy
} as const;

export type PaletteKey = keyof typeof PALETTE;
