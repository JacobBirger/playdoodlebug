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
import type { Loadout } from './render/cosmetics';
import { createGame, createTestGame, type Game, type PoolRoom } from '../shared/sim/state';
import { update, refitRoom } from '../shared/sim/update';
import { Phase, Mode, type Input, type ModeId } from '../shared/sim/types';
import { computeScore, type RunScore } from '../shared/sim/score';
import { encodeReplay, REPLAY_VERSION } from '../shared/sim/replay';
import { Sfx, makeShake, tickShake, applyJuice, snapshot, type JuiceSnapshot } from './juice';
import { attachInput, type InputController } from './input';

const CELL = 44;
const MAX_W = 900;
const MAX_H = 680;
const MIN_COLS = 13;
const MIN_ROWS = 10;
const SIM_DT = 1000 / 60; // fixed 60Hz sim
const MAX_STEPS = 5; // clamp catch-up after a stall so we never spiral

export type GameHandle = {
  stop: () => void;
  setMuted: (m: boolean) => void;
  /** update the equipped cosmetic loadout + drawn emblem live (after the async shop fetch resolves) */
  setLoadout: (l: Loadout | undefined, emblem?: string | null) => void;
};

type Dims = { cols: number; rows: number; cell: number; w: number; h: number };

const computeDims = (availW: number, availH: number): Dims => {
  const maxW = Math.min(availW - 16, MAX_W);
  const maxH = Math.min(availH - 16, MAX_H);
  const cols = Math.max(MIN_COLS, Math.floor(maxW / CELL));
  const rows = Math.max(MIN_ROWS, Math.floor(maxH / CELL));
  return { cols, rows, cell: CELL, w: cols * CELL, h: rows * CELL };
};

/** Fallback seed if the daily fetch hasn't resolved yet (offline / first paint). */
const FALLBACK_SEED = 0xd00d1e;

export type BootOptions = {
  /** today's shared dungeon seed (from the server); falls back to a local seed */
  seed?: number | undefined;
  /** which run to play — Daily (default) or the endless Infinite Notebook */
  mode?: ModeId;
  /** approved community rooms to inject into the run, credited by author (design §10B) */
  pool?: PoolRoom[];
  /** when set, run a single-room sandbox testing this serialized authored room (editor preview) */
  testRoom?: string | undefined;
  /** the player's equipped cosmetic loadout (presentation-only; rendered on the tank, never in the
   * sim). May be set after boot via the returned handle once the async shop fetch resolves. */
  loadout?: Loadout | undefined;
  /** the player's drawn emblem (serialized N×N), shown when the custom emblem is equipped. */
  emblemData?: string | null;
  /** called once when a run ends (death or win) with the finished score + the encoded input replay
   * (seed + every Input the sim consumed) so the server can re-simulate the run to bank ink. */
  onRunEnd?: (score: RunScore, replay: string) => void;
  /** called when a fresh run begins after a restart (dismiss the results overlay) */
  onRunStart?: () => void;
};

export const boot = (canvas: HTMLCanvasElement, opts: BootOptions = {}): GameHandle => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const boil = makeBoil(reduced);

  let dims = computeDims(window.innerWidth, window.innerHeight);
  const seed = opts.seed ?? FALLBACK_SEED;
  const game: Game = opts.testRoom
    ? createTestGame(opts.testRoom, dims.cols, dims.rows, dims.cell)
    : createGame(seed, dims.cols, dims.rows, dims.cell, opts.pool ?? [], opts.mode ?? Mode.Daily);
  let runEnded = false; // fire onRunEnd exactly once per run

  // ── ink replay capture: every Input the sim consumes this run, for the server's re-sim bank ──
  let replayInputs: Input[] = [];
  // dims the run started at; the server replays at these, so a mid-run resize (refitRoom changes
  // cols/rows and re-lays the room non-deterministically vs a fresh build) INVALIDATES the replay.
  let replayDims = { cols: dims.cols, rows: dims.rows, cell: dims.cell };
  let replayValid = true;
  const resetReplay = (): void => {
    replayInputs = [];
    replayDims = { cols: dims.cols, rows: dims.rows, cell: dims.cell };
    replayValid = true;
  };

  const applySize = (): void => {
    const next = computeDims(window.innerWidth, window.innerHeight);
    canvas.width = next.w;
    canvas.height = next.h;
    // if the grid shape changed, re-fit the current room to the new dimensions
    if (next.cols !== dims.cols || next.rows !== dims.rows) {
      game.state.cols = next.cols;
      game.state.rows = next.rows;
      refitRoom(game);
      // a mid-run resize re-lays the room — the server can't reproduce it from seed+inputs alone, so
      // this run's ink can't be safely re-simulated. Mark the replay invalid (the run still plays; it
      // just won't bank ink). Rare on desktop; mobile orientation flips are the main trigger.
      if (replayInputs.length > 0) replayValid = false;
    }
    dims = next;
  };
  applySize();

  const input: InputController = attachInput(canvas);
  const onResize = (): void => applySize();
  window.addEventListener('resize', onResize);

  // juice (presentation-only — never touches the sim)
  const sfx = new Sfx();
  const shake = makeShake();
  let prevSnap: JuiceSnapshot = snapshot(game.state);
  // the equipped cosmetic loadout + drawn emblem (presentation-only); updatable live via the handle
  let loadout: Loadout | undefined = opts.loadout;
  let emblemData: string | null | undefined = opts.emblemData;
  // boil frame at which the player died — drives the Defeat animation timer (presentation-only)
  let deathBoilFrame: number | null = null;

  let raf = 0;
  let running = true;
  let lastSim = performance.now();
  let acc = 0;

  const frame = (now: number): void => {
    if (!running) return;

    let steps = 0;
    // Freeze the whole sim until the player engages: while the title is up, the world must NOT tick
    // (otherwise enemies wander/fire and bullets fly before the run has begun). Don't accumulate time
    // either, so engaging starts a clean run with no burst of catch-up steps.
    if (input.started()) {
      acc += now - lastSim;
      while (acc >= SIM_DT && steps < MAX_STEPS) {
        const sampled = input.sample();
        // capture only while a run is live (not after death/win) so the stream maps 1:1 to sim ticks
        if (game.state.phase === Phase.Playing || game.state.phase === Phase.Barracks) {
          replayInputs.push(sampled);
        }
        update(game, sampled);
        acc -= SIM_DT;
        steps++;
      }
      if (steps === MAX_STEPS) acc = 0; // dropped frames: resync rather than spiral
    } else {
      acc = 0; // hold the clock at zero until the player starts
    }
    lastSim = now;

    // juice: diff this frame's snapshot against the last and emit shake + sfx
    if (steps > 0 && input.started()) {
      const cur = snapshot(game.state);
      applyJuice(prevSnap, cur, shake, sfx);
      prevSnap = cur;
    }
    tickShake(shake);

    // fire the end-of-run callback exactly once when the run reaches Dead/Won
    const phase = game.state.phase;
    if (!runEnded && (phase === Phase.Dead || phase === Phase.Won)) {
      runEnded = true;
      sfx.buzz(false);
      // hand the server a replay it can re-simulate to bank ink; empty string if invalidated (resize)
      const replay = replayValid
        ? encodeReplay(
            {
              version: REPLAY_VERSION,
              seed: game.state.seed,
              mode: game.state.mode,
              cols: replayDims.cols,
              rows: replayDims.rows,
              cell: replayDims.cell,
              frames: replayInputs.length,
            },
            replayInputs
          )
        : '';
      // start the Defeat animation timer at the death spot (deaths only; a win isn't a defeat)
      if (phase === Phase.Dead) deathBoilFrame = boil.frame;
      opts.onRunEnd?.(computeScore(game.state, phase === Phase.Won), replay);
    } else if (runEnded && phase === Phase.Playing) {
      runEnded = false; // a restart began a fresh run
      deathBoilFrame = null;
      resetReplay();
      opts.onRunStart?.();
    }

    tickBoil(boil);
    // clear to the paper colour first so a shake never reveals a hard edge at the canvas border
    ctx.fillStyle = '#f3efe1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    renderScene(ctx, boil, game.state, {
      started: input.started(),
      suppressEndText: true,
      loadout,
      emblemData,
      deathT: deathBoilFrame == null ? null : boil.frame - deathBoilFrame,
      reduced,
    });
    ctx.restore();

    // on-screen virtual joystick hint (mobile only — null on desktop)
    const stick = input.touchStick();
    if (stick) {
      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = '#1f2a52';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(stick.ox, stick.oy, 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#1f2a52';
      ctx.beginPath();
      ctx.arc(stick.ox + stick.dx, stick.oy + stick.dy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // right-side FIRE pad (mobile only). On touch devices we show it so the control is discoverable:
    // a faint anchored "FIRE" ring sitting in the lower-right while idle, and a solid ring + crosshair
    // tracking the finger while it aims/fires. Never shown on desktop (gated on touchActive()).
    if (input.touchActive()) {
      const fire = input.fireStick();
      ctx.save();
      if (!fire) {
        // idle: a faint hint anchored in the lower-right quadrant (the "tap this half to fire" zone)
        const hx = canvas.width * 0.78;
        const hy = canvas.height * 0.72;
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = '#d2503e'; // margin red — the "fire" colour
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(hx, hy, 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#d2503e';
        ctx.font = '13px "Patrick Hand"';
        ctx.textAlign = 'center';
        ctx.fillText('FIRE', hx, hy + 4);
        ctx.textAlign = 'left';
      } else {
        // active: a ring + crosshair where the aim finger is, brighter while actually firing
        ctx.globalAlpha = fire.firing ? 0.6 : 0.35;
        ctx.strokeStyle = '#d2503e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(fire.x, fire.y, 30, 0, Math.PI * 2);
        ctx.stroke();
        // crosshair
        ctx.beginPath();
        ctx.moveTo(fire.x - 12, fire.y);
        ctx.lineTo(fire.x + 12, fire.y);
        ctx.moveTo(fire.x, fire.y - 12);
        ctx.lineTo(fire.x, fire.y + 12);
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setMuted: (m: boolean) => sfx.setMuted(m),
    setLoadout: (l: Loadout | undefined, emblem?: string | null) => {
      loadout = l;
      if (emblem !== undefined) emblemData = emblem;
    },
    stop: () => {
      running = false;
      sfx.setMuted(true); // tears down buzz + ambient pad on unmount/reboot
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      input.detach();
    },
  };
};

// Exposed for unit tests of the letterbox math (pure, no DOM).
export const __test = { computeDims, CELL, MIN_COLS, MIN_ROWS };
