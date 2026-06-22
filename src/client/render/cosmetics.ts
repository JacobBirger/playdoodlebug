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
import { PALETTE } from '../../shared/palette';
import {
  CosmeticSlot,
  defaultForSlot,
  type CosmeticSlotId,
} from '../../shared/cosmetics';
import type { Boil } from './doodle';
import { wcircle, wline } from './doodle';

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
  switch (slotId(loadout, CosmeticSlot.Ink)) {
    case 'ink_crimson':
      return PALETTE.crimson;
    case 'ink_navy':
    default:
      return PALETTE.graphite; // the original pencil tracer colour
  }
};

// ───────────────────────────── Coat (body fill) ─────────────────────────────

/**
 * Fill the hull rect (-13,-10,26,20 in hull-local space) according to the equipped Coat. Called with
 * the context already translated+rotated into hull space. Drawn BEFORE the emblem + stat-mods.
 */
export const drawCoat = (ctx: CanvasRenderingContext2D, b: Boil, loadout: Loadout | undefined): void => {
  const id = slotId(loadout, CosmeticSlot.Coat);
  const x = -13;
  const y = -10;
  const w = 26;
  const h = 20;
  if (id === 'coat_hatch') {
    // bare-paper base, then pencil crosshatch shading
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(x, y, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = PALETTE.graphite;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    for (let d = -h; d < w; d += 4) {
      wline(ctx, b, x + d, y, x + d + h, y + h, 0.6); // diagonal one way
      wline(ctx, b, x + d + h, y, x + d, y + h, 0.6); // and the other → crosshatch
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  } else {
    // 'coat_blank' (default): bare notebook paper
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(x, y, w, h);
  }
};

// ───────────────────────────── Emblem (hull insignia) ─────────────────────────────

/** Draw the emblem decal on the hull (hull-local space). Drawn AFTER the coat, BEFORE the stat-mods. */
export const drawEmblem = (ctx: CanvasRenderingContext2D, b: Boil, loadout: Loadout | undefined): void => {
  const id = slotId(loadout, CosmeticSlot.Emblem);
  if (id === 'emblem_star') {
    // a little gold(-ish, palette-legal) five-point star centred on the hull
    ctx.save();
    ctx.strokeStyle = PALETTE.scorch;
    ctx.fillStyle = PALETTE.scorch;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 6 : 2.6;
      const px = Math.cos(ang) * r;
      const py = Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    // a faint hand-drawn boil outline ring so the decal reads as inked-on, not a sticker
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    wcircle(ctx, b, 0, 0, 7, 0.5);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  // 'emblem_none' (default): nothing
};

// ───────────────────────────── Hat (headgear, boil-animated) ─────────────────────────────

/**
 * Draw the hat ON TOP of everything (hull-local space, after the hull outline). Idle-animated using
 * the boil frame clock — gentle motion that respects reduced-motion (the boil seed freezes upstream).
 */
export const drawHat = (ctx: CanvasRenderingContext2D, b: Boil, loadout: Loadout | undefined): void => {
  const id = slotId(loadout, CosmeticSlot.Hat);
  if (id === 'hat_party') {
    // a doodled party cone perched above the hull, bobbing a touch each frame
    const bob = Math.sin(b.frame * 0.08) * 1.2;
    ctx.save();
    ctx.translate(0, -14 + bob);
    ctx.fillStyle = PALETTE.margin;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(-6, 2);
    ctx.lineTo(6, 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.6;
    wline(ctx, b, 0, -10, -6, 2, 1);
    wline(ctx, b, 0, -10, 6, 2, 1);
    wline(ctx, b, -6, 2, 6, 2, 1);
    // pom-pom on top
    ctx.fillStyle = PALETTE.scorch;
    ctx.beginPath();
    ctx.arc(0, -10, 1.6, 0, Math.PI * 2);
    ctx.fill();
    wcircle(ctx, b, 0, -10, 1.8, 0.6);
    ctx.restore();
  }
  // 'hat_none' (default): nothing
};
