import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { emptyInput, type Input } from './types';
import { makeRng } from './rng';

const SEED = 0xc0ffee;
const COLS = 18;
const ROWS = 13;
const CELL = 44;

/**
 * A scripted, varied input sequence: drives in changing directions, sweeps the aim, fires often,
 * swaps pens periodically. Generated from its OWN seeded rng so the script itself is reproducible
 * but exercises lots of branches (movement, ricochet, scorch, foe fire, room clears).
 */
const scriptedInputs = (frames: number): Input[] => {
  const r = makeRng(42);
  const out: Input[] = [];
  for (let i = 0; i < frames; i++) {
    out.push({
      up: r.next() < 0.4,
      down: r.next() < 0.4,
      left: r.next() < 0.4,
      right: r.next() < 0.4,
      fire: r.next() < 0.7,
      swap: i % 53 === 0,
      restart: false,
      aimX: r.range(0, COLS * CELL),
      aimY: r.range(0, ROWS * CELL),
    });
  }
  return out;
};

const runScript = (inputs: Input[]) => {
  const game = createGame(SEED, COLS, ROWS, CELL);
  for (const input of inputs) update(game, input);
  return game.state;
};

describe('update() determinism', () => {
  it('same seed + same input sequence => identical final state', () => {
    const inputs = scriptedInputs(1200);
    const a = runScript(inputs);
    const b = runScript(inputs);
    // Deep structural equality of the entire game state, including rng-driven spawns and particles.
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('same seed advances rng identically (snapshot of key invariants)', () => {
    const inputs = scriptedInputs(600);
    const a = runScript(inputs);
    const b = runScript(inputs);
    expect(a.tick).toBe(b.tick);
    expect(a.room).toBe(b.room);
    expect(a.seed).toBe(b.seed);
    expect(a.player.x).toBe(b.player.x);
    expect(a.player.y).toBe(b.player.y);
    expect(a.player.hp).toBe(b.player.hp);
    expect(a.foes.length).toBe(b.foes.length);
  });

  it('different seeds diverge into different rooms', () => {
    const inputs = scriptedInputs(1);
    const g1 = createGame(1, COLS, ROWS, CELL);
    const g2 = createGame(2, COLS, ROWS, CELL);
    update(g1, inputs[0]!);
    update(g2, inputs[0]!);
    // Grids generated from different seeds should differ somewhere.
    expect(JSON.stringify(g1.state.grid)).not.toBe(JSON.stringify(g2.state.grid));
  });
});

describe('update() invariants', () => {
  it('player never moves into a solid border cell', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    const inputs = scriptedInputs(800);
    for (const input of inputs) {
      update(game, input);
      const p = game.state.player;
      // stays within the taped border (1 cell thick on every side)
      expect(p.x).toBeGreaterThan(CELL - p.r);
      expect(p.x).toBeLessThan((COLS - 1) * CELL + p.r);
      expect(p.y).toBeGreaterThan(CELL - p.r);
      expect(p.y).toBeLessThan((ROWS - 1) * CELL + p.r);
    }
  });

  it('clearing a room eventually opens a tear and advancing increments room', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    // Kill all foes directly (simulating perfect clear), idle input.
    game.state.foes = [];
    const idle = emptyInput();
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
    // Teleport player onto the tear; next tick should advance the room.
    const startRoom = game.state.room;
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.room).toBe(startRoom + 1);
  });

  it('a balled-up (hp 0) run can be restarted to room 0 with full hp', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    game.state.player.hp = 0;
    game.state.room = 4;
    const input = { ...emptyInput(), restart: true };
    update(game, input);
    expect(game.state.room).toBe(0);
    expect(game.state.player.hp).toBe(3);
  });
});
