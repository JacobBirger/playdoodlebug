/**
 * The graph-paper background — PORTED from doodlebug-demo.html's drawPaper().
 * Cream sheet, printed blue grid, the red margin rule (a real hazard line in later floors),
 * and two punched binder holes. Everything here is purely cosmetic ground.
 */
import { PALETTE } from '../../shared/palette';
import { MARGIN_CELLS, COVER_SURFACE } from '../../shared/sim/constants';
import type { Boil } from './doodle';
import { wline, wrect } from './doodle';

/** A tiny deterministic hash → [0,1), so the marble speckle is stable frame-to-frame (no flicker). */
const hash01 = (n: number): number => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * THE COVER — a black marble composition-notebook cover: a near-black base mottled with grey/white
 * marbling, a white ruled label patch in the centre ("COMPOSITION"), and a black spine taped down the
 * left. Purely cosmetic; drawn instead of the graph paper for the Cover surface.
 */
const drawMarbleCover = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  { w, h }: { w: number; h: number }
): void => {
  // near-black base
  ctx.fillStyle = '#17171c';
  ctx.fillRect(0, 0, w, h);

  // marbled mottle: clumps of soft grey/white blotches scattered deterministically across the cover
  const blotches = Math.round((w * h) / 2600);
  for (let i = 0; i < blotches; i++) {
    const bx = hash01(i * 2 + 1) * w;
    const by = hash01(i * 2 + 2) * h;
    const r = 3 + hash01(i * 3 + 7) * 9;
    const shade = hash01(i * 5 + 11);
    // mostly charcoal speckle, with occasional pale marbling for the classic composition look
    ctx.fillStyle = shade > 0.82 ? 'rgba(225,225,230,0.5)' : shade > 0.5 ? 'rgba(120,120,132,0.45)' : 'rgba(40,40,48,0.55)';
    ctx.beginPath();
    ctx.ellipse(bx, by, r, r * (0.6 + hash01(i * 7 + 3) * 0.8), hash01(i) * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // black taped spine down the left edge
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(0, 0, w * 0.06, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, w * 0.06, h);

  // the white ruled label patch, centred (the "COMPOSITION" plate)
  const lw = w * 0.5;
  const lh = h * 0.26;
  const lx = (w - lw) / 2 + w * 0.03; // nudged right of the spine
  const ly = h * 0.16;
  ctx.fillStyle = '#f3efe4';
  ctx.fillRect(lx, ly, lw, lh);
  ctx.strokeStyle = '#1f2a52';
  ctx.lineWidth = 2;
  wrect(ctx, b, lx, ly, lw, lh, 1.6);
  // faint ruled lines on the label
  ctx.strokeStyle = 'rgba(31,42,82,0.25)';
  ctx.lineWidth = 1;
  for (let yy = ly + lh * 0.45; yy < ly + lh - 4; yy += 9) {
    wline(ctx, b, lx + 8, yy, lx + lw - 8, yy, 1);
  }
  // label text
  ctx.fillStyle = '#1f2a52';
  ctx.textAlign = 'center';
  ctx.font = '20px "Gloria Hallelujah"';
  ctx.fillText('COMPOSITION', lx + lw / 2, ly + lh * 0.32);
  ctx.font = '11px "Patrick Hand"';
  ctx.fillStyle = 'rgba(31,42,82,0.6)';
  ctx.fillText('NAME — the Student', lx + lw / 2, ly + lh * 0.42);
  ctx.textAlign = 'left';
};

export type PaperDims = {
  /** pixel size of one grid cell */
  cell: number;
  /** canvas pixel width / height */
  w: number;
  h: number;
  /** floor surface 0..3 (graph / ruled / cardboard-maze / scorched) — tints the page */
  surface: number;
  /** advancing frame for the electrified-margin flicker */
  frame: number;
};

/** Cream base, tinted slightly per page so each floor reads differently (design §5). */
const surfaceTint = (surface: number): string => {
  switch (surface) {
    case 1:
      return '#f1ecdd'; // ruled notebook — a touch cooler
    case 2:
      return '#e9dcc2'; // corrugated cardboard — warmer/tan
    case 3:
      return '#ece2cf'; // scorched foolscap — singed cream (edges darkened separately)
    default:
      return PALETTE.paper; // graph paper
  }
};

export const drawPaper = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  { cell, w, h, surface, frame }: PaperDims
): void => {
  // ENDGAME: THE COVER is the notebook's marble cover, not a paper page — render it and bail (no
  // graph grid / margin rule / punch holes belong on the front cover).
  if (surface === COVER_SURFACE) {
    drawMarbleCover(ctx, b, { w, h });
    return;
  }

  // cream fill (tinted per page)
  ctx.fillStyle = surfaceTint(surface);
  ctx.fillRect(0, 0, w, h);

  // printed graph grid
  ctx.lineWidth = 1;
  ctx.strokeStyle = PALETTE.grid;
  ctx.globalAlpha = 0.55;
  for (let x = 0; x <= w; x += cell) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += cell) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // red margin rule down the left — a real ruled line; electrified on the ruled-notebook page
  const electrified = surface === 1;
  ctx.strokeStyle = PALETTE.margin;
  ctx.lineWidth = electrified ? 2 + (Math.sin(frame * 0.5) + 1) * 0.6 : 1.4;
  ctx.globalAlpha = electrified ? 0.85 : 0.6;
  wline(ctx, b, cell * MARGIN_CELLS, 0, cell * MARGIN_CELLS, h, electrified ? 2.2 : 1.2);
  if (electrified) {
    // a faint buzzing halo so it reads as a hazard rail
    ctx.globalAlpha = 0.18 + (Math.sin(frame * 0.7) + 1) * 0.08;
    ctx.lineWidth = 6;
    wline(ctx, b, cell * MARGIN_CELLS, 0, cell * MARGIN_CELLS, h, 3);
  }
  ctx.globalAlpha = 1;

  // scorched foolscap: darken the page edges (the closing-arena burn creeping in)
  if (surface === 3) {
    const edge = Math.min(w, h) * 0.16;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(60,30,15,0.35)');
    g.addColorStop(edge / h, 'rgba(60,30,15,0)');
    g.addColorStop(1 - edge / h, 'rgba(60,30,15,0)');
    g.addColorStop(1, 'rgba(60,30,15,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // two punch holes
  ctx.fillStyle = '#cfc9b6';
  for (const hy of [h * 0.3, h * 0.7]) {
    ctx.beginPath();
    ctx.arc(cell * 0.5, hy, 7, 0, Math.PI * 2);
    ctx.fill();
  }
};
