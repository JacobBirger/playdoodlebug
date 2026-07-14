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
import { DEFEAT_FRAMES, type Loadout } from './render/cosmetics';
import { createGame, createTestGame, type Game, type PoolRoom } from '../shared/sim/state';
import { update, refitRoom } from '../shared/sim/update';
import { Phase, Mode, RoomKind, emptyInput, type Input, type ModeId } from '../shared/sim/types';
import { usesMagazine } from '../shared/sim/constants';
import { barracksCardRects, altarCardRects, type CardRect } from './render/hud';
import { computeScore, type RunScore } from '../shared/sim/score';
import { encodeReplay, REPLAY_VERSION } from '../shared/sim/replay';
import { Sfx, Music, makeShake, tickShake, applyJuice, snapshot, type JuiceSnapshot } from './juice';
import { attachInput, type InputController, type PadView, type TapZone } from './input';
import { ROOM_COLS, ROOM_ROWS } from '../shared/room';

const CELL = 44;
// The board is a FIXED SIZE on every device — the canonical room (ROOM_COLS×ROOM_ROWS) wrapped in a
// 1-cell tape border = (ROOM_COLS+2)×(ROOM_ROWS+2). The grid no longer grows to fill the viewport, so a
// phone and a computer play the EXACT SAME board (the canvas just scales visually to fit each screen via
// CSS). This makes what the room editor draws match the real playfield 1:1: an authored edge cell lands
// right beside the wall on every screen (no per-device centring margin).
const GRID_COLS = ROOM_COLS + 2;
const GRID_ROWS = ROOM_ROWS + 2;
const SIM_DT = 1000 / 60; // fixed 60Hz sim
const MAX_STEPS = 5; // clamp catch-up after a stall so we never spiral

/** Live position + transport of a ghost playback, pushed to the host each frame for the scrub bar. */
export type GhostStatus = {
  /** current sim frame (0-based) */
  frame: number;
  /** total frames in the run */
  total: number;
  /** true while the ghost is paused */
  paused: boolean;
  /** playback rate multiplier (1 / 2 / 4) */
  speed: number;
  /** true once the run has finished (reached its end) */
  ended: boolean;
};

export type GameHandle = {
  stop: () => void;
  setMuted: (m: boolean) => void;
  /** pause the run: holds the sim clock (time bonus + replay don't advance) and quiets the music */
  setPaused: (p: boolean) => void;
  /** update the equipped cosmetic loadout + drawn emblem live (after the async shop fetch resolves) */
  setLoadout: (l: Loadout | undefined, emblem?: string | null) => void;
  /** GHOST transport: toggle pause on the current playback (no-op for a live run). */
  ghostTogglePause: () => void;
  /** GHOST transport: set the playback speed (1 / 2 / 4). No-op for a live run. */
  ghostSetSpeed: (speed: number) => void;
  /** GHOST transport: seek by `deltaSeconds` (±). Re-simulates deterministically. No-op live. */
  ghostSeek: (deltaSeconds: number) => void;
};

type Dims = { cols: number; rows: number; cell: number; w: number; h: number };

// Reddit's embedded webview reports window.innerWidth/innerHeight unreliably right after an orientation
// flip (stale or transposed). visualViewport tracks the actual laid-out viewport far more faithfully,
// so prefer it and fall back to inner*. Used for both grid sizing and the portrait/landscape check.
const viewportSize = (): { w: number; h: number } => {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const w = vv?.width || window.innerWidth;
  const h = vv?.height || window.innerHeight;
  return { w, h };
};

// A rounded-rect path (the swap button's pill). Kept local so the overlay never depends on the canvas
// roundRect API being present.
const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

// Draw a fixed joystick pad (outer ring + knob) on the overlay, in screen px. A faint hand-drawn ring
// shows the pad; the filled knob follows the thumb (centred when idle). Brighter when a finger's on it.
const drawPad = (ctx: CanvasRenderingContext2D, p: PadView, colour: string): void => {
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = 3;
  ctx.globalAlpha = p.active ? 0.4 : 0.22;
  ctx.beginPath();
  ctx.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = p.active ? 0.6 : 0.34;
  ctx.beginPath();
  ctx.arc(p.cx + p.kx, p.cy + p.ky, p.r * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
};

// The board is fixed (GRID_COLS×GRID_ROWS) on every device — the viewport only affects the DISPLAY
// scale (handled by fitToScreen + CSS), never the number of cells. Args are ignored (kept for the
// call-site/test signature).
const computeDims = (_availW: number, _availH: number): Dims => ({
  cols: GRID_COLS,
  rows: GRID_ROWS,
  cell: CELL,
  w: GRID_COLS * CELL,
  h: GRID_ROWS * CELL,
});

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
  /**
   * GHOST PLAYBACK — re-run someone's finished run from its decoded input stream (the leaderboard
   * "watch this run"). The sim steps with these SCRIPTED inputs instead of live input; nothing is
   * captured, banked, or submitted. seed/mode/pool come from the same options as a live run; the
   * grid dims come from the replay header (buildRoom depends on them).
   */
  ghost?: { inputs: Input[]; cols: number; rows: number; cell: number } | undefined;
  /** called once when a ghost playback finishes (the run ended or its input stream ran out) */
  onGhostEnd?: () => void;
  /** called each frame during ghost playback with the current position + transport state (scrub bar) */
  onGhostStatus?: (status: GhostStatus) => void;
};

export const boot = (canvas: HTMLCanvasElement, opts: BootOptions = {}): GameHandle => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  // A fixed, transparent, full-viewport overlay canvas for the on-screen twin-stick PADS. They sit in
  // the dark strip below the board (outside the game canvas), so they get their own layer pinned to the
  // screen. Pointer-events:none so it never eats touches — input.ts listens on window for those.
  const padCanvas = document.createElement('canvas');
  padCanvas.style.position = 'fixed';
  padCanvas.style.inset = '0';
  padCanvas.style.width = '100%';
  padCanvas.style.height = '100%';
  padCanvas.style.pointerEvents = 'none';
  padCanvas.style.zIndex = '5'; // above the board, below the menu overlays/buttons
  document.body.appendChild(padCanvas);
  const padCtx = padCanvas.getContext('2d');

  const reduced =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const boil = makeBoil(reduced);

  let dims = computeDims(window.innerWidth, window.innerHeight);
  const ghost = opts.ghost;
  // ghost playback replays at the dims recorded in the replay header — buildRoom depends on them,
  // so the board must match the original run exactly (they equal the fixed board on current replays).
  if (ghost) {
    dims = {
      cols: ghost.cols,
      rows: ghost.rows,
      cell: ghost.cell,
      w: ghost.cols * ghost.cell,
      h: ghost.rows * ghost.cell,
    };
    canvas.width = dims.w;
    canvas.height = dims.h;
  }
  const seed = opts.seed ?? FALLBACK_SEED;
  // `game` is reassignable ONLY for ghost seeking, which rebuilds a fresh sim and fast-forwards to
  // the seek target (a deterministic sim can't step backwards, so a rewind = replay-from-zero).
  let game: Game = opts.testRoom
    ? createTestGame(opts.testRoom, dims.cols, dims.rows, dims.cell)
    : createGame(seed, dims.cols, dims.rows, dims.cell, opts.pool ?? [], opts.mode ?? Mode.Daily);
  let runEnded = false; // fire onRunEnd exactly once per run
  let ghostIdx = 0; // next scripted input to feed during ghost playback
  let ghostDone = false; // onGhostEnd fired exactly once
  let ghostSpeed = 1; // playback rate (1 / 2 / 4)
  let ghostPaused = false; // ghost-local pause (distinct from the overlay `paused`)

  // GHOST SEEK: rebuild the sim from frame 0 and fast-forward to `targetIdx` scripted inputs. Because
  // the sim is deterministic, this reproduces the exact state the run was in at that frame. Used for
  // both the ±10s skip and clamping. Clears the run-ended/defeat state if we seek back before the end.
  const ghostSeekTo = (targetIdx: number): void => {
    if (!ghost) return;
    const target = Math.max(0, Math.min(ghost.inputs.length, targetIdx));
    // rebuild a fresh sim at the SAME seed/dims/pool the playback booted with
    game = createGame(seed, dims.cols, dims.rows, dims.cell, opts.pool ?? [], opts.mode ?? Mode.Daily);
    for (let i = 0; i < target; i++) update(game, ghost.inputs[i] ?? emptyInput());
    ghostIdx = target;
    // re-open playback if we rewound out of the end state; reset the death animation + juice baseline
    runEnded = false;
    ghostDone = false;
    deathBoilFrame = null;
    pendingRunEnd = null;
    hitStop = 0;
    prevSnap = snapshot(game.state);
    acc = 0;
    if (game.state.phase === Phase.Dead || game.state.phase === Phase.Won) {
      // seeking exactly to/onto the end: mark it done without replaying the defeat animation
      runEnded = true;
      ghostDone = true;
    }
  };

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

  // Once a run is live we LOCK the grid dimensions: a resize (the big one being a phone ORIENTATION
  // flip) no longer rebuilds/re-lays the room — the canvas keeps its start-of-run pixel size and CSS
  // (#doodle max-width/height: 100vw/vh) just scales it to fit. This keeps the run deterministic so its
  // ink still banks (no refitRoom → no replay invalidation), and lets a player rotate mid-run without
  // penalty (it merely letterboxes until the next run, which picks up the new orientation).
  let dimsLocked = !!ghost; // ghost playback locks its board from the first frame (dims set above)
  // Cap the canvas's ON-SCREEN size to the actual VISUAL viewport (visualViewport, not 100vw/100vh —
  // those use the layout viewport, which in Reddit's mobile webview is taller than what's visible, so
  // the board's top/bottom got clipped). Preserves the canvas aspect (only max-* set), so the WHOLE
  // board always fits. Runs every frame-relevant resize, even while dims are locked (display-only).
  const fitToScreen = (): void => {
    const vp = viewportSize();
    canvas.style.maxWidth = `${Math.floor(vp.w)}px`;
    canvas.style.maxHeight = `${Math.floor(vp.h)}px`;
    // keep the pad overlay's backing store matched to the viewport (CSS px; 1:1 keeps coords simple)
    padCanvas.width = Math.floor(window.innerWidth);
    padCanvas.height = Math.floor(window.innerHeight);
  };
  const applySize = (): void => {
    fitToScreen(); // display fit is safe to update even mid-run (doesn't touch the grid)
    if (dimsLocked) return; // run in progress — keep the locked arena, let CSS scale the canvas
    const vp = viewportSize();
    const next = computeDims(vp.w, vp.h);
    canvas.width = next.w;
    canvas.height = next.h;
    // grid shape changed (pre-run): re-fit the room to the new dimensions
    if (next.cols !== dims.cols || next.rows !== dims.rows) {
      game.state.cols = next.cols;
      game.state.rows = next.rows;
      refitRoom(game);
    }
    dims = next;
  };
  applySize();

  const input: InputController = attachInput(canvas);
  // Re-fit on every signal that the viewport may have changed shape. orientationchange in particular
  // fires BEFORE the webview finishes re-laying out, so re-run a couple of times on a short delay to
  // catch the settled size (this is what fixes the "doesn't notice I rotated to landscape" lag).
  const onResize = (): void => {
    applySize();
    setTimeout(() => running && applySize(), 150);
    setTimeout(() => running && applySize(), 400);
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  const vv = window.visualViewport;
  vv?.addEventListener('resize', onResize);
  vv?.addEventListener('scroll', onResize);

  // juice (presentation-only — never touches the sim)
  const sfx = new Sfx();
  const music = new Music();
  const shake = makeShake();
  let prevSnap: JuiceSnapshot = snapshot(game.state);
  // the equipped cosmetic loadout + drawn emblem (presentation-only); updatable live via the handle
  let loadout: Loadout | undefined = opts.loadout;
  let emblemData: string | null | undefined = opts.emblemData;
  // boil frame at which the player died — drives the Defeat animation timer (presentation-only)
  let deathBoilFrame: number | null = null;
  // On death we let the full defeat animation play BEFORE surfacing the results overlay, so the score
  // (captured the instant of death, while the run state is fresh) is stashed here and fired once the
  // animation completes. Null = nothing pending. (Wins fire immediately; there's no defeat to watch.)
  let pendingRunEnd: { score: RunScore; replay: string } | null = null;

  let raf = 0;
  let running = true;
  let paused = false; // pause overlay up: hold the sim clock (like the title freeze) so time/replay don't advance
  // hit-stop: render frames left to hold the sim for (set by applyJuice on kills/hurt/boss-down).
  // Purely presentational — the sim simply doesn't step, exactly like pause, so replays stay 1:1.
  let hitStop = 0;
  let lastSim = performance.now();
  let acc = 0;

  // Map a CANVAS-space rect to SCREEN px (the overlay + tap zones live in screen space; the canvas is
  // centred & scaled by CSS). Returns null if the canvas isn't laid out yet.
  const canvasRectToScreen = (c: CardRect): TapZone | null => {
    const r = canvas.getBoundingClientRect();
    if (r.width === 0) return null;
    const sx = r.width / canvas.width;
    const sy = r.height / canvas.height;
    return { x: r.left + c.x * sx, y: r.top + c.y * sy, w: c.w * sx, h: c.h * sy };
  };

  // Build this frame's mobile tap zones (pick cards + swap button) and draw the swap button on the
  // overlay. Pick-card zones are invisible hit targets laid over the canvas-drawn cards.
  const mobileUI = (pctx: CanvasRenderingContext2D, s: Game['state']): TapZone[] => {
    const zones: TapZone[] = [];
    const pickN = (i: number): 1 | 2 | 3 => (i + 1) as 1 | 2 | 3;

    // pick cards: Barracks/Item offers, the pen-drop step, and the Altar pact — each maps to pick 1/2/3
    let cards: CardRect[] = [];
    if (s.phase === Phase.Barracks) {
      cards =
        s.pendingPen !== null
          ? barracksCardRects(canvas.width, canvas.height, s.player.pens.length)
          : barracksCardRects(canvas.width, canvas.height, s.offers.length);
    } else if (s.phase === Phase.Playing && s.roomKind === RoomKind.Altar && s.pactOffers.length > 0) {
      cards = altarCardRects(canvas.width, s.pactOffers.length);
    }
    cards.forEach((c, i) => {
      const z = canvasRectToScreen(c);
      if (z && i < 3) zones.push({ ...z, pick: pickN(i) });
    });

    // Action buttons in the empty "controls" strip just BELOW the board (Game-Boy layout): the SWAP PEN
    // button sits RIGHT of centre, with a RELOAD button immediately to its LEFT. Both only while
    // actually playing (not in a menu/offer). Swap shows when holding >1 pen; reload when the active pen
    // uses a magazine (PENCIL / ERASER). Tap zones latch swap / reload.
    if (s.phase === Phase.Playing && s.player.hp > 0) {
      const bw = 132;
      const bh = 40;
      const gap = 10;
      // row Y: the gap just below the board, clamped so it never collides with the pad row on a short
      // screen where the board reaches close to the pads.
      const boardBottom = canvas.getBoundingClientRect().bottom;
      const padTop = window.innerHeight - 150 - 72; // pad centre (PAD_BOTTOM) minus a pad radius
      const by = Math.min(padTop - bh - 8, boardBottom + 12);

      const showSwap = s.player.pens.length > 1;
      const showReload = usesMagazine(s.player.gun);

      // draw a rounded pill button + register its tap zone
      const drawBtn = (bx: number, label: string, zone: Partial<TapZone>): void => {
        pctx.save();
        pctx.globalAlpha = 0.9;
        pctx.fillStyle = '#f3efe1'; // paper
        pctx.strokeStyle = '#1f2a52'; // ink
        pctx.lineWidth = 2;
        roundRect(pctx, bx, by, bw, bh, 8);
        pctx.fill();
        pctx.stroke();
        pctx.fillStyle = '#1f2a52';
        pctx.font = '18px "Patrick Hand", sans-serif';
        pctx.textAlign = 'center';
        pctx.textBaseline = 'middle';
        pctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);
        pctx.restore();
        zones.push({ x: bx, y: by, w: bw, h: bh, ...zone });
      };

      // SWAP sits right of screen centre; RELOAD sits to its left (one gap over).
      const cx = window.innerWidth / 2;
      const swapX = cx + gap / 2;
      const reloadX = swapX - bw - gap;
      if (showSwap) drawBtn(swapX, '⇄ swap pen', { swap: true });
      if (showReload) drawBtn(reloadX, '⟳ reload', { reload: true });
    }
    return zones;
  };

  const frame = (now: number): void => {
    if (!running) return;

    let steps = 0;
    // Freeze the whole sim until the player engages: while the title is up, the world must NOT tick
    // (otherwise enemies wander/fire and bullets fly before the run has begun). Don't accumulate time
    // either, so engaging starts a clean run with no burst of catch-up steps.
    const engaged = ghost ? true : input.started(); // ghosts play themselves — no title gate
    // a ghost is "running" unless it's paused via the transport; live runs use the overlay `paused`.
    const active = ghost ? !ghostPaused : !paused;
    // ghost fast-forward needs a bigger step budget than a live run (which caps catch-up to avoid a
    // spiral); at 4× we want up to 4 sim steps per render frame. Live runs keep the anti-spiral clamp.
    const maxSteps = ghost ? MAX_STEPS * ghostSpeed : MAX_STEPS;
    if (engaged && active) {
      if (!dimsLocked) dimsLocked = true; // first live frame — freeze the arena (see applySize)
      // ghost speed scales sim-time: 2×/4× accumulate that many multiples of real elapsed time.
      acc += (now - lastSim) * (ghost ? ghostSpeed : 1);
      // hit-stop: hold the sim for a few render frames after a heavy beat (kill / hurt / boss down).
      // Drop the accumulated time so resuming doesn't burst-step to catch up — the freeze IS the point.
      if (hitStop > 0) {
        hitStop--;
        acc = 0;
      }
      while (acc >= SIM_DT && steps < maxSteps) {
        // ghost playback: feed the scripted stream; when it runs out, freeze rather than let the
        // world tick on with a vacant tank (the stream ends exactly where the original run did).
        if (ghost && ghostIdx >= ghost.inputs.length) break;
        const sampled = ghost ? (ghost.inputs[ghostIdx++] ?? emptyInput()) : input.sample();
        // capture only while a run is live (not after death/win) so the stream maps 1:1 to sim ticks
        if (!ghost && (game.state.phase === Phase.Playing || game.state.phase === Phase.Barracks)) {
          replayInputs.push(sampled);
        }
        update(game, sampled);
        acc -= SIM_DT;
        steps++;
      }
      if (steps === maxSteps) acc = 0; // dropped frames: resync rather than spiral
    } else {
      acc = 0; // hold the clock at zero until the player starts / while paused
    }
    lastSim = now;

    // push the ghost's transport state to the host every frame (drives the scrub bar / buttons)
    if (ghost) {
      opts.onGhostStatus?.({
        frame: ghostIdx,
        total: ghost.inputs.length,
        paused: ghostPaused,
        speed: ghostSpeed,
        ended: ghostDone,
      });
    }

    // ghost stream exhausted without the sim reaching Dead/Won (shouldn't happen for a banked run,
    // but a truncated replay must still surface the "finished" state exactly once)
    if (ghost && !ghostDone && ghostIdx >= ghost.inputs.length) {
      ghostDone = true;
      opts.onGhostEnd?.();
    }

    // juice: diff this frame's snapshot against the last and emit shake + sfx
    if (steps > 0 && engaged) {
      const cur = snapshot(game.state);
      hitStop = Math.max(hitStop, applyJuice(prevSnap, cur, shake, sfx, music));
      prevSnap = cur;
    }
    tickShake(shake);

    // capture the end-of-run exactly once when the run reaches Dead/Won
    const phase = game.state.phase;
    if (ghost && !runEnded && (phase === Phase.Dead || phase === Phase.Won)) {
      // ghost playback: no encoding, banking, or results — just play the defeat animation (deaths)
      // and tell the host the show is over so it can flip the banner to "run finished".
      runEnded = true;
      sfx.buzz(false);
      if (phase === Phase.Dead) {
        music.setTrack(null);
        deathBoilFrame = boil.frame;
      }
      if (!ghostDone) {
        ghostDone = true;
        opts.onGhostEnd?.();
      }
    } else if (!runEnded && (phase === Phase.Dead || phase === Phase.Won)) {
      runEnded = true;
      sfx.buzz(false);
      // silence the looping music the instant of death — cut it here so it's immediate even on a frame
      // where applyJuice is skipped (steps === 0). trackForState also returns null while dead, so it
      // stays quiet through the defeat animation and re-applies the room's track on restart. A win keeps
      // its track playing. (setTrack(null), not stop(), so `current` clears and the restart re-swaps.)
      if (phase === Phase.Dead) music.setTrack(null);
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
      const score = computeScore(game.state, phase === Phase.Won);
      if (phase === Phase.Dead) {
        // start the Defeat animation and DEFER the results overlay until it has fully played, so the
        // player sees the whole death animation before the end screen appears.
        deathBoilFrame = boil.frame;
        pendingRunEnd = { score, replay };
      } else {
        opts.onRunEnd?.(score, replay); // a win has no defeat animation — surface results at once
      }
    } else if (runEnded && phase === Phase.Playing) {
      runEnded = false; // a restart began a fresh run
      deathBoilFrame = null;
      pendingRunEnd = null;
      // unlock the grid so the next run re-reads the current orientation, then re-fit to it
      dimsLocked = false;
      applySize();
      resetReplay();
      opts.onRunStart?.();
    }

    // once the defeat animation has fully played, surface the deferred results overlay (deaths only)
    if (pendingRunEnd && deathBoilFrame !== null && boil.frame - deathBoilFrame >= DEFEAT_FRAMES) {
      opts.onRunEnd?.(pendingRunEnd.score, pendingRunEnd.replay);
      pendingRunEnd = null;
    }

    tickBoil(boil);
    // clear to the paper colour first so a shake never reveals a hard edge at the canvas border
    ctx.fillStyle = '#f3efe1';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(shake.x, shake.y);
    renderScene(ctx, boil, game.state, {
      started: engaged,
      suppressEndText: true,
      loadout,
      emblemData,
      deathT: deathBoilFrame == null ? null : boil.frame - deathBoilFrame,
      reduced,
    });
    ctx.restore();

    // the twin-stick pads + mobile UI on the fixed overlay layer (screen px). Drawn each frame so the
    // knob tracks the thumb; tap zones are handed to input so a tap latches the matching action.
    if (padCtx) {
      padCtx.clearRect(0, 0, padCanvas.width, padCanvas.height);
      if (!ghost) {
        // a ghost plays itself — no pads, no tap zones (live input is ignored during playback)
        const pads = input.pads();
        if (pads) {
          drawPad(padCtx, pads.move, '#1f2a52');
          drawPad(padCtx, pads.aim, '#d2503e');
        }
        input.setTapZones(input.touchActive() ? mobileUI(padCtx, game.state) : []);
      }
    }

    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setMuted: (m: boolean) => {
      sfx.setMuted(m);
      music.setMuted(m);
    },
    setPaused: (p: boolean) => {
      paused = p;
      lastSim = performance.now(); // avoid a catch-up burst on resume
      acc = 0;
      // quiet the audio while paused; the sfx buzz would otherwise drone on. Music resumes on unpause.
      sfx.buzz(false);
      music.setMuted(p || sfx.muted);
    },
    setLoadout: (l: Loadout | undefined, emblem?: string | null) => {
      loadout = l;
      if (emblem !== undefined) emblemData = emblem;
    },
    ghostTogglePause: () => {
      if (!ghost) return;
      ghostPaused = !ghostPaused;
      lastSim = performance.now(); // avoid a catch-up burst on resume
      acc = 0;
      sfx.buzz(false);
      music.setMuted(ghostPaused || sfx.muted); // silence the loop while paused
    },
    ghostSetSpeed: (speed: number) => {
      if (!ghost) return;
      ghostSpeed = speed === 2 || speed === 4 ? speed : 1;
      lastSim = performance.now();
      acc = 0;
    },
    ghostSeek: (deltaSeconds: number) => {
      if (!ghost) return;
      ghostSeekTo(ghostIdx + Math.round(deltaSeconds * 60)); // 60Hz sim
      lastSim = performance.now();
    },
    stop: () => {
      running = false;
      sfx.setMuted(true); // tears down buzz on unmount/reboot
      music.stop(); // stop the looping track
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      vv?.removeEventListener('resize', onResize);
      vv?.removeEventListener('scroll', onResize);
      padCanvas.remove(); // tear down the pad overlay layer
      input.detach();
    },
  };
};

// Exposed for unit tests of the letterbox math (pure, no DOM).
export const __test = { computeDims, CELL, GRID_COLS, GRID_ROWS };
