/**
 * Frame orchestrator: draws the whole scene from sim state, in painter's order. Reads only — never
 * mutates the sim. Layer order ported from the demo's render().
 */
import { PALETTE } from '../../shared/palette';
import type { GameState } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wcircle } from './doodle';
import { Phase } from '../../shared/sim/types';
import { drawPaper } from './paper';
import { drawWalls } from './walls';
import { drawFoe, drawTank } from './tank';
import { drawBoss } from './boss';
import {
  drawHUD,
  drawGameOver,
  drawTitle,
  drawBarracks,
  drawWon,
  drawFloorIntro,
  drawRoomCredit,
} from './hud';
import { PLAYER, FLOOR_INTRO_FRAMES } from '../../shared/sim/constants';

const partColor = (key: string): string => {
  switch (key) {
    case 'ink':
      return PALETTE.ink;
    case 'foe':
      return PALETTE.foe;
    case 'board':
      return PALETTE.board;
    case 'boardLine':
      return PALETTE.boardLine;
    default:
      return PALETTE.graphite;
  }
};

export type SceneFlags = {
  started: boolean;
  /** when true, the canvas skips its own Dead/Won text (a richer React overlay handles it) */
  suppressEndText?: boolean;
};

export const renderScene = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  s: GameState,
  flags: SceneFlags
): void => {
  const w = s.cols * s.cell;
  const h = s.rows * s.cell;

  drawPaper(ctx, b, { cell: s.cell, w, h, surface: s.surface, frame: b.frame });
  drawWalls(ctx, b, s);

  // exit tear
  if (s.exit) {
    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    const pulse = 1 + Math.sin(b.frame * 0.12) * 0.12;
    ctx.fillStyle = 'rgba(20,25,50,.10)';
    ctx.beginPath();
    ctx.arc(s.exit.x, s.exit.y, s.exit.r * pulse, 0, Math.PI * 2);
    ctx.fill();
    wcircle(ctx, b, s.exit.x, s.exit.y, s.exit.r * pulse, 3.5);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '14px "Patrick Hand"';
    ctx.textAlign = 'center';
    ctx.fillText('tear →', s.exit.x, s.exit.y - s.exit.r - 6);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  // ink pools (area denial — black out the ground; drawn under bullets/foes)
  for (const pool of s.inkPools) {
    const fade = Math.min(1, pool.life / 60) * 0.6;
    ctx.globalAlpha = fade;
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(pool.x, pool.y, pool.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // flames
  for (const fl of s.flames) {
    ctx.globalAlpha = Math.min(1, fl.life / 16);
    ctx.fillStyle = PALETTE.scorch;
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, 3 + (16 - fl.life) * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // bullets
  for (const bl of s.bullets) {
    if (bl.foe) {
      ctx.fillStyle = PALETTE.foe;
      ctx.beginPath();
      ctx.arc(bl.x, bl.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bl.x - bl.vx * 1.3, bl.y - bl.vy * 1.3);
      ctx.lineTo(bl.x, bl.y);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';

  // boss (under foes/player so adds read on top)
  if (s.boss && !s.boss.dead) drawBoss(ctx, b, s.boss, w, h);

  // foes
  for (const f of s.foes) drawFoe(ctx, b, f, s.player.x, s.player.y);

  // particles
  for (const p of s.parts) {
    ctx.globalAlpha = Math.max(0, p.life / 22);
    ctx.fillStyle = partColor(p.col);
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;

  // player (blink during i-frames)
  if (s.player.hp > 0) {
    const blink = s.player.inv > 0 && (b.frame >> 2) & 1;
    if (!blink) {
      drawTank(
        ctx,
        b,
        s.player.x,
        s.player.y,
        s.player.ang,
        s.player.tang,
        PALETTE.ink,
        PLAYER.startHp - s.player.hp,
        s.player.stats
      );
    }
  }

  drawHUD(ctx, b, s);
  if (s.roomAuthor && s.phase === Phase.Playing) drawRoomCredit(ctx, w, s.roomAuthor);
  if (!flags.started) drawTitle(ctx, w, h);
  else if (s.phase === Phase.Barracks) drawBarracks(ctx, b, w, h, s.offers);
  else if (s.phase === Phase.Won && !flags.suppressEndText) drawWon(ctx, w, h);
  else if (s.phase === Phase.Dead && !flags.suppressEndText) drawGameOver(ctx, w, h, s.depth);
  else if (s.floorIntro > 0) drawFloorIntro(ctx, w, h, s.floor, s.floorIntro, FLOOR_INTRO_FRAMES);
};
