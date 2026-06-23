/**
 * Frame orchestrator: draws the whole scene from sim state, in painter's order. Reads only — never
 * mutates the sim. Layer order ported from the demo's render().
 */
import { PALETTE } from '../../shared/palette';
import type { GameState } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wcircle } from './doodle';
import { Phase, PenId } from '../../shared/sim/types';
import { drawPaper } from './paper';
import { drawWalls } from './walls';
import { drawFoe, drawTank, drawTankAmmo, drawTankFuel } from './tank';
import { drawDefeat, inkShotColor, type Loadout } from './cosmetics';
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
import { PLAYER, FLOOR_INTRO_FRAMES, usesMagazine } from '../../shared/sim/constants';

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
  /** the player's equipped cosmetic loadout (presentation-only; never touches the sim). Absent ⇒
   * everything renders with its free defaults. */
  loadout?: Loadout | undefined;
  /** the player's drawn emblem (serialized N×N), shown when the Emblem slot is the custom one. */
  emblemData?: string | null | undefined;
  /** frames since the player died (drives the Defeat animation at the death spot), or null if alive.
   * Presentation-only — tracked by the boot loop, not the sim. */
  deathT?: number | null;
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

  // the player's own-shot tint comes from the equipped Ink slot. ENEMY shots are a FIXED literal
  // (PALETTE.foe) and are NEVER tinted — a cosmetic must never make incoming fire harder to read.
  const playerShot = inkShotColor(flags.loadout);
  // bullets
  for (const bl of s.bullets) {
    if (bl.foe) {
      ctx.fillStyle = PALETTE.foe;
      ctx.beginPath();
      ctx.arc(bl.x, bl.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // a box-bounced PENCIL shot is drawn lighter — the tell that it's spent its ricochet and the
      // next thing it touches will destroy it.
      ctx.globalAlpha = bl.boxBounced ? 0.45 : 1;
      ctx.strokeStyle = playerShot;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bl.x - bl.vx * 1.3, bl.y - bl.vy * 1.3);
      ctx.lineTo(bl.x, bl.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  ctx.lineCap = 'butt';

  // LASER POINTER beam (thin bright-red line + a hot core), drawn under foes so the mark reads on top
  if (s.laser) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.laser;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.laser.x1, s.laser.y1);
    ctx.lineTo(s.laser.x2, s.laser.y2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(s.laser.x1, s.laser.y1);
    ctx.lineTo(s.laser.x2, s.laser.y2);
    ctx.stroke();
    // the dot where it lands
    ctx.fillStyle = PALETTE.laser;
    ctx.beginPath();
    ctx.arc(s.laser.x2, s.laser.y2, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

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

  // ink-blot currency drops — little hand-drawn blots that magnet to the player (drawn under it)
  for (const d of s.inkDrops) {
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    // a tiny boil outline so it reads as drawn, not a sprite
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1;
    wcircle(ctx, b, d.x, d.y, 3.6, 0.8);
  }

  // boss health pickups — a little hand-drawn heart that bobs at the death point
  for (const d of s.healthDrops) {
    const bob = Math.sin(b.frame * 0.12 + d.x) * 2;
    const cx = d.x;
    const cy = d.y + bob;
    ctx.fillStyle = PALETTE.margin; // red, like the margin rule
    ctx.beginPath();
    // a simple heart: two top lobes + a point
    ctx.moveTo(cx, cy + 5);
    ctx.bezierCurveTo(cx - 8, cy - 3, cx - 4, cy - 8, cx, cy - 3);
    ctx.bezierCurveTo(cx + 4, cy - 8, cx + 8, cy - 3, cx, cy + 5);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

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
        flags.loadout,
        PLAYER.startHp - s.player.hp,
        s.player.stats,
        flags.emblemData
      );
      // magazine clip status floated above the tank (pips while shooting, bar while reloading)
      if (usesMagazine(s.player.gun)) drawTankAmmo(ctx, s.player, s.player.x, s.player.y);
      // SCORCH fuel meter floated above the tank
      else if (s.player.gun === PenId.Scorch) drawTankFuel(ctx, s.player, s.player.x, s.player.y);
    }
  } else if (flags.deathT != null) {
    // the player is down — play the equipped Defeat animation at the death spot (also their card)
    drawDefeat(ctx, b, flags.loadout, s.player.x, s.player.y, flags.deathT);
  }

  drawHUD(ctx, b, s);
  if (s.roomAuthor && s.phase === Phase.Playing) drawRoomCredit(ctx, w, s.roomAuthor);
  if (!flags.started) drawTitle(ctx, w, h);
  else if (s.phase === Phase.Barracks) drawBarracks(ctx, b, w, h, s);
  else if (s.phase === Phase.Won && !flags.suppressEndText) drawWon(ctx, w, h);
  else if (s.phase === Phase.Dead && !flags.suppressEndText) drawGameOver(ctx, w, h, s.depth);
  else if (s.floorIntro > 0) drawFloorIntro(ctx, w, h, s.floor, s.floorIntro, FLOOR_INTRO_FRAMES);
};
