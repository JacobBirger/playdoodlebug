/**
 * The master fixed-timestep step: update(game, input). PURE and deterministic — same Game + same
 * Input => same next state. Extends the Phase-1 loop with terrain effects, fire spread, the full pen
 * roster, stat-driven derived numbers, the per-kind foe AI, ink pools, Barracks picks, and run-state
 * (Dead / Won) phases.
 */
import type { Game } from './state';
import { advanceRoom, restart, takeOffer } from './state';
import {
  BossKind,
  Cell,
  FoeKind,
  Phase,
  PenId,
  RoomKind,
  Stat,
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
  FIRE,
  STAT_STEP,
  MARGIN_CELLS,
  MARGIN_HALF_WIDTH,
  MARGIN_SURFACE,
  playerSpeed,
  firedCooldown,
  clipSize,
  reloadFrames,
} from './constants';
import { buildRoom, cardKey, cellAt, hitCard, moveCircle, setCell, solidAt } from './world';
import { spawnFoes, foeCount, stepFoe } from './foes';
import { stepBoss, damageBoss, bossVulnerable } from './boss';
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
  f: { x: number; y: number; dead: boolean },
  flashy = false
): void => {
  f.dead = true;
  if (flashy) s.style.flashyKills++;
  splat(s, rng, f.x, f.y, 'foe', 16);
};

const shoot = (s: GameState, rng: Rng): void => {
  const p = s.player;
  if (p.hp <= 0 || p.fireCd > 0) return;
  // PENCIL fires from a magazine: no firing mid-reload, and the last round triggers the reload.
  if (p.gun === PenId.Pencil) {
    if (p.reload > 0 || p.ammo <= 0) return;
    p.ammo--;
    if (p.ammo <= 0) p.reload = reloadFrames(p.stats[Stat.Reload] ?? 0);
  }
  const g = PENS[p.gun];
  p.fireCd = firedCooldown(g.cd, p.stats[Stat.FireRate] ?? 0);
  const a = p.tang;
  const shotSpeed = g.speed + STAT_STEP[Stat.ShotSpeed] * (p.stats[Stat.ShotSpeed] ?? 0);
  const life = Math.round(g.life * (1 + STAT_STEP[Stat.Range] * (p.stats[Stat.Range] ?? 0)));

  if (p.gun === PenId.Scorch) {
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
  });
};

/** Terrain the player is standing on: glue sticks, staples bite, the live margin shocks (floor 2). */
const applyTerrainToPlayer = (s: GameState, rng: Rng): void => {
  const p = s.player;
  const c = cellAt(s, Math.floor(p.x / s.cell), Math.floor(p.y / s.cell));
  if (c === Cell.Glue) p.glue = PLAYER.glueFrames;
  if (c === Cell.Staples && p.inv <= 0) {
    p.hp--;
    p.inv = PLAYER.invFrames;
    for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'ink');
  }
  // the electrified red margin rule is a live hazard rail on the ruled-notebook page (surface 1)
  if (s.surface === MARGIN_SURFACE && p.inv <= 0) {
    const marginX = MARGIN_CELLS * s.cell;
    if (Math.abs(p.x - marginX) < p.r + MARGIN_HALF_WIDTH) {
      p.hp--;
      p.inv = PLAYER.invFrames;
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
    if (p.reload === 0) p.ammo = clipSize(p.stats[Stat.ClipSize] ?? 0);
  }
  if (p.hp <= 0) return;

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
  p.tang = Math.atan2(input.aimY - p.y, input.aimX - p.x);
  applyTerrainToPlayer(s, rng);
};

const splatterInk = (s: GameState, x: number, y: number): void => {
  s.inkPools.push({ x, y, r: INKBLOT.radius, life: INKBLOT.life });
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
      const cxs = cellAt(s, Math.floor(nx / s.cell), Math.floor(b.y / s.cell));
      if (cxs === Cell.Cardboard || cxs === Cell.Tape) {
        if (cxs === Cell.Cardboard) {
          if (isEraser) {
            setCell(s, Math.floor(nx / s.cell), Math.floor(b.y / s.cell), Cell.Empty);
            delete s.cardHp[cardKey(Math.floor(nx / s.cell), Math.floor(b.y / s.cell))];
            b.x = nx; // erase & pass through
          } else {
            hitCard(s, Math.floor(nx / s.cell), Math.floor(b.y / s.cell));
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
      const cys = cellAt(s, Math.floor(b.x / s.cell), Math.floor(ny / s.cell));
      if (cys === Cell.Cardboard || cys === Cell.Tape) {
        if (cys === Cell.Cardboard) {
          if (isEraser) {
            setCell(s, Math.floor(b.x / s.cell), Math.floor(ny / s.cell), Cell.Empty);
            delete s.cardHp[cardKey(Math.floor(b.x / s.cell), Math.floor(ny / s.cell))];
            b.y = ny;
          } else {
            hitCard(s, Math.floor(b.x / s.cell), Math.floor(ny / s.cell));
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
      if (f.dead || f.shielded) continue;
      const dx = b.x - f.x;
      const dy = b.y - f.y;
      if (dx * dx + dy * dy < (f.r + BULLET.radius) ** 2) {
        killFoe(s, rng, f);
        if (b.bounced) s.style.ricochetKills++; // bank-shot kill — the signature flex
        if (isBlot) splatterInk(s, b.x, b.y);
        if (b.pierce > 0) {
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

/** A player bullet `b` strikes the boss: route to a turret, the open facet, or the core. */
const hitBoss = (s: GameState, rng: Rng, b: GameState['bullets'][number]): void => {
  const boss = s.boss!;
  // Fortress: cardboard turrets must be shot out first
  if (boss.kind === BossKind.Fortress) {
    for (const t of boss.turrets) {
      if (t.dead) continue;
      if ((b.x - t.x) ** 2 + (b.y - t.y) ** 2 < (s.cell * 0.7) ** 2) {
        t.hp--;
        boss.hitFlash = 4;
        for (let i = 0; i < 6; i++) puff(s, rng, t.x, t.y, 'board');
        if (t.hp <= 0) {
          t.dead = true;
          for (let i = 0; i < 10; i++) puff(s, rng, t.x, t.y, 'boardLine');
        }
        if (b.pierce <= 0) b.life = 0;
        return;
      }
    }
  }
  // Cootie-Catcher: only the open facet damages the core
  if (boss.kind === BossKind.CootieCatcher) {
    const open = boss.facets.find((f) => f.open);
    if (open) {
      const fx = boss.x + Math.cos(open.ang + boss.phase) * (boss.r + 6);
      const fy = boss.y + Math.sin(open.ang + boss.phase) * (boss.r + 6);
      if ((b.x - fx) ** 2 + (b.y - fy) ** 2 < (s.cell * 0.7) ** 2) {
        damageBoss(boss, 1);
        for (let i = 0; i < 8; i++) puff(s, rng, fx, fy, 'foe');
        if (b.pierce <= 0) b.life = 0;
      }
      return;
    }
    return;
  }
  // Blot / Hand / exposed Fortress core: hit the body
  if (bossVulnerable(boss) && (b.x - boss.x) ** 2 + (b.y - boss.y) ** 2 < (boss.r + BULLET.radius) ** 2) {
    damageBoss(boss, 1);
    for (let i = 0; i < 8; i++) puff(s, rng, b.x, b.y, 'ink');
    if (b.pierce <= 0) b.life = 0;
  }
};

const updateFlames = (s: GameState, rng: Rng): void => {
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
      if (f.dead || f.shielded) continue;
      if ((fl.x - f.x) ** 2 + (fl.y - f.y) ** 2 < (f.r + 6) ** 2) killFoe(s, rng, f, true);
    }
    // SCORCH can chip the exposed boss core
    if (s.boss && !s.boss.dead && bossVulnerable(s.boss)) {
      if ((fl.x - s.boss.x) ** 2 + (fl.y - s.boss.y) ** 2 < (s.boss.r + 6) ** 2) {
        if (s.tick % 4 === 0) damageBoss(s.boss, 1);
      }
    }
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
    p.hp--;
    p.inv = PLAYER.invFrames;
  }
  for (const f of s.foes) {
    if (!f.dead && !f.shielded && burns(f.x, f.y)) f.dead = true;
  }
};

/** Foe kinds that hurt the player on contact (dive-bombers), vs. those that only shoot. */
const CONTACT_FOES = new Set<number>([FoeKind.Plane, FoeKind.Doodlebug]);

const updateFoes = (s: GameState, rng: Rng): void => {
  const p = s.player;
  for (const f of s.foes) {
    if (f.dead) continue;
    if (p.hp > 0) stepFoe(s, f, rng);
    // dive-bombers deal a contact hit (a plane that rams you should sting)
    if (
      p.hp > 0 &&
      p.inv <= 0 &&
      CONTACT_FOES.has(f.kind) &&
      (f.x - p.x) ** 2 + (f.y - p.y) ** 2 < (f.r + p.r) ** 2
    ) {
      p.hp--;
      p.inv = PLAYER.invFrames;
      for (let i = 0; i < 8; i++) puff(s, rng, p.x, p.y, 'ink');
      // the doodlebug detonates on impact; the plane crumples too
      f.dead = true;
    }
  }
  s.foes = s.foes.filter((f) => !f.dead);
};

const updateFoeBullets = (s: GameState, rng: Rng): void => {
  for (const b of s.bullets) {
    if (!b.foe) continue;
    b.x += b.vx;
    b.y += b.vy;
    b.life--;
    if (solidAt(s, b.x, b.y)) b.life = 0;
    const p = s.player;
    if (p.hp > 0 && p.inv <= 0) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        p.hp--;
        p.inv = PLAYER.invFrames;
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
        if (f.dead || f.shielded) continue;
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

/** A room is clear when no foes remain and any boss is dead. */
const roomCleared = (s: GameState): boolean =>
  s.foes.length === 0 && (!s.boss || s.boss.dead);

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
  if (s.roomKind !== RoomKind.Barracks) {
    spawnFoes(s, game.rng, s.floor, foeCount(s.floor, s.roomIndex));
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

  if (s.phase === Phase.Barracks) {
    // movement still works for flavour, but the gate is the pick
    updatePlayer(s, game.rng, input);
    updateParticles(s);
    if (input.pick >= 1 && input.pick <= s.offers.length) {
      const offer = s.offers[input.pick - 1]!;
      takeOffer(game, offer);
    }
    return;
  }

  // swap only matters once you hold a second pen
  if (input.swap && s.player.hp > 0 && s.player.pens.length > 1) {
    s.player.pens.reverse();
    s.player.gun = s.player.pens[0]!;
  }

  updatePlayer(s, game.rng, input);
  if (s.player.hp > 0 && input.fire) shoot(s, game.rng);

  updatePlayerBullets(s, game.rng);
  updateFlames(s, game.rng);
  updateFire(s);
  updateFoes(s, game.rng);
  if (s.boss && !s.boss.dead && s.player.hp > 0) stepBoss(s, game.rng);
  updateFoeBullets(s, game.rng);
  updateInkPools(s, game.rng);
  updateParticles(s);

  if (s.player.hp <= 0) {
    s.phase = Phase.Dead;
    return;
  }
  updateExit(game);
};
