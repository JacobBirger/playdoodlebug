/**
 * The player tank and enemy doodles — PORTED from the demo's drawTank()/drawFoe().
 * The player is crisp ballpoint navy; damage is rendered diegetically as crumple scribbles across
 * the hull (no abstract hearts). Enemies are looser, sketchier, angrier — the visual opposite.
 */
import { PALETTE } from '../../shared/palette';
import { FoeKind, Stat, type Foe, type Player } from '../../shared/sim/types';
import { clipSize, reloadFrames, SCORCH } from '../../shared/sim/constants';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';
import { drawBodyFill, drawEmblem, drawMuzzle, inkColor, type Loadout } from './cosmetics';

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
  // PRESS HARDER (the Red-Pen Pact's damage-up) — a heavy red correction scribble pressed across the
  // hull; it gets bolder/darker the more levels you've stacked, the "pressed harder" tell.
  const press = stats[Stat.PressHarder] ?? 0;
  if (press > 0) {
    ctx.strokeStyle = PALETTE.margin;
    ctx.lineWidth = 2 + Math.min(press, 4) * 0.7; // a thicker, harder press with more levels
    ctx.lineCap = 'round';
    wline(ctx, b, -11, -6, 11, 6, 2.6);
    wline(ctx, b, -11, 6, 11, -6, 2.6); // a bold red cross — pressed hard into the page
    ctx.lineCap = 'butt';
  }
};

/**
 * Draw the player tank with its cosmetic loadout, in the LOCKED render order (design §D.2):
 *   treads → base COAT (fill) → EMBLEM decal → FUNCTIONAL STAT MODS (shimmer, on top) → crumple
 *   → hull outline (INK colour) → turret (ink) → HAT (on top of all).
 * `loadout` is presentation-only (fetched from the server; never in the sim). The Ink slot colours the
 * hull/turret outline here and the player's projectiles in scene.ts — enemy fire is never tinted.
 * `crumple = startHp - hp`: 0 crisp .. higher = more damage scribbles.
 */
export const drawTank = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  x: number,
  y: number,
  bodyAng: number,
  turAng: number,
  loadout: Loadout | undefined,
  crumple: number,
  stats: number[],
  emblemData?: string | null,
  /** ENDGAME: Red-Pen Pacts accepted this run — drawn as bold red strikethroughs (the heart cost). */
  pactsTaken = 0
): void => {
  const ink = inkColor(loadout); // hull/turret line colour from the equipped Ink

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bodyAng);
  // treads
  ctx.fillStyle = '#3a3a3a';
  for (const sy of [-12, 8]) ctx.fillRect(-15, sy, 30, 6);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  for (const sy of [-12, 8]) wrect(ctx, b, -15, sy, 30, 6, 1);

  // 1) BODY FILL — the hull is inked in with the equipped Ink colour (no separate coat)
  drawBodyFill(ctx, b, loadout);
  // 2) FUNCTIONAL STAT MODS — the "this makes me faster" doodles, always ON TOP of the body fill so
  //    they can never be confused with a bought look (they keep their own look/feedback).
  drawStatDoodles(ctx, b, stats);
  // crumple scribbles as it takes damage (functional damage feedback, above cosmetics)
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.8;
  for (let i = 0; i < crumple; i++) {
    wline(ctx, b, -12 + i * 3, -9 + i * 2, 12 - i * 2, 9 - i, 2.4);
  }
  ctx.globalAlpha = 1;
  // ENDGAME — the Red-Pen Pact's cost: a bold red strikethrough across the hull, one per accepted
  // Pact (the teacher's correction line). Distinct from grey crumple — it marks the bargain, not a hit.
  if (pactsTaken > 0) {
    ctx.save();
    ctx.strokeStyle = PALETTE.margin;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (let i = 0; i < pactsTaken; i++) {
      const yy = -5 + i * 9;
      wline(ctx, b, -13, yy, 13, yy + 2, 2.8);
    }
    ctx.restore();
  }
  // 4) hull OUTLINE in the ink colour, over the filled+decaled body
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = ink;
  wrect(ctx, b, -13, -10, 26, 20, 1.6);
  ctx.restore();

  // turret (drawn in world space so it aims at the cursor independent of the hull) — ink colour.
  // The MUZZLE attachment rides the barrel tip, so it's drawn here in the same turret-rotated frame.
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turAng);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4;
  wline(ctx, b, 0, 0, 20, 0, 1.2);
  drawMuzzle(ctx, b, loadout); // 5) muzzle attachment at the end of the barrel
  ctx.restore();

  // turret base — ink-coloured cap
  ctx.lineWidth = 2;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  wcircle(ctx, b, x, y, 7, 1);

  // EMBLEM decal — painted ON TOP of the turret mount, centred + sized to the cap, so it reads like a
  // turret-top marking and is never hidden. Hull-rotated; drawn last (the mount is structural, not a
  // stat-mod, so this doesn't break "stat-doodles read above cosmetics").
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(bodyAng);
  drawEmblem(ctx, b, loadout, emblemData);
  ctx.restore();
};

/**
 * PENCIL clip status floated just above the player's tank: a row of lead pips while shooting, or a
 * filling "reloading" bar mid-reload. Reads straight from sim state — `fireCd > 0` is our "is
 * shooting" proxy, `reload > 0` is "is reloading". Drawn in world space (no hull rotation).
 */
export const drawTankAmmo = (
  ctx: CanvasRenderingContext2D,
  p: Player,
  x: number,
  y: number
): void => {
  const top = y - 24; // float above the hull/turret
  if (p.reload > 0) {
    // reloading bar (fills back up as the reload completes)
    const total = reloadFrames(p.gun, p.stats[Stat.Reload] ?? 0);
    const frac = 1 - p.reload / total;
    const bw = 34;
    const bh = 5;
    const bx = x - bw / 2;
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, top, bw, bh);
    ctx.fillStyle = PALETTE.scorch;
    ctx.fillRect(bx, top, bw * frac, bh);
    return;
  }
  if (p.fireCd <= 0) return; // only show pips in the moments around a shot
  const clip = Math.round(clipSize(p.gun, p.stats[Stat.ClipSize] ?? 0));
  const shown = Math.min(clip, 12); // cap so a huge clip doesn't sprawl off-tank
  const pw = 3;
  const gap = 2;
  const rowW = shown * pw + (shown - 1) * gap;
  let px = x - rowW / 2;
  for (let i = 0; i < shown; i++) {
    ctx.fillStyle = i < p.ammo ? PALETTE.ink : 'rgba(31,42,82,0.2)';
    ctx.fillRect(px, top, pw, 6);
    px += pw + gap;
  }
};

/** Amber the glue-gunner already uses for its reservoir + shots — the "you're gummed" tell colour. */
const GLUE_AMBER = 'rgba(210,170,70,0.85)';

/**
 * GLUE indicator: while the player is gummed (`p.glue > 0`, movement slowed), ring the hull with amber
 * glue drips so it's obvious the tank is stuck. Disappears the instant the glue timer runs out (back to
 * normal speed). Presentation-only — reads `p.glue` from the sim, never writes it. Drawn in world space
 * (no hull rotation) so the drips always hang "down"/around the tank.
 */
export const drawGlueIndicator = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  p: Player,
  x: number,
  y: number
): void => {
  if (p.glue <= 0) return;
  ctx.save();
  // a soft amber glow washing the hull so the whole tank reads "stuck", plus a few drip globs around it
  ctx.fillStyle = GLUE_AMBER;
  ctx.globalAlpha = 0.35;
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // drip globs that wobble a touch (uses the frame for a lazy ooze; presentation, non-deterministic ok)
  ctx.strokeStyle = 'rgba(138,101,54,0.9)'; // PALETTE.boardLine — the glue outline
  ctx.lineWidth = 1.4;
  const drips = 6;
  for (let i = 0; i < drips; i++) {
    const a = (i / drips) * Math.PI * 2;
    const wob = Math.sin(b.frame * 0.08 + i) * 1.5;
    const dx = x + Math.cos(a) * 16;
    const dy = y + Math.sin(a) * 14 + 2 + wob;
    const r = 3 + Math.sin(b.frame * 0.06 + i * 1.7) * 1;
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
};

/**
 * SCORCH fuel bar floated above the tank: full when topped up, draining as you flame, refilling when
 * you let go. Goes red while locked (ran dry — must fully recharge before it'll fire again).
 */
export const drawTankFuel = (
  ctx: CanvasRenderingContext2D,
  p: Player,
  x: number,
  y: number
): void => {
  const frac = Math.max(0, Math.min(1, p.fuel / SCORCH.fuelMax));
  if (frac >= 1) return; // a full tank needs no readout — only show it while it matters
  const top = y - 24;
  const bw = 34;
  const bh = 5;
  const bx = x - bw / 2;
  ctx.strokeStyle = PALETTE.graphite;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx, top, bw, bh);
  ctx.fillStyle = p.fuelLock ? PALETTE.margin : PALETTE.scorch;
  ctx.fillRect(bx, top, bw * frac, bh);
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
    case FoeKind.Spitwad: {
      // a crumpled spitball: a lumpy wad of notebook paper (jagged blob) with crease scribbles and a
      // wet "smudge" trail, plus a little straw it spits through. Reads as paper, not a tank.
      ctx.fillStyle = '#e9e4d2'; // dingy paper-white wad
      ctx.beginPath();
      const lumps = 9;
      for (let i = 0; i <= lumps; i++) {
        const a = (i / lumps) * Math.PI * 2;
        const rr = 9 + Math.sin(a * 3 + f.phase) * 2.4; // jagged crumple radius
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      // crease scribbles across the wad
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.6;
      wline(ctx, b, -6, -3, 5, 2, 1);
      wline(ctx, b, -3, 4, 4, -4, 1);
      wline(ctx, b, -7, 1, 2, 5, 1);
      ctx.globalAlpha = 1;
      // the straw it spits through (points the way it's aiming)
      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 2;
      wline(ctx, b, 7, 0, 15, 0, 1);
      break;
    }
    case FoeKind.RedTank: {
      // a red ballpoint tank — same scribble-tank silhouette as the grunt but drawn in dark Harvard
      // crimson, with treads + a hull cross, so it reads as a heavier, hostile cousin.
      ctx.fillStyle = PALETTE.crimson;
      ctx.strokeStyle = PALETTE.crimson;
      // treads
      for (const sy of [-11, 7]) {
        ctx.globalAlpha = 0.85;
        ctx.fillRect(-13, sy, 26, 5);
        ctx.globalAlpha = 1;
      }
      // hull
      ctx.globalAlpha = 0.85;
      ctx.fillRect(-12, -7, 24, 14);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2;
      wrect(ctx, b, -12, -8, 24, 16, 2);
      // a cross of crumple/aggression scribbles on the hull
      ctx.lineWidth = 1.6;
      wline(ctx, b, -9, -4, 9, 4, 1.4);
      wline(ctx, b, -9, 4, 9, -4, 1.4);
      break;
    }
    case FoeKind.BlackTank: {
      // a heavier black ballpoint tank — a double-outlined armoured hull (reads as the tougher,
      // 2-HP bruiser). Cracks show once it's taken a hit (hp below its max of 2).
      ctx.fillStyle = PALETTE.coal;
      ctx.strokeStyle = PALETTE.coal;
      for (const sy of [-12, 8]) ctx.fillRect(-14, sy, 28, 5); // chunky treads
      ctx.fillRect(-13, -8, 26, 16); // hull
      ctx.lineWidth = 2.6;
      wrect(ctx, b, -13, -9, 26, 18, 2);
      wrect(ctx, b, -10, -6, 20, 12, 1.6); // inner armour plate (double outline = armoured)
      if (f.hp < 2) {
        // damaged: red cracks across the plate
        ctx.strokeStyle = PALETTE.laser;
        ctx.lineWidth = 1.6;
        wline(ctx, b, -8, -3, 6, 4, 1.4);
        wline(ctx, b, 2, -5, -4, 5, 1.4);
      }
      break;
    }
    case FoeKind.Crumple: {
      // a wad of crumpled notebook paper that rolls & ricochets — a jagged paper blob with crease
      // scribbles (no face, no barrel: it just tumbles into you).
      ctx.fillStyle = '#e9e4d2';
      ctx.beginPath();
      const cl = 8;
      for (let i = 0; i <= cl; i++) {
        const a = (i / cl) * Math.PI * 2;
        const rr = 11 + Math.sin(a * 3 + f.phase) * 3;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.6;
      wline(ctx, b, -7, -4, 6, 3, 1);
      wline(ctx, b, -4, 5, 5, -5, 1);
      wline(ctx, b, -8, 2, 3, 6, 1);
      ctx.globalAlpha = 1;
      break;
    }
    case FoeKind.Inkling: {
      // a timid ink-blot: a dark splat with two big worried eyes (it's running away). Sized to f.r so
      // it stays a round blob whatever the radius — the old shape was tuned around a base of 8.
      const k = f.r / 8; // scale factor vs. the original size
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      const il = 8;
      for (let i = 0; i <= il; i++) {
        const a = (i / il) * Math.PI * 2;
        const rr = (8 + Math.sin(a * 4 + f.phase) * 2) * k;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // worried white eyes
      ctx.fillStyle = PALETTE.paper;
      ctx.beginPath();
      ctx.arc(2 * k, -2 * k, 2.6 * k, 0, Math.PI * 2);
      ctx.arc(-3 * k, -1 * k, 2.2 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(2.6 * k, -2 * k, 1.1 * k, 0, Math.PI * 2);
      ctx.arc(-2.6 * k, -1 * k, 1.1 * k, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case FoeKind.PaperClip: {
      // a bent-wire paper clip: the classic elongated double-bend of a real clip — a long outer loop
      // and a nested inner loop, both rounded at the ends. Larger & longer so it reads clearly.
      ctx.strokeStyle = PALETTE.graphite;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const L = 20; // half-length of the clip (it's drawn rotated to f.ang, so "long" = along x)
      // OUTER loop: a long U that wraps around the right end
      ctx.beginPath();
      ctx.moveTo(-L, -7);
      ctx.lineTo(L - 7, -7);
      ctx.arc(L - 7, 0, 7, -Math.PI / 2, Math.PI / 2); // rounded right end
      ctx.lineTo(-L + 4, 7);
      ctx.stroke();
      // INNER loop: a shorter U nested inside, wrapping the LEFT end (the signature clip bend)
      ctx.beginPath();
      ctx.moveTo(L - 6, 3.5);
      ctx.lineTo(-L + 8, 3.5);
      ctx.arc(-L + 8, 0, 3.5, Math.PI / 2, -Math.PI / 2, true); // rounded left end
      ctx.lineTo(L - 6, -3.5);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
      break;
    }
    case FoeKind.DoodleSprout: {
      // a rooted scribble-blob with a sprouting curl on top — the "source" that buds grunts.
      ctx.fillStyle = PALETTE.foe;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(0, 2, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      wcircle(ctx, b, 0, 2, 11, 1.6);
      // a little sprout curl growing out the top (pulses with its bud timer)
      const grow = 6 + Math.sin(f.phase) * 2;
      wline(ctx, b, 0, -8, 0, -8 - grow, 1.4);
      wline(ctx, b, 0, -8 - grow, 4, -10 - grow, 1.2); // leaf
      wline(ctx, b, 0, -8 - grow * 0.6, -4, -9 - grow * 0.6, 1.2);
      break;
    }
    case FoeKind.StapleGun: {
      // a stationary staple turret: a squat metal block with a barrel slot. Reads as machinery.
      ctx.fillStyle = PALETTE.graphite;
      ctx.fillRect(-12, -8, 22, 16);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.2;
      wrect(ctx, b, -12, -8, 24, 16, 2);
      // the barrel slot it staples through (toward its facing)
      ctx.fillStyle = PALETTE.coal;
      ctx.fillRect(8, -3, 10, 6);
      // a couple of staple ridges on top
      ctx.strokeStyle = PALETTE.tape;
      ctx.lineWidth = 1.6;
      wline(ctx, b, -7, -4, -7, 4, 1);
      wline(ctx, b, -2, -4, -2, 4, 1);
      break;
    }
    case FoeKind.SmudgeWraith: {
      // a ghostly pencil-smudge: a soft grey shaded blob. Faint (concealed) while shielded on smudge.
      ctx.globalAlpha = f.shielded ? 0.35 : 0.9;
      ctx.fillStyle = PALETTE.graphite;
      ctx.beginPath();
      const wl = 16;
      for (let i = 0; i <= wl; i++) {
        const a = (i / wl) * Math.PI * 2;
        // nearly round, with only a faint wobble so it reads as a soft smudge orb (not a lumpy blob)
        const rr = 13 + Math.sin(a * 3 + f.phase) * 1.2;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // smudge hatching streaks
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = f.shielded ? 0.25 : 0.6;
      wline(ctx, b, -8, -4, 8, -1, 1);
      wline(ctx, b, -9, 1, 7, 4, 1);
      ctx.globalAlpha = 1;
      break;
    }
    case FoeKind.GlobMother: {
      // a big bulbous ink glob (the splitter): a fat dark blob with smaller blobs budding off it,
      // cracked (lighter) once it's taken a hit.
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      const gl = 11;
      for (let i = 0; i <= gl; i++) {
        const a = (i / gl) * Math.PI * 2;
        const rr = 14 + Math.sin(a * 3 + f.phase) * 2.5;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // budding child blobs clinging to it
      ctx.beginPath();
      ctx.arc(11, -8, 4, 0, Math.PI * 2);
      ctx.arc(-10, 9, 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (f.hp < 2) {
        // cracked open: a graphite seam where it's about to split
        ctx.strokeStyle = PALETTE.paper;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = 0.8;
        wline(ctx, b, -6, -6, 5, 7, 1.4);
        ctx.globalAlpha = 1;
      }
      break;
    }
    case FoeKind.GlueGunner: {
      // an amber "glue tank": scribble-tank hull washed in glue-amber, with a little dripping nozzle.
      ctx.fillStyle = PALETTE.board;
      ctx.strokeStyle = PALETTE.boardLine;
      // treads
      for (const sy of [-11, 7]) {
        ctx.globalAlpha = 0.85;
        ctx.fillRect(-13, sy, 26, 5);
        ctx.globalAlpha = 1;
      }
      // hull
      ctx.globalAlpha = 0.75;
      ctx.fillRect(-12, -7, 24, 14);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.2;
      wrect(ctx, b, -12, -8, 24, 16, 2);
      // a fat glue tank/reservoir on top + a couple of drip blobs (the tell it's a gluer, not a gun)
      ctx.fillStyle = 'rgba(210,170,70,0.6)';
      ctx.beginPath();
      ctx.arc(-2, 0, 4, 0, Math.PI * 2);
      ctx.arc(4, 2, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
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

  // a turret line aiming at the player (skip kinds that draw their own barrel or don't shoot one:
  // plane/eraser/doodlebug, the spitwad which spits through its own straw, and the early-page
  // creatures + late blobs that have no directed barrel — only the StapleGun among the new kinds
  // shows a turret line)
  if (
    f.kind !== FoeKind.Plane &&
    f.kind !== FoeKind.Eraser &&
    f.kind !== FoeKind.Doodlebug &&
    f.kind !== FoeKind.Spitwad &&
    f.kind !== FoeKind.Crumple &&
    f.kind !== FoeKind.Inkling &&
    f.kind !== FoeKind.PaperClip &&
    f.kind !== FoeKind.DoodleSprout &&
    f.kind !== FoeKind.SmudgeWraith &&
    f.kind !== FoeKind.GlobMother
  ) {
    ctx.strokeStyle =
      f.kind === FoeKind.RedTank
        ? PALETTE.crimson
        : f.kind === FoeKind.BlackTank
          ? PALETTE.coal
          : f.kind === FoeKind.GlueGunner
            ? PALETTE.boardLine
            : PALETTE.ink;
    ctx.lineWidth = 3;
    const a = Math.atan2(aimAtY - f.y, aimAtX - f.x);
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(a);
    wline(ctx, b, 0, 0, 16, 0, 1.2);
    ctx.restore();
  }

  // LASER mark: a red targeting reticle over a painted foe — the tell that a real shot will detonate it
  if (f.marked) {
    ctx.save();
    ctx.strokeStyle = PALETTE.laser;
    ctx.lineWidth = 1.8;
    const rr = f.r + 5;
    wcircle(ctx, b, f.x, f.y, rr, 1.2);
    // little crosshair ticks
    for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const ix = f.x + Math.cos(ang) * rr;
      const iy = f.y + Math.sin(ang) * rr;
      wline(ctx, b, ix, iy, f.x + Math.cos(ang) * (rr + 4), f.y + Math.sin(ang) * (rr + 4), 1);
    }
    ctx.restore();
  }
};
