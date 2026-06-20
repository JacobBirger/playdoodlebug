/**
 * Input collector: turns raw DOM events into the sim's plain Input value each frame.
 * Edge-triggered actions (swap pen, restart) are latched here and consumed once, so the sim sees
 * them on exactly one tick — keeping behaviour identical to a replayed input log.
 */
import { emptyInput, type Input } from '../shared/sim/types';

export type InputController = {
  /** build this frame's Input, given the current canvas->world mapping; clears edge latches */
  sample: () => Input;
  /** true once the player has pressed anything (dismisses the title) */
  started: () => boolean;
  detach: () => void;
};

export const attachInput = (canvas: HTMLCanvasElement): InputController => {
  const keys: Record<string, boolean> = {};
  let aimX = 0;
  let aimY = 0;
  let swapLatched = false;
  let restartLatched = false;
  let pickLatched: 0 | 1 | 2 | 3 = 0;
  let started = false;

  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === ' ') e.preventDefault();
    if (k === 'q') swapLatched = true;
    if (k === 'r') restartLatched = true;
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
    keys[' '] = true; // hold-to-fire while mouse is down
    started = true;
  };
  const onMouseUp = (): void => {
    keys[' '] = false;
  };
  const onTouchStart = (e: TouchEvent): void => {
    const t = e.touches[0];
    if (t) {
      mapPointer(t.clientX, t.clientY);
      keys[' '] = true;
    }
    started = true;
    e.preventDefault();
  };
  const onTouchEnd = (): void => {
    keys[' '] = false;
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  window.addEventListener('touchend', onTouchEnd);

  return {
    sample: (): Input => {
      const input: Input = {
        ...emptyInput(),
        up: !!(keys['w'] || keys['arrowup']),
        down: !!(keys['s'] || keys['arrowdown']),
        left: !!(keys['a'] || keys['arrowleft']),
        right: !!(keys['d'] || keys['arrowright']),
        fire: !!keys[' '],
        swap: swapLatched,
        restart: restartLatched,
        pick: pickLatched,
        aimX,
        aimY,
      };
      swapLatched = false;
      restartLatched = false;
      pickLatched = 0;
      return input;
    },
    started: () => started,
    detach: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    },
  };
};
