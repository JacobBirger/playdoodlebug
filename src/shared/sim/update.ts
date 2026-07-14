/**
 * The master fixed-timestep step: update(game, input). PURE and deterministic — same Game + same
 * Input => same next state. Extends the Phase-1 loop with terrain effects, fire spread, the full pen
 * roster, stat-driven derived numbers, the per-kind foe AI, ink pools, Barracks picks, and run-state
 * (Dead / Won) phases.
 */
import type { Game } from './state';
import {
  advanceRoom,
  dropPendingPen,
  restart,
  takeOffer,
  takePact,
  exitLeadsToCover,
  hasFullPencil,
} from './state';
import {
  BossKind,
  Cell,
  FoeKind,
  Phase,
  PenId,
  RoomKind,
  Stat,
  type Foe,
  type FoeKindId,
  type GameState,
  type Input,
} from './types';
import {
  PENS,
  PLAYER,
  BULLET,
  SCORCH,
  ERASER,
  INKBLOT,
  LASER,
  FIRE,
  STAT_STEP,
  MARGIN_CELLS,
  MARGIN_HALF_WIDTH,
  MARGIN_SURFACE,
  WORM,
  GLOB_MOTHER,
  GLUE_GUNNER,
  HEALTH_DROP,
  BOSS_INK_VALUE,
  bossHitDamage,
  foeValue,
  playerSpeed,
  firedCooldown,
  clipSize,
  reloadFrames,
  usesMagazine,
} from './constants';
import { buildRoom, cardKey, cellAt, hitCard, hurtPlayer, moveCircle, setCell, solidAt } from './world';
import { spawnFoes, floorBudget, stepFoe, makeFoe } from './foes';
import { stepBoss, damageBoss, bossVulnerable, damageWorm, monumentDormant } from './boss';
import { makeRng, type Rng } from './rng';

const puff = (s: GameState, rng: Rng, x: number, y: number, col: string): void => {
  s.parts.push({
    x,
    y,
    vx: (rng.next() - 0.5) * 3,
    vy: (rng.next() - 0.5) * 3,
    life: 14 + rng.next() * 10,
    col,
  });
};

const ink = (s: GameState, rng: Rng, x: number, y: number): void => {
  for (let i = 0; i < 3; i++) puff(s, rng, x, y, 'ink');
};

/** A punchy splatter burst (kills) — faster, longer-lived particles than a puff. */
const splat = (s: GameState, rng: Rng, x: number, y: number, col: string, n: number): void => {
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const sp = 1.5 + rng.next() * 4.5;
    s.parts.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 18 + rng.next() * 16,
      col,
    });
  }
};

/**
 * Tally a kill: bump the per-floor count (kept for stats) AND add the enemy's DIFFICULTY VALUE
 * straight to the run's ink total. Ink is directly proportionate to what you kill — no depth/style
 * factor — and `inkCollected` is the live HUD number, so the well shows exactly what banks.
 */
const tallyFoeKill = (s: GameState, kind?: FoeKindId): void => {
  s.killsByFloor[s.floor] = (s.killsByFloor[s.floor] ?? 0) + 1;
  s.inkCollected += foeValue(kind ?? -1);
};

/** Ignite a cardboard cell (start its burn timer); the renderer paints Cell.Fire. */
const ignite = (s: GameState, cx: number, cy: number): void => {
  if (cellAt(s, cx, cy) !== Cell.Cardboard) return;
  setCell(s, cx, cy, Cell.Fire);
  s.fire[cardKey(cx, cy)] = FIRE.burnFrames;
  delete s.cardHp[cardKey(cx, cy)];
  s.style.terrainIgnited++; // style metric: setting the page alight
};

const killFoe = (
  s: GameState,
  rng: Rng,
  f: { x: number; y: number; dead: boolean; kind?: FoeKindId },
  flashy = false
): void => {
  f.dead = true;
  if (flashy) s.style.flashyKills++;
  splat(s, rng, f.x, f.y, 'foe', 16);
  tallyFoeKill(s, f.kind); // adds this enemy's difficulty value straight to the run's ink
  // GLOB MOTHER splits into weak children on death — enqueue them (drained after the foe loop).
  if (f.kind === FoeKind.GlobMother) {
    for (let i = 0; i < GLOB_MOTHER.children; i++) {
      const a = (i / GLOB_MOTHER.children) * Math.PI * 2 + rng.next();
      s.spawnQueue.push(
        makeFoe(
          FoeKind.Inkling,
          f.x + Math.cos(a) * GLOB_MOTHER.scatter,
          f.y + Math.sin(a) * GLOB_MOTHER.scatter,
          rng
        )
      );
    }
  }
};

/**
 * Deal `amount` damage to a foe. Almost every foe is 1 HP (one-hit), so this dies immediately; the
 * BLACK TANK (2 HP) survives the first chip and just sparks. Returns true if the foe died this hit.
 */
const damageFoe = (s: GameState, rng: Rng, f: Foe, amount = 1, flashy = false): boolean => {
  f.hp -= amount;
  // LASER POINTER buff: a MARKED foe is softened to a one-hit kill — even a 2-HP foe (Black Tank /
  // Glob Mother) dies on the first hit once it's been painted by the beam.
  if (f.hp > 0 && !f.marked) {
    for (let i = 0; i < 4; i++) puff(s, rng, f.x, f.y, 'foe'); // a hurt spark, not a death
    return false;
  }
  killFoe(s, rng, f, flashy);
  return true;
};

/**
 * Can this foe be damaged right now? Pushpins are shielded except the moment they pop out. Erasers
 * can NEVER be shot — they're invulnerable support drones that self-destruct once every other foe in
 * the room is dead (see updateFoes), so the room only clears after they pop on their own.
 */
const foeInvulnerable = (f: Foe): boolean => f.shielded || f.kind === FoeKind.Eraser;

const shoot = (s: GameState, rng: Rng): void => {
  const p = s.player;
  if (p.hp <= 0 || p.fireCd > 0) return;
  if (p.gun === PenId.Laser) return; // the laser is a hitscan beam, handled in fireLaser (not here)
  // magazine pens (PENCIL, ERASER) fire from a clip: no firing mid-reload, last round triggers it.
  if (usesMagazine(p.gun)) {
    if (p.reload > 0 || p.ammo <= 0) return;
    p.ammo--;
    if (p.ammo <= 0) p.reload = reloadFrames(p.gun, p.stats[Stat.Reload] ?? 0);
  }
  const g = PENS[p.gun];
  p.fireCd = firedCooldown(g.cd, p.stats[Stat.FireRate] ?? 0);
  const a = p.tang;
  const shotSpeed = g.speed + STAT_STEP[Stat.ShotSpeed] * (p.stats[Stat.ShotSpeed] ?? 0);
  const life = Math.round(g.life * (1 + STAT_STEP[Stat.Range] * (p.stats[Stat.Range] ?? 0)));

  if (p.gun === PenId.Scorch) {
    // fuel gate: out of fuel (or locked until a full recharge) ⇒ no flame this frame. The fuel
    // drain/recharge itself is metered per-frame in updatePlayer (independent of the spawn cadence).
    if (p.fuelLock || p.fuel <= 0) return;
    for (let i = 0; i < SCORCH.count; i++) {
      const aa = a + (rng.next() - 0.5) * SCORCH.spread;
      const sp = SCORCH.minSpeed + rng.next() * (SCORCH.maxSpeed - SCORCH.minSpeed);
      s.flames.push({
        x: p.x + Math.cos(a) * 16,
        y: p.y + Math.sin(a) * 16,
        vx: Math.cos(aa) * sp,
        vy: Math.sin(aa) * sp,
        life: SCORCH.minLife + rng.next() * (SCORCH.maxLife - SCORCH.minLife),
      });
    }
    return;
  }

  const bounces =
    p.gun === PenId.Pencil ? g.bounces + (p.stats[Stat.Bounce] ?? 0) : g.bounces;
  s.style.pensUsed |= 1 << p.gun; // record pen variety for the style score
  s.bullets.push({
    x: p.x + Math.cos(a) * 18,
    y: p.y + Math.sin(a) * 18,
    vx: Math.cos(a) * shotSpeed,
    vy: Math.sin(a) * shotSpeed,
    bnc: bounces,
    life,
    foe: false,
    pen: p.gun,
    pierce: p.gun === PenId.Eraser ? ERASER.pierce : 0,
    bounced: false,
    boxBounced: false,
  });
};

/**
 * LASER POINTER: a hitscan beam from the player toward the aim. It deals NO damage — it just paints
 * every (vulnerable) foe along the line as `marked`, so a real bullet that later kills that foe makes
 * it detonate (explodeAt). The beam is infinite range, stopping only at the first solid wall; we store
 * its endpoint in s.laser for the renderer. No cooldown/ammo — hold it as long as you like.
 */
const fireLaser = (s: GameState): void => {
  const p = s.player;
  const a = p.tang;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  // march the ray in small steps until it leaves the arena or meets a wall
  const step = 6;
  const maxDist = (s.cols + s.rows) * s.cell; // more than enough to cross the page
  let ex = p.x;
  let ey = p.y;
  for (let d = step; d <= maxDist; d += step) {
    const nx = p.x + dx * d;
    const ny = p.y + dy * d;
    if (solidAt(s, nx, ny)) break; // stop at the first wall (cardboard or steel)
    ex = nx;
    ey = ny;
    // mark any foe the beam passes through
    for (const f of s.foes) {
      if (f.dead || foeInvulnerable(f) || f.marked) continue;
      if ((nx - f.x) ** 2 + (ny - f.y) ** 2 < (f.r + LASER.hitRadius) ** 2) f.marked = true;
    }
  }
  s.laser = { x1: p.x, y1: p.y, x2: ex, y2: ey };
  s.style.pensUsed |= 1 << PenId.Laser; // count laser use toward pen variety
};

/**
 * A marked foe detonated by a real bullet: a blast at (x,y) that clears nearby breakable boxes and
 * kills nearby (vulnerable) foes — which can chain if those foes were marked too.
 */
const explodeAt = (s: GameState, rng: Rng, x: number, y: number): void => {
  const r = LASER.blastRadius;
  // clear breakable boxes in the blast
  const cr = Math.ceil(r / s.cell);
  const cx0 = Math.floor(x / s.cell);
  const cy0 = Math.floor(y / s.cell);
  for (let cy = cy0 - cr; cy <= cy0 + cr; cy++) {
    for (let cx = cx0 - cr; cx <= cx0 + cr; cx++) {
      const px = cx * s.cell + s.cell / 2;
      const py = cy * s.cell + s.cell / 2;
      if ((px - x) ** 2 + (py - y) ** 2 > r * r) continue;
      if (cellAt(s, cx, cy) === Cell.Cardboard) {
        setCell(s, cx, cy, Cell.Empty);
        delete s.cardHp[cardKey(cx, cy)];
      }
    }
  }
  // kill foes caught in the blast (marked ones chain-detonate)
  for (const f of s.foes) {
    if (f.dead || foeInvulnerable(f)) continue;
    if ((f.x - x) ** 2 + (f.y - y) ** 2 > r * r) continue;
    const chain = f.marked;
    killFoe(s, rng, f, true);
    if (chain) explodeAt(s, rng, f.x, f.y);
  }
  // a fiery scatter so the blast reads
  splat(s, rng, x, y, 'scorch', 22);
};

/** Terrain the player is standing on: glue sticks, staples bite, the live margin shocks (floor 2). */
const applyTerrainToPlayer = (s: GameState, rng: Rng): void => {
  const p = s.player;
  const c = cellAt(s, Math.floor(p.x / s.cell), Math.floor(p.y / s.cell));
  if (c === Cell.Glue) p.glue = PLAYER.glueFrames;
  if (c === Cell.Staples && p.inv <= 0) {
    hurtPlayer(p);
    for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'ink');
  }
  // the electrified red margin rule is a live hazard rail on the ruled-notebook page (surface 1)
  if (s.surface === MARGIN_SURFACE && p.inv <= 0) {
    const marginX = MARGIN_CELLS * s.cell;
    if (Math.abs(p.x - marginX) < p.r + MARGIN_HALF_WIDTH) {
      hurtPlayer(p);
      for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'scorch');
    }
  }
};

const updatePlayer = (s: GameState, rng: Rng, input: Input): void => {
  const p = s.player;
  if (p.fireCd > 0) p.fireCd--;
  if (p.inv > 0) p.inv--;
  if (p.glue > 0) p.glue--;
  // PENCIL reload: when it finishes, refill the clip (ammo is unlimited — just the magazine)
  if (p.reload > 0) {
    p.reload--;
    if (p.reload === 0) p.ammo = clipSize(p.gun, p.stats[Stat.ClipSize] ?? 0);
  }
  // SCORCH fuel: drains 1/frame while actively flaming, recharges (faster) the rest of the time, so a
  // 3s hold needs ~1s to refill — and any shorter hold refills proportionally sooner. Once it runs
  // dry it locks (fuelLock) until fully topped up, so you can't stutter-fire on an empty tank.
  const flaming = p.gun === PenId.Scorch && input.fire && p.hp > 0 && !p.fuelLock && p.fuel > 0;
  if (flaming) {
    p.fuel--;
    if (p.fuel <= 0) {
      p.fuel = 0;
      p.fuelLock = true;
    }
  } else if (p.fuel < SCORCH.fuelMax) {
    p.fuel = Math.min(SCORCH.fuelMax, p.fuel + SCORCH.rechargeRate);
    if (p.fuel >= SCORCH.fuelMax) p.fuelLock = false; // topped up ⇒ ready to fire again
  }
  if (p.hp <= 0) return;

  const px0 = p.x;
  const py0 = p.y;
  let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (dx || dy) {
    const l = Math.hypot(dx, dy);
    dx /= l;
    dy /= l;
    const base = playerSpeed(p.stats[Stat.MoveSpeed] ?? 0);
    const sp = p.glue > 0 ? base * PLAYER.glueSlow : base;
    moveCircle(s, p, p.x + dx * sp, p.y + dy * sp);
    p.ang = Math.atan2(dy, dx);
  }
  // record actual per-frame velocity (after wall sliding) so smart foes can lead their shots
  p.pvx = p.x - px0;
  p.pvy = p.y - py0;
  // Turret heading, in priority order:
  //  • aimStick (MOBILE twin-stick): the right stick aims the gun directly, independent of the hull —
  //    angle comes from the input as integer milliradians (auto-fire is set alongside it in input.ts).
  //  • aimLock (MOBILE, no right-stick input): the turret tracks the hull (aim by steering). p.ang
  //    holds its last value while stopped, so the gun keeps its heading.
  //  • otherwise (desktop mouse): the turret aims at the pointer.
  p.tang = input.aimStick
    ? input.aimAngleMilli / 1000
    : input.aimLock
      ? p.ang
      : Math.atan2(input.aimY - p.y, input.aimX - p.x);
  applyTerrainToPlayer(s, rng);
};

const splatterInk = (s: GameState, x: number, y: number): void => {
  s.inkPools.push({ x, y, r: INKBLOT.radius, life: INKBLOT.life });
};

/**
 * Should this PENCIL bullet ricochet off the breakable box at (cgx,cgy) instead of dying in it? Yes
 * exactly once: the FIRST time it meets a fresh (undamaged) box, and only if it hasn't already done a
 * box-bounce. On success it chips the box, flags the bullet `boxBounced` (which the render lightens),
 * and zeroes its remaining wall-bounces — so after this it can't bounce off anything; the next thing
 * it touches ends it. ERASER/INK BLOT never get this (handled by the isEraser/isBlot branches).
 */
const boxRicochet = (
  s: GameState,
  b: GameState['bullets'][number],
  cgx: number,
  cgy: number
): boolean => {
  if (b.pen !== PenId.Pencil || b.boxBounced) return false;
  if (s.cardHp[cardKey(cgx, cgy)] !== undefined) return false; // only a pristine box bounces
  hitCard(s, cgx, cgy); // counts as the box's first hit
  b.boxBounced = true;
  b.bounced = true;
  b.bnc = 0; // no more ricochets of any kind after a box-bounce
  return true;
};

const updatePlayerBullets = (s: GameState, rng: Rng): void => {
  for (const b of s.bullets) {
    if (b.foe) continue;
    const isEraser = b.pen === PenId.Eraser;
    const isBlot = b.pen === PenId.InkBlot;
    let steps = 2;
    while (steps--) {
      const nx = b.x + b.vx / 2;
      const ny = b.y + b.vy / 2;
      // X axis
      const cgx = Math.floor(nx / s.cell);
      const cgy = Math.floor(b.y / s.cell);
      const cxs = cellAt(s, cgx, cgy);
      if (cxs === Cell.Cardboard || cxs === Cell.Tape) {
        if (cxs === Cell.Cardboard) {
          if (isEraser) {
            // ERASER instantly erases ONE box, then the shot is spent
            setCell(s, cgx, cgy, Cell.Empty);
            delete s.cardHp[cardKey(cgx, cgy)];
            b.life = 0;
            break;
          } else if (boxRicochet(s, b, cgx, cgy)) {
            b.vx *= -1; // first hit on a fresh box: bounce off it (and chip it)
          } else {
            hitCard(s, cgx, cgy);
            if (isBlot) splatterInk(s, b.x, b.y);
            b.life = 0;
            break;
          }
        } else if (b.bnc > 0) {
          b.vx *= -1;
          b.bnc--;
          b.bounced = true;
          ink(s, rng, b.x, b.y);
        } else {
          if (isBlot) splatterInk(s, b.x, b.y);
          b.life = 0;
          break;
        }
      } else {
        b.x = nx;
      }
      // Y axis
      const cgx2 = Math.floor(b.x / s.cell);
      const cgy2 = Math.floor(ny / s.cell);
      const cys = cellAt(s, cgx2, cgy2);
      if (cys === Cell.Cardboard || cys === Cell.Tape) {
        if (cys === Cell.Cardboard) {
          if (isEraser) {
            // ERASER instantly erases ONE box, then the shot is spent
            setCell(s, cgx2, cgy2, Cell.Empty);
            delete s.cardHp[cardKey(cgx2, cgy2)];
            b.life = 0;
            break;
          } else if (boxRicochet(s, b, cgx2, cgy2)) {
            b.vy *= -1; // first hit on a fresh box: bounce off it (and chip it)
          } else {
            hitCard(s, cgx2, cgy2);
            if (isBlot) splatterInk(s, b.x, b.y);
            b.life = 0;
            break;
          }
        } else if (b.bnc > 0) {
          b.vy *= -1;
          b.bnc--;
          b.bounced = true;
          ink(s, rng, b.x, b.y);
        } else {
          if (isBlot) splatterInk(s, b.x, b.y);
          b.life = 0;
          break;
        }
      } else {
        b.y = ny;
      }
    }
    if (b.bnc < 0 && !isEraser && !isBlot) b.life = 0;
    b.life--;
    // hit foes
    for (const f of s.foes) {
      if (f.dead || foeInvulnerable(f)) continue;
      const dx = b.x - f.x;
      const dy = b.y - f.y;
      if (dx * dx + dy * dy < (f.r + BULLET.radius) ** 2) {
        const marked = f.marked; // a real shot killing a LASER-marked foe detonates it
        const died = damageFoe(s, rng, f);
        if (died && marked) explodeAt(s, rng, f.x, f.y);
        if (died && b.bounced) s.style.ricochetKills++; // bank-shot kill — the signature flex
        if (isBlot) splatterInk(s, b.x, b.y);
        // pierce only carries the shot THROUGH foes it kills; a foe that survives (e.g. the 2-HP
        // black tank) stops the bullet, so a single eraser shot can't repeatedly hit & one-shot it.
        if (died && b.pierce > 0) {
          b.pierce--;
        } else {
          b.life = 0;
        }
      }
    }
    // hit the boss (turrets / facets / core)
    if (s.boss && !s.boss.dead && b.life > 0) hitBoss(s, rng, b);
  }
  s.bullets = s.bullets.filter((b) => b.life > 0);
};

/**
 * A player bullet `b` strikes the boss: route to a turret, the open facet, or the core. A bullet only
 * ever damages the boss ONCE — pierce (ERASER) lets a shot pass through grunts, but a boss ends it,
 * so a piercing eraser shot can't rack up multiple boss hits in a single pass.
 */
const hitBoss = (s: GameState, rng: Rng, b: GameState['bullets'][number]): void => {
  const boss = s.boss!;
  // PRESS HARDER (the Red-Pen Pact's exclusive damage-up): a player hit deals this much to a boss.
  // Boss-only by design (trash is one-hit). Default 1 when the stat is unowned.
  const dmg = bossHitDamage(s.player.stats[Stat.PressHarder] ?? 0);
  // THE MONUMENT: while dormant, a hit ROUSES it (decrements the wake counter, no HP damage,
  // regardless of Press Harder); once awake it takes normal boss damage via the generic body hit below.
  if (boss.kind === BossKind.Monument && boss.stage > 0) {
    if ((b.x - boss.x) ** 2 + (b.y - boss.y) ** 2 < (boss.r + BULLET.radius) ** 2) {
      boss.stage = Math.max(0, boss.stage - 1);
      boss.hitFlash = 9;
      for (let i = 0; i < 8; i++) puff(s, rng, b.x, b.y, 'graphite');
      b.life = 0;
    }
    return;
  }
  // Crayon Worm: ANY crayon link is a weak point — a hit anywhere on the body chips its shared hp.
  if (boss.kind === BossKind.CrayonWorm) {
    for (const w of boss.worms) {
      for (const seg of w.segs) {
        if ((b.x - seg.x) ** 2 + (b.y - seg.y) ** 2 < (WORM.segR + BULLET.radius) ** 2) {
          damageWorm(boss, w, rng, dmg);
          for (let i = 0; i < 8; i++) puff(s, rng, seg.x, seg.y, seg.col);
          b.life = 0;
          return;
        }
      }
    }
    return;
  }
  // Fortress: cardboard turrets must be shot out first
  if (boss.kind === BossKind.Fortress) {
    for (const t of boss.turrets) {
      if (t.dead) continue;
      if ((b.x - t.x) ** 2 + (b.y - t.y) ** 2 < (s.cell * 0.7) ** 2) {
        t.hp -= dmg;
        boss.hitFlash = 4;
        for (let i = 0; i < 6; i++) puff(s, rng, t.x, t.y, 'board');
        if (t.hp <= 0) {
          t.dead = true;
          for (let i = 0; i < 10; i++) puff(s, rng, t.x, t.y, 'boardLine');
        }
        b.life = 0; // one bullet, one turret hit (no pierce-through on the boss)
        return;
      }
    }
  }
  // THE THREE Rs: the chalk eyes (in turrets[]) must be popped first; bullets hit a live eye, then
  // (once all are gone) the exposed board core. Eyes move, so test against their current position.
  if (boss.kind === BossKind.ThreeRs) {
    for (const t of boss.turrets) {
      if (t.dead) continue;
      if ((b.x - t.x) ** 2 + (b.y - t.y) ** 2 < (s.cell * 0.6) ** 2) {
        t.hp -= dmg;
        boss.hitFlash = 4;
        for (let i = 0; i < 6; i++) puff(s, rng, t.x, t.y, 'graphite');
        if (t.hp <= 0) {
          t.dead = true;
          for (let i = 0; i < 10; i++) puff(s, rng, t.x, t.y, 'paper');
        }
        b.life = 0; // one bullet, one eye hit
        return;
      }
    }
    // all eyes down → fall through to the generic exposed-core body hit below
  }
  // Cootie-Catcher: only the open facet damages the core
  if (boss.kind === BossKind.CootieCatcher) {
    const open = boss.facets.find((f) => f.open);
    if (open) {
      const fx = boss.x + Math.cos(open.ang + boss.phase) * (boss.r + 6);
      const fy = boss.y + Math.sin(open.ang + boss.phase) * (boss.r + 6);
      if ((b.x - fx) ** 2 + (b.y - fy) ** 2 < (s.cell * 0.7) ** 2) {
        damageBoss(boss, dmg);
        for (let i = 0; i < 8; i++) puff(s, rng, fx, fy, 'foe');
        b.life = 0;
      }
      return;
    }
    return;
  }
  // Blot / Hand / exposed Fortress core: hit the body
  if (bossVulnerable(boss) && (b.x - boss.x) ** 2 + (b.y - boss.y) ** 2 < (boss.r + BULLET.radius) ** 2) {
    damageBoss(boss, dmg);
    for (let i = 0; i < 8; i++) puff(s, rng, b.x, b.y, 'ink');
    b.life = 0;
  }
};

const updateFlames = (s: GameState, rng: Rng): void => {
  // boss flame-damage is gated by ONE cooldown per frame, not one-per-flame — otherwise all 7 flames
  // in the stream each landed a hit on the same tick and melted the boss. Tick it down once here.
  if (s.boss && s.boss.flameCd > 0) s.boss.flameCd--;
  // foes get the SAME per-frame flame cooldown so the stream can't strip a 2-HP foe in one pass.
  // Tick each foe's cooldown down once here (before the per-flame loop), mirroring the boss.
  for (const f of s.foes) if (f.flameCd > 0) f.flameCd--;
  let flameOnBoss = false;
  for (const fl of s.flames) {
    fl.x += fl.vx;
    fl.y += fl.vy;
    fl.life--;
    const cx = Math.floor(fl.x / s.cell);
    const cy = Math.floor(fl.y / s.cell);
    const c = cellAt(s, cx, cy);
    if (c === Cell.Cardboard) {
      ignite(s, cx, cy); // SCORCH starts a spreading fire instead of just chipping
      fl.life -= 6;
    } else if (c === Cell.Tape) {
      fl.life = 0;
    }
    for (const f of s.foes) {
      if (f.dead || foeInvulnerable(f) || f.flameCd > 0) continue; // skip foes still in flame i-frames
      if ((fl.x - f.x) ** 2 + (fl.y - f.y) ** 2 < (f.r + 6) ** 2) {
        // route through damageFoe so HP is respected (a 1-HP grunt dies; a 2-HP foe just chips), then
        // start the flame cooldown so the rest of the stream this tick can't chip it again.
        damageFoe(s, rng, f, 1, true);
        f.flameCd = SCORCH.foeDamageEvery;
      }
    }
    // note whether ANY flame is on the exposed boss core this frame (damage applied once, below)
    if (
      s.boss &&
      !s.boss.dead &&
      bossVulnerable(s.boss) &&
      (fl.x - s.boss.x) ** 2 + (fl.y - s.boss.y) ** 2 < (s.boss.r + 6) ** 2
    ) {
      flameOnBoss = true;
    }
  }
  // one flame tick of boss damage per cooldown window, regardless of how many flames overlap.
  // PRESS HARDER scales SCORCH's per-tick boss damage too (boss-only damage-up).
  if (flameOnBoss && s.boss && s.boss.flameCd === 0) {
    damageBoss(s.boss, bossHitDamage(s.player.stats[Stat.PressHarder] ?? 0));
    s.boss.flameCd = SCORCH.bossDamageEvery;
  }
  s.flames = s.flames.filter((f) => f.life > 0);
};

/** Burning cardboard counts down, ignites orthogonal cardboard neighbours, then leaves Empty. */
const updateFire = (s: GameState): void => {
  const keys = Object.keys(s.fire);
  for (const k of keys) {
    const t = s.fire[k]! - 1;
    const [cx, cy] = k.split(',').map(Number) as [number, number];
    if (t === FIRE.spreadAt) {
      ignite(s, cx + 1, cy);
      ignite(s, cx - 1, cy);
      ignite(s, cx, cy + 1);
      ignite(s, cx, cy - 1);
    }
    if (t <= 0) {
      setCell(s, cx, cy, Cell.Empty);
      delete s.fire[k];
    } else {
      s.fire[k] = t;
    }
  }
  // fire also burns the player / foes standing in it
  const burns = (x: number, y: number): boolean =>
    cellAt(s, Math.floor(x / s.cell), Math.floor(y / s.cell)) === Cell.Fire;
  const p = s.player;
  if (p.hp > 0 && p.inv <= 0 && burns(p.x, p.y)) {
    hurtPlayer(p);
  }
  for (const f of s.foes) {
    if (!f.dead && !foeInvulnerable(f) && burns(f.x, f.y)) f.dead = true;
  }
};

/** Kamikaze contact foes: they hurt the player on contact AND die on impact (one-shot rammers). */
const KAMIKAZE_FOES = new Set<number>([
  FoeKind.Plane,
  FoeKind.Doodlebug,
  FoeKind.Crumple, // the rolling paper wad stings on contact (it has no shot of its own)
]);
/** Persistent contact foes: they hurt the player on contact but SURVIVE (they're not suicide units). */
const CONTACT_FOES = new Set<number>([
  FoeKind.PaperClip, // a flailing wire clip — pokes you but skitters on
  FoeKind.SmudgeWraith, // a stalker that gnaws on contact
  FoeKind.GlobMother, // the ooze burns on touch (it's killed by shots, not by ramming you)
]);

const updateFoes = (s: GameState, rng: Rng): void => {
  const p = s.player;
  for (const f of s.foes) {
    if (f.dead) continue;
    if (p.hp > 0) stepFoe(s, f, rng);
    // contact hit: kamikaze foes ram-and-die; persistent foes sting but keep going.
    const kamikaze = KAMIKAZE_FOES.has(f.kind);
    if (
      p.hp > 0 &&
      p.inv <= 0 &&
      (kamikaze || CONTACT_FOES.has(f.kind)) &&
      (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < (f.r + p.r) ** 2
    ) {
      hurtPlayer(p);
      for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'ink');
      if (kamikaze) f.dead = true; // the doodlebug detonates on impact; the plane crumples too
    }
  }
  // Erasers can't be shot — once every OTHER foe in the room is dead, they self-destruct so the room
  // can clear. (They explode with the same foe-splat as a kill.)
  const othersLeft = s.foes.some((f) => !f.dead && f.kind !== FoeKind.Eraser);
  if (!othersLeft) {
    for (const f of s.foes) {
      if (!f.dead && f.kind === FoeKind.Eraser) killFoe(s, rng, f, true);
    }
  }
  s.foes = s.foes.filter((f) => !f.dead);
  // drain foes born this tick (sprout buds, glob-mother splits) AFTER the filter, so they aren't
  // stepped until next tick and survive this frame's cull. Never mutates s.foes mid-loop.
  if (s.spawnQueue.length > 0) {
    s.foes.push(...s.spawnQueue);
    s.spawnQueue.length = 0;
  }
};

const updateFoeBullets = (s: GameState, rng: Rng): void => {
  for (const b of s.bullets) {
    if (!b.foe) continue;
    // RED TANK shot: chips boxes + ricochets off one wall (bnc > 0). BLACK TANK shot: passes THROUGH
    // walls (pierce > 0) and chips a box the way a normal bullet does. Plain foe shots die on a solid.
    const bouncer = b.bnc > 0;
    const wallPierce = b.pierce > 0;
    const ox = b.x;
    const oy = b.y;
    b.x += b.vx;
    b.y += b.vy;
    b.life--;
    const cell = cellAt(s, Math.floor(b.x / s.cell), Math.floor(b.y / s.cell));
    if (cell === Cell.Cardboard) {
      // box: a bouncing OR wall-piercing shot chips it like a normal bullet, then is spent on it
      if (bouncer || wallPierce) hitCard(s, Math.floor(b.x / s.cell), Math.floor(b.y / s.cell));
      b.life = 0;
    } else if (cell === Cell.Tape) {
      if (wallPierce) {
        // BLACK TANK: glide straight through the wall — no collision
      } else if (b.bnc > 0) {
        // ricochet: from the pre-move spot, see which axis-step actually runs into the wall and flip
        // that one. Reflect off the old position so the bullet ends up back outside the wall cell.
        const hitX = solidAt(s, b.x, oy); // moving only in x lands in a solid?
        const hitY = solidAt(s, ox, b.y); // moving only in y lands in a solid?
        if (hitX || (!hitX && !hitY)) b.vx *= -1; // corner/ambiguous: flip both
        if (hitY || (!hitX && !hitY)) b.vy *= -1;
        b.x = ox + b.vx;
        b.y = oy + b.vy;
        b.bnc--;
        b.bounced = true;
      } else {
        b.life = 0;
      }
    } else if (!wallPierce && solidAt(s, b.x, b.y)) {
      b.life = 0; // any other solid stops it (unless it pierces walls)
    }
    // GLUE GUNNER shot: harmless, but where it comes to rest it stamps a Glue tile (a slowing spill).
    // Stamp when it stops this tick (hit a wall/box) OR when it runs out of life mid-air — only onto
    // bare Empty floor. Prefer the landing cell; if that's a solid it just entered (wall/box), fall
    // back to the cell it came FROM (the open floor beside the wall) so the spill lands on the ground.
    if (b.glue && b.life <= 0) {
      const cur: [number, number] = [Math.floor(b.x / s.cell), Math.floor(b.y / s.cell)];
      const prev: [number, number] = [Math.floor(ox / s.cell), Math.floor(oy / s.cell)];
      const target = cellAt(s, cur[0], cur[1]) === Cell.Empty ? cur : prev;
      if (cellAt(s, target[0], target[1]) === Cell.Empty) setCell(s, target[0], target[1], Cell.Glue);
    }
    // LASER POINTER buff: a MARKED foe can be detonated by an ENEMY's bullet too (friendly fire on the
    // painted target) — not just the player's. The bullet is spent on the kill and the blast chains
    // through other marked foes, exactly like a player-triggered detonation.
    if (b.life > 0) {
      for (const f of s.foes) {
        if (f.dead || !f.marked || foeInvulnerable(f)) continue;
        if ((b.x - f.x) ** 2 + (b.y - f.y) ** 2 < (f.r + BULLET.radius) ** 2) {
          killFoe(s, rng, f, true);
          explodeAt(s, rng, f.x, f.y);
          b.life = 0;
          break;
        }
      }
    }
    const p = s.player;
    // a GLUE shot hits regardless of i-frames (it's not damage): it gums the player for a few seconds
    // (glue speed regardless of the tile underfoot), then is spent. A normal shot only lands out of inv.
    if (b.glue && b.life > 0 && p.hp > 0) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        p.glue = GLUE_GUNNER.stickFrames;
        b.life = 0;
        for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'board'); // amber glue splat
      }
    } else if (!b.glue && p.hp > 0 && p.inv <= 0) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        hurtPlayer(p);
        b.life = 0;
        for (let i = 0; i < 10; i++) puff(s, rng, p.x, p.y, 'ink');
      }
    }
  }
  s.bullets = s.bullets.filter((b) => b.life > 0);
};

const updateInkPools = (s: GameState, rng: Rng): void => {
  for (const pool of s.inkPools) {
    pool.life--;
    if (pool.life % INKBLOT.damageEvery === 0) {
      for (const f of s.foes) {
        if (f.dead || foeInvulnerable(f)) continue;
        if ((f.x - pool.x) ** 2 + (f.y - pool.y) ** 2 < pool.r * pool.r) killFoe(s, rng, f, true);
      }
    }
  }
  s.inkPools = s.inkPools.filter((p) => p.life > 0);
};

const updateParticles = (s: GameState): void => {
  for (const p of s.parts) {
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.9;
    p.vy *= 0.9;
    p.life--;
  }
  s.parts = s.parts.filter((p) => p.life > 0);
};

/**
 * A room is clear when no foes remain and any boss is dead. ENDGAME exception: a DORMANT Monument
 * doesn't gate the Altar — the tear is open so you can take (or skip) the Pact and leave WITHOUT
 * fighting the statue. Shooting it 5× wakes it into a real boss; once awake it must be beaten like any
 * boss (but the tear's already there, so you can still bail out of the fight).
 */
const roomCleared = (s: GameState): boolean =>
  s.foes.length === 0 && (!s.boss || s.boss.dead || monumentDormant(s.boss));

/**
 * Boss health pickups: a slain boss drops one heart at its death point. Walking over it restores 1 HP,
 * capped at PLAYER.startHp (5) — if the player is already full it's still consumed but heals nothing.
 * Unlike ink, these don't magnet; the player chooses to grab it before taking the tear.
 */
const updateHealthDrops = (s: GameState): void => {
  if (s.healthDrops.length === 0) return;
  const p = s.player;
  if (p.hp <= 0) return; // dead players don't pick up
  const remaining: typeof s.healthDrops = [];
  for (const d of s.healthDrops) {
    if (Math.hypot(p.x - d.x, p.y - d.y) <= HEALTH_DROP.pickupDist + p.r) {
      p.hp = Math.min(PLAYER.startHp, p.hp + 1); // heal 1, capped at the max (no-op if already full)
    } else {
      remaining.push(d);
    }
  }
  s.healthDrops = remaining;
};

/**
 * ENDGAME — dropped pencil pieces (from a slain Monument). Walking over one banks it into
 * `pencilPieces` (capped at 2 — two Altars → the full pencil). Like health drops it doesn't magnet:
 * the player must choose to grab it before taking the tear.
 */
const updatePencilDrops = (s: GameState): void => {
  if (s.pencilDrops.length === 0) return;
  const p = s.player;
  if (p.hp <= 0) return; // dead players don't pick up
  const remaining: typeof s.pencilDrops = [];
  for (const d of s.pencilDrops) {
    if (Math.hypot(p.x - d.x, p.y - d.y) <= HEALTH_DROP.pickupDist + p.r) {
      s.pencilPieces = Math.min(2, s.pencilPieces + 1);
    } else {
      remaining.push(d);
    }
  }
  s.pencilDrops = remaining;
};

/** Place the exit tear once the room is clear, then advance when the player reaches it. */
const updateExit = (game: Game): void => {
  const s = game.state;
  if (roomCleared(s) && !s.exit) {
    if (s.authoredTear) {
      // a community room dictates its own exit: use the author-placed tear
      s.exit = { x: s.authoredTear.x, y: s.authoredTear.y, r: 20 };
    } else {
      let ex = (2 + game.rng.next() * (s.cols - 4)) * s.cell;
      let ey = (2 + game.rng.next() * (s.rows - 4)) * s.cell;
      let t = 0;
      while (solidAt(s, ex, ey) && t < 200) {
        ex = (2 + game.rng.next() * (s.cols - 4)) * s.cell;
        ey = (2 + game.rng.next() * (s.rows - 4)) * s.cell;
        t++;
      }
      s.exit = { x: ex, y: ey, r: 20 };
    }
    // mark the tear in the grid so it reads as a real hole and bullets cross it
    setCell(s, Math.floor(s.exit.x / s.cell), Math.floor(s.exit.y / s.cell), Cell.Tear);

    // ENDGAME: after Boss 4 WITH the full pencil, also offer a second "finish the run" tear, placed
    // on the opposite side of the page, so the player can decline The Cover and end at the normal Won.
    if (exitLeadsToCover(s) && hasFullPencil(s)) {
      const fx = s.cols * s.cell - s.exit.x; // mirror the Cover tear across the page
      const fy = s.rows * s.cell - s.exit.y;
      s.finishExit = { x: fx, y: fy, r: 20 };
      setCell(s, Math.floor(fx / s.cell), Math.floor(fy / s.cell), Cell.Tear);
    }
  }
  // the finish tear (when present) ends the run immediately at Won — skipping The Cover/the Student.
  if (s.finishExit && s.player.hp > 0) {
    const dx = s.finishExit.x - s.player.x;
    const dy = s.finishExit.y - s.player.y;
    if (dx * dx + dy * dy < (s.finishExit.r + s.player.r) ** 2) {
      s.phase = Phase.Won;
      return;
    }
  }
  if (s.exit && s.player.hp > 0) {
    const dx = s.exit.x - s.player.x;
    const dy = s.exit.y - s.player.y;
    if (dx * dx + dy * dy < (s.exit.r + s.player.r) ** 2) advanceRoom(game);
  }
};

/**
 * Re-fit the current room to new grid dimensions (client-only convenience on viewport resize).
 * Rebuilds from the room's original sub-seed so the layout is stable for the same dims. This is NOT
 * part of the deterministic headless contract (tests never resize); it just keeps a live resize tidy.
 */
export const refitRoom = (game: Game): void => {
  const s = game.state;
  const plan = s.dungeon.floors[s.floor]!.rooms[s.roomIndex]!;
  game.rng = makeRng(plan.seed >>> 0);
  buildRoom(s, game.rng, s.surface);
  // Barracks and the Altar have no foes; everything else re-rolls its enemy set for the new dims.
  if (s.roomKind !== RoomKind.Barracks && s.roomKind !== RoomKind.Altar) {
    spawnFoes(s, game.rng, s.floor, floorBudget(s.floor, game.rng));
  }
};

/**
 * One fixed sim tick. Order is fixed so determinism holds. Edge-triggered inputs (swap/restart/pick)
 * must be set true only on the frame of the press by the caller.
 */
export const update = (game: Game, input: Input): void => {
  const s = game.state;
  s.tick++;
  if (s.floorIntro > 0) s.floorIntro--;

  if (s.phase === Phase.Won) return;

  if (input.restart && s.phase === Phase.Dead) {
    restart(game);
    return;
  }

  // ROOM-ENTRY FREEZE: on stepping through a tear the room holds its breath for ~1s (ROOM_FREEZE_FRAMES)
  // so the player can read it. While it counts down NOTHING acts — the player can't move/aim/shoot and no
  // enemy, boss, or bullet updates. Only particles settle. Applies to every room kind (enemy/Barracks/
  // Altar/boss/Cover); the pick/exit just waits out the beat. (loadCurrentRoom clears bullets, so nothing
  // is frozen mid-flight.)
  if (s.roomFreeze > 0) {
    s.roomFreeze--;
    updateParticles(s);
    return;
  }

  if (s.phase === Phase.Barracks) {
    // movement still works for flavour, but the gate is the pick
    updatePlayer(s, game.rng, input);
    updateParticles(s);
    if (s.pendingPen !== null) {
      // second step: choosing which of the held pens to discard for the incoming one
      if (input.pick >= 1 && input.pick <= s.player.pens.length) {
        dropPendingPen(game, input.pick - 1);
      }
    } else if (input.pick >= 1 && input.pick <= s.offers.length) {
      const offer = s.offers[input.pick - 1]!;
      takeOffer(game, offer);
    }
    return;
  }

  // swap only matters once you hold a second pen. Q cycles through the held pens in order (works for
  // 2 OR 3): rotate the list so the next one becomes active.
  if (input.swap && s.player.hp > 0 && s.player.pens.length > 1) {
    const p = s.player;
    p.pens.push(p.pens.shift()!);
    p.gun = p.pens[0]!;
    // each magazine pen carries its own clip — coming up holstered & full keeps clips from bleeding
    // into each other (a partial PENCIL clip shouldn't follow you onto the ERASER).
    p.reload = 0;
    p.ammo = usesMagazine(p.gun) ? clipSize(p.gun, p.stats[Stat.ClipSize] ?? 0) : p.ammo;
  }

  // manual reload (R) for magazine pens: start one if we're not already mid-reload and the clip
  // isn't already full. Refills happen when the reload timer finishes (see updatePlayer).
  if (input.reload && s.player.hp > 0 && usesMagazine(s.player.gun)) {
    const p = s.player;
    const clip = clipSize(p.gun, p.stats[Stat.ClipSize] ?? 0);
    if (p.reload === 0 && p.ammo < clip) {
      p.reload = reloadFrames(p.gun, p.stats[Stat.Reload] ?? 0);
      p.ammo = 0; // empty the partial clip; the reload refills it whole
    }
  }

  // ENDGAME — Red-Pen Pact pick. The Altar is a Playing-phase room with an offer overlay: pressing
  // 1/2/3 takes that boost (once), costing a heart. Optional — the player leaves via the tear. The
  // pick is edge-triggered (consumed once by the input layer), so this fires on exactly one tick.
  if (
    s.roomKind === RoomKind.Altar &&
    s.player.hp > 0 &&
    input.pick >= 1 &&
    input.pick <= s.pactOffers.length
  ) {
    takePact(game, input.pick - 1);
  }

  updatePlayer(s, game.rng, input);
  // LASER POINTER is a held hitscan beam (no projectile); everything else fires through shoot().
  s.laser = null;
  if (s.player.hp > 0 && input.fire) {
    if (s.player.gun === PenId.Laser) fireLaser(s);
    else shoot(s, game.rng);
  }

  // watch for the boss dying THIS tick (it can fall to a bullet, flame, or ink pool) so we can spill
  // its ink geyser + tally the kill exactly once, wherever the killing blow came from.
  const bossAliveBefore = !!s.boss && !s.boss.dead;

  updatePlayerBullets(s, game.rng);
  updateFlames(s, game.rng);
  updateFire(s);
  updateFoes(s, game.rng);
  if (s.boss && !s.boss.dead && s.player.hp > 0) stepBoss(s, game.rng);
  updateFoeBullets(s, game.rng);
  updateInkPools(s, game.rng);

  if (bossAliveBefore && s.boss && s.boss.dead) {
    // boss just died: a flat boss ink reward + a boss kill tallied for stats. THE MONUMENT (the
    // Altar's angel) drops a pencil piece (a snapped-pencil half — a run-scoped KEY) and NO heal;
    // every other boss drops a single health pickup at its death point (capped on pickup).
    s.bossKillsByFloor[s.floor] = (s.bossKillsByFloor[s.floor] ?? 0) + 1;
    s.inkCollected += BOSS_INK_VALUE;
    if (s.boss.kind === BossKind.Monument) {
      // drop a physical pencil piece at the death point — the player must WALK OVER it to bank it
      // (updatePencilDrops adds to pencilPieces on touch). It doesn't magnet; grab it before the tear.
      s.pencilDrops.push({ x: s.boss.x, y: s.boss.y });
    } else if (s.boss.kind === BossKind.Student) {
      // THE STUDENT is the final boss — beating it clears the Cover → Won. No heal drop (the reward is
      // the secret ending + the score; Phase 5 wires the multiplier/badge).
    } else {
      s.healthDrops.push({ x: s.boss.x, y: s.boss.y });
    }
  }

  updateHealthDrops(s);
  updatePencilDrops(s);
  updateParticles(s);

  if (s.player.hp <= 0) {
    s.phase = Phase.Dead;
    return;
  }
  updateExit(game);
};
