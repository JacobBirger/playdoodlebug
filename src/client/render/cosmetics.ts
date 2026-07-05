/**
 * Cosmetic rendering — applies a player's equipped loadout to the tank. PURELY presentation: the
 * loadout is fetched from the server (Redis) and threaded in as render data; it NEVER enters the sim
 * (the determinism contract forbids it). Cosmetic-only — zero gameplay effect.
 *
 * THE LOCKED RENDER ORDER (design §D.2 — must not change):
 *   body fill (the equipped INK colour) → emblem decal → FUNCTIONAL STAT MODS (reserved, shimmer,
 *   always on top) → hull outline (ink colour) → hat
 * The body is filled with the equipped Ink (there is no separate coat). The functional stat-doodles
 * sit ABOVE that so a player can never mistake "I bought this" for "this makes me faster". drawTank
 * composes these in that exact order.
 *
 * Hats are idle-animated via the boil clock (reduced-motion already freezes the boil seed upstream).
 */
import { PALETTE, type PaletteKey } from '../../shared/palette';
import {
  CosmeticSlot,
  defaultForSlot,
  type CosmeticSlotId,
} from '../../shared/cosmetics';
import { EMBLEM_SIZE, deserializeEmblem, emblemCellColorKey } from '../../shared/emblem';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';

/** A presentation-only loadout map (slot → cosmetic id). */
export type Loadout = Record<CosmeticSlotId, string>;

/** Resolve a slot's equipped id, falling back to the slot default (also used when no loadout yet). */
const slotId = (loadout: Loadout | undefined, slot: CosmeticSlotId): string =>
  loadout?.[slot] ?? defaultForSlot(slot);

// ───────────────────────────── Ink (hull line + own-shot tint) ─────────────────────────────

/**
 * The HULL/turret outline colour from the equipped Ink. Default (`ink_navy`) is the standard navy line.
 */
export const inkColor = (loadout: Loadout | undefined): string => {
  switch (slotId(loadout, CosmeticSlot.Ink)) {
    case 'ink_crimson':
      return PALETTE.crimson;
    case 'ink_forest':
      return PALETTE.foe;
    case 'ink_scorch':
      return PALETTE.scorch;
    case 'ink_coal':
      return PALETTE.coal;
    case 'ink_pencil':
      return PALETTE.graphite;
    case 'ink_sky':
      return PALETTE.gridStrong;
    case 'ink_kraft':
      return PALETTE.boardLine;
    case 'ink_navy':
    default:
      return PALETTE.ink;
  }
};

/**
 * The PLAYER-PROJECTILE tint from the equipped Ink. Default keeps the standard pencil-graphite tracer
 * (unchanged from before cosmetics) so the baseline look is preserved; a coloured Ink tints it to match.
 * ENEMY shots never call this — their colour is a fixed literal in scene.ts — so a cosmetic can never
 * make incoming fire harder to read (the projectile-safety rule, design §D.1).
 */
export const inkShotColor = (loadout: Loadout | undefined): string => {
  const c: string = (() => {
    switch (slotId(loadout, CosmeticSlot.Ink)) {
      case 'ink_crimson':
        return PALETTE.crimson;
      case 'ink_scorch':
        return PALETTE.scorch;
      case 'ink_coal':
        return PALETTE.coal;
      case 'ink_sky':
        return PALETTE.gridStrong; // a clearly-blue tracer (not enemy-green)
      case 'ink_kraft':
        return PALETTE.boardLine; // brown tracer
      // 'ink_forest' deliberately falls through: its hull is army-green, but tinting the player's
      // TRACER green would collide with enemy fire (PALETTE.foe) — so its shots stay the safe default.
      // 'ink_pencil' also falls through: graphite IS the default tracer already.
      case 'ink_pencil':
      case 'ink_navy':
      default:
        return PALETTE.graphite; // the original pencil tracer colour
    }
  })();
  // hard safety guarantee: the player tracer can NEVER be the enemy-bullet colour, whatever future ink
  // is added. (Today no case returns foe, so this is belt-and-braces for the projectile-safety rule.)
  return c === (PALETTE.foe as string) ? PALETTE.graphite : c;
};

// ───────────────────────────── Body fill (the equipped Ink colour) ─────────────────────────────

const HX = -13;
const HY = -10;
const HW = 26;
const HH = 20;

/**
 * Fill the hull rect (-13,-10,26,20 in hull-local space) with the equipped INK colour — the tank is
 * "inked in" to match its line. Paper goes down first, then a translucent wash of the ink colour so the
 * solid ink OUTLINE (drawn later) still reads on top. Default navy ink reads as the classic look.
 * Called with the context already translated+rotated into hull space; drawn BEFORE the stat-mods.
 */
export const drawBodyFill = (
  ctx: CanvasRenderingContext2D,
  _b: Boil,
  loadout: Loadout | undefined
): void => {
  ctx.save();
  // bare paper underlay keeps the wash from going muddy and matches the page aesthetic
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(HX, HY, HW, HH);
  // wash of the ink colour (translucent so the solid outline + crumple/stat doodles stay legible)
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = inkColor(loadout);
  ctx.fillRect(HX, HY, HW, HH);
  ctx.globalAlpha = 1;
  ctx.restore();
};

// ───────────────────────────── Emblem (hull insignia) ─────────────────────────────

const drawStar = (ctx: CanvasRenderingContext2D, r: number): void => {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.43;
    const px = Math.cos(ang) * rr;
    const py = Math.sin(ang) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
};

// The emblem is painted ON TOP of the turret mount (a r=7 ink disc at the hull centre), sized to sit
// on the cap. drawTank draws it last, centred at (0,0), so it reads like a turret-top marking.
const EMBLEM_CX = 0;
const EMBLEM_CY = 0;
const EMBLEM_SPAN = 11;

/**
 * Render the player's drawn emblem (serialized N×N) as a small decal on the turret mount. Each painted
 * cell is a little palette-coloured square; empty cells are skipped. Centred + sized to the cap.
 */
const drawCustomEmblem = (ctx: CanvasRenderingContext2D, data: string): void => {
  const e = deserializeEmblem(data);
  const cell = EMBLEM_SPAN / EMBLEM_SIZE;
  const ox = EMBLEM_CX - EMBLEM_SPAN / 2;
  const oy = EMBLEM_CY - EMBLEM_SPAN / 2;
  for (let y = 0; y < EMBLEM_SIZE; y++) {
    for (let x = 0; x < EMBLEM_SIZE; x++) {
      const key = emblemCellColorKey(e.cells[y]![x]!);
      if (!key) continue;
      ctx.fillStyle = PALETTE[key as PaletteKey] ?? PALETTE.ink;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.4, cell + 0.4);
    }
  }
};

/**
 * Draw the emblem decal centred on the turret mount (hull-local space; drawTank calls this last, on top
 * of the cap). `emblemData` is the player's drawn emblem (used only when the custom emblem is equipped).
 */
export const drawEmblem = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  loadout: Loadout | undefined,
  emblemData?: string | null
): void => {
  const id = slotId(loadout, CosmeticSlot.Emblem);
  if (id === 'emblem_none') return;
  if (id === 'emblem_custom') {
    if (emblemData) drawCustomEmblem(ctx, emblemData);
    return;
  }
  ctx.save();
  // centred on the turret mount; scale the preset glyphs to sit neatly on the cap (EMBLEM_CX/CY = 0)
  ctx.translate(EMBLEM_CX, EMBLEM_CY);
  ctx.scale(0.85, 0.85);
  ctx.globalAlpha = 0.95;
  switch (id) {
    case 'emblem_star': {
      ctx.fillStyle = PALETTE.scorch;
      drawStar(ctx, 6);
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1;
      wcircle(ctx, b, 0, 0, 7, 0.5);
      break;
    }
    case 'emblem_skull': {
      // a scribbled jolly roger — round skull + two crossed bones
      ctx.fillStyle = PALETTE.paper;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, -1, 4.5, 0, Math.PI * 2);
      ctx.fill();
      wcircle(ctx, b, 0, -1, 4.5, 0.6);
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(-1.6, -1.5, 1, 0, Math.PI * 2);
      ctx.arc(1.6, -1.5, 1, 0, Math.PI * 2);
      ctx.fill();
      wline(ctx, b, -5, 5, 5, 7, 0.7); // crossed bones
      wline(ctx, b, -5, 7, 5, 5, 0.7);
      break;
    }
    case 'emblem_heart': {
      ctx.fillStyle = PALETTE.margin;
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.bezierCurveTo(-7, -3, -3, -7, 0, -2);
      ctx.bezierCurveTo(3, -7, 7, -3, 0, 4);
      ctx.fill();
      break;
    }
    case 'emblem_check': {
      // a big red teacher's check-mark
      ctx.strokeStyle = PALETTE.margin;
      ctx.lineWidth = 2.4;
      wline(ctx, b, -5, 0, -1, 5, 0.8);
      wline(ctx, b, -1, 5, 6, -5, 0.8);
      break;
    }
    case 'emblem_cross': {
      // a big red teacher's X — marked wrong
      ctx.strokeStyle = PALETTE.margin;
      ctx.lineWidth = 2.4;
      wline(ctx, b, -5, -5, 5, 5, 0.8);
      wline(ctx, b, 5, -5, -5, 5, 0.8);
      break;
    }
    case 'emblem_smiley': {
      // a doodled grin
      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      wcircle(ctx, b, 0, 0, 6, 0.5); // face
      ctx.beginPath();
      ctx.arc(-2.2, -1.5, 0.9, 0, Math.PI * 2);
      ctx.arc(2.2, -1.5, 0.9, 0, Math.PI * 2);
      ctx.fill(); // eyes
      ctx.beginPath(); // a smile arc
      ctx.arc(0, 0.5, 3, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      break;
    }
    case 'emblem_bolt': {
      // a scribbled jagged lightning bolt
      ctx.fillStyle = PALETTE.scorch;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(1, -6);
      ctx.lineTo(-3, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-1, 6);
      ctx.lineTo(4, -2);
      ctx.lineTo(1, -2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
};

// ───────────────────── Muzzle attachment (end of the gun barrel, boil-animated) ─────────────────────

/** The player barrel length — drawTank draws the barrel from centre out to x=BARREL_LEN. */
export const BARREL_LEN = 20;

/**
 * Draw the equipped muzzle attachment at the END of the gun barrel. Called by drawTank in TURRET space
 * (already translated to the tank centre + rotated by the turret angle), so local +x points down the
 * barrel and the muzzle tip is at (BARREL_LEN, 0). Idle-animated via the boil clock; reduced-motion
 * freezes the continuous motion. (The slot id stays `hat_*` — stable in saved loadouts — but it now
 * renders as a barrel attachment, not headgear.)
 */
export const drawMuzzle = (ctx: CanvasRenderingContext2D, b: Boil, loadout: Loadout | undefined): void => {
  const id = slotId(loadout, CosmeticSlot.Hat);
  if (id === 'hat_none') return;
  const still = b.reduced;

  ctx.save();
  ctx.translate(BARREL_LEN, 0); // origin at the muzzle tip; +x = forward, out of the barrel

  switch (id) {
    case 'hat_party': {
      // BAYONET — a little blade fixed to the muzzle
      ctx.fillStyle = PALETTE.tape;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -2.5);
      ctx.lineTo(11, 0);
      ctx.lineTo(0, 2.5);
      ctx.closePath();
      ctx.fill();
      wline(ctx, b, 0, -2.5, 11, 0, 0.6);
      wline(ctx, b, 0, 2.5, 11, 0, 0.6);
      wline(ctx, b, -1, -3, -1, 3, 0.6); // collar where it clamps on
      break;
    }
    case 'hat_boat': {
      // PENNANT — a tiny paper flag on a pole, fluttering off the muzzle
      const flap = still ? 0 : Math.sin(b.frame * 0.25) * 1.4;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      wline(ctx, b, 0, 0, 0, -10, 0.7); // pole
      ctx.fillStyle = PALETTE.margin;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(9, -8 + flap);
      ctx.lineTo(0, -6);
      ctx.closePath();
      ctx.fill();
      wline(ctx, b, 0, -10, 9, -8 + flap, 0.6);
      break;
    }
    case 'hat_googly': {
      // GOOGLY MUZZLE — a big eye stuck on the barrel end, pupil wandering
      ctx.fillStyle = PALETTE.paper;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(3, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      wcircle(ctx, b, 3, 0, 5, 0.6);
      const px = still ? 1 : Math.cos(b.frame * 0.05) * 1.8;
      const py = still ? 0 : Math.sin(b.frame * 0.07) * 1.8;
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(3 + px, py, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'hat_propeller': {
      // SPINNING MUZZLE BRAKE — a stubby brake body + whirling vanes on the barrel tip (prestige)
      ctx.fillStyle = PALETTE.coal;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      ctx.fillRect(0, -3, 6, 6);
      wrect(ctx, b, 0, -3, 6, 6, 0.6);
      const spin = still ? 0.5 : b.frame * 0.5;
      ctx.save();
      ctx.translate(7, 0);
      ctx.rotate(spin);
      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 2;
      wline(ctx, b, -5, 0, 5, 0, 0.6);
      ctx.strokeStyle = PALETTE.scorch;
      wline(ctx, b, 0, -5, 0, 5, 0.6);
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(0, 0, 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'hat_cork': {
      // CORK STOPPER — a tan cork plug jammed in the muzzle, bobbing slightly
      const bob = still ? 0 : Math.sin(b.frame * 0.18) * 0.6;
      ctx.fillStyle = PALETTE.board;
      ctx.strokeStyle = PALETTE.boardLine;
      ctx.lineWidth = 1.4;
      ctx.fillRect(-1, -3 + bob, 7, 6);
      wrect(ctx, b, -1, -3 + bob, 7, 6, 0.6);
      wline(ctx, b, 1.5, -3 + bob, 1.5, 3 + bob, 0.5); // a seam line down the cork
      break;
    }
    case 'hat_pinwheel': {
      // PAPER PINWHEEL — four little vanes on a pin, spinning as you move
      const spin = still ? 0.4 : b.frame * 0.32;
      wline(ctx, b, 0, 0, 4, 0, 0.6); // the pin stem
      ctx.save();
      ctx.translate(5, 0);
      ctx.rotate(spin);
      const vanes = [PALETTE.margin, PALETTE.scorch, PALETTE.grid, PALETTE.foe];
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2);
        ctx.fillStyle = vanes[i]!;
        ctx.beginPath(); // a little curved triangular vane
        ctx.moveTo(0, 0);
        ctx.lineTo(5, -1.5);
        ctx.lineTo(4, 1.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'hat_star': {
      // SPARKLER — a lit tip fizzing little stars off the muzzle end
      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 1.4;
      wline(ctx, b, 0, 0, 5, 0, 0.6); // the wire
      const sparks = 6;
      for (let i = 0; i < sparks; i++) {
        const ph = still ? i : b.frame * 0.4 + i;
        const a = (i / sparks) * Math.PI * 2 + ph * 0.5;
        const d = 3 + (still ? 2 : (Math.sin(ph) + 1) * 3);
        ctx.fillStyle = i % 2 === 0 ? PALETTE.scorch : PALETTE.margin;
        ctx.beginPath();
        ctx.arc(6 + Math.cos(a) * d, Math.sin(a) * d, 1, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
};

// ───────────────────────────── Defeat (death animation / card) ─────────────────────────────

/** How many frames a defeat animation plays at the death spot before settling. */
export const DEFEAT_FRAMES = 54;

/**
 * Draw the equipped Defeat animation at the player's death spot. `t` is frames since death (0..);
 * progress p = t/DEFEAT_FRAMES eases 0→1. Whatever a player equips here is also their "defeat card"
 * shown to the community (Phase 6). Reduced-motion renders the END pose immediately (p=1, no motion).
 */
export const drawDefeat = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  loadout: Loadout | undefined,
  x: number,
  y: number,
  t: number
): void => {
  const id = slotId(loadout, CosmeticSlot.Defeat);
  const p = b.reduced ? 1 : Math.max(0, Math.min(1, t / DEFEAT_FRAMES));
  const ink = inkColor(loadout);

  ctx.save();
  ctx.translate(x, y);

  switch (id) {
    case 'defeat_smudge': {
      // the tank gets rubbed out: a grey eraser smear grows and the hull fades under it
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      wrect(ctx, b, -13, -10, 26, 20, 1.6);
      ctx.globalAlpha = p * 0.85;
      ctx.fillStyle = '#7d6f6a';
      for (let i = 0; i < 5; i++) {
        const sx = -14 + i * 6;
        ctx.beginPath();
        ctx.ellipse(sx + p * 4, 0, 7 * p + 2, 10, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'defeat_ignite': {
      // go up in a little doodle of flame
      ctx.globalAlpha = 1 - p * 0.9;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      wrect(ctx, b, -13, -10, 26, 20, 1.6);
      ctx.globalAlpha = 1;
      const flames = 7;
      for (let i = 0; i < flames; i++) {
        const fx = -12 + i * 4;
        const rise = p * 22;
        const fy = -rise - (b.reduced ? 0 : Math.sin(b.frame * 0.3 + i) * 3);
        ctx.fillStyle = i % 2 === 0 ? PALETTE.scorch : PALETTE.margin;
        ctx.beginPath();
        ctx.arc(fx, fy, 4 * (1 - p) + 2, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'defeat_inkblot': {
      // dissolve into a spreading ink blot
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      wrect(ctx, b, -13, -10, 26, 20, 1.6);
      ctx.globalAlpha = Math.min(0.85, p);
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(0, 0, 6 + p * 26, 0, Math.PI * 2);
      ctx.fill();
      // a few droplets flung out
      ctx.globalAlpha = 1 - p;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const d = p * 30;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d, 3 * (1 - p) + 1, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'defeat_fold': {
      // PAPER AIRPLANE — the hull folds into a dart and glides up-and-away off the page
      ctx.save();
      ctx.translate(p * 40, -p * 26); // glide to the upper-right
      ctx.rotate(-0.35 + (b.reduced ? 0 : Math.sin(b.frame * 0.2) * 0.05));
      ctx.globalAlpha = 1 - p * 0.85;
      ctx.fillStyle = PALETTE.paper;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      // a folded dart silhouette (nose to the right)
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-12, -8);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-12, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      wline(ctx, b, 14, 0, -6, 0, 1); // the centre crease
      ctx.restore();
      break;
    }
    case 'defeat_shred': {
      // SHREDDED — the hull tears into vertical strips that fall and scatter
      const strips = 7;
      for (let i = 0; i < strips; i++) {
        const sx = -13 + i * (26 / strips);
        const drop = p * (10 + i * 4);
        const sway = (b.reduced ? 0 : Math.sin(b.frame * 0.3 + i)) * p * 3;
        ctx.save();
        ctx.translate(sx + sway, drop);
        ctx.rotate((i % 2 === 0 ? 1 : -1) * p * 0.6);
        ctx.globalAlpha = 1 - p * 0.7;
        ctx.fillStyle = PALETTE.paper;
        ctx.fillRect(0, -10, 26 / strips - 0.5, 20);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        wrect(ctx, b, 0, -10, 26 / strips - 0.5, 20, 1);
        ctx.restore();
      }
      break;
    }
    case 'defeat_tornpage': {
      // TORN-OUT PAGE — a ragged sheet rips up from below, sweeping the tank off with it
      ctx.save();
      ctx.translate(0, -p * 30);
      ctx.rotate((b.reduced ? 0 : Math.sin(b.frame * 0.15)) * 0.06);
      ctx.globalAlpha = 1 - p * 0.5;
      // the page: a paper rect with a jagged torn bottom edge
      ctx.fillStyle = PALETTE.paper;
      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-17, -16);
      ctx.lineTo(17, -16);
      ctx.lineTo(17, 10);
      for (let i = 6; i >= -6; i--) ctx.lineTo((i * 17) / 6, 10 + ((i % 2 === 0 ? 1 : -1) * 3));
      ctx.lineTo(-17, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // the tank still drawn on the page, fading
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-13, -10, 26, 20);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      wrect(ctx, b, -13, -10, 26, 20, 1.6);
      ctx.restore();
      break;
    }
    case 'defeat_goldcrumple':
    case 'defeat_crumple':
    default: {
      // the hull crumples inward (scale down + extra crumple scribbles), the default send-off.
      const s = 1 - p * 0.7;
      ctx.save();
      ctx.scale(s, s);
      ctx.rotate((b.reduced ? 0 : Math.sin(b.frame * 0.4)) * p * 0.3);
      ctx.globalAlpha = 1 - p * 0.5;
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-13, -10, 26, 20);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.4;
      wrect(ctx, b, -13, -10, 26, 20, 1.8);
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        wline(ctx, b, -12 + i * 3, -9 + i * 2, 12 - i * 2, 9 - i, 2.6);
      }
      ctx.restore();
      // the chase item rains foil stars as it crumples
      if (id === 'defeat_goldcrumple') {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const d = p * 34;
          ctx.save();
          ctx.translate(Math.cos(a) * d, Math.sin(a) * d - p * 6);
          ctx.globalAlpha = 1 - p;
          ctx.fillStyle = i % 2 === 0 ? PALETTE.scorch : PALETTE.margin;
          drawStar(ctx, 3);
          ctx.fill();
          ctx.restore();
        }
      }
      break;
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
};
