/**
 * Deterministic run replay (de)serialisation — shared by client (encode) and server (decode/verify).
 *
 * Ink is server-authoritative: the server recomputes a run's banked ink by REPLAYING it from the seed
 * and the exact per-frame Input stream, then reading the sim-derived kill counts × style. For that the
 * client must transmit every Input the sim consumed, byte-for-byte reproducible. This module encodes a
 * run's inputs into a compact string and decodes it back to the identical Input[].
 *
 * Reproducibility rules (must hold or replay diverges):
 *  - aimX/aimY are quantised to INTEGERS at the input boundary (input.ts), so the recorded value IS the
 *    value the sim consumed. Aim only feeds atan2 (turret angle) — pixel precision is imperceptible.
 *  - The sim is pure + seeded; the server runs the same shared code on the same grid size. The run's
 *    grid dimensions (cols/rows) are part of the header because buildRoom depends on them.
 *
 * Format (all integers; fields joined by ';' then runs by ','):
 *   header: v<ver>;<seed>;<mode>;<cols>;<rows>;<cell>;<frames>
 *   body:   run-length list of frames, each "<count>:<btn>:<aimX>:<aimY>:<aimMilli>"
 *           btn bitmask: up1 down2 left4 right8 fire16 swap32 restart64 reload128 + pick + aimLock +
 *           aimStick in high bits. <aimMilli> is the right-stick turret angle in milliradians (v2+;
 *           absent in v1 replays, which decode it as 0).
 */
import { emptyInput, type Input, type ModeId } from './types';

// v2 adds the MOBILE aim-stick: an aimStick bit in the button mask + a per-frame aimAngleMilli field.
// v1 replays still decode (the extra field defaults to 0 / aimStick false).
export const REPLAY_VERSION = 2;

/** Hard caps so a malicious client can't ask the server to replay an enormous run. ~30min at 60Hz. */
export const MAX_REPLAY_FRAMES = 60 * 60 * 35;

export type ReplayHeader = {
  version: number;
  seed: number;
  mode: ModeId;
  cols: number;
  rows: number;
  cell: number;
  frames: number;
};

export type Replay = ReplayHeader & { inputs: Input[] };

const PICK_SHIFT = 8; // pick (0..3) packed in bits 8-9, above the 8 button bits
const AIMLOCK_BIT = 1 << 10; // MOBILE turret-follows-hull flag, above the pick bits
const AIMSTICK_BIT = 1 << 11; // MOBILE right-stick-aims flag (overrides aimLock); pairs with aimMilli

const packInput = (i: Input): number => {
  let m = 0;
  if (i.up) m |= 1;
  if (i.down) m |= 2;
  if (i.left) m |= 4;
  if (i.right) m |= 8;
  if (i.fire) m |= 16;
  if (i.swap) m |= 32;
  if (i.restart) m |= 64;
  if (i.reload) m |= 128;
  m |= (i.pick & 3) << PICK_SHIFT;
  if (i.aimLock) m |= AIMLOCK_BIT;
  if (i.aimStick) m |= AIMSTICK_BIT;
  return m;
};

const unpackInput = (m: number, aimX: number, aimY: number, aimMilli: number): Input => ({
  ...emptyInput(),
  up: (m & 1) !== 0,
  down: (m & 2) !== 0,
  left: (m & 4) !== 0,
  right: (m & 8) !== 0,
  fire: (m & 16) !== 0,
  swap: (m & 32) !== 0,
  restart: (m & 64) !== 0,
  reload: (m & 128) !== 0,
  pick: ((m >> PICK_SHIFT) & 3) as Input['pick'],
  aimX,
  aimY,
  aimLock: (m & AIMLOCK_BIT) !== 0,
  aimStick: (m & AIMSTICK_BIT) !== 0,
  aimAngleMilli: aimMilli,
});

/** Two inputs encode identically (button mask + integer aim + turret angle) — for run-length compress. */
const sameFrame = (a: Input, b: Input): boolean =>
  packInput(a) === packInput(b) &&
  a.aimX === b.aimX &&
  a.aimY === b.aimY &&
  a.aimAngleMilli === b.aimAngleMilli;

export const encodeReplay = (header: ReplayHeader, inputs: Input[]): string => {
  const head = [
    `v${header.version}`,
    header.seed,
    header.mode,
    header.cols,
    header.rows,
    header.cell,
    inputs.length,
  ].join(';');

  const runs: string[] = [];
  let i = 0;
  while (i < inputs.length) {
    const cur = inputs[i]!;
    let count = 1;
    while (i + count < inputs.length && sameFrame(inputs[i + count]!, cur)) count++;
    runs.push(
      `${count}:${packInput(cur)}:${Math.round(cur.aimX)}:${Math.round(cur.aimY)}:${Math.round(cur.aimAngleMilli)}`
    );
    i += count;
  }
  return `${head}\n${runs.join(',')}`;
};

export const decodeReplay = (raw: string): Replay => {
  const nl = raw.indexOf('\n');
  const headRaw = nl >= 0 ? raw.slice(0, nl) : raw;
  const bodyRaw = nl >= 0 ? raw.slice(nl + 1) : '';
  const h = headRaw.split(';');
  if (h.length < 7 || !h[0]!.startsWith('v')) throw new Error('bad replay header');
  const version = Number(h[0]!.slice(1));
  const header: ReplayHeader = {
    version,
    seed: Number(h[1]),
    mode: Number(h[2]) as ModeId,
    cols: Number(h[3]),
    rows: Number(h[4]),
    cell: Number(h[5]),
    frames: Number(h[6]),
  };
  if (!Number.isFinite(header.frames) || header.frames < 0 || header.frames > MAX_REPLAY_FRAMES) {
    throw new Error('replay frame count out of bounds');
  }

  const inputs: Input[] = [];
  if (bodyRaw.length > 0) {
    for (const run of bodyRaw.split(',')) {
      const [cStr, mStr, axStr, ayStr, amStr] = run.split(':');
      const count = Number(cStr);
      const m = Number(mStr);
      const ax = Number(axStr);
      const ay = Number(ayStr);
      const am = amStr === undefined ? 0 : Number(amStr); // v1 replays have no angle field
      if (!Number.isFinite(count) || count < 0) throw new Error('bad replay run');
      for (let k = 0; k < count; k++) inputs.push(unpackInput(m, ax, ay, am));
      if (inputs.length > MAX_REPLAY_FRAMES) throw new Error('replay too long');
    }
  }
  return { ...header, inputs };
};
