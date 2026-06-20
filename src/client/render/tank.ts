/**
 * The player tank and enemy doodles — PORTED from the demo's drawTank()/drawFoe().
 * The player is crisp ballpoint navy; damage is rendered diegetically as crumple scribbles across
 * the hull (no abstract hearts). Enemies are looser, sketchier, angrier — the visual opposite.
 */
import { PALETTE } from '../../shared/palette';
import type { Foe } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';

/** crumple = (startHp - hp): 0 crisp .. higher = more damage scribbles across the hull. */
export const drawTank = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  x: number,
  y: number,
  bodyAng: number,
  turAng: number,
  col: string,
  crumple: number
): void => {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bodyAng);
  // treads
  ctx.fillStyle = '#3a3a3a';
  for (const sy of [-12, 8]) ctx.fillRect(-15, sy, 30, 6);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  for (const sy of [-12, 8]) wrect(ctx, b, -15, sy, 30, 6, 1);
  // hull
  ctx.fillStyle = col;
  ctx.fillRect(-13, -10, 26, 20);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.ink;
  wrect(ctx, b, -13, -10, 26, 20, 1.6);
  // crumple scribbles as it takes damage
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.8;
  for (let i = 0; i < crumple; i++) {
    wline(ctx, b, -12 + i * 3, -9 + i * 2, 12 - i * 2, 9 - i, 2.4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // turret (drawn in world space so it aims at the cursor independent of the hull)
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turAng);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 4;
  wline(ctx, b, 0, 0, 20, 0, 1.2);
  ctx.restore();

  ctx.lineWidth = 2;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  wcircle(ctx, b, x, y, 7, 1);
};

export const drawFoe = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  f: Foe,
  aimAtX: number,
  aimAtY: number
): void => {
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(f.ang);
  ctx.fillStyle = PALETTE.foe;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(-12, -9);
  ctx.lineTo(13, -7);
  ctx.lineTo(12, 9);
  ctx.lineTo(-13, 8);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  wrect(ctx, b, -12, -9, 25, 18, 2.4);
  wline(ctx, b, -12, 0, 13, 0, 2.6); // angry scribble
  ctx.restore();

  // its turret aims at the player
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 3;
  const a = Math.atan2(aimAtY - f.y, aimAtX - f.x);
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.rotate(a);
  wline(ctx, b, 0, 0, 16, 0, 1.2);
  ctx.restore();
};
