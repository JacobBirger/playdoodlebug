/**
 * The player tank and enemy doodles — PORTED from the demo's drawTank()/drawFoe().
 * The player is crisp ballpoint navy; damage is rendered diegetically as crumple scribbles across
 * the hull (no abstract hearts). Enemies are looser, sketchier, angrier — the visual opposite.
 */
import { PALETTE } from '../../shared/palette';
import { FoeKind, Stat, type Foe } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';

/**
 * Draw the "kid logic" doodle for each passive stat directly onto the hull (design §4: build =
 * visible identity). All drawn in hull-local space (already translated+rotated), so a screenshot of
 * the tank tells the whole build at a glance — and is shareable.
 */
const drawStatDoodles = (ctx: CanvasRenderingContext2D, b: Boil, stats: number[]): void => {
  // MOVE SPEED — racing stripes down the hull
  const speed = stats[Stat.MoveSpeed] ?? 0;
  if (speed > 0) {
    ctx.strokeStyle = PALETTE.margin;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < Math.min(speed, 3); i++) {
      const yy = -4 + i * 4;
      wline(ctx, b, -12, yy, 12, yy, 1);
    }
  }
  // FIRE RATE — a little mechanical-pencil click mark on the right shoulder
  if ((stats[Stat.FireRate] ?? 0) > 0) {
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.4;
    wline(ctx, b, 9, -8, 13, -12, 1);
    wline(ctx, b, 13, -12, 12, -8, 1);
  }
  // SHOT SPEED — a sharpened tip drawn ahead of the hull
  if ((stats[Stat.ShotSpeed] ?? 0) > 0) {
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.6;
    wline(ctx, b, 13, -3, 18, 0, 1);
    wline(ctx, b, 13, 3, 18, 0, 1);
  }
  // RANGE — a ruler stuck to the side, ticked
  if ((stats[Stat.Range] ?? 0) > 0) {
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.2;
    wline(ctx, b, -12, 11, 12, 11, 1);
    for (let tx = -10; tx <= 10; tx += 5) wline(ctx, b, tx, 9, tx, 11, 0.6);
  }
  // BOUNCE — the signature: a protractor arc over the turret base
  const bounce = stats[Stat.Bounce] ?? 0;
  if (bounce > 0) {
    ctx.strokeStyle = PALETTE.margin;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 11, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  // CLIP SIZE — extra lead stacked on the hull (little dots)
  const clip = stats[Stat.ClipSize] ?? 0;
  if (clip > 0) {
    ctx.fillStyle = PALETTE.ink;
    for (let i = 0; i < Math.min(clip, 3); i++) {
      ctx.beginPath();
      ctx.arc(-9 + i * 4, -7, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // RELOAD — a little sharpener crank on the back-left corner
  if ((stats[Stat.Reload] ?? 0) > 0) {
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.4;
    wline(ctx, b, -13, 6, -16, 9, 1);
    wline(ctx, b, -16, 9, -13, 9, 1);
  }
};

/** crumple = (startHp - hp): 0 crisp .. higher = more damage scribbles across the hull. */
export const drawTank = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  x: number,
  y: number,
  bodyAng: number,
  turAng: number,
  col: string,
  crumple: number,
  stats: number[]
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
  // build identity — the stat doodles drawn onto the hull
  drawStatDoodles(ctx, b, stats);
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

/**
 * Enemy doodles, distinct per kind so the roster reads at a glance (design §8). All looser/sketchier
 * than the player. Drawn in green ballpoint; pushpins flash a shield ring while invulnerable.
 */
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
  ctx.strokeStyle = PALETTE.ink;

  switch (f.kind) {
    case FoeKind.Spiral: {
      // a bursting star turret
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        wline(ctx, b, 0, 0, Math.cos(a) * 15, Math.sin(a) * 15, 1.4);
      }
      break;
    }
    case FoeKind.Plane: {
      // a paper airplane triangle
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-11, -9);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-11, 9);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.8;
      wline(ctx, b, 15, 0, -6, 0, 1.4);
      break;
    }
    case FoeKind.Pushpin: {
      // a pin head; ring while shielded
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      wcircle(ctx, b, 0, 0, 9, 1.2);
      if (f.shielded) {
        ctx.strokeStyle = PALETTE.graphite;
        ctx.globalAlpha = 0.6;
        wcircle(ctx, b, 0, 0, 15, 2);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case FoeKind.Eraser: {
      // an angry rubber eraser: worn pink body, a grey graphite-smudged end it rubs with, googly
      // eyes + a scowl so it reads as a hostile doodle, not furniture. Wobbles as it hunts.
      const wob = Math.sin(f.phase + f.x * 0.05) * 1.5;
      ctx.fillStyle = '#d98a96';
      ctx.fillRect(-13, -8 + wob, 26, 16);
      // the smudged "rubbing" end
      ctx.fillStyle = '#7d6f6a';
      ctx.fillRect(9, -8 + wob, 4, 16);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      wrect(ctx, b, -13, -8 + wob, 26, 16, 2);
      // worn shading lines
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.2;
      wline(ctx, b, -9, -2 + wob, 6, -2 + wob, 1);
      ctx.globalAlpha = 1;
      // angry face
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(-5, -1 + wob, 1.8, 0, Math.PI * 2);
      ctx.arc(1, -1 + wob, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.6;
      wline(ctx, b, -7, -5 + wob, -3, -3 + wob, 1); // angry brow
      wline(ctx, b, 3, -3 + wob, -1, -5 + wob, 1);
      wline(ctx, b, -5, 4 + wob, 1, 4 + wob, 1); // frown
      break;
    }
    case FoeKind.Doodlebug: {
      // a little V-1 buzzbomb: fat fuselage + stubby wings + a tail fin. Diving (f.fire<=0) it
      // tilts forward and shows motion lines; hovering it wobbles with little buzz ticks.
      const diving = f.fire <= 0;
      ctx.fillStyle = '#3a3a3a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      wrect(ctx, b, -13, -6, 26, 12, 1.6);
      ctx.fillStyle = PALETTE.foe;
      ctx.fillRect(-2, -11, 4, 22); // wings
      wline(ctx, b, -13, 0, -18, 0, 1.2); // tail
      wline(ctx, b, -18, -4, -18, 4, 1.2); // fin
      if (diving) {
        ctx.strokeStyle = PALETTE.margin;
        ctx.globalAlpha = 0.7;
        wline(ctx, b, -20, -3, -26, -3, 1);
        wline(ctx, b, -20, 3, -26, 3, 1);
        ctx.globalAlpha = 1;
      } else {
        // buzz ticks
        ctx.strokeStyle = PALETTE.graphite;
        ctx.globalAlpha = 0.6;
        wline(ctx, b, 13, -7, 17, -9, 0.8);
        wline(ctx, b, 13, 7, 17, 9, 0.8);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case FoeKind.Spitwad:
    case FoeKind.Scribble:
    default: {
      // the baseline scribble-tank silhouette
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(-12, -9);
      ctx.lineTo(13, -7);
      ctx.lineTo(12, 9);
      ctx.lineTo(-13, 8);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      wrect(ctx, b, -12, -9, 25, 18, 2.4);
      wline(ctx, b, -12, 0, 13, 0, 2.6); // angry scribble
      break;
    }
  }
  ctx.restore();

  // a turret line aiming at the player (skip for plane/eraser which don't shoot turrets)
  if (f.kind !== FoeKind.Plane && f.kind !== FoeKind.Eraser && f.kind !== FoeKind.Doodlebug) {
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    const a = Math.atan2(aimAtY - f.y, aimAtX - f.x);
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(a);
    wline(ctx, b, 0, 0, 16, 0, 1.2);
    ctx.restore();
  }
};
