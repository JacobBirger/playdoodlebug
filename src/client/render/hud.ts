/**
 * HUD + overlays. The HUD speaks the game's voice: "armour" as crumpling tank icons (diegetic
 * health), the active pen named in its colour, a compact stat readout, and the page/room you're on.
 * Overlays (title, Barracks, crumpled, won) stay quiet and disciplined per the contract.
 */
import { PALETTE } from '../../shared/palette';
import { PENS, PLAYER } from '../../shared/sim/constants';
import {
  PenId,
  Stat,
  RoomKind,
  Mode,
  type GameState,
  type Offer,
  type PactOffer,
} from '../../shared/sim/types';
import type { Boil } from './doodle';
import { wline, wrect } from './doodle';
import { computeScore } from '../../shared/sim/score';
import { scorePop } from '../juice';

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
  [Stat.PressHarder]: 'PRESS HARDER',
};

const penColor = (key: string): string =>
  key === 'scorch' ? PALETTE.scorch : key === 'laser' ? PALETTE.laser : PALETTE.graphite;

const offerLabel = (o: Offer): string =>
  o.type === 'pen' ? PENS[o.pen].name : o.type === 'heal' ? '+1 armour' : `+1 ${STAT_LABEL[o.stat]}`;

export const drawHUD = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState): void => {
  const p = s.player;
  const w = s.cols * s.cell;
  ctx.textAlign = 'left';

  // health = a row of tank icons that crumple as you lose hp
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '16px "Patrick Hand"';
  ctx.fillText('armour:', 12, 24);
  for (let i = 0; i < PLAYER.startHp; i++) {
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

  // ENDGAME — LAMINATION: over-cap glossy taped layers granted on entering The Cover. Drawn as extra
  // pips AFTER the armour cap (this is how above-cap hp shows). Glossy sheen + tape corners set them
  // apart from the ink armour pips; they pop first (decrement before hp).
  if (p.lamination > 0) {
    for (let i = 0; i < p.lamination; i++) {
      ctx.save();
      ctx.translate(86 + (PLAYER.startHp + i) * 26, 19);
      // laminated sheet: paper fill + a bright sheen stroke + tape at two corners (glossy "above-cap")
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-8, -6, 16, 12);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.4;
      wrect(ctx, b, -8, -6, 16, 12, 1);
      ctx.strokeStyle = PALETTE.tape;
      ctx.lineWidth = 3;
      wline(ctx, b, -8, -6, -3, -6, 0.8); // tape strips at the top corners
      wline(ctx, b, 3, 6, 8, 6, 0.8);
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.4;
      wline(ctx, b, -6, 4, 6, -4, 0.6); // diagonal gloss sheen
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  // ENDGAME — the pencil key: two snapped-pencil halves assembled at the two Altars. Drawn to the
  // right of the armour row once you hold ≥1 piece; at 2 the halves meet into a whole pencil (the
  // key that unlocks The Cover). Pure key — no combat readout.
  if (s.pencilPieces > 0) {
    const whole = s.pencilPieces >= 2;
    const bx = 86 + PLAYER.startHp * 26 + 12;
    ctx.save();
    ctx.translate(bx, 19);
    // pencil body (graphite) — two short halves with a gap, or one joined pencil when whole
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    if (whole) {
      wline(ctx, b, -16, 0, 16, 0, 1.4);
    } else {
      wline(ctx, b, -16, 0, -4, 0, 1.4); // just the first half (snapped)
    }
    // sharpened tip in ink + a margin-red eraser nub on the whole pencil
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    wline(ctx, b, 16, 0, 21, 0, 1);
    ctx.restore();
    ctx.fillStyle = whole ? PALETTE.ink : PALETTE.graphite;
    ctx.font = '11px "Patrick Hand"';
    ctx.fillText(whole ? 'the pencil' : 'half a pencil', bx - 18, 38);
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
  // PENCIL clip status (pips while shooting / reloading bar) now floats above the tank — see
  // drawTankAmmo in render/tank.ts — so it's deliberately not repeated here in the corner.

  // swap hint: Q cycles to the NEXT held pen (the one after the active one in the list)
  if (p.pens.length > 1) {
    const next = p.pens[(p.pens.indexOf(p.gun) + 1) % p.pens.length]!;
    const more = p.pens.length > 2 ? `  (${p.pens.length} pens)` : '';
    ctx.fillText(`[Q] swap → ${PENS[next].name}${more}`, 12, 104);
  } else ctx.fillText('one pen — find another in a barracks', 12, 104);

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
  const infinite = s.mode === Mode.Infinite;
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '16px "Gloria Hallelujah"';
  const pageName = infinite
    ? `Infinite Notebook · §${s.floor + 1}`
    : (FLOOR_NAMES[s.floor] ?? `Floor ${s.floor + 1}`);
  ctx.fillText(pageName, w - 12, 24);
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '12px "Patrick Hand"';
  const kindLabel =
    s.roomKind === RoomKind.Barracks
      ? 'barracks'
      : s.roomKind === RoomKind.Item
        ? 'reward'
        : s.roomKind === RoomKind.Boss
          ? 'boss'
          : `room ${s.roomIndex + 1}`;
  ctx.fillText(`${kindLabel}   ·   depth ${s.depth}`, w - 12, 42);
  if (s.roomKind !== RoomKind.Barracks && s.roomKind !== RoomKind.Item) {
    ctx.fillText('foes left: ' + s.foes.length, w - 12, 60);
  }
  ctx.textAlign = 'left';

  drawScore(ctx, s, w);
  drawInkwell(ctx, b, s, w);
};

/**
 * Compact score label: 940 → "940", 12_300 → "12.3K", 2_200_360 → "2.2M", 100_000_000 → "100M". One
 * decimal only when it carries info (drops a trailing ".0"), so a Cover clear reads "100M", not
 * "100.0M". Keeps the top-centre readout narrow even at nine-figure Cover scores.
 */
const compactScore = (n: number): string => {
  const fmt = (v: number, suffix: string): string => {
    const s = v.toFixed(1);
    return (s.endsWith('.0') ? s.slice(0, -2) : s) + suffix;
  };
  if (n >= 1_000_000_000) return fmt(n / 1_000_000_000, 'B');
  if (n >= 1_000_000) return fmt(n / 1_000_000, 'M');
  if (n >= 1_000) return fmt(n / 1_000, 'K');
  return String(n);
};

/**
 * Live SCORE readout, top-centre. Recomputes the leaderboard total every frame from the current sim
 * state (via the same pure `computeScore` the run-end screen + server use), so the number the player
 * watches tick up is exactly what they'll be ranked on. `won=false` here — the win / Cover bands are
 * end-of-run bonuses, so mid-run this shows the score "as it stands." Depth jumps it a full band when a
 * room clears; the time bonus bleeds down each second; style pops it on ricochet/flashy kills. Shown
 * compact (2.2M) so it stays narrow even at a Cover clear's nine-figure total.
 */
const drawScore = (ctx: CanvasRenderingContext2D, s: GameState, w: number): void => {
  const total = computeScore(s, false).total;
  const pop = scorePop(); // 0..1 — a room just cleared (score jumped a band) → flash + scale the number
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '12px "Patrick Hand"';
  ctx.fillText('score', w / 2, 22);
  // during a pop: scale the number up (eases back to 1) and tint it margin-red, so a band landing reads.
  const scale = 1 + pop * 0.5;
  ctx.translate(w / 2, 46);
  ctx.scale(scale, scale);
  ctx.fillStyle = pop > 0 ? PALETTE.margin : PALETTE.ink;
  ctx.font = '22px "Gloria Hallelujah"';
  ctx.fillText(compactScore(total), 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';
};

/**
 * Diegetic ink counter: a fountain-pen reservoir / inkwell that fills as you earn ink. Each kill adds
 * the enemy's difficulty value straight to `inkCollected` (no pellets to chase) — and that IS the
 * banked total (nothing else is factored in), so the well shows exactly what you'll walk away with.
 */
const INKWELL_FULL = 60; // ink that visually fills the well; it tops out and just shows the count
const drawInkwell = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState, w: number): void => {
  const bw = 26;
  const bh = 30;
  const x = w - 12 - bw; // top-right, under the page/room readout
  const y = 74;
  // the well (a little ink bottle)
  ctx.save();
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(x, y, bw, bh);
  // ink level
  const frac = Math.max(0, Math.min(1, s.inkCollected / INKWELL_FULL));
  const fillH = Math.round((bh - 4) * frac);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(x + 2, y + bh - 2 - fillH, bw - 4, fillH);
  // bottle outline + neck (hand-drawn)
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  wrect(ctx, b, x, y, bw, bh, 1.4);
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(x + bw / 2 - 4, y - 5, 8, 6); // neck
  wrect(ctx, b, x + bw / 2 - 4, y - 5, 8, 6, 1);
  // count
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '13px "Patrick Hand"';
  ctx.textAlign = 'right';
  ctx.fillText(String(s.inkCollected), x - 6, y + bh / 2 + 4);
  ctx.textAlign = 'left';
  ctx.restore();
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

/**
 * ROOM-ENTRY FREEZE cue: a quiet "ready…" scrawl floating over the player while the room holds still on
 * entry (ROOM_FREEZE_FRAMES), so the pause reads as an intentional beat to assess the room — not a hitch.
 * Fades out over the last third of the freeze. Presentation-only; reads `roomFreeze` from the sim.
 */
export const drawRoomFreeze = (
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  framesLeft: number,
  totalFrames: number
): void => {
  const t = framesLeft / totalFrames;
  const alpha = t < 0.35 ? t / 0.35 : 1; // hold, then fade over the final third
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * 0.85;
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.graphite;
  ctx.font = '15px "Patrick Hand"';
  ctx.fillText('ready…', px, py - 34);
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

const NOTE_COLORS = ['#f7e98e', '#bfe3c0', '#f3c0c8'];

/** A pickable card's hit rect in CANVAS px (for mobile tap targets). Mirrors the draw layout below. */
export type CardRect = { x: number; y: number; w: number; h: number };

/** Barracks/Item note rects (one per card), matching drawNotes' layout. */
export const barracksCardRects = (w: number, h: number, count: number): CardRect[] => {
  const noteW = 150;
  const noteH = 140;
  const gap = 28;
  const total = count * noteW + (count - 1) * gap;
  const left = (w - total) / 2;
  const top = h / 2 - 70;
  return Array.from({ length: count }, (_, i) => ({
    x: left + i * (noteW + gap),
    y: top,
    w: noteW,
    h: noteH,
  }));
};

/** Altar pact-card rects (one per offer), matching drawAltar's layout. */
export const altarCardRects = (w: number, count: number): CardRect[] => {
  const cardW = 168;
  const cardH = 88;
  const gap = 26;
  const total = count * cardW + (count - 1) * gap;
  const left = (w - total) / 2;
  const top = 72;
  return Array.from({ length: count }, (_, i) => ({
    x: left + i * (cardW + gap),
    y: top,
    w: cardW,
    h: cardH,
  }));
};

/** Draw a row of numbered sticky-notes (the Barracks card layout), one per card. */
const drawNotes = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cards: { tag: string; label: string }[]
): void => {
  const noteW = 150;
  const gap = 28;
  const total = cards.length * noteW + (cards.length - 1) * gap;
  let x = (w - total) / 2;
  const y = h / 2 - 70;
  cards.forEach((c, i) => {
    ctx.save();
    ctx.translate(x + noteW / 2, y + 70);
    ctx.rotate((i - 1) * 0.04);
    ctx.fillStyle = NOTE_COLORS[i % NOTE_COLORS.length]!;
    ctx.fillRect(-noteW / 2, -70, noteW, 140);
    ctx.strokeStyle = PALETTE.graphite;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-noteW / 2, -70, noteW, 140);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '34px "Gloria Hallelujah"';
    ctx.fillText(`${i + 1}`, 0, -28);
    ctx.font = '18px "Gloria Hallelujah"';
    ctx.fillText(c.tag, 0, 6);
    ctx.font = '15px "Patrick Hand"';
    ctx.fillText(c.label, 0, 38);
    ctx.restore();
    x += noteW + gap;
  });
};

/** Barracks: three sticky-notes, pick one with 1/2/3 (design §9). When a 4th pen is taken on a full
 * loadout, the same screen flips to "which pen do you drop?" (pick the held pen to replace). */
export const drawBarracks = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  w: number,
  h: number,
  s: GameState
): void => {
  void b;
  ctx.fillStyle = 'rgba(243,239,225,.55)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '26px "Gloria Hallelujah"';

  if (s.pendingPen !== null) {
    // drop-a-pen step
    ctx.fillText('the drawer is full', w / 2, 64);
    ctx.font = '14px "Patrick Hand"';
    ctx.fillStyle = PALETTE.graphite;
    ctx.fillText(
      `make room for the ${PENS[s.pendingPen].name} — press 1, 2 or 3 to drop a pen`,
      w / 2,
      90
    );
    drawNotes(
      ctx,
      w,
      h,
      s.player.pens.map((pen) => ({ tag: 'DROP', label: PENS[pen].name }))
    );
    ctx.textAlign = 'left';
    return;
  }

  const isItem = s.roomKind === RoomKind.Item;
  ctx.fillText(isItem ? 'a reward, torn from the page' : 'the desk drawer', w / 2, 64);
  ctx.font = '14px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  ctx.fillText('peel one sticky-note — press 1, 2 or 3', w / 2, 90);
  const tagFor = (o: Offer): string =>
    o.type === 'pen' ? 'PEN' : o.type === 'heal' ? 'HEAL' : 'STAT';
  drawNotes(
    ctx,
    w,
    h,
    s.offers.map((o) => ({ tag: tagFor(o), label: offerLabel(o) }))
  );
  ctx.textAlign = 'left';
};

const pactLabel = (o: PactOffer): string => {
  const name = STAT_LABEL[o.stat] ?? 'stat';
  return o.stat === Stat.PressHarder ? name : `+${o.levels} ${name}`;
};

/**
 * ENDGAME — the Red-Pen Pact overlay (drawn while standing in an Altar room, Playing phase). Three
 * red-pen scrawls; pressing 1/2/3 takes one, paying a heart (a red strikethrough). At 1 heart the
 * Pact is unavailable (can never drop below 1) — shown greyed. The player leaves via the tear, so the
 * overlay is a compact banner that doesn't block the view of the room.
 */
export const drawAltar = (
  ctx: CanvasRenderingContext2D,
  w: number,
  s: GameState
): void => {
  const affordable = s.player.hp > 1; // the Pact can never take you below 1 heart
  // "spent" is per-Altar: the load fills pactOffers fresh at each Altar and takePact clears it for the
  // current one. (Using the run-wide pactsTaken here was the bug that hid the 2nd Altar's offers.)
  const taken = s.pactOffers.length === 0;

  ctx.save();
  ctx.textAlign = 'center';
  // a red-pen header in the margin colour (the teacher's correction pen)
  ctx.fillStyle = PALETTE.margin;
  ctx.font = '24px "Gloria Hallelujah"';
  ctx.fillText('THE RED-PEN PACT', w / 2, 34);
  ctx.font = '13px "Patrick Hand"';
  ctx.fillStyle = PALETTE.graphite;
  if (taken) {
    ctx.fillText('the pen is spent — find the tear to move on', w / 2, 56);
  } else if (!affordable) {
    ctx.fillText('one heart is all you have left — the pen wants more than you can give', w / 2, 56);
  } else {
    ctx.fillText('press 1, 2 or 3 to take one — it costs a heart. or walk to the tear.', w / 2, 56);
  }

  if (!taken) {
    const cardW = 168;
    const gap = 26;
    const total = s.pactOffers.length * cardW + (s.pactOffers.length - 1) * gap;
    let x = (w - total) / 2;
    const y = 72;
    s.pactOffers.forEach((o, i) => {
      const isPress = o.stat === Stat.PressHarder;
      ctx.save();
      ctx.translate(x + cardW / 2, y + 44);
      ctx.rotate((i - 1) * 0.03);
      ctx.globalAlpha = affordable ? 1 : 0.4;
      // a torn red-pen note: cream paper, red-pen border + number
      ctx.fillStyle = PALETTE.paper;
      ctx.fillRect(-cardW / 2, -44, cardW, 88);
      ctx.strokeStyle = PALETTE.margin;
      ctx.lineWidth = isPress ? 3 : 1.8; // Press Harder reads bolder — the prize of the pool
      ctx.strokeRect(-cardW / 2, -44, cardW, 88);
      ctx.fillStyle = PALETTE.margin;
      ctx.font = '28px "Gloria Hallelujah"';
      ctx.fillText(`${i + 1}`, 0, -16);
      ctx.font = isPress ? '17px "Gloria Hallelujah"' : '16px "Patrick Hand"';
      ctx.fillStyle = isPress ? PALETTE.margin : PALETTE.ink;
      ctx.fillText(pactLabel(o), 0, 14);
      ctx.font = '11px "Patrick Hand"';
      ctx.fillStyle = PALETTE.graphite;
      // EVERY pact card costs a heart — for Press Harder, name its effect AND the cost so the damage-up
      // devil deal reads its price the same as the stat cards.
      ctx.fillText(isPress ? 'damage-up vs. bosses · −1 heart' : '−1 heart', 0, 32);
      ctx.restore();
      x += cardW + gap;
    });
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.restore();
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
