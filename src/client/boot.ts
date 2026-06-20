/**
 * Canvas boot: owns the resize/letterbox math, the fixed-timestep sim loop, and the render call.
 * Framework-free so it can be reasoned about and reused regardless of the page host.
 *
 * Sim and render are separated: update() runs on a FIXED timestep (accumulator pattern) so gameplay
 * is frame-rate independent and matches the deterministic headless tests; render() runs once per
 * animation frame reading the latest sim state.
 */
import { makeBoil, tickBoil } from './render/doodle';
import { renderScene } from './render/scene';
import { createGame, type Game } from '../shared/sim/state';
import { update } from '../shared/sim/update';
import { buildRoom } from '../shared/sim/world';
import { spawnEnemies, foeCount } from '../shared/sim/state';
import { attachInput, type InputController } from './input';

const CELL = 44;
const MAX_W = 900;
const MAX_H = 680;
const MIN_COLS = 13;
const MIN_ROWS = 10;
const SIM_DT = 1000 / 60; // fixed 60Hz sim
const MAX_STEPS = 5; // clamp catch-up after a stall so we never spiral

export type GameHandle = { stop: () => void };

type Dims = { cols: number; rows: number; cell: number; w: number; h: number };

const computeDims = (availW: number, availH: number): Dims => {
  const maxW = Math.min(availW - 16, MAX_W);
  const maxH = Math.min(availH - 16, MAX_H);
  const cols = Math.max(MIN_COLS, Math.floor(maxW / CELL));
  const rows = Math.max(MIN_ROWS, Math.floor(maxH / CELL));
  return { cols, rows, cell: CELL, w: cols * CELL, h: rows * CELL };
};

/** Phase-1 seed: a fixed local seed. Phase 4 swaps this for the server-provided daily seed. */
const localSeed = (): number => 0xd00d1e;

export const boot = (canvas: HTMLCanvasElement): GameHandle => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const boil = makeBoil(reduced);

  let dims = computeDims(window.innerWidth, window.innerHeight);
  const seed = localSeed();
  const game: Game = createGame(seed, dims.cols, dims.rows, dims.cell);

  const applySize = (): void => {
    const next = computeDims(window.innerWidth, window.innerHeight);
    canvas.width = next.w;
    canvas.height = next.h;
    // if the grid shape changed, re-fit the current room to the new dimensions
    if (next.cols !== dims.cols || next.rows !== dims.rows) {
      game.state.cols = next.cols;
      game.state.rows = next.rows;
      buildRoom(game.state, game.rng);
      spawnEnemies(game.state, game.rng, foeCount(game.state.room));
    }
    dims = next;
  };
  applySize();

  const input: InputController = attachInput(canvas);
  const onResize = (): void => applySize();
  window.addEventListener('resize', onResize);

  let raf = 0;
  let running = true;
  let last = performance.now();
  let acc = 0;

  const frame = (now: number): void => {
    if (!running) return;
    acc += now - last;
    last = now;

    let steps = 0;
    while (acc >= SIM_DT && steps < MAX_STEPS) {
      const sample = input.sample();
      // only feed real input once the player has engaged; before that, idle (title showing)
      update(game, input.started() ? sample : { ...sample, fire: false });
      acc -= SIM_DT;
      steps++;
    }
    if (steps === MAX_STEPS) acc = 0; // dropped frames: resync rather than spiral

    tickBoil(boil);
    renderScene(ctx, boil, game.state, { started: input.started() });
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    stop: () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      input.detach();
    },
  };
};

// Exposed for unit tests of the letterbox math (pure, no DOM).
export const __test = { computeDims, CELL, MIN_COLS, MIN_ROWS };
