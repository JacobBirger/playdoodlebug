/**
 * The graph-paper background — PORTED from doodlebug-demo.html's drawPaper().
 * Cream sheet, printed blue grid, the red margin rule (a real hazard line in later floors),
 * and two punched binder holes. Everything here is purely cosmetic ground.
 */
import { PALETTE } from '../../shared/palette';
import { MARGIN_CELLS } from '../../shared/sim/constants';
import type { Boil } from './doodle';
import { wline } from './doodle';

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
