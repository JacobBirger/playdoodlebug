/**
 * Frame orchestrator: draws the whole scene from sim state, in painter's order. Reads only — never
 * mutates the sim. Layer order ported from the demo's render().
 */
import { PALETTE } from '../../shared/palette';
import type { GameState } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';
import { Phase, PenId, RoomKind, FoeKind } from '../../shared/sim/types';
import { exitLeadsToCover, hasFullPencil } from '../../shared/sim/state';
import { drawPaper } from './paper';
import { drawWalls } from './walls';
import { drawFoe, drawTank, drawTankAmmo, drawTankFuel, drawGlueIndicator } from './tank';
import { drawDefeat, inkShotColor, type Loadout } from './cosmetics';
import { drawBoss } from './boss';
import {
  drawHUD,
  drawGameOver,
  drawTitle,
  drawBarracks,
  drawAltar,
  drawWon,
  drawFloorIntro,
  drawRoomCredit,
  drawRoomFreeze,
} from './hud';
import {
  PLAYER,
  FLOOR_INTRO_FRAMES,
  ROOM_FREEZE_FRAMES,
  usesMagazine,
} from '../../shared/sim/constants';
import { damageFlash } from '../juice';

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

/**
 * DAMAGE VIGNETTE — the FPS-style "you got hit" red flash ringing the board's edges. A radial gradient
 * (transparent centre → red at the corners) painted over the whole canvas, its alpha driven by the
 * fading `strength` (0..1) from juice's `damageFlash()`. Uses PALETTE.margin (the game's damage/red-pen
 * red). Presentation-only. Under reduced-motion it's softened (lower peak) so it reads as a steady tint,
 * not a bright pulse. Drawn last, on top of everything.
 */
const drawDamageVignette = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
  reduced: boolean
): void => {
  if (strength <= 0) return;
  const cx = w / 2;
  const cy = h / 2;
  const inner = Math.min(w, h) * 0.35; // clear centre so the action stays readable
  const outer = Math.hypot(w, h) / 2; // reaches the corners
  const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
  g.addColorStop(0, 'rgba(210,80,62,0)'); // PALETTE.margin, transparent at the centre
  g.addColorStop(1, 'rgba(210,80,62,1)'); // solid red at the edges (alpha applied via globalAlpha)
  ctx.save();
  ctx.globalAlpha = strength * (reduced ? 0.2 : 0.35); // calmer peak under reduced-motion
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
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
  /** the user prefers reduced motion: the renderer keeps dense bullet patterns (e.g. The Student's)
   * calm & legible — steadier, higher-contrast shots. Presentation-only; NEVER changes bullet counts
   * (that would break determinism / the shared daily). */
  reduced?: boolean | undefined;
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
    const toCover = exitLeadsToCover(s);
    const sealed = toCover && !hasFullPencil(s); // the Cover tear is locked without the full pencil
    ctx.save();
    if (sealed) {
      // a TAPED-OVER tear: no pulse, masking-tape strips crossing it — a clear "you're missing
      // something" state. The player can't pass (advanceRoom keeps them at Won instead).
      ctx.fillStyle = 'rgba(20,25,50,.08)';
      ctx.beginPath();
      ctx.arc(s.exit.x, s.exit.y, s.exit.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      wcircle(ctx, b, s.exit.x, s.exit.y, s.exit.r, 3);
      ctx.strokeStyle = PALETTE.tape;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      for (const d of [-1, 1]) {
        wline(ctx, b, s.exit.x - s.exit.r, s.exit.y + d * 6, s.exit.x + s.exit.r, s.exit.y - d * 6, 2);
      }
      ctx.lineCap = 'butt';
      ctx.fillStyle = PALETTE.ink;
      ctx.font = '13px "Patrick Hand"';
      ctx.textAlign = 'center';
      ctx.fillText('the cover — sealed', s.exit.x, s.exit.y - s.exit.r - 8);
      ctx.fillStyle = PALETTE.graphite;
      ctx.font = '11px "Patrick Hand"';
      ctx.fillText('you need the whole pencil', s.exit.x, s.exit.y + s.exit.r + 16);
      ctx.textAlign = 'left';
    } else {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.5;
      const pulse = 1 + Math.sin(b.frame * 0.12) * 0.12;
      // the Cover tear glows margin-red (a tear to the FRONT COVER), a plain tear is ink.
      ctx.fillStyle = toCover ? 'rgba(210,80,62,.16)' : 'rgba(20,25,50,.10)';
      ctx.beginPath();
      ctx.arc(s.exit.x, s.exit.y, s.exit.r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = toCover ? PALETTE.margin : PALETTE.ink;
      wcircle(ctx, b, s.exit.x, s.exit.y, s.exit.r * pulse, 3.5);
      ctx.fillStyle = PALETTE.ink;
      ctx.font = '14px "Patrick Hand"';
      ctx.textAlign = 'center';
      ctx.fillText(toCover ? 'to the cover →' : 'tear →', s.exit.x, s.exit.y - s.exit.r - 6);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  // ENDGAME: the optional "finish the run" tear (offered beside the Cover tear after Boss 4 with the
  // pencil) — a plain ink tear that ends the run at the normal Won, declining the Student.
  if (s.finishExit) {
    ctx.save();
    const pulse = 1 + Math.sin(b.frame * 0.12 + 1) * 0.12;
    ctx.fillStyle = 'rgba(20,25,50,.10)';
    ctx.beginPath();
    ctx.arc(s.finishExit.x, s.finishExit.y, s.finishExit.r * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    wcircle(ctx, b, s.finishExit.x, s.finishExit.y, s.finishExit.r * pulse, 3.5);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '13px "Patrick Hand"';
    ctx.textAlign = 'center';
    ctx.fillText('finish — close the book', s.finishExit.x, s.finishExit.y - s.finishExit.r - 6);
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
      if (bl.glue) {
        // GLUE shot: an amber blob (harmless but sticky) — deliberately NOT the lethal green so the
        // player reads it as a different threat. A translucent halo sells the wet-glue look.
        ctx.fillStyle = 'rgba(210,170,70,0.5)';
        ctx.beginPath();
        ctx.arc(bl.x, bl.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.board;
        ctx.beginPath();
        ctx.arc(bl.x, bl.y, flags.reduced ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // foe shots: the standard threat green, EXCEPT the tank shots which match their tank — Red Tank
        // fires red, Black Tank fires black — so you can read where a heavier shot came from. Under
        // reduced motion, draw them a touch bigger with a paper-coloured core so dense walls (The
        // Student's bullet-hell) stay legible without changing how many there are.
        ctx.fillStyle =
          bl.src === FoeKind.RedTank
            ? PALETTE.crimson
            : bl.src === FoeKind.BlackTank
              ? PALETTE.coal
              : PALETTE.foe;
        ctx.beginPath();
        ctx.arc(bl.x, bl.y, flags.reduced ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
        if (flags.reduced) {
          ctx.fillStyle = PALETTE.paper;
          ctx.beginPath();
          ctx.arc(bl.x, bl.y, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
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
  if (s.boss && !s.boss.dead) drawBoss(ctx, b, s.boss, w, h, s.player.x, s.player.y);

  // foes
  for (const f of s.foes) drawFoe(ctx, b, f, s.player.x, s.player.y);

  // particles
  for (const p of s.parts) {
    ctx.globalAlpha = Math.max(0, p.life / 22);
    ctx.fillStyle = partColor(p.col);
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  }
  ctx.globalAlpha = 1;

  // boss health pickups — an "armour" square that matches the HUD health pip (an ink-filled square
  // with a paper inset outline), bobbing at the death point so it reads as "+1 armour".
  for (const d of s.healthDrops) {
    const bob = Math.sin(b.frame * 0.12 + d.x) * 2;
    const cx = d.x;
    const cy = d.y + bob;
    const hw = 8; // half-width — same 16×12 proportions as the HUD pip
    const hh = 6;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(cx - hw, cy - hh, hw * 2, hh * 2);
    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = 1.5;
    wrect(ctx, b, cx - hw, cy - hh, hw * 2, hh * 2, 1);
  }

  // ENDGAME — dropped pencil pieces (from a slain Monument). A snapped-pencil half, drawn LARGE with a
  // bright WHITE outline + glow so it's unmistakable to walk over. Bobs + spins slightly at the drop.
  for (const d of s.pencilDrops) {
    const bob = Math.sin(b.frame * 0.1 + d.x) * 3;
    const cx = d.x;
    const cy = d.y + bob;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.5 + Math.sin(b.frame * 0.05 + d.y) * 0.12); // a slight diagonal wobble
    const L = 34; // half-length — big and readable (well above the ~9px HUD pencil)
    // white glow/outline underlay: a fat white stroke behind the pencil so it pops on any page
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-L, 0);
    ctx.lineTo(L - 8, 0);
    ctx.stroke();
    // graphite body
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-L, 0);
    ctx.lineTo(L - 10, 0);
    ctx.stroke();
    // sharpened wood tip (paper) + ink core point, so it reads as a snapped/sharpened half
    ctx.fillStyle = PALETTE.paper;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L - 12, -6);
    ctx.lineTo(L, 0);
    ctx.lineTo(L - 12, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.moveTo(L - 4, -2);
    ctx.lineTo(L, 0);
    ctx.lineTo(L - 4, 2);
    ctx.closePath();
    ctx.fill();
    // the snapped end (left) — a jagged white cap so it reads as "half a pencil"
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-L, -5);
    ctx.lineTo(-L + 4, 0);
    ctx.lineTo(-L, 5);
    ctx.stroke();
    ctx.restore();
    ctx.lineCap = 'butt';
  }

  // player (blink during i-frames)
  if (s.player.hp > 0) {
    const blink = s.player.inv > 0 && (b.frame >> 2) & 1;
    if (!blink) {
      // amber glue drips ringing the hull while gummed/slowed — vanishes when glue runs out
      drawGlueIndicator(ctx, b, s.player, s.player.x, s.player.y);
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
        flags.emblemData,
        s.pactsTaken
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
  // ENDGAME: the Red-Pen Pact banner while standing in an Altar room (a Playing-phase overlay).
  if (s.phase === Phase.Playing && s.roomKind === RoomKind.Altar) drawAltar(ctx, w, s);
  if (!flags.started) drawTitle(ctx, w, h);
  else if (s.phase === Phase.Barracks) drawBarracks(ctx, b, w, h, s);
  else if (s.phase === Phase.Won && !flags.suppressEndText) drawWon(ctx, w, h);
  else if (s.phase === Phase.Dead && !flags.suppressEndText) drawGameOver(ctx, w, h, s.depth);
  else if (s.floorIntro > 0) drawFloorIntro(ctx, w, h, s.floor, s.floorIntro, FLOOR_INTRO_FRAMES);
  // room-entry freeze cue — a quiet "ready…" over the tank while the room holds still to be read. Skipped
  // when the big page card is up (a new-floor entry shows that instead) or on end/barracks overlays.
  else if (s.roomFreeze > 0 && s.player.hp > 0 && s.phase === Phase.Playing) {
    drawRoomFreeze(ctx, s.player.x, s.player.y, s.roomFreeze, ROOM_FREEZE_FRAMES);
  }

  // DAMAGE VIGNETTE — the red "you got hit" edge flash, on top of EVERYTHING (incl. the HUD/overlays).
  // Kicked by juice's applyJuice on the hit edge; fades over ~0.4s.
  drawDamageVignette(ctx, w, h, damageFlash(), flags.reduced ?? false);
};
