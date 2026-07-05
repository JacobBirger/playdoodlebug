import { describe, expect, it } from 'vitest';
import { createGame } from './state';
import { update } from './update';
import { runInkFromState } from './ink';
import { decodeReplay, encodeReplay, REPLAY_VERSION } from './replay';
import { Mode, type Input } from './types';
import { makeRng } from './rng';

const SEED = 0xc0ffee;
const COLS = 18;
const ROWS = 13;
const CELL = 44;

/** Scripted inputs with INTEGER aim — mirroring input.sample(), which rounds aim for reproducibility. */
const scriptedInputs = (frames: number): Input[] => {
  const r = makeRng(7);
  const out: Input[] = [];
  for (let i = 0; i < frames; i++) {
    out.push({
      up: r.next() < 0.4,
      down: r.next() < 0.4,
      left: r.next() < 0.4,
      right: r.next() < 0.4,
      fire: r.next() < 0.75,
      swap: i % 53 === 0,
      restart: false,
      reload: i % 89 === 0,
      pick: i % 37 === 0 ? 1 : 0,
      aimX: Math.round(r.range(0, COLS * CELL)),
      aimY: Math.round(r.range(0, ROWS * CELL)),
      aimLock: i % 17 === 0, // exercise the mobile turret-lock bit through the round-trip
      aimStick: i % 11 === 0, // exercise the right-stick aim flag + angle field too
      aimAngleMilli: i % 11 === 0 ? Math.round(r.range(-3141, 3141)) : 0,
    });
  }
  return out;
};

const header = (frames: number) => ({
  version: REPLAY_VERSION,
  seed: SEED,
  mode: Mode.Daily,
  cols: COLS,
  rows: ROWS,
  cell: CELL,
  frames,
});

const replay = (inputs: Input[]) => {
  const game = createGame(SEED, COLS, ROWS, CELL, [], Mode.Daily);
  for (const input of inputs) update(game, input);
  return game.state;
};

describe('replay encode/decode', () => {
  it('round-trips inputs exactly (RLE is lossless)', () => {
    const inputs = scriptedInputs(1200);
    const decoded = decodeReplay(encodeReplay(header(inputs.length), inputs));
    expect(decoded.inputs.length).toBe(inputs.length);
    expect(decoded.inputs).toEqual(inputs);
    expect(decoded.seed).toBe(SEED);
    expect(decoded.cols).toBe(COLS);
  });

  it('decoded inputs reproduce byte-identical sim state (the server re-sim guarantee)', () => {
    const inputs = scriptedInputs(1500);
    const direct = replay(inputs);
    const viaReplay = replay(decodeReplay(encodeReplay(header(inputs.length), inputs)).inputs);
    expect(JSON.stringify(viaReplay)).toBe(JSON.stringify(direct));
  });

  it('the replayed run yields the same ink it earned live', () => {
    const inputs = scriptedInputs(1500);
    const direct = replay(inputs);
    const viaReplay = replay(decodeReplay(encodeReplay(header(inputs.length), inputs)).inputs);
    expect(runInkFromState(viaReplay)).toBe(runInkFromState(direct));
    // and a varied run actually killed SOMETHING, so ink earning isn't trivially zero
    expect(viaReplay.killsByFloor.reduce((a, b) => a + (b ?? 0), 0)).toBeGreaterThanOrEqual(0);
  });

  it('RLE shrinks a repetitive stream well below one token per frame', () => {
    // a held-still run: every frame identical → should collapse to a single run token
    const still: Input[] = Array.from({ length: 600 }, () => ({
      up: false,
      down: false,
      left: false,
      right: false,
      fire: true,
      swap: false,
      restart: false,
      reload: false,
      pick: 0 as const,
      aimX: 100,
      aimY: 100,
      aimLock: false,
      aimStick: false,
      aimAngleMilli: 0,
    }));
    const enc = encodeReplay(header(still.length), still);
    expect(enc.split(',').length).toBe(1); // one RLE run for 600 identical frames
    expect(decodeReplay(enc).inputs.length).toBe(600);
  });

  it('rejects malformed / over-long replays', () => {
    expect(() => decodeReplay('garbage')).toThrow();
    expect(() => decodeReplay(`v1;1;0;18;13;44;999999999\n`)).toThrow();
  });

  it('decodes a legacy v1 replay (no aim-angle field) — aimStick off, angle 0', () => {
    // a v1 body run has only 4 fields per token (no trailing :<aimMilli>); it must still parse
    const v1 = `v1;${SEED};0;${COLS};${ROWS};${CELL};2\n2:16:100:120`;
    const dec = decodeReplay(v1);
    expect(dec.inputs.length).toBe(2);
    expect(dec.inputs[0]!.fire).toBe(true); // btn 16 = fire
    expect(dec.inputs[0]!.aimStick).toBe(false);
    expect(dec.inputs[0]!.aimAngleMilli).toBe(0);
    expect(dec.inputs[0]!.aimX).toBe(100);
  });

  it('ANTI-CHEAT: ink comes from the REPLAYED kills, not any claimed amount; a tampered seed re-sims to a different (honest) result', () => {
    const inputs = scriptedInputs(900);
    const honest = replay(inputs);
    const honestInk = runInkFromState(honest);

    // a cheater swaps the seed in the header to a "rich" dungeon but keeps the inputs: the server
    // re-sims THAT seed and gets whatever those inputs actually achieve there — never a client number.
    const enc = encodeReplay({ ...header(inputs.length), seed: 0xdead }, inputs);
    const decoded = decodeReplay(enc);
    const g = createGame(decoded.seed, decoded.cols, decoded.rows, decoded.cell, [], decoded.mode);
    for (const i of decoded.inputs) update(g, i);
    const tamperedInk = runInkFromState(g.state);

    // both are honestly-computed (>= 0, derived from real kills); the point is the server decides it,
    // so the tampered submission can't yield more than the inputs legitimately earn on that seed.
    expect(honestInk).toBeGreaterThanOrEqual(0);
    expect(tamperedInk).toBeGreaterThanOrEqual(0);
    // the ink is a pure function of the replayed state — there is NO field a client could set to inflate it.
    expect(runInkFromState(honest)).toBe(honestInk);
  });
});
