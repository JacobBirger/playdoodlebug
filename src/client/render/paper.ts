/**
 * The graph-paper background — PORTED from doodlebug-demo.html's drawPaper().
 * Cream sheet, printed blue grid, the red margin rule (a real hazard line in later floors),
 * and two punched binder holes. Everything here is purely cosmetic ground.
 */
import { PALETTE } from '../../shared/palette';
import type { Boil } from './doodle';
import { wline } from './doodle';

export type PaperDims = {
  /** pixel size of one grid cell */
  cell: number;
  /** canvas pixel width / height */
  w: number;
  h: number;
};

export const drawPaper = (
  ctx: CanvasRenderingContext2D,
  b: Boil,
  { cell, w, h }: PaperDims
): void => {
  // cream fill
  ctx.fillStyle = PALETTE.paper;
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

  // red margin rule down the left — a real ruled line, electrified hazard on floor 2
  ctx.strokeStyle = PALETTE.margin;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = 0.6;
  wline(ctx, b, cell * 1.5, 0, cell * 1.5, h, 1.2);
  ctx.globalAlpha = 1;

  // two punch holes
  ctx.fillStyle = '#cfc9b6';
  for (const hy of [h * 0.3, h * 0.7]) {
    ctx.beginPath();
    ctx.arc(cell * 0.5, hy, 7, 0, Math.PI * 2);
    ctx.fill();
  }
};
