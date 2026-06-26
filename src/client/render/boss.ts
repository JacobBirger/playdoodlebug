/**
 * Boss rendering — one giant doodle per floor, plus a health bar across the top. Reads boss sim
 * state only. Each boss looks distinct: an ink-blob, a turreted fort, a folded cootie-catcher, and
 * the kid's hand. hitFlash whitens the body briefly for hit feedback.
 */
import { PALETTE, type PaletteKey } from '../../shared/palette';
import { BossKind, type Boss } from '../../shared/sim/types';
import { STUDENT } from '../../shared/sim/constants';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';

const bossName = (k: number): string => {
  switch (k) {
    case BossKind.Blot:
      return 'THE BLOT';
    case BossKind.Fortress:
      return 'THE FORTRESS';
    case BossKind.CootieCatcher:
      return 'THE COOTIE-CATCHER';
    case BossKind.CrayonWorm:
      return 'THE CRAYON WORM';
    case BossKind.ThreeRs:
      return 'THE THREE Rs';
    case BossKind.DiceTower:
      return 'THE DICE TOWER';
    case BossKind.Monument:
      return 'THE MONUMENT';
    case BossKind.Student:
      return 'THE STUDENT';
    default:
      return 'THE HAND';
  }
};

const STUDENT_PHASE_TELL = ['pencil', 'pen', 'compass', 'eraser'];

const crayonColour = (key: string): string => PALETTE[key as PaletteKey] ?? PALETTE.ink;

const drawCrayonWorm = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // Each body is a chain of little crayons. Draw tail→head so the head (the weak point) reads on top.
  for (const w of boss.worms) {
    for (let i = w.segs.length - 1; i >= 0; i--) {
      const seg = w.segs[i]!;
      const head = i === 0;
      const r = head ? 13 : 11;
      // crayon barrel
      ctx.fillStyle = head && boss.hitFlash > 0 ? '#ffffff' : crayonColour(seg.col);
      ctx.beginPath();
      ctx.arc(seg.x, seg.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = head ? 2.4 : 1.8;
      wcircle(ctx, b, seg.x, seg.y, r, head ? 2.2 : 1.6);
      // paper wrapper band across the barrel
      ctx.strokeStyle = PALETTE.paper;
      ctx.lineWidth = 2;
      wline(ctx, b, seg.x - r * 0.7, seg.y, seg.x + r * 0.7, seg.y, 1.2);
    }
    // a pointed crayon tip on the head, aimed the way it's travelling
    const h = w.segs[0]!;
    const tx = h.x + Math.cos(w.dir) * 16;
    const ty = h.y + Math.sin(w.dir) * 16;
    ctx.fillStyle = crayonColour(h.col);
    ctx.beginPath();
    ctx.moveTo(h.x + Math.cos(w.dir + 1.4) * 8, h.y + Math.sin(w.dir + 1.4) * 8);
    ctx.lineTo(tx, ty);
    ctx.lineTo(h.x + Math.cos(w.dir - 1.4) * 8, h.y + Math.sin(w.dir - 1.4) * 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.8;
    wline(ctx, b, h.x, h.y, tx, ty, 1.4);
  }
};

const drawBlot = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss, w: number, h: number): void => {
  // The safe ring is centred on the blob. Everything OUTSIDE it is spilled ink (the danger).
  // Drawn with a strong, obvious wash + a bright safe-ring outline so "stand here" reads instantly.
  ctx.save();
  // dark ink flood over the whole sheet
  ctx.fillStyle = 'rgba(31,42,82,0.42)';
  ctx.fillRect(0, 0, w, h);
  // punch the clean safe circle out of it
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, boss.field, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // a bright, unmistakable edge on the safe ring (this is the "stay inside" line)
  ctx.strokeStyle = '#f7e98e';
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, boss.field, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.margin;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, boss.field, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // the blob itself (the target) sits at the centre of its own safe ring
  ctx.fillStyle = boss.hitFlash > 0 ? '#ffffff' : PALETTE.ink;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, boss.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  wcircle(ctx, b, boss.x, boss.y, boss.r + 3, 3);
};

const drawFortress = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // the core
  const exposed = boss.turrets.every((t) => t.dead);
  ctx.fillStyle = boss.hitFlash > 0 ? '#9a76b5' : exposed ? PALETTE.scorch : PALETTE.tape;
  ctx.fillRect(boss.x - 22, boss.y - 22, 44, 44);
  ctx.strokeStyle = PALETTE.graphite;
  ctx.lineWidth = 2.4;
  wrect(ctx, b, boss.x - 22, boss.y - 22, 44, 44, 2);
  if (exposed) {
    ctx.strokeStyle = PALETTE.scorch;
    wcircle(ctx, b, boss.x, boss.y, 14, 2);
  }
  // cardboard turrets
  for (const t of boss.turrets) {
    if (t.dead) continue;
    ctx.fillStyle = PALETTE.board;
    ctx.globalAlpha = t.hp >= 3 ? 1 : 0.85;
    ctx.fillRect(t.x - 15, t.y - 15, 30, 30);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = PALETTE.boardLine;
    ctx.lineWidth = 2;
    wrect(ctx, b, t.x - 15, t.y - 15, 30, 30, 1.6);
    if (t.hp < 3) {
      ctx.strokeStyle = PALETTE.ink;
      wline(ctx, b, t.x - 10, t.y - 8, t.x + 10, t.y + 9, 2.2);
    }
  }
};

const drawCootie = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // a folded fortune-teller: four facets; the open one glows as the weak point
  ctx.fillStyle = boss.hitFlash > 0 ? '#9a76b5' : PALETTE.paper;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, boss.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  wcircle(ctx, b, boss.x, boss.y, boss.r, 2);
  for (const f of boss.facets) {
    const ang = f.ang + boss.phase;
    const fx = boss.x + Math.cos(ang) * (boss.r + 6);
    const fy = boss.y + Math.sin(ang) * (boss.r + 6);
    // crease lines to each facet
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.5;
    wline(ctx, b, boss.x, boss.y, fx, fy, 1.5);
    ctx.fillStyle = f.open ? PALETTE.margin : PALETTE.foe;
    ctx.beginPath();
    ctx.arc(fx, fy, f.open ? 11 : 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    wcircle(ctx, b, fx, fy, f.open ? 11 : 8, 1.4);
  }
};

const drawHand = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // a big sketched hand gripping a pen, hovering
  ctx.save();
  ctx.translate(boss.x, boss.y);
  ctx.fillStyle = boss.hitFlash > 0 ? '#e9c9b0' : '#e8d3bf';
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2.4;
  // palm
  ctx.beginPath();
  ctx.ellipse(0, 0, 30, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  wcircle(ctx, b, 0, 0, 26, 3);
  // fingers
  for (let i = -2; i <= 2; i++) {
    ctx.fillRect(i * 11 - 4, -34, 8, 18);
    wrect(ctx, b, i * 11 - 4, -34, 8, 18, 1.4);
  }
  // the pen it holds, angled down
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 4;
  wline(ctx, b, 6, 6, 30, 40, 1.6);
  ctx.restore();
};

const drawThreeRs = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // a chalkboard core with three roaming chalk "eyes". The core darkens to a slate while shielded and
  // brightens (exposed) once the eyes are popped. Eyes are chalk rings with a pupil.
  const exposed = boss.turrets.every((t) => t.dead);
  ctx.fillStyle = boss.hitFlash > 0 ? '#9a76b5' : exposed ? PALETTE.scorch : '#2f3b2f';
  ctx.fillRect(boss.x - 26, boss.y - 20, 52, 40);
  ctx.strokeStyle = PALETTE.board; // wooden chalkboard frame
  ctx.lineWidth = 3;
  wrect(ctx, b, boss.x - 26, boss.y - 20, 52, 40, 2);
  // three chalk "R" marks scrawled on the slate (the detention lines)
  ctx.strokeStyle = PALETTE.paper;
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = exposed ? 0.4 : 0.8;
  for (let i = -1; i <= 1; i++) wline(ctx, b, boss.x + i * 12 - 3, boss.y - 8, boss.x + i * 12 - 3, boss.y + 8, 1.2);
  ctx.globalAlpha = 1;
  // the eyes
  for (const t of boss.turrets) {
    if (t.dead) continue;
    ctx.fillStyle = PALETTE.paper;
    ctx.beginPath();
    ctx.arc(t.x, t.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    wcircle(ctx, b, t.x, t.y, 12, 1.6);
    // pupil tracking the board centre (so they read as eyes watching)
    const a = Math.atan2(boss.y - t.y, boss.x - t.x);
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(t.x + Math.cos(a) * 4, t.y + Math.sin(a) * 4, 4, 0, Math.PI * 2);
    ctx.fill();
    if (t.hp < 2) {
      // cracked chalk: a hairline once chipped
      ctx.strokeStyle = PALETTE.graphite;
      wline(ctx, b, t.x - 7, t.y - 5, t.x + 6, t.y + 7, 1.2);
    }
  }
};

const drawDiceTower = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // a stack of cardboard cubes (one per remaining tier) with pip dots; a telegraph ring grows during
  // wind-up (boss.field) and a little shake while charging.
  if (boss.field > 0.5) {
    // landing/charge telegraph shadow on the ground
    ctx.strokeStyle = PALETTE.margin;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 2;
    wcircle(ctx, b, boss.x, boss.y, boss.field, 2);
    ctx.globalAlpha = 1;
  }
  const tiers = Math.max(1, boss.stage);
  const shake = boss.phase >= 1 && boss.phase < 2 ? (Math.sin(boss.field * 6) * 2) : 0;
  const size = 22;
  for (let i = 0; i < tiers; i++) {
    const cy = boss.y + (tiers - 1) * (size * 0.5) - i * size; // stack upward
    const cx = boss.x + (i % 2 === 0 ? shake : -shake);
    ctx.fillStyle = boss.hitFlash > 0 ? '#d9c39a' : PALETTE.board;
    ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
    ctx.strokeStyle = PALETTE.boardLine;
    ctx.lineWidth = 2;
    wrect(ctx, b, cx - size / 2, cy - size / 2, size, size, 1.6);
    // a couple of die pips
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(cx - 5, cy - 5, 2, 0, Math.PI * 2);
    ctx.arc(cx + 5, cy + 5, 2, 0, Math.PI * 2);
    ctx.fill();
  }
};

const drawMonument = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  boss: Boss,
  aimAtX: number,
  aimAtY: number
): void => {
  // THE MONUMENT is the player's TANK MODEL, drawn big in graphite — same parts + render order as
  // drawTank (treads → hull → barrel → turret cap), just scaled up. DORMANT (boss.stage > 0): an
  // "ideal tank" statue on a plinth with a sparkle, turret resting forward. AWAKE: it wanders like the
  // tank enemy (boss.phase = hull facing) and its turret tracks the player.
  const dormant = boss.stage > 0;
  const S = 1.7; // scale over the player tank
  const ink = PALETTE.ink;
  const body = boss.hitFlash > 0 ? '#ffffff' : PALETTE.graphite;
  // hull faces boss.phase while awake; rests facing down (toward the player) as a statue
  const hullAng = dormant ? Math.PI / 2 : boss.phase;
  // turret aims at the player when awake; rests aligned with the hull while dormant
  const turAng = dormant ? hullAng : Math.atan2(aimAtY - boss.y, aimAtX - boss.x);

  if (dormant) {
    // a plinth under the statue (world-aligned, not hull-rotated)
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.fillStyle = PALETTE.tape;
    ctx.fillRect(-30 * 1, 24, 60, 9);
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.8;
    wrect(ctx, b, -30, 24, 60, 9, 1.6);
    ctx.restore();
  }

  // ── hull (rotated to the hull facing) — treads + body, same shapes as drawTank × S ──
  ctx.save();
  ctx.translate(boss.x, boss.y);
  ctx.rotate(hullAng);
  ctx.fillStyle = '#3a3a3a';
  for (const sy of [-12, 8]) ctx.fillRect(-15 * S, sy * S, 30 * S, 6 * S);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2 * S;
  for (const sy of [-12, 8]) wrect(ctx, b, -15 * S, sy * S, 30 * S, 6 * S, 1);
  ctx.fillStyle = body;
  ctx.fillRect(-13 * S, -10 * S, 26 * S, 20 * S);
  ctx.lineWidth = 2.4 * S;
  ctx.strokeStyle = ink;
  wrect(ctx, b, -13 * S, -10 * S, 26 * S, 20 * S, 1.6);
  ctx.restore();

  // ── turret barrel (rotated to the aim) ──
  ctx.save();
  ctx.translate(boss.x, boss.y);
  ctx.rotate(turAng);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 4 * S;
  wline(ctx, b, 0, 0, 20 * S, 0, 1.2);
  ctx.restore();

  // ── turret base cap ──
  ctx.lineWidth = 2 * S;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, 7 * S, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  wcircle(ctx, b, boss.x, boss.y, 7 * S, 1);

  // dormant: an "ideal" sparkle on the hull (cosmetic), wiped away as it wakes
  if (dormant) {
    ctx.strokeStyle = PALETTE.paper;
    ctx.lineWidth = 1.6;
    wline(ctx, b, boss.x + 14, boss.y - 14, boss.x + 20, boss.y - 20, 1);
    wline(ctx, b, boss.x + 20, boss.y - 14, boss.x + 14, boss.y - 20, 1);
  }
};

const drawStudent = (ctx: CanvasRenderingContext2D, b: Boil, boss: Boss): void => {
  // THE STUDENT drawn HUGE on the front cover: a big doodle kid gripping the tool of the current
  // phase. A ruler-beam telegraph line is drawn while the sweep is winding up (boss.field low).
  ctx.save();
  ctx.translate(boss.x, boss.y);
  // big round head
  ctx.fillStyle = boss.hitFlash > 0 ? '#ffffff' : '#e8d3bf';
  ctx.beginPath();
  ctx.arc(0, 0, boss.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 3;
  wcircle(ctx, b, 0, 0, boss.r, 3);
  // scribbly hair
  ctx.lineWidth = 2;
  for (let i = -3; i <= 3; i++) {
    wline(ctx, b, i * 6, -boss.r + 2, i * 7, -boss.r - 10, 1.6);
  }
  // eyes (a determined glare — this is the final boss)
  ctx.fillStyle = PALETTE.ink;
  for (const ex of [-10, 10]) {
    ctx.beginPath();
    ctx.arc(ex, -4, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // a flat focused mouth
  ctx.strokeStyle = PALETTE.ink;
  wline(ctx, b, -10, 12, 10, 12, 1.4);
  // the tool of the current phase, held out to one side (pencil/pen/compass/eraser)
  const phase = Math.min(3, Math.max(0, boss.stage));
  const toolCol = phase === 1 ? PALETTE.ink : phase === 2 ? PALETTE.margin : PALETTE.graphite;
  ctx.strokeStyle = toolCol;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  wline(ctx, b, boss.r - 4, 6, boss.r + 26, 18, 1.4);
  ctx.lineCap = 'butt';
  ctx.restore();

  // ruler-beam telegraph: a faint margin-red line along the locked sweep angle during wind-up
  if (boss.field <= STUDENT.rulerWindup) {
    ctx.save();
    ctx.strokeStyle = PALETTE.margin;
    ctx.globalAlpha = 0.35 + 0.35 * (1 - boss.field / STUDENT.rulerWindup);
    ctx.lineWidth = 3;
    const L = 1000;
    wline(
      ctx,
      b,
      boss.x - Math.cos(boss.dir) * L,
      boss.y - Math.sin(boss.dir) * L,
      boss.x + Math.cos(boss.dir) * L,
      boss.y + Math.sin(boss.dir) * L,
      2
    );
    ctx.restore();
    ctx.globalAlpha = 1;
  }
};

export const drawBoss = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  boss: Boss,
  w: number,
  h: number,
  /** player position — the Monument's turret tracks it (other bosses ignore it). Defaults to centre. */
  playerX = w / 2,
  playerY = h / 2
): void => {
  switch (boss.kind) {
    case BossKind.Blot:
      drawBlot(ctx, b, boss, w, h);
      break;
    case BossKind.Fortress:
      drawFortress(ctx, b, boss);
      break;
    case BossKind.CootieCatcher:
      drawCootie(ctx, b, boss);
      break;
    case BossKind.Hand:
      drawHand(ctx, b, boss);
      break;
    case BossKind.CrayonWorm:
      drawCrayonWorm(ctx, b, boss);
      break;
    case BossKind.ThreeRs:
      drawThreeRs(ctx, b, boss);
      break;
    case BossKind.DiceTower:
      drawDiceTower(ctx, b, boss);
      break;
    case BossKind.Monument:
      drawMonument(ctx, b, boss, playerX, playerY);
      break;
    case BossKind.Student:
      drawStudent(ctx, b, boss);
      break;
  }

  // a DORMANT Monument shows no HP bar — instead a "shoot it to wake it" prompt with the hits left.
  const dormantMonument = boss.kind === BossKind.Monument && boss.stage > 0;
  const pad = 60;
  const barW = w - pad * 2;
  const y = 70;
  if (dormantMonument) {
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '16px "Gloria Hallelujah"';
    ctx.fillText('THE MONUMENT', w / 2, y - 6);
    ctx.font = '13px "Patrick Hand"';
    ctx.fillStyle = PALETTE.graphite;
    ctx.fillText(`shoot the statue to wake it — ${boss.stage} more`, w / 2, y + 12);
    ctx.textAlign = 'left';
    return;
  }

  // health bar across the top
  ctx.fillStyle = 'rgba(31,42,82,0.15)';
  ctx.fillRect(pad, y, barW, 12);
  ctx.fillStyle = PALETTE.margin;
  ctx.fillRect(pad, y, barW * Math.max(0, boss.hp / boss.maxHp), 12);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad, y, barW, 12);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '16px "Gloria Hallelujah"';
  ctx.fillText(bossName(boss.kind), w / 2, y - 6);
  // THE STUDENT: name the current tool-phase under the bar so the escalation reads.
  if (boss.kind === BossKind.Student) {
    ctx.font = '12px "Patrick Hand"';
    ctx.fillStyle = PALETTE.graphite;
    ctx.fillText(STUDENT_PHASE_TELL[Math.min(3, Math.max(0, boss.stage))]!, w / 2, y + 26);
  }
  ctx.textAlign = 'left';
};
