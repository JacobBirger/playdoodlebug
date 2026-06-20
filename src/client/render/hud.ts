/**
 * HUD + overlays — PORTED from the demo's drawHUD()/drawTitle()/drawGameOver().
 * The HUD speaks the game's voice: "armour" as crumpling tank icons (diegetic health), the current
 * pen named in its colour, and a room counter. Overlays are quiet and disciplined per the contract.
 */
import { PALETTE } from '../../shared/palette';
import { PENS } from '../../shared/sim/constants';
import { PenId, type GameState } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wline } from './doodle';

export const drawHUD = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState): void => {
  const p = s.player;
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.ink;

  // health = a row of tank icons that crumple as you lose hp
  ctx.font = '16px "Patrick Hand"';
  ctx.fillText('armour:', 12, 24);
  for (let i = 0; i < 3; i++) {
    const on = i < p.hp;
    ctx.save();
    ctx.translate(86 + i * 26, 19);
    ctx.globalAlpha = on ? 1 : 0.25;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(-8, -6, 16, 12);
    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = 1;
    ctx.strokeRect(-8, -6, 16, 12);
    if (!on) {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      wline(ctx, b, -8, -6, 8, 6, 2);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // current pen + its trait
  const g = PENS[p.gun];
  ctx.fillStyle = g.col === 'graphite' ? PALETTE.graphite : PALETTE.scorch;
  ctx.font = '18px "Gloria Hallelujah"';
  ctx.fillText(g.name, 12, 50);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '13px "Patrick Hand"';
  ctx.fillText(p.gun === PenId.Pencil ? `ricochet ×${g.bounces}` : g.blurb, 12, 68);
  ctx.fillText('[Q] swap pen', 12, 84);

  // room + foe counter, top-right
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '16px "Patrick Hand"';
  ctx.fillText('room ' + (s.room + 1), s.cols * s.cell - 12, 24);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '12px "Patrick Hand"';
  ctx.fillText('foes left: ' + s.foes.length, s.cols * s.cell - 12, 42);
  ctx.textAlign = 'left';
};

export const drawTitle = (ctx: CanvasRenderingContext2D, w: number, h: number): void => {
  ctx.fillStyle = 'rgba(243,239,225,.78)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '52px "Gloria Hallelujah"';
  ctx.fillText('DOODLEBUG', w / 2, h / 2 - 40);
  ctx.font = '17px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  ctx.fillText('a war doodled in the margins', w / 2, h / 2 - 8);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '18px "Patrick Hand"';
  ctx.fillText('WASD / arrows — drive      mouse — aim      click / space — fire', w / 2, h / 2 + 30);
  ctx.fillText('Q — swap pen     clear the room, find the tear, repeat', w / 2, h / 2 + 54);
  ctx.fillStyle = PALETTE.margin;
  ctx.font = '16px "Gloria Hallelujah"';
  ctx.fillText('press anything to begin', w / 2, h / 2 + 96);
  ctx.textAlign = 'left';
};

export const drawGameOver = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  room: number
): void => {
  ctx.fillStyle = 'rgba(243,239,225,.8)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.margin;
  ctx.font = '46px "Gloria Hallelujah"';
  ctx.fillText('crumpled.', w / 2, h / 2 - 10);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '18px "Patrick Hand"';
  ctx.fillText(
    'you reached room ' + (room + 1) + '   —   press R to flatten out and try again',
    w / 2,
    h / 2 + 26
  );
  ctx.textAlign = 'left';
};
