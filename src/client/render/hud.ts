/**
 * HUD + overlays. The HUD speaks the game's voice: "armour" as crumpling tank icons (diegetic
 * health), the active pen named in its colour, a compact stat readout, and the page/room you're on.
 * Overlays (title, Barracks, crumpled, won) stay quiet and disciplined per the contract.
 */
import { PALETTE } from '../../shared/palette';
import { PENS, clipSize, reloadFrames } from '../../shared/sim/constants';
import { PenId, Stat, RoomKind, type GameState, type Offer, type Player } from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wline } from './doodle';

const FLOOR_NAMES = ['The Margins', 'Detention', 'The Box Fort', 'The Last Page'];
const FLOOR_SUBTITLES = [
  'graph paper — learn the ricochet',
  'ruled notebook — mind the live red margin',
  'corrugated cardboard — a real box fort',
  'scorched foolscap — everything burns',
];
const STAT_LABEL: Record<number, string> = {
  [Stat.MoveSpeed]: 'speed',
  [Stat.FireRate]: 'fire-rate',
  [Stat.ShotSpeed]: 'shot-speed',
  [Stat.Range]: 'range',
  [Stat.Bounce]: 'bounce',
  [Stat.ClipSize]: 'clip',
  [Stat.Reload]: 'reload',
};

const penColor = (key: string): string => (key === 'scorch' ? PALETTE.scorch : PALETTE.graphite);

/** PENCIL ammo: a row of lead pips when loaded, or a depleting "reloading…" bar mid-reload. */
const drawAmmo = (ctx: CanvasRenderingContext2D, p: Player, clip: number): void => {
  const y = 86;
  if (p.reload > 0) {
    // reloading bar (fills back up as the reload completes)
    const total = reloadFrames(p.stats[Stat.Reload] ?? 0);
    const frac = 1 - p.reload / total;
    ctx.fillStyle = PALETTE.graphite;
    ctx.font = '12px "Patrick Hand"';
    ctx.fillText('reloading', 12, y + 4);
    const bx = 78;
    const bw = 90;
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, y - 7, bw, 9);
    ctx.fillStyle = PALETTE.scorch;
    ctx.fillRect(bx, y - 7, bw * frac, 9);
    return;
  }
  // lead pips
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '12px "Patrick Hand"';
  ctx.fillText('lead', 12, y + 4);
  const max = Math.round(clip);
  for (let i = 0; i < max; i++) {
    const px = 48 + i * 9;
    if (px > 48 + 18 * 9) break; // don't overflow with huge clips
    ctx.fillStyle = i < p.ammo ? PALETTE.ink : 'rgba(31,42,82,0.2)';
    ctx.fillRect(px, y - 6, 5, 9);
  }
};

const offerLabel = (o: Offer): string =>
  o.type === 'pen' ? PENS[o.pen].name : `+1 ${STAT_LABEL[o.stat]}`;

export const drawHUD = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState): void => {
  const p = s.player;
  const w = s.cols * s.cell;
  ctx.textAlign = 'left';

  // health = a row of tank icons that crumple as you lose hp
  ctx.fillStyle = PALETTE.ink;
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

  // active pen + its trait
  const g = PENS[p.gun];
  ctx.fillStyle = penColor(g.col);
  ctx.font = '18px "Gloria Hallelujah"';
  ctx.fillText(g.name, 12, 50);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '13px "Patrick Hand"';
  const bounce = (p.stats[Stat.Bounce] ?? 0) + g.bounces;
  ctx.fillText(p.gun === PenId.Pencil ? `ricochet ×${bounce}` : g.blurb, 12, 68);
  // PENCIL ammo indicator: a row of "lead" pips, or a reloading bar
  if (p.gun === PenId.Pencil) {
    drawAmmo(ctx, p, clipSize(p.stats[Stat.ClipSize] ?? 0));
  }

  // only show the swap hint once you carry a second pen
  const other = p.pens.find((pen) => pen !== p.gun);
  if (other !== undefined) ctx.fillText(`[Q] swap → ${PENS[other].name}`, 12, 104);
  else ctx.fillText('one pen — find another in a barracks', 12, 104);

  // compact stat readout (only non-zero), bottom-left
  ctx.font = '12px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  const parts: string[] = [];
  for (const id of [
    Stat.MoveSpeed,
    Stat.FireRate,
    Stat.ShotSpeed,
    Stat.Range,
    Stat.Bounce,
    Stat.ClipSize,
    Stat.Reload,
  ]) {
    const lvl = p.stats[id] ?? 0;
    if (lvl > 0) parts.push(`${STAT_LABEL[id]}+${lvl}`);
  }
  if (parts.length) ctx.fillText(parts.join('   '), 12, s.rows * s.cell - 12);

  // page + room, top-right
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '16px "Gloria Hallelujah"';
  ctx.fillText(FLOOR_NAMES[s.floor] ?? `Floor ${s.floor + 1}`, w - 12, 24);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '12px "Patrick Hand"';
  const kindLabel =
    s.roomKind === RoomKind.Barracks
      ? 'barracks'
      : s.roomKind === RoomKind.Boss
        ? 'boss'
        : `room ${s.roomIndex + 1}`;
  ctx.fillText(`${kindLabel}   ·   depth ${s.depth}`, w - 12, 42);
  if (s.roomKind !== RoomKind.Barracks) {
    ctx.fillText('foes left: ' + s.foes.length, w - 12, 60);
  }
  ctx.textAlign = 'left';
};

/**
 * The "new page" transition card: page number + name + subtitle, fading as the timer runs down so a
 * floor change reads as a real event (each floor is a different sheet of the notebook, design §5).
 */
export const drawFloorIntro = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  floor: number,
  framesLeft: number,
  totalFrames: number
): void => {
  // ease in for the first ~25%, hold, then fade out over the last ~40%
  const t = framesLeft / totalFrames;
  const alpha = t > 0.6 ? (1 - t) / 0.4 : Math.min(1, t / 0.4);
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = 'rgba(243,239,225,.72)';
  ctx.fillRect(0, h / 2 - 86, w, 172);
  ctx.strokeStyle = PALETTE.margin;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h / 2 - 86);
  ctx.lineTo(w, h / 2 - 86);
  ctx.moveTo(0, h / 2 + 86);
  ctx.lineTo(w, h / 2 + 86);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '16px "Patrick Hand"';
  ctx.fillText(`page ${floor + 1}`, w / 2, h / 2 - 44);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '40px "Gloria Hallelujah"';
  ctx.fillText(FLOOR_NAMES[floor] ?? `Floor ${floor + 1}`, w / 2, h / 2 + 2);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '15px "Patrick Hand"';
  ctx.fillText(FLOOR_SUBTITLES[floor] ?? '', w / 2, h / 2 + 40);
  ctx.restore();
  ctx.textAlign = 'left';
};

/** Credit a community room's author, scrawled on the wall (design §10B — authorship is the hook). */
export const drawRoomCredit = (
  ctx: CanvasRenderingContext2D,
  w: number,
  author: string
): void => {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '13px "Patrick Hand"';
  ctx.globalAlpha = 0.75;
  ctx.fillText(`a room drawn by u/${author}`, w / 2, 92);
  ctx.restore();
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
  ctx.font = '14px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  ctx.fillText('on touch: left side drives · right side aims & fires', w / 2, h / 2 + 50);
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '18px "Patrick Hand"';
  ctx.fillText('Q — swap pen     clear the room, find the tear, repeat', w / 2, h / 2 + 72);
  ctx.fillStyle = PALETTE.margin;
  ctx.font = '16px "Gloria Hallelujah"';
  ctx.fillText('press anything to begin', w / 2, h / 2 + 96);
  ctx.textAlign = 'left';
};

/** Barracks: three sticky-notes, pick one with 1/2/3 (design §9). */
export const drawBarracks = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  w: number,
  h: number,
  offers: Offer[]
): void => {
  ctx.fillStyle = 'rgba(243,239,225,.55)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '26px "Gloria Hallelujah"';
  ctx.fillText('the desk drawer', w / 2, 64);
  ctx.font = '14px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  ctx.fillText('peel one sticky-note — press 1, 2 or 3', w / 2, 90);

  const noteW = 150;
  const gap = 28;
  const total = offers.length * noteW + (offers.length - 1) * gap;
  let x = (w - total) / 2;
  const y = h / 2 - 70;
  const noteColors = ['#f7e98e', '#bfe3c0', '#f3c0c8'];
  offers.forEach((o, i) => {
    ctx.save();
    ctx.translate(x + noteW / 2, y + 70);
    ctx.rotate((i - 1) * 0.04);
    ctx.fillStyle = noteColors[i % noteColors.length]!;
    ctx.fillRect(-noteW / 2, -70, noteW, 140);
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-noteW / 2, -70, noteW, 140);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '34px "Gloria Hallelujah"';
    ctx.fillText(`${i + 1}`, 0, -28);
    ctx.font = '18px "Gloria Hallelujah"';
    ctx.fillText(o.type === 'pen' ? 'PEN' : 'STAT', 0, 6);
    ctx.font = '15px "Patrick Hand"';
    const label = offerLabel(o);
    ctx.fillText(label, 0, 38);
    ctx.restore();
    void b;
    x += noteW + gap;
  });
  ctx.textAlign = 'left';
};

export const drawGameOver = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  depth: number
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
    `you cleared ${depth} room${depth === 1 ? '' : 's'} — press R to flatten out and try again`,
    w / 2,
    h / 2 + 26
  );
  ctx.textAlign = 'left';
};

export const drawWon = (ctx: CanvasRenderingContext2D, w: number, h: number): void => {
  ctx.fillStyle = 'rgba(243,239,225,.9)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '44px "Gloria Hallelujah"';
  ctx.fillText('the bell rang.', w / 2, h / 2 - 54);
  // the reveal — the whole war was a doodle made during a boring class (design §11)
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '16px "Patrick Hand"';
  ctx.fillText('the hand set down the pen and closed the notebook.', w / 2, h / 2 - 18);
  ctx.fillText('you were a scribble in the margins — and you won the right to exist.', w / 2, h / 2 + 6);
  ctx.fillStyle = PALETTE.margin;
  ctx.font = '18px "Gloria Hallelujah"';
  ctx.fillText('press R to start a new notebook', w / 2, h / 2 + 52);
  ctx.textAlign = 'left';
};
