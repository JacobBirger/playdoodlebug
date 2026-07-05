/**
 * Bestiary THUMBNAILS — draw a single enemy or boss into a small canvas using the REAL in-game sprite
 * renderers (`drawFoe` / `drawBoss`), so a field-guide portrait is exactly the creature you fight, not
 * a bespoke illustration that could drift. Read-only + presentation-only (never touches the sim).
 *
 * Foes are trivial: build one with the sim's `makeFoe` and draw it at the thumbnail centre.
 * Bosses live in ARENA coordinates and are built of many parts, so we spawn a real one on a scratch
 * game (reusing `spawnBoss`/`spawnMonument` — zero duplicated layout), render it at full arena size to
 * an offscreen buffer, then crop the boss body into the thumbnail. Reusing the sim's spawn keeps the
 * portraits correct even if a boss's construction changes.
 */
import { makeBoil, tickBoil } from './doodle';
import { drawFoe } from './tank';
import { drawBoss } from './boss';
import { makeFoe } from '../../shared/sim/foes';
import { spawnBoss, spawnMonument } from '../../shared/sim/boss';
import { createGame } from '../../shared/sim/state';
import { makeRng } from '../../shared/sim/rng';
import { BossKind, type FoeKindId, type BossKindId } from '../../shared/sim/types';

/** Arena the bosses expect (matches boot.ts: (ROOM+2) cells × CELL px). Used only for the scratch buffer. */
const ARENA_W = 17 * 44;
const ARENA_H = 13 * 44;

/** Draw a foe portrait centred in a `size`×`size` context. Deterministic pose (fixed rng + facing up). */
export const drawFoeThumb = (
  ctx: CanvasRenderingContext2D,
  kind: FoeKindId,
  size: number
): void => {
  const boil = makeBoil(false);
  tickBoil(boil);
  const foe = makeFoe(kind, size / 2, size / 2, makeRng(0x51e5)); // fixed seed → stable pose
  foe.ang = 0; // face a consistent direction so every portrait reads the same way
  foe.shielded = false; // show the vulnerable form (pushpin/etc.) so the creature is actually visible
  drawFoe(ctx, boil, foe, size / 2, size); // "aim" downward — a neutral, forward-facing pose
};

/** Build a specific boss kind on a scratch game by retrying seeds until the roll lands on it. */
const spawnBossOfKind = (kind: BossKindId) => {
  const game = createGame(1, 17, 13, 44);
  if (kind === BossKind.Monument) {
    spawnMonument(game.state, makeRng(1));
    return game.state.boss;
  }
  // The page bosses coin-flip primary/alt from the rng — spin seeds until we get the one we want.
  const floor =
    kind === BossKind.Blot || kind === BossKind.CrayonWorm
      ? 0
      : kind === BossKind.Fortress || kind === BossKind.ThreeRs
        ? 1
        : kind === BossKind.CootieCatcher || kind === BossKind.DiceTower
          ? 2
          : 3; // Hand
  for (let seed = 1; seed < 400; seed++) {
    spawnBoss(game.state, floor, makeRng(seed));
    if (game.state.boss?.kind === kind) return game.state.boss;
  }
  return game.state.boss; // fallback (shouldn't happen — both variants are reachable)
};

/**
 * Draw a boss portrait. We render the real boss at arena scale to an offscreen buffer, then crop a
 * square around its body (below the HP bar) and scale it into the thumbnail. `centerY` is where the
 * boss sits vertically in the arena (spawnBoss puts most at ~0.32·H, centred ones at ~0.5·H).
 */
export const drawBossThumb = (
  ctx: CanvasRenderingContext2D,
  kind: BossKindId,
  size: number,
  scratch: HTMLCanvasElement
): void => {
  const boss = spawnBossOfKind(kind);
  if (!boss) return;
  scratch.width = ARENA_W;
  scratch.height = ARENA_H;
  const sctx = scratch.getContext('2d');
  if (!sctx) return;
  sctx.clearRect(0, 0, ARENA_W, ARENA_H);
  sctx.font = '16px "Gloria Hallelujah"'; // the drawers set their own fonts; this is just a safe default
  const boil = makeBoil(false);
  tickBoil(boil);
  // The Monument tracks a "player"; give it one below so its turret faces forward in the portrait.
  drawBoss(sctx, boil, boss, ARENA_W, ARENA_H, ARENA_W / 2, ARENA_H);
  // drawBoss also paints an HP bar + name across the top (y≈58–82). Wipe that strip so the portrait is
  // just the creature — every boss body sits well below this, so nothing real is erased.
  sctx.clearRect(0, 0, ARENA_W, 96);

  // Crop a square centred on the boss body. Bosses vary in extent, so use a generous crop that fits
  // the whole doodle (multi-part bosses like the Fortress/Three-Rs span ~half the arena).
  const crop = Math.min(ARENA_W, ARENA_H) * 0.82;
  const cx = boss.x;
  // nudge the crop centre down a touch so the (now-wiped) top strip isn't wasted framing
  const cy = Math.max(boss.y, 150);
  const sx = Math.max(0, Math.min(ARENA_W - crop, cx - crop / 2));
  const sy = Math.max(0, Math.min(ARENA_H - crop, cy - crop / 2));
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch, sx, sy, crop, crop, 0, 0, size, size);
};
