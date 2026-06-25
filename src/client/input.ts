/**
 * Input collector: turns raw DOM events into the sim's plain Input value each frame.
 * Desktop: WASD/arrows drive, mouse aims, click/space fires, Q swaps, R reloads (and restarts on
 * the death screen), 1-3 pick in the barracks.
 * Touch (mobile twin-stick): the LEFT half of the screen is a virtual move stick (drag from the
 * touch origin), the RIGHT half aims the turret and fires while held.
 *
 * Edge-triggered actions (swap/restart/pick) are latched and consumed once so the sim sees them on
 * exactly one tick — identical to a replayed input log.
 */
import { emptyInput, type Input } from '../shared/sim/types';

export type InputController = {
  sample: () => Input;
  started: () => boolean;
  /** live virtual move-stick state for an on-screen hint (mobile), or null when inactive */
  touchStick: () => { ox: number; oy: number; dx: number; dy: number } | null;
  /** true once the player has used touch this session — gates the on-screen mobile controls so they
   *  never show on desktop (where mouse/keyboard drive). */
  touchActive: () => boolean;
  /** live right-side FIRE pad state for its on-screen hint: where the aim finger is and whether it's
   *  firing (mobile), or null when no aim finger is down. */
  fireStick: () => { x: number; y: number; firing: boolean } | null;
  detach: () => void;
};

const MOVE_DEADZONE = 12; // px before the move stick registers
const MOVE_RANGE = 60; // px for full tilt

export const attachInput = (canvas: HTMLCanvasElement): InputController => {
  const keys: Record<string, boolean> = {};
  let aimX = 0;
  let aimY = 0;
  let swapLatched = false;
  let restartLatched = false;
  let reloadLatched = false;
  let pickLatched: 0 | 1 | 2 | 3 = 0;
  let started = false;

  // touch state: one finger drives (left half), one aims+fires (right half)
  let moveId: number | null = null;
  let moveOX = 0;
  let moveOY = 0;
  let moveDX = 0;
  let moveDY = 0;
  let aimId: number | null = null;
  let touchFiring = false;
  let touchEverUsed = false; // true once any touch lands — gates the on-screen mobile controls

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

  const mapPointer = (clientX: number, clientY: number): void => {
    const r = canvas.getBoundingClientRect();
    aimX = (clientX - r.left) * (canvas.width / r.width);
    aimY = (clientY - r.top) * (canvas.height / r.height);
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

  // ---- touch (twin-stick) ----
  const isLeftHalf = (clientX: number): boolean => {
    const r = canvas.getBoundingClientRect();
    return clientX - r.left < r.width / 2;
  };

  const onTouchStart = (e: TouchEvent): void => {
    touchEverUsed = true;
    for (const t of Array.from(e.changedTouches)) {
      if (isLeftHalf(t.clientX) && moveId === null) {
        moveId = t.identifier;
        moveOX = t.clientX;
        moveOY = t.clientY;
        moveDX = 0;
        moveDY = 0;
      } else if (aimId === null) {
        aimId = t.identifier;
        mapPointer(t.clientX, t.clientY);
        touchFiring = true;
      }
    }
    started = true;
    e.preventDefault();
  };

  const onTouchMove = (e: TouchEvent): void => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        moveDX = t.clientX - moveOX;
        moveDY = t.clientY - moveOY;
      } else if (t.identifier === aimId) {
        mapPointer(t.clientX, t.clientY);
      }
    }
    e.preventDefault();
  };

  const endTouch = (e: TouchEvent): void => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        moveId = null;
        moveDX = 0;
        moveDY = 0;
      } else if (t.identifier === aimId) {
        aimId = null;
        touchFiring = false;
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', endTouch);
  window.addEventListener('touchcancel', endTouch);

  // translate the move-stick vector into the sim's 4 movement booleans (with a deadzone)
  const stickToDir = (): { up: boolean; down: boolean; left: boolean; right: boolean } => {
    const mag = Math.hypot(moveDX, moveDY);
    if (moveId === null || mag < MOVE_DEADZONE) {
      return { up: false, down: false, left: false, right: false };
    }
    const nx = moveDX / mag;
    const ny = moveDY / mag;
    return {
      right: nx > 0.38,
      left: nx < -0.38,
      down: ny > 0.38,
      up: ny < -0.38,
    };
  };

  return {
    sample: (): Input => {
      const stick = stickToDir();
      const input: Input = {
        ...emptyInput(),
        up: !!(keys['w'] || keys['arrowup']) || stick.up,
        down: !!(keys['s'] || keys['arrowdown']) || stick.down,
        left: !!(keys['a'] || keys['arrowleft']) || stick.left,
        right: !!(keys['d'] || keys['arrowright']) || stick.right,
        fire: !!keys[' '] || touchFiring,
        swap: swapLatched,
        restart: restartLatched,
        reload: reloadLatched,
        pick: pickLatched,
        // aim is quantised to whole pixels so the recorded input stream is byte-reproducible on the
        // server replay (ink anti-cheat). Aim only feeds atan2 — pixel precision is imperceptible.
        aimX: Math.round(aimX),
        aimY: Math.round(aimY),
      };
      swapLatched = false;
      restartLatched = false;
      reloadLatched = false;
      pickLatched = 0;
      return input;
    },
    started: () => started,
    touchStick: () => {
      if (moveId === null) return null;
      const mag = Math.hypot(moveDX, moveDY);
      const clamp = Math.min(mag, MOVE_RANGE);
      const a = Math.atan2(moveDY, moveDX);
      const r = canvas.getBoundingClientRect();
      const scale = canvas.width / r.width;
      return {
        ox: (moveOX - r.left) * scale,
        oy: (moveOY - r.top) * scale,
        dx: Math.cos(a) * clamp * scale,
        dy: Math.sin(a) * clamp * scale,
      };
    },
    touchActive: () => touchEverUsed,
    fireStick: () => {
      // the aim finger drives the right-side FIRE pad. aimX/aimY are already in canvas pixels (see
      // mapPointer), so the hint draws right where the finger is. null when no aim finger is down.
      if (aimId === null) return null;
      return { x: aimX, y: aimY, firing: touchFiring };
    },
    detach: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', endTouch);
      window.removeEventListener('touchcancel', endTouch);
    },
  };
};
