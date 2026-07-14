import { describe, expect, it } from 'vitest';
import { createGame, advanceRoom } from './state';
import { update } from './update';
import { emptyInput, Phase, FoeKind, type Input } from './types';
import { PLAYER, ROOM_FREEZE_FRAMES } from './constants';
import { makeFoe } from './foes';
import { makeRng } from './rng';

const SEED = 0xc0ffee;
const COLS = 18;
const ROWS = 13;
const CELL = 44;

/**
 * A scripted, varied input sequence: drives in changing directions, sweeps the aim, fires often,
 * swaps pens, and occasionally peels a Barracks note. Generated from its OWN seeded rng so the
 * script is reproducible yet exercises lots of branches.
 */
const scriptedInputs = (frames: number): Input[] => {
  const r = makeRng(42);
  const out: Input[] = [];
  for (let i = 0; i < frames; i++) {
    out.push({
      ...emptyInput(),
      up: r.next() < 0.4,
      down: r.next() < 0.4,
      left: r.next() < 0.4,
      right: r.next() < 0.4,
      fire: r.next() < 0.7,
      swap: i % 53 === 0,
      restart: false,
      reload: i % 89 === 0,
      pick: i % 37 === 0 ? 1 : 0,
      aimX: r.range(0, COLS * CELL),
      aimY: r.range(0, ROWS * CELL),
      aimLock: false,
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
    const inputs = scriptedInputs(1500);
    const a = runScript(inputs);
    const b = runScript(inputs);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('key invariants match across two identical runs', () => {
    const inputs = scriptedInputs(800);
    const a = runScript(inputs);
    const b = runScript(inputs);
    expect(a.tick).toBe(b.tick);
    expect(a.depth).toBe(b.depth);
    expect(a.floor).toBe(b.floor);
    expect(a.roomIndex).toBe(b.roomIndex);
    expect(a.player.x).toBe(b.player.x);
    expect(a.player.hp).toBe(b.player.hp);
    expect(a.foes.length).toBe(b.foes.length);
  });

  it('different seeds diverge into different rooms', () => {
    const g1 = createGame(1, COLS, ROWS, CELL);
    const g2 = createGame(2, COLS, ROWS, CELL);
    expect(JSON.stringify(g1.state.grid)).not.toBe(JSON.stringify(g2.state.grid));
  });
});

describe('update() invariants', () => {
  it('player never moves into a solid border cell', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    const inputs = scriptedInputs(800);
    for (const input of inputs) {
      update(game, input);
      if (game.state.phase !== Phase.Playing) continue;
      const p = game.state.player;
      expect(p.x).toBeGreaterThan(CELL - p.r);
      expect(p.x).toBeLessThan((game.state.cols - 1) * CELL + p.r);
      expect(p.y).toBeGreaterThan(CELL - p.r);
      expect(p.y).toBeLessThan((game.state.rows - 1) * CELL + p.r);
    }
  });

  it('clearing a room opens a tear and advancing increments room/depth', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    game.state.foes = [];
    const idle = emptyInput();
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
    const startRoom = game.state.roomIndex;
    const startDepth = game.state.depth;
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.roomIndex).toBe(startRoom + 1);
    expect(game.state.depth).toBe(startDepth + 1);
  });

  it('a crumpled run can be restarted to the start with full hp', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    game.state.phase = Phase.Dead;
    game.state.floor = 2;
    game.state.roomIndex = 3;
    game.state.depth = 9;
    const input = { ...emptyInput(), restart: true };
    update(game, input);
    expect(game.state.floor).toBe(0);
    expect(game.state.roomIndex).toBe(0);
    expect(game.state.depth).toBe(0);
    expect(game.state.player.hp).toBe(PLAYER.startHp);
  });

  it('reaching the last room of the last floor wins the run', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    const lastFloor = game.state.dungeon.floors.length - 1;
    const lastRoom = game.state.dungeon.floors[lastFloor]!.rooms.length - 1;
    game.state.floor = lastFloor;
    game.state.roomIndex = lastRoom;
    // load that room, then clear + step onto the tear
    game.state.foes = [];
    const idle = emptyInput();
    update(game, idle);
    if (game.state.exit) {
      game.state.player.x = game.state.exit.x;
      game.state.player.y = game.state.exit.y;
      update(game, idle);
    }
    expect(game.state.phase).toBe(Phase.Won);
  });
});

describe('room-entry freeze (assess-the-room beat)', () => {
  it('the run\'s FIRST room is live immediately — no freeze (it is not reached through a tear)', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    expect(game.state.roomFreeze).toBe(0);
  });

  it('advancing through a tear arms a ~1s freeze on the new room', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    advanceRoom(game);
    expect(game.state.roomFreeze).toBe(ROOM_FREEZE_FRAMES);
  });

  it('while frozen nothing moves (player OR foes); then the sim goes live', () => {
    const game = createGame(SEED, COLS, ROWS, CELL);
    advanceRoom(game); // step into the next room → frozen
    // a lone grunt near the player so its AI would clearly move it toward the player if the sim ran
    const s = game.state;
    s.foes = [makeFoe(FoeKind.Scribble, s.player.x + 4 * CELL, s.player.y, game.rng)];
    const px0 = s.player.x;
    const py0 = s.player.y;
    const foeX0 = s.foes[0]!.x;
    const foeY0 = s.foes[0]!.y;

    // hold movement + fire for the whole freeze — the player must NOT move and the foe must NOT move
    const busy: Input = { ...emptyInput(), right: true, down: true, fire: true };
    for (let i = 0; i < ROOM_FREEZE_FRAMES; i++) update(game, busy);
    expect(s.player.x).toBe(px0); // frozen in place until the room goes live
    expect(s.player.y).toBe(py0);
    expect(s.foes[0]!.x).toBe(foeX0); // the grunt's AI didn't tick either
    expect(s.foes[0]!.y).toBe(foeY0);
    expect(s.bullets.length).toBe(0); // fire was ignored — no shot left the barrel
    expect(s.roomFreeze).toBe(0); // the beat has fully counted down

    // the room is now live: a few ticks of the grunt's AI move it off its start (it hunts the player)
    for (let i = 0; i < 20; i++) update(game, emptyInput());
    const foe = s.foes[0];
    if (foe) expect(foe.x !== foeX0 || foe.y !== foeY0).toBe(true);
  });
});
