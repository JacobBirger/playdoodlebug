/**
 * Cosmetic rendering — applies a player's equipped loadout to the tank. PURELY presentation: the
 * loadout is fetched from the server (Redis) and threaded in as render data; it NEVER enters the sim
 * (the determinism contract forbids it). Cosmetic-only — zero gameplay effect.
 *
 * THE LOCKED RENDER ORDER (design §D.2 — must not change):
 *   base coat (fill) → emblem decal → FUNCTIONAL STAT MODS (reserved, shimmer, always on top)
 *   → hull outline (ink colour) → hat
 * Cosmetics fill the body; the functional stat-doodles sit ABOVE them so a player can never mistake
 * "I bought this" for "this makes me faster". drawTank composes these in that exact order.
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
      // 'ink_forest' deliberately falls through: its hull is army-green, but tinting the player's
      // TRACER green would collide with enemy fire (PALETTE.foe) — so its shots stay the safe default.
      case 'ink_navy':
      default:
        return PALETTE.graphite; // the original pencil tracer colour
    }
  })();
  // hard safety guarantee: the player tracer can NEVER be the enemy-bullet colour, whatever future ink
  // is added. (Today no case returns foe, so this is belt-and-braces for the projectile-safety rule.)
  return c === (PALETTE.foe as string) ? PALETTE.graphite : c;
};

// ───────────────────────────── Coat (body fill) ─────────────────────────────

/**
 * Fill the hull rect (-13,-10,26,20 in hull-local space) according to the equipped Coat. Called with
 * the context already translated+rotated into hull space. Drawn BEFORE the emblem + stat-mods.
 */
const HX = -13;
const HY = -10;
const HW = 26;
const HH = 20;

export const drawCoat = (ctx: CanvasRenderingContext2D, b: Boil, loadout: Loadout | undefined): void => {
  const id = slotId(loadout, CosmeticSlot.Coat);

  // every coat starts from bare paper, then layers a pattern clipped to the hull rect
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(HX, HY, HW, HH);
  if (id === 'coat_blank') return; // default: bare notebook paper

  ctx.save();
  ctx.beginPath();
  ctx.rect(HX, HY, HW, HH);
  ctx.clip();

  switch (id) {
    case 'coat_hatch': {
      ctx.strokeStyle = PALETTE.graphite;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1;
      for (let d = -HH; d < HW; d += 4) {
        wline(ctx, b, HX + d, HY, HX + d + HH, HY + HH, 0.6);
        wline(ctx, b, HX + d + HH, HY, HX + d, HY + HH, 0.6);
      }
      break;
    }
    case 'coat_homework': {
      // faint blue rule lines + scratched-in division sums
      ctx.strokeStyle = PALETTE.grid;
      ctx.lineWidth = 1;
      for (let yy = HY + 4; yy < HY + HH; yy += 5) wline(ctx, b, HX, yy, HX + HW, yy, 0.5);
      ctx.strokeStyle = PALETTE.graphite;
      ctx.globalAlpha = 0.7;
      wline(ctx, b, HX + 3, HY + 6, HX + 9, HY + 6, 0.6); // a "minus"
      wline(ctx, b, HX + 14, HY + 4, HX + 14, HY + 12, 0.6); // a long-division bracket
      wline(ctx, b, HX + 14, HY + 4, HX + 22, HY + 4, 0.6);
      break;
    }
    case 'coat_graphcamo': {
      // bolder graph squares so it blends into the page (camo on graph paper)
      ctx.strokeStyle = PALETTE.gridStrong;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1;
      for (let xx = HX; xx <= HX + HW; xx += 5) wline(ctx, b, xx, HY, xx, HY + HH, 0.4);
      for (let yy = HY; yy <= HY + HH; yy += 5) wline(ctx, b, HX, yy, HX + HW, yy, 0.4);
      break;
    }
    case 'coat_plaid': {
      // warm criss-cross bands (flannel)
      ctx.strokeStyle = PALETTE.crimson;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2.4;
      for (let xx = HX + 2; xx < HX + HW; xx += 7) wline(ctx, b, xx, HY, xx, HY + HH, 0.5);
      for (let yy = HY + 2; yy < HY + HH; yy += 7) wline(ctx, b, HX, yy, HX + HW, yy, 0.5);
      ctx.strokeStyle = PALETTE.ink;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 1;
      for (let xx = HX + 5; xx < HX + HW; xx += 7) wline(ctx, b, xx, HY, xx, HY + HH, 0.4);
      break;
    }
    case 'coat_coffee': {
      // a brown ring stain across the hull (battle-worn)
      ctx.strokeStyle = PALETTE.boardLine;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2.2;
      wcircle(ctx, b, 2, 1, 8, 1.4);
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = PALETTE.board;
      ctx.beginPath();
      ctx.arc(2, 1, 8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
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

// The emblem decal sits on the REAR plate of the hull, clear of the centre turret base (r=7) + barrel.
// Hull is -13..13 x, -10..10 y; the rear clear strip is roughly x ∈ [-13, -6]. drawTank now paints the
// emblem LAST (on top of the base) so even slight overlap can't hide it.
const EMBLEM_CX = -9;
const EMBLEM_CY = 0;
const EMBLEM_SPAN = 9;

/**
 * Render the player's drawn emblem (serialized N×N) as a small decal on the hull's rear plate. Each
 * painted cell is a little palette-coloured square; empty cells are skipped. Offset off-centre so the
 * turret base/barrel (drawn later) don't cover it.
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
 * Draw the emblem decal on the hull (hull-local space). Drawn AFTER the coat, BEFORE the stat-mods.
 * `emblemData` is the player's drawn emblem string (used only when the equipped emblem is the custom one).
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
  // offset onto the rear plate (clear of the centre gun mount) and scale to fit that narrow strip
  ctx.translate(EMBLEM_CX, EMBLEM_CY);
  ctx.scale(0.78, 0.78);
  ctx.globalAlpha = 0.9;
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
