/**
 * Input collector: turns raw DOM events into the sim's plain Input value each frame.
 * Desktop: WASD/arrows drive, mouse aims, click/space fires, Q swaps, R reloads (and restarts on
 * the death screen), 1-3 pick in the barracks.
 * Touch (mobile twin-stick): two FIXED on-screen joystick pads in the bottom control strip — the LEFT
 * pad drives the tank, the RIGHT pad aims the turret and FIRES automatically while held past the
 * deadzone. Press inside a pad and drag; the knob follows your thumb (clamped to the pad radius).
 *
 * Edge-triggered actions (swap/restart/pick) are latched and consumed once so the sim sees them on
 * exactly one tick — identical to a replayed input log.
 */
import { emptyInput, type Input } from '../shared/sim/types';

/** A fixed joystick pad's live geometry, in CSS/screen pixels — consumed by the DOM overlay. */
export type PadView = {
  /** pad centre (screen px) */
  cx: number;
  cy: number;
  /** pad outer radius (screen px) */
  r: number;
  /** knob offset from centre (screen px, clamped to r); 0,0 when the pad is idle */
  kx: number;
  ky: number;
  /** is a finger currently on this pad */
  active: boolean;
};

/** A rectangular on-screen tap target (SCREEN px) that latches an edge-triggered action when tapped.
 *  `pick` 1/2/3 peels a Barracks/Altar card; `swap` cycles the held pen. Boot supplies these per frame
 *  for whatever mobile UI is currently showing (pick cards, the swap button). */
export type TapZone = {
  x: number;
  y: number;
  w: number;
  h: number;
  pick?: 1 | 2 | 3;
  swap?: boolean;
  reload?: boolean;
};

export type InputController = {
  sample: () => Input;
  started: () => boolean;
  /** the two fixed pads (move, aim) in screen px for the on-screen overlay — null on desktop */
  pads: () => { move: PadView; aim: PadView } | null;
  /** set the tappable UI zones for THIS frame (mobile): pick-cards and/or the swap button. Cleared by
   *  passing []. A touch landing in a zone latches its action (consumed once, like the keyboard). */
  setTapZones: (zones: TapZone[]) => void;
  /** true once the player has used touch this session — gates the on-screen mobile controls so they
   *  never show on desktop (where mouse/keyboard drive). */
  touchActive: () => boolean;
  /** whether the aim stick is currently held (mobile) — i.e. the gun is auto-firing. */
  firing: () => boolean;
  detach: () => void;
};

const MOVE_DEADZONE = 0.18; // fraction of pad radius before the move stick registers
const AIM_DEADZONE = 0.15; // fraction of pad radius before the turret aims + the gun auto-fires

// Fixed-pad layout, in screen (client) pixels. Pads sit in the bottom control strip, above the
// stall/gallery/draw-a-room buttons. Sized to the viewport so they fit small phones.
const PAD_BOTTOM = 150; // gap from the screen bottom up to the pad CENTRE (clears the button row)
const PAD_INSET = 96; // gap from each side edge to the pad centre
const padRadius = (vw: number): number => Math.max(46, Math.min(72, vw * 0.13));
const padLayout = (): { mx: number; my: number; ax: number; ay: number; r: number } => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const r = padRadius(vw);
  return { mx: PAD_INSET, my: vh - PAD_BOTTOM, ax: vw - PAD_INSET, ay: vh - PAD_BOTTOM, r };
};

export const attachInput = (canvas: HTMLCanvasElement): InputController => {
  const keys: Record<string, boolean> = {};
  let aimX = 0;
  let aimY = 0;
  let swapLatched = false;
  let restartLatched = false;
  let reloadLatched = false;
  let pickLatched: 0 | 1 | 2 | 3 = 0;
  let started = false;

  // touch state: each fixed pad tracks the finger on it + that finger's knob offset (screen px) from
  // the pad CENTRE (the origin is the pad centre, not where the finger first landed). Clamped to r.
  let moveId: number | null = null;
  let moveKX = 0;
  let moveKY = 0;
  let aimId: number | null = null;
  let aimKX = 0;
  let aimKY = 0;
  let touchEverUsed = false; // true once any touch lands — gates the on-screen mobile controls
  let tapZones: TapZone[] = []; // current frame's tappable UI (pick cards / swap button), screen px

  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === ' ') e.preventDefault();
    if (k === 'q') swapLatched = true;
    // R does double duty: reload mid-run (PENCIL), or restart on the death screen. The sim consumes
    // each in a different phase, so latching both is safe.
    if (k === 'r') {
      restartLatched = true;
      reloadLatched = true;
    }
    if (k === '1') pickLatched = 1;
    if (k === '2') pickLatched = 2;
    if (k === '3') pickLatched = 3;
    started = true;
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys[e.key.toLowerCase()] = false;
  };

  // Map a screen point to CANVAS pixel space (the CSS box may be scaled to fit the viewport).
  const toCanvas = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left) * (canvas.width / r.width),
      y: (clientY - r.top) * (canvas.height / r.height),
    };
  };

  const mapPointer = (clientX: number, clientY: number): void => {
    const p = toCanvas(clientX, clientY);
    aimX = p.x;
    aimY = p.y;
  };

  const onMouseMove = (e: MouseEvent): void => mapPointer(e.clientX, e.clientY);
  const onMouseDown = (e: MouseEvent): void => {
    mapPointer(e.clientX, e.clientY);
    keys[' '] = true;
    started = true;
  };
  const onMouseUp = (): void => {
    keys[' '] = false;
  };

  // ---- touch (fixed twin-stick pads, in SCREEN px) ---- listened on window so the pads, which sit in
  // the dark strip BELOW the canvas, still receive touches. A touch within a pad's radius binds to it;
  // the knob offset is the finger position relative to the pad centre, clamped to the radius.
  const clampKnob = (
    dx: number,
    dy: number,
    r: number
  ): { kx: number; ky: number } => {
    const mag = Math.hypot(dx, dy);
    if (mag <= r) return { kx: dx, ky: dy };
    return { kx: (dx / mag) * r, ky: (dy / mag) * r };
  };

  // a touch in a tap zone latches its action (pick a card / swap pen). Returns true if it consumed.
  const hitTapZone = (clientX: number, clientY: number): boolean => {
    for (const z of tapZones) {
      if (clientX >= z.x && clientX <= z.x + z.w && clientY >= z.y && clientY <= z.y + z.h) {
        if (z.pick) pickLatched = z.pick;
        if (z.swap) swapLatched = true;
        if (z.reload) reloadLatched = true;
        return true;
      }
    }
    return false;
  };

  const onTouchStart = (e: TouchEvent): void => {
    touchEverUsed = true;
    const pad = padLayout();
    let claimed = false;
    for (const t of Array.from(e.changedTouches)) {
      // a tappable UI zone (pick card / swap button) wins over the pads
      if (hitTapZone(t.clientX, t.clientY)) {
        claimed = true;
        continue;
      }
      // bind to whichever pad the finger lands on (a little slop past the ring for fat thumbs)
      const slop = pad.r * 1.4;
      if (moveId === null && Math.hypot(t.clientX - pad.mx, t.clientY - pad.my) <= slop) {
        moveId = t.identifier;
        const k = clampKnob(t.clientX - pad.mx, t.clientY - pad.my, pad.r);
        moveKX = k.kx;
        moveKY = k.ky;
        claimed = true;
      } else if (aimId === null && Math.hypot(t.clientX - pad.ax, t.clientY - pad.ay) <= slop) {
        aimId = t.identifier;
        const k = clampKnob(t.clientX - pad.ax, t.clientY - pad.ay, pad.r);
        aimKX = k.kx;
        aimKY = k.ky;
        claimed = true;
      }
    }
    started = true;
    if (claimed) e.preventDefault(); // only swallow touches we took (let UI buttons work)
  };

  const onTouchMove = (e: TouchEvent): void => {
    const pad = padLayout();
    let owned = false;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        const k = clampKnob(t.clientX - pad.mx, t.clientY - pad.my, pad.r);
        moveKX = k.kx;
        moveKY = k.ky;
        owned = true;
      } else if (t.identifier === aimId) {
        const k = clampKnob(t.clientX - pad.ax, t.clientY - pad.ay, pad.r);
        aimKX = k.kx;
        aimKY = k.ky;
        owned = true;
      }
    }
    if (owned) e.preventDefault();
  };

  const endTouch = (e: TouchEvent): void => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        moveId = null;
        moveKX = 0;
        moveKY = 0;
      } else if (t.identifier === aimId) {
        aimId = null;
        aimKX = 0;
        aimKY = 0;
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('touchstart', onTouchStart, { passive: false });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', endTouch);
  window.addEventListener('touchcancel', endTouch);

  // translate the move-pad knob into the sim's 4 movement booleans (deadzone as a fraction of radius)
  const stickToDir = (): { up: boolean; down: boolean; left: boolean; right: boolean } => {
    const r = padLayout().r;
    const mag = Math.hypot(moveKX, moveKY);
    if (moveId === null || mag < r * MOVE_DEADZONE) {
      return { up: false, down: false, left: false, right: false };
    }
    const nx = moveKX / mag;
    const ny = moveKY / mag;
    return {
      right: nx > 0.38,
      left: nx < -0.38,
      down: ny > 0.38,
      up: ny < -0.38,
    };
  };

  // the aim pad is "engaged" once the knob is pushed past the deadzone — turret follows it + auto-fire.
  const aimEngaged = (): boolean =>
    aimId !== null && Math.hypot(aimKX, aimKY) >= padLayout().r * AIM_DEADZONE;

  return {
    sample: (): Input => {
      const stick = stickToDir();
      const aiming = aimEngaged();
      const input: Input = {
        ...emptyInput(),
        up: !!(keys['w'] || keys['arrowup']) || stick.up,
        down: !!(keys['s'] || keys['arrowdown']) || stick.down,
        left: !!(keys['a'] || keys['arrowleft']) || stick.left,
        right: !!(keys['d'] || keys['arrowright']) || stick.right,
        // MOBILE: holding the aim stick auto-fires. Desktop still fires on space.
        fire: !!keys[' '] || aiming,
        swap: swapLatched,
        restart: restartLatched,
        reload: reloadLatched,
        pick: pickLatched,
        // aim is quantised to whole pixels so the recorded input stream is byte-reproducible on the
        // server replay (ink anti-cheat). Aim only feeds atan2 — pixel precision is imperceptible.
        aimX: Math.round(aimX),
        aimY: Math.round(aimY),
        // MOBILE: once the player has used touch, the turret locks to the hull facing by default (aim
        // by steering). Desktop never sets this, so the mouse keeps free aim.
        aimLock: touchEverUsed,
        // MOBILE right stick: while engaged it overrides aimLock and points the turret along its angle.
        // Quantised to integer milliradians so the replay stays byte-reproducible (like aimX/aimY).
        aimStick: aiming,
        aimAngleMilli: aiming ? Math.round(Math.atan2(aimKY, aimKX) * 1000) : 0,
      };
      swapLatched = false;
      restartLatched = false;
      reloadLatched = false;
      pickLatched = 0;
      return input;
    },
    started: () => started,
    // Both pads' live geometry in SCREEN px for the DOM overlay (TouchPads). null on desktop, so the
    // overlay never renders there.
    pads: () => {
      if (!touchEverUsed) return null;
      const p = padLayout();
      return {
        move: { cx: p.mx, cy: p.my, r: p.r, kx: moveKX, ky: moveKY, active: moveId !== null },
        aim: { cx: p.ax, cy: p.ay, r: p.r, kx: aimKX, ky: aimKY, active: aimId !== null },
      };
    },
    setTapZones: (zones: TapZone[]) => {
      tapZones = zones;
    },
    touchActive: () => touchEverUsed,
    firing: () => aimEngaged(),
    detach: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', endTouch);
      window.removeEventListener('touchcancel', endTouch);
    },
  };
};
