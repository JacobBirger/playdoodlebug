/**
 * Hand-drawn "doodle" rendering primitives — PORTED from doodlebug-demo.html.
 *
 * The signature technique is the "boil": every stroke re-jitters a few times per second so the
 * lines look alive, as if redrawn by a restless hand. We respect prefers-reduced-motion by freezing
 * the boil seed (set `reduced: true`).
 *
 * These functions only ever READ sim state and draw — they never mutate game state. Keeping the
 * boil state on a small `Boil` object (rather than module globals like the demo) lets the caller
 * own the animation clock and keeps this module free of hidden state.
 */

export type Boil = {
  /** advancing each frame; render reads it to drive the wobble */
  frame: number;
  /** the seed the wobble samples — only updated every few frames, or frozen when reduced-motion */
  seed: number;
  reduced: boolean;
};

export const makeBoil = (reduced: boolean): Boil => ({ frame: 0, seed: 0, reduced });

/** Advance the boil clock. Call once per rendered frame. */
export const tickBoil = (b: Boil): void => {
  b.frame++;
  // ~8 re-jitters/sec at 60fps; frozen under reduced-motion so the page stops shimmering.
  if (!b.reduced && b.frame % 7 === 0) b.seed = b.frame;
};

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** wobble offset for a coordinate, slowly shifting with the boil seed (paper "boil"). */
export const wob = (b: Boil, seed: number): number => hash(seed + b.seed) * 2 - 1;

/** A hand-drawn line: split into segments and jitter the joints. */
export const wline = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  amp = 1.6
): void => {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const segs = Math.max(1, Math.round(len / 26));
  ctx.beginPath();
  ctx.moveTo(x1 + wob(b, x1 + y1) * amp, y1 + wob(b, x1 - y1) * amp);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    const s = x * 0.7 + y * 1.3 + i * 11;
    ctx.lineTo(x + wob(b, s) * amp, y + wob(b, s + 5) * amp);
  }
  ctx.stroke();
};

export const wrect = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  x: number,
  y: number,
  w: number,
  h: number,
  amp = 1.6
): void => {
  wline(ctx, b, x, y, x + w, y, amp);
  wline(ctx, b, x + w, y, x + w, y + h, amp);
  wline(ctx, b, x + w, y + h, x, y + h, amp);
  wline(ctx, b, x, y + h, x, y, amp);
};

export const wcircle = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  cx: number,
  cy: number,
  r: number,
  amp = 1.4
): void => {
  const n = 14;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r + wob(b, cx + cy + i * 7) * amp;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.stroke();
};
