/**
 * Enemy spawning and per-kind AI step. All grunts are one-hit (design §8); variety comes from
 * movement & fire patterns, not HP. Pure + deterministic via the passed Rng.
 */
import type { Rng } from './rng';
import { FOE, FOE_BULLET, PENS } from './constants';
import { FoeKind, PenId, type Foe, type FoeKindId, type GameState } from './types';
import { moveCircle, solidAt } from './world';

/** Which foe kinds are allowed to appear on a given floor (ramp in variety with depth). */
const KINDS_BY_FLOOR: readonly (readonly FoeKindId[])[] = [
  [FoeKind.Scribble, FoeKind.Spiral],
  [FoeKind.Scribble, FoeKind.Spiral, FoeKind.Spitwad, FoeKind.Plane],
  [FoeKind.Scribble, FoeKind.Spiral, FoeKind.Spitwad, FoeKind.Plane, FoeKind.Pushpin, FoeKind.Doodlebug],
  [
    FoeKind.Scribble,
    FoeKind.Spiral,
    FoeKind.Spitwad,
    FoeKind.Plane,
    FoeKind.Pushpin,
    FoeKind.Eraser,
    FoeKind.Doodlebug,
  ],
];

const makeFoe = (kind: FoeKindId, x: number, y: number, rng: Rng): Foe => ({
  kind,
  x,
  y,
  r: FOE.radius,
  ang: rng.range(0, Math.PI * 2),
  dir: rng.range(0, Math.PI * 2),
  turn: 0,
  fire: 40 + rng.range(0, 80),
  phase: rng.range(0, Math.PI * 2),
  shielded: kind === FoeKind.Pushpin,
  dead: false,
});

/** Number of foes for a room (ramps with absolute room depth, capped at 7 so it stays readable). */
export const foeCount = (floor: number, roomIndex: number): number =>
  Math.min(2 + floor + Math.floor(roomIndex / 3), 7);

/** Spawn foes for the current room: count by depth, kinds by floor. Deterministic. */
export const spawnFoes = (s: GameState, rng: Rng, floor: number, n: number): void => {
  const kinds = KINDS_BY_FLOOR[Math.min(floor, KINDS_BY_FLOOR.length - 1)]!;
  const foes: Foe[] = [];
  let tries = 0;
  while (foes.length < n && tries < 500) {
    tries++;
    const x = (2 + rng.next() * (s.cols - 4)) * s.cell;
    const y = (2 + rng.next() * (s.rows - 4)) * s.cell;
    if (solidAt(s, x, y)) continue;
    if (Math.hypot(x - s.player.x, y - s.player.y) < s.cell * 3) continue;
    foes.push(makeFoe(rng.pick(kinds), x, y, rng));
  }
  s.foes = foes;
};

/** Move a flyer freely (ignoring walls — it's airborne), clamped inside the page border. */
const fly = (s: GameState, f: Foe, nx: number, ny: number): void => {
  const min = s.cell + f.r;
  const maxX = (s.cols - 1) * s.cell - f.r;
  const maxY = (s.rows - 1) * s.cell - f.r;
  f.x = Math.max(min, Math.min(maxX, nx));
  f.y = Math.max(min, Math.min(maxY, ny));
};

const fireAt = (s: GameState, f: Foe, ang: number, speed = FOE_BULLET.speed): void => {
  s.bullets.push({
    x: f.x + Math.cos(ang) * 16,
    y: f.y + Math.sin(ang) * 16,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    bnc: 0,
    life: FOE_BULLET.life,
    foe: true,
    pen: PenId.Pencil,
    pierce: 0,
    bounced: false,
  });
};

/** Step a single foe. The caller has already confirmed it's alive and the player is alive. */
export const stepFoe = (s: GameState, f: Foe, rng: Rng): void => {
  const p = s.player;
  const toPlayer = Math.atan2(p.y - f.y, p.x - f.x);
  const dist = Math.hypot(p.x - f.x, p.y - f.y);

  switch (f.kind) {
    case FoeKind.Spiral: {
      // stationary; sweeps a rotating spray (eased so the screen isn't a bullet wall)
      f.phase += 0.16;
      f.ang = f.phase;
      f.fire--;
      if (f.fire <= 0) {
        f.fire = 14;
        fireAt(s, f, f.phase);
      }
      break;
    }
    case FoeKind.Plane: {
      // fast flyer: drift, then dive straight at the player when the timer pops
      f.turn--;
      if (f.turn <= 0) {
        f.dir = toPlayer;
        f.turn = 40 + rng.range(0, 30);
      }
      const sp = 2.6;
      // a paper plane is airborne — it flies over cardboard/tape, not around it
      fly(s, f, f.x + Math.cos(f.dir) * sp, f.y + Math.sin(f.dir) * sp);
      f.ang = f.dir;
      break;
    }
    case FoeKind.Spitwad: {
      // pops out to fire, otherwise drifts slowly; hides in smudge conceptually
      f.turn--;
      if (f.turn <= 0) {
        f.dir = rng.range(0, Math.PI * 2);
        f.turn = 30 + rng.range(0, 40);
      }
      moveCircle(s, f, f.x + Math.cos(f.dir) * 0.7, f.y + Math.sin(f.dir) * 0.7);
      f.ang += (((toPlayer - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.2;
      f.fire--;
      if (f.fire <= 0) {
        f.fire = 90 + rng.range(0, 60);
        fireAt(s, f, toPlayer);
      }
      break;
    }
    case FoeKind.Pushpin: {
      // invulnerable except for the brief window it pops out to fire
      f.phase += 1;
      f.fire--;
      if (f.fire <= 0) {
        f.shielded = false; // exposed while firing
        f.fire = 110 + rng.range(0, 70);
        fireAt(s, f, toPlayer);
        f.phase = 0;
      } else if (f.phase > 24) {
        f.shielded = true; // back under cover
      }
      f.ang = toPlayer;
      break;
    }
    case FoeKind.Eraser: {
      // support: keeps its distance, rubs out nearby player bullets
      f.turn--;
      if (f.turn <= 0) {
        f.dir = dist < s.cell * 4 ? toPlayer + Math.PI : toPlayer;
        f.turn = 30 + rng.range(0, 30);
      }
      moveCircle(s, f, f.x + Math.cos(f.dir) * 1.4, f.y + Math.sin(f.dir) * 1.4);
      f.ang = toPlayer;
      // erase player bullets in range
      for (const b of s.bullets) {
        if (b.foe) continue;
        if ((b.x - f.x) ** 2 + (b.y - f.y) ** 2 < (s.cell * 1.3) ** 2) b.life = 0;
      }
      break;
    }
    case FoeKind.Doodlebug: {
      // the namesake V-1: buzzes while it hovers/circles (f.fire > 0), then the buzz STOPS and it
      // dives at where you are (f.fire <= 0). The audio buzz tracks this; the dive is a contact hit.
      f.fire--;
      if (f.fire > 0) {
        // hovering: lazy circling drift, locking its dive heading toward the player each tick
        f.phase += 0.06;
        const driftX = Math.cos(f.phase) * 1.4;
        const driftY = Math.sin(f.phase * 1.2) * 1.4;
        fly(s, f, f.x + driftX, f.y + driftY);
        f.dir = toPlayer;
        f.ang = f.phase;
      } else {
        // silent dive — fast, straight, ignoring walls (airborne)
        fly(s, f, f.x + Math.cos(f.dir) * 6.2, f.y + Math.sin(f.dir) * 6.2);
        f.ang = f.dir;
        // missed the player and left the arena edge area? re-arm the buzz and circle again
        if (dist < s.cell || f.x <= s.cell * 1.5 || f.x >= (s.cols - 1.5) * s.cell || f.y <= s.cell * 1.5 || f.y >= (s.rows - 1.5) * s.cell) {
          f.fire = 110 + rng.range(0, 70);
        }
      }
      break;
    }
    case FoeKind.Scribble:
    default: {
      // baseline grunt: wander + fire on a timer (ported behaviour)
      f.turn--;
      if (f.turn <= 0) {
        f.dir = rng.range(0, Math.PI * 2);
        f.turn = 30 + rng.range(0, 50);
      }
      moveCircle(s, f, f.x + Math.cos(f.dir) * FOE.speed, f.y + Math.sin(f.dir) * FOE.speed);
      f.ang += (((f.dir - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * FOE.turnLerp;
      f.fire--;
      if (f.fire <= 0) {
        f.fire = 70 + rng.range(0, 70);
        fireAt(s, f, toPlayer);
      }
      break;
    }
  }
};

// Re-export so update.ts can reference pen specs without another import line churn.
export { PENS };
