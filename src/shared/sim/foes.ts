/**
 * Enemy spawning and per-kind AI step. All grunts are one-hit (design §8); variety comes from
 * movement & fire patterns, not HP. Pure + deterministic via the passed Rng.
 */
import type { Rng } from './rng';
import {
  FOE,
  FOE_BULLET,
  PENS,
  RED_TANK,
  BLACK_TANK,
  CRUMPLE,
  INKLING,
  PAPERCLIP,
  SPROUT,
  STAPLE_GUN,
  SMUDGE_WRAITH,
  GLOB_MOTHER,
  foeBaseHp,
} from './constants';
import { Cell, FoeKind, PenId, type Foe, type FoeKindId, type GameState } from './types';
import { cellAt, moveCircle, solidAt } from './world';

/** Which foe kinds are allowed to appear on a given floor (ramp in variety with depth). */
const KINDS_BY_FLOOR: readonly (readonly FoeKindId[])[] = [
  // Floor 0 (The Margins): baseline + the early-page bestiary (Crumple/Inkling/PaperClip/Sprout)
  [
    FoeKind.Scribble,
    FoeKind.Spiral,
    FoeKind.Crumple,
    FoeKind.Inkling,
    FoeKind.PaperClip,
    FoeKind.DoodleSprout,
  ],
  // Floor 1 (Detention): adds spitwads & planes; still keeps the early creatures
  [
    FoeKind.Scribble,
    FoeKind.Spiral,
    FoeKind.Spitwad,
    FoeKind.Plane,
    FoeKind.Crumple,
    FoeKind.Inkling,
    FoeKind.PaperClip,
    FoeKind.DoodleSprout,
  ],
  // The Box Fort onward gets the RED TANK (its bouncing, box-busting shot belongs among the boxes)
  // plus the late creatures (Staple Gun, Smudge Wraith). The early bestiary drops out here.
  [
    FoeKind.Scribble,
    FoeKind.Spiral,
    FoeKind.Spitwad,
    FoeKind.Plane,
    FoeKind.Pushpin,
    FoeKind.Doodlebug,
    FoeKind.RedTank,
    FoeKind.StapleGun,
    FoeKind.SmudgeWraith,
  ],
  // The Last Page: the full late roster, adding erasers + the Glob Mother
  [
    FoeKind.Scribble,
    FoeKind.Spiral,
    FoeKind.Spitwad,
    FoeKind.Plane,
    FoeKind.Pushpin,
    FoeKind.Eraser,
    FoeKind.Doodlebug,
    FoeKind.RedTank,
    FoeKind.StapleGun,
    FoeKind.SmudgeWraith,
    FoeKind.GlobMother,
  ],
];

/** Is this pixel position over a pencil-smudge cell? (Smudge Wraith's invulnerability cover.) */
export const onSmudge = (s: GameState, px: number, py: number): boolean =>
  cellAt(s, Math.floor(px / s.cell), Math.floor(py / s.cell)) === Cell.Smudge;

export const makeFoe = (kind: FoeKindId, x: number, y: number, rng: Rng): Foe => ({
  kind,
  x,
  y,
  r: FOE.radius,
  ang: rng.range(0, Math.PI * 2),
  dir: rng.range(0, Math.PI * 2),
  turn: 0,
  fire: 40 + rng.range(0, 80),
  // StapleGun uses phase as an integer burst counter — it must start at a clean 0, not a random float.
  phase: kind === FoeKind.StapleGun ? 0 : rng.range(0, Math.PI * 2),
  shielded: kind === FoeKind.Pushpin,
  marked: false,
  hp: foeBaseHp(kind),
  dead: false,
});

/** Number of foes for a room (ramps with absolute room depth, capped at 7 so it stays readable). */
export const foeCount = (floor: number, roomIndex: number): number =>
  Math.min(2 + floor + Math.floor(roomIndex / 3), 7);

/**
 * INFINITE NOTEBOOK foe count: like foeCount but escalating with the section index (every section
 * after a boss is harder) and with a higher cap so deep runs get genuinely swarmy. `section` is the
 * 0-based section number; `roomIndex` ramps the count within a section too.
 */
export const foeCountInfinite = (section: number, roomIndex: number): number =>
  Math.min(3 + section * 2 + Math.floor(roomIndex / 3), 14);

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
  // BLACK TANK: last area only, at most ONE per room. It's not in the random kind pool (that could
  // roll several); instead we deterministically convert a single spawned foe with a fixed chance.
  if (floor === BLACK_TANK.floor && foes.length > 0 && rng.next() < BLACK_TANK.spawnChance) {
    const idx = rng.int(foes.length);
    foes[idx] = makeFoe(FoeKind.BlackTank, foes[idx]!.x, foes[idx]!.y, rng);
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

const fireAt = (
  s: GameState,
  f: Foe,
  ang: number,
  speed: number = FOE_BULLET.speed,
  bnc = 0,
  pierce = 0
): void => {
  s.bullets.push({
    x: f.x + Math.cos(ang) * 16,
    y: f.y + Math.sin(ang) * 16,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    bnc,
    life: FOE_BULLET.life,
    foe: true,
    pen: PenId.Pencil,
    pierce, // for foe bullets: >0 means "passes through walls" (BLACK TANK)
    bounced: false,
    boxBounced: false,
  });
};

/** Clear line of sight from (ax,ay) to (bx,by)? Marches in small steps, blocked by any solid cell. */
const hasLineOfSight = (s: GameState, ax: number, ay: number, bx: number, by: number): boolean => {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy) || 1;
  const step = s.cell * 0.4;
  const n = Math.ceil(dist / step);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (solidAt(s, ax + dx * t, ay + dy * t)) return false;
  }
  return true;
};

/**
 * Is a player bullet about to hit foe `f`? Returns the perpendicular dodge direction (unit vector) if
 * so, else null. We look a short time ahead and flag a bullet whose closest approach passes within the
 * foe's dodge radius — then step AWAY from the bullet's line, perpendicular to its travel.
 */
const incomingThreat = (s: GameState, f: Foe): { nx: number; ny: number } | null => {
  for (const b of s.bullets) {
    if (b.foe) continue; // only the player's shots
    const relx = f.x - b.x;
    const rely = f.y - b.y;
    const bspeed = Math.hypot(b.vx, b.vy) || 1;
    const ux = b.vx / bspeed;
    const uy = b.vy / bspeed;
    const along = relx * ux + rely * uy; // distance ahead of the bullet toward the foe
    if (along <= 0 || along > bspeed * BLACK_TANK.dodgeLookahead) continue; // behind, or too far out
    const perp = relx * -uy + rely * ux; // signed perpendicular offset from the bullet's line
    if (Math.abs(perp) > BLACK_TANK.dodgeRadius + f.r) continue; // it'll miss anyway
    // dodge toward the side the foe is already on (away from the line), perpendicular to travel
    const sign = perp >= 0 ? 1 : -1;
    return { nx: -uy * sign, ny: ux * sign };
  }
  return null;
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
    case FoeKind.RedTank: {
      // moves exactly like a scribble grunt (wander), but lobs a heavier shot in the player's
      // GENERAL direction (wide aim spread) that chips boxes and ricochets off one wall.
      f.turn--;
      if (f.turn <= 0) {
        f.dir = rng.range(0, Math.PI * 2);
        f.turn = 30 + rng.range(0, 50);
      }
      moveCircle(s, f, f.x + Math.cos(f.dir) * FOE.speed, f.y + Math.sin(f.dir) * FOE.speed);
      f.ang += (((f.dir - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * FOE.turnLerp;
      f.fire--;
      if (f.fire <= 0) {
        f.fire = RED_TANK.fireMin + rng.range(0, RED_TANK.fireRange);
        const aim = toPlayer + (rng.next() - 0.5) * 2 * RED_TANK.aimSpread;
        fireAt(s, f, aim, FOE_BULLET.speed, RED_TANK.bounces);
      }
      break;
    }
    case FoeKind.BlackTank: {
      // A tactical 2-HP duelist: it LEADS its shots (aims where you're going), DODGES your bullets,
      // and KITES to a preferred standoff range with strafing so it's a hard target. Smart but
      // beatable — its aim has jitter and it doesn't dodge every threat. Its shots bounce off one
      // wall and break boxes. f.phase = strafe direction (±1); f.turn = remaining dodge-commit frames.
      if (f.phase !== 1 && f.phase !== -1) f.phase = rng.next() < 0.5 ? 1 : -1; // pick an orbit side

      // 1) DODGE — react to an incoming player shot (probabilistic, then commit for a few frames)
      const threat = f.turn > 0 ? null : incomingThreat(s, f);
      if (threat && rng.next() < BLACK_TANK.dodgeChance) {
        f.turn = BLACK_TANK.dodgeCommit; // a short, often-insufficient commit
        f.dir = Math.atan2(threat.ny, threat.nx);
      }
      if (f.turn > 0) {
        f.turn--;
        const sp = BLACK_TANK.speed * BLACK_TANK.dodgeSpeed;
        moveCircle(s, f, f.x + Math.cos(f.dir) * sp, f.y + Math.sin(f.dir) * sp);
      } else {
        // 2) KITE — hold the preferred range, orbiting (strafe) rather than walking a straight line
        const cell = s.cell;
        let radial = 0; // +1 = close in, -1 = back off
        if (dist > BLACK_TANK.rangeMax * cell) radial = 1;
        else if (dist < BLACK_TANK.rangeMin * cell) radial = -1;
        const rx = Math.cos(toPlayer) * radial;
        const ry = Math.sin(toPlayer) * radial;
        const sx = -Math.sin(toPlayer) * f.phase; // perpendicular strafe (orbit)
        const sy = Math.cos(toPlayer) * f.phase;
        const mx = rx + sx * 0.85;
        const my = ry + sy * 0.85;
        const ml = Math.hypot(mx, my) || 1;
        const before = { x: f.x, y: f.y };
        moveCircle(s, f, f.x + (mx / ml) * BLACK_TANK.speed, f.y + (my / ml) * BLACK_TANK.speed);
        // if it barely moved (wall in the way), flip orbit direction so it doesn't grind a corner
        if (Math.hypot(f.x - before.x, f.y - before.y) < BLACK_TANK.speed * 0.25) f.phase *= -1;
      }

      // 3) AIM — lead the target by its measured velocity, capped by time-to-arrive, plus jitter
      const p = s.player;
      const ttl = Math.min(BLACK_TANK.leadFrames, dist / FOE_BULLET.speed);
      const aimX = p.x + p.pvx * ttl;
      const aimY = p.y + p.pvy * ttl;
      const lead = Math.atan2(aimY - f.y, aimX - f.x);
      f.ang += (((lead - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * FOE.turnLerp;

      // 4) SHOOT — only with a clear line and while roughly on target (don't waste shots into walls)
      f.fire--;
      const onTarget = Math.cos(lead - f.ang) > BLACK_TANK.losAimDot;
      if (f.fire <= 0 && onTarget && hasLineOfSight(s, f.x, f.y, p.x, p.y)) {
        f.fire = BLACK_TANK.fireMin + rng.range(0, BLACK_TANK.fireRange);
        const jitter = (rng.next() - 0.5) * 2 * BLACK_TANK.aimJitter;
        fireAt(s, f, lead + jitter, FOE_BULLET.speed, BLACK_TANK.bounces);
      } else if (f.fire <= 0) {
        f.fire = 8; // no good shot — recheck soon rather than burning the full cooldown
      }
      break;
    }
    case FoeKind.Crumple: {
      // a wad of paper that ROLLS in a straight line and ricochets off walls like a bullet. No
      // shooting — a telegraphed, dodgeable contact hazard (it's on CONTACT_FOES). f.dir = heading.
      const sp = CRUMPLE.speed;
      const nx = f.x + Math.cos(f.dir) * sp;
      const ny = f.y + Math.sin(f.dir) * sp;
      // axis-separated bounce: flip whichever axis is blocked ahead (mirrors the bullet ricochet)
      if (solidAt(s, nx, f.y)) f.dir = Math.PI - f.dir;
      else f.x = nx;
      if (solidAt(s, f.x, ny)) f.dir = -f.dir;
      else f.y = ny;
      f.phase += 0.25; // tumble for the render
      f.ang = f.phase;
      break;
    }
    case FoeKind.Inkling: {
      // timid: drifts AWAY from the player; only fires a slow weak shot when cornered (player close).
      f.turn--;
      if (f.turn <= 0) {
        // mostly flee, with a little wander jitter so it doesn't beeline into a corner forever
        f.dir = toPlayer + Math.PI + (rng.next() - 0.5) * 1.2;
        f.turn = 24 + rng.range(0, 24);
      }
      moveCircle(s, f, f.x + Math.cos(f.dir) * INKLING.speed, f.y + Math.sin(f.dir) * INKLING.speed);
      f.ang += (((toPlayer - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.2;
      f.fire--;
      if (f.fire <= 0 && dist < INKLING.fireRange * s.cell) {
        f.fire = INKLING.fireMin + rng.range(0, INKLING.fireRange2);
        fireAt(s, f, toPlayer, INKLING.shotSpeed);
      }
      break;
    }
    case FoeKind.PaperClip: {
      // skitters in quick short hops in random directions; harmless (contact-only). Pure movement.
      f.turn--;
      if (f.turn <= 0) {
        f.dir = rng.range(0, Math.PI * 2);
        f.turn = PAPERCLIP.hopMin + rng.range(0, PAPERCLIP.hopRange);
      }
      moveCircle(
        s,
        f,
        f.x + Math.cos(f.dir) * PAPERCLIP.speed,
        f.y + Math.sin(f.dir) * PAPERCLIP.speed
      );
      f.ang = f.dir;
      break;
    }
    case FoeKind.DoodleSprout: {
      // stationary blob that buds ONE weak scribble on a timer, capped so at most SPROUT.maxChildren
      // loose scribbles are alive at once (counting the live scribbles in the room — typically there's
      // one sprout per room, so this reads as "its" budget and refills as you mop the children up).
      f.ang = toPlayer; // it "faces" the player for flavour but never moves
      f.fire--;
      if (f.fire <= 0) {
        const liveScribbles = s.foes.reduce(
          (n, o) => n + (o.kind === FoeKind.Scribble && !o.dead ? 1 : 0),
          0
        );
        if (liveScribbles < SPROUT.maxChildren) {
          // bud a scribble just beside the sprout; defer the actual add to the spawn queue
          const a = rng.range(0, Math.PI * 2);
          s.spawnQueue.push(
            makeFoe(FoeKind.Scribble, f.x + Math.cos(a) * s.cell, f.y + Math.sin(a) * s.cell, rng)
          );
          f.fire = SPROUT.budMin + rng.range(0, SPROUT.budRange);
        } else {
          f.fire = 30; // budget full — recheck soon
        }
      }
      break;
    }
    case FoeKind.StapleGun: {
      // stationary turret: fires a tight 3-shot burst of fast staples, then a long reload.
      // f.phase = staples left in the current burst; f.fire = frames until the next staple/reload.
      f.ang = toPlayer;
      f.fire--;
      if (f.fire <= 0) {
        if (f.phase <= 0) f.phase = STAPLE_GUN.burst; // load a fresh burst
        const spread = (rng.next() - 0.5) * 2 * STAPLE_GUN.spread;
        fireAt(s, f, toPlayer + spread, STAPLE_GUN.shotSpeed);
        f.phase -= 1;
        f.fire =
          f.phase > 0
            ? STAPLE_GUN.burstGap
            : STAPLE_GUN.reloadMin + rng.range(0, STAPLE_GUN.reloadRange);
      }
      break;
    }
    case FoeKind.SmudgeWraith: {
      // stalker: drifts toward the player; invulnerable while standing on a smudge cell (melts into
      // the pencil shading). The shield is read by foeInvulnerable in update.ts.
      f.shielded = onSmudge(s, f.x, f.y);
      moveCircle(
        s,
        f,
        f.x + Math.cos(toPlayer) * SMUDGE_WRAITH.speed,
        f.y + Math.sin(toPlayer) * SMUDGE_WRAITH.speed
      );
      f.ang += (((toPlayer - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.15;
      break;
    }
    case FoeKind.GlobMother: {
      // a slow 2-HP ooze that creeps toward the player; it splits into weak children on death
      // (handled in update.ts updateFoes when it dies). Here it just oozes + faces the player.
      f.turn--;
      if (f.turn <= 0) {
        f.dir = toPlayer + (rng.next() - 0.5) * 0.8;
        f.turn = 40 + rng.range(0, 40);
      }
      moveCircle(
        s,
        f,
        f.x + Math.cos(f.dir) * GLOB_MOTHER.speed,
        f.y + Math.sin(f.dir) * GLOB_MOTHER.speed
      );
      f.ang = f.dir;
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
