/**
 * Canvas boot: owns the resize/letterbox math and the requestAnimationFrame loop.
 * Framework-free so it can be unit-reasoned about and reused regardless of the page host.
 *
 * The grid is recomputed to fit the available viewport (like the demo's fit()), so the play area
 * always fills a Reddit post web view with no scrollbars. The canvas is centred by CSS; here we only
 * size its backing store and decide COLS/ROWS.
 */
import { makeBoil, tickBoil } from './render/doodle';
import { drawPaper } from './render/paper';

const CELL = 44;
const MAX_W = 900;
const MAX_H = 680;
const MIN_COLS = 13;
const MIN_ROWS = 10;

export type GameHandle = {
  stop: () => void;
};

type Dims = { cols: number; rows: number; cell: number; w: number; h: number };

const computeDims = (availW: number, availH: number): Dims => {
  const maxW = Math.min(availW - 16, MAX_W);
  const maxH = Math.min(availH - 16, MAX_H);
  const cols = Math.max(MIN_COLS, Math.floor(maxW / CELL));
  const rows = Math.max(MIN_ROWS, Math.floor(maxH / CELL));
  return { cols, rows, cell: CELL, w: cols * CELL, h: rows * CELL };
};

/**
 * Boot the game onto a canvas. Returns a handle whose stop() tears down the RAF loop and listeners
 * (important: React StrictMode mounts effects twice in dev, so the caller must be able to clean up).
 */
export const boot = (canvas: HTMLCanvasElement): GameHandle => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const boil = makeBoil(reduced);

  let dims = computeDims(window.innerWidth, window.innerHeight);

  const applySize = (): void => {
    dims = computeDims(window.innerWidth, window.innerHeight);
    canvas.width = dims.w;
    canvas.height = dims.h;
  };
  applySize();

  const onResize = (): void => applySize();
  window.addEventListener('resize', onResize);

  let raf = 0;
  let running = true;

  const frame = (): void => {
    if (!running) return;
    tickBoil(boil);
    drawPaper(ctx, boil, { cell: dims.cell, w: dims.w, h: dims.h });
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    stop: () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    },
  };
};

// Exposed for unit tests of the letterbox math (pure, no DOM).
export const __test = { computeDims, CELL, MIN_COLS, MIN_ROWS };
