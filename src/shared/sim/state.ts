/**
 * Game construction and room transitions. A Game bundles the GameState with its own seeded Rng so
 * the whole simulation is reproducible from a single seed: same seed + same input sequence => same
 * frames, byte for byte. This is what powers the Daily Doodle and replay-based tests.
 */
import { makeRng, type Rng } from './rng';
import { PenId, type Foe, type GameState } from './types';
import { PLAYER, FOE } from './constants';
import { buildRoom, solidAt } from './world';

export type Game = {
  state: GameState;
  rng: Rng;
};

const freshPlayer = (cell: number, cols: number, rows: number) => ({
  x: (cols / 2) * cell,
  y: (rows / 2) * cell,
  r: PLAYER.radius,
  ang: 0,
  tang: 0,
  hp: PLAYER.startHp,
  inv: 0,
  gun: PenId.Pencil,
  fireCd: 0,
});

/** Spawn n wandering foes at clear, non-adjacent positions (deterministic via rng). */
export const spawnEnemies = (s: GameState, rng: Rng, n: number): void => {
  const foes: Foe[] = [];
  let tries = 0;
  while (foes.length < n && tries < 400) {
    tries++;
    const x = (2 + rng.next() * (s.cols - 4)) * s.cell;
    const y = (2 + rng.next() * (s.rows - 4)) * s.cell;
    if (solidAt(s, x, y)) continue;
    if (Math.hypot(x - s.player.x, y - s.player.y) < s.cell * 3) continue;
    foes.push({
      x,
      y,
      r: FOE.radius,
      ang: rng.range(0, Math.PI * 2),
      dir: rng.range(0, Math.PI * 2),
      turn: 0,
      fire: 60 + rng.range(0, 60),
      dead: false,
    });
  }
  s.foes = foes;
};

/** Number of foes for a given room index (early ramp; full floor logic arrives in Phase 2). */
export const foeCount = (room: number): number => Math.min(2 + room, 6);

export const createGame = (seed: number, cols: number, rows: number, cell: number): Game => {
  const rng = makeRng(seed);
  const state: GameState = {
    seed,
    cols,
    rows,
    cell,
    grid: [],
    cardHp: {},
    player: freshPlayer(cell, cols, rows),
    bullets: [],
    foes: [],
    flames: [],
    parts: [],
    exit: null,
    room: 0,
    tick: 0,
  };
  buildRoom(state, rng);
  spawnEnemies(state, rng, foeCount(state.room));
  return { state, rng };
};

/** Advance to the next room (clear -> tear -> regen). Keeps the player, resets transient lists. */
export const nextRoom = (game: Game): void => {
  const { state, rng } = game;
  state.room++;
  state.bullets = [];
  state.flames = [];
  buildRoom(state, rng);
  spawnEnemies(state, rng, foeCount(state.room));
};

/** Restart the run from room 0 with the same seed (used on death). */
export const restart = (game: Game): void => {
  const { state, rng } = game;
  state.room = 0;
  state.player.hp = PLAYER.startHp;
  state.player.inv = 0;
  state.player.gun = PenId.Pencil;
  state.bullets = [];
  state.flames = [];
  state.parts = [];
  buildRoom(state, rng);
  spawnEnemies(state, rng, foeCount(state.room));
};
