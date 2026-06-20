/**
 * The master fixed-timestep step: update(game, input). PURE and deterministic — given the same Game
 * (seed + state) and the same Input, it always produces the same next state. PORTED from the demo's
 * update()/shoot() with Math.random() swapped for the seeded rng and all DOM/render concerns removed.
 *
 * Call this once per fixed sim tick. Render interpolates/reads the resulting state separately.
 */
import type { Game } from './state';
import { nextRoom, restart } from './state';
import { Cell, PenId, type Input, type GameState } from './types';
import { PENS, PLAYER, FOE, BULLET, FOE_BULLET, SCORCH } from './constants';
import { cellAt, hitCard, moveCircle, solidAt } from './world';
import type { Rng } from './rng';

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

const shoot = (s: GameState, rng: Rng): void => {
  const p = s.player;
  if (p.hp <= 0 || p.fireCd > 0) return;
  const g = PENS[p.gun];
  p.fireCd = g.cd;
  const a = p.tang;
  if (p.gun === PenId.Pencil) {
    s.bullets.push({
      x: p.x + Math.cos(a) * 18,
      y: p.y + Math.sin(a) * 18,
      vx: Math.cos(a) * g.speed,
      vy: Math.sin(a) * g.speed,
      bnc: g.bounces,
      life: BULLET.life,
      foe: false,
    });
  } else {
    // SCORCH: a short cone of flame that ignites cardboard and kills close foes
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
  }
};

const updatePlayer = (s: GameState, input: Input): void => {
  const p = s.player;
  if (p.fireCd > 0) p.fireCd--;
  if (p.inv > 0) p.inv--;
  if (p.hp <= 0) return;

  let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (dx || dy) {
    const l = Math.hypot(dx, dy);
    dx /= l;
    dy /= l;
    moveCircle(s, p, p.x + dx * PLAYER.speed, p.y + dy * PLAYER.speed);
    p.ang = Math.atan2(dy, dx);
  }
  p.tang = Math.atan2(input.aimY - p.y, input.aimX - p.x);
};

const updatePlayerBullets = (s: GameState, rng: Rng): void => {
  for (const b of s.bullets) {
    if (b.foe) continue;
    let steps = 2;
    while (steps--) {
      const nx = b.x + b.vx / 2;
      const ny = b.y + b.vy / 2;
      // X axis
      const cxs = cellAt(s, Math.floor(nx / s.cell), Math.floor(b.y / s.cell));
      if (cxs >= 1) {
        if (cxs === Cell.Cardboard) {
          hitCard(s, Math.floor(nx / s.cell), Math.floor(b.y / s.cell));
          b.life = 0;
          break;
        } else {
          b.vx *= -1;
          b.bnc--;
          ink(s, rng, b.x, b.y);
        }
      } else {
        b.x = nx;
      }
      // Y axis
      const cys = cellAt(s, Math.floor(b.x / s.cell), Math.floor(ny / s.cell));
      if (cys >= 1) {
        if (cys === Cell.Cardboard) {
          hitCard(s, Math.floor(b.x / s.cell), Math.floor(ny / s.cell));
          b.life = 0;
          break;
        } else {
          b.vy *= -1;
          b.bnc--;
          ink(s, rng, b.x, b.y);
        }
      } else {
        b.y = ny;
      }
    }
    if (b.bnc < 0) b.life = 0;
    b.life--;
    // hit foes
    for (const f of s.foes) {
      if (f.dead) continue;
      const dx = b.x - f.x;
      const dy = b.y - f.y;
      if (dx * dx + dy * dy < (f.r + BULLET.radius) ** 2) {
        f.dead = true;
        b.life = 0;
        for (let i = 0; i < 12; i++) puff(s, rng, f.x, f.y, 'foe');
      }
    }
  }
  s.bullets = s.bullets.filter((b) => b.life > 0);
};

const updateFlames = (s: GameState, rng: Rng): void => {
  for (const fl of s.flames) {
    fl.x += fl.vx;
    fl.y += fl.vy;
    fl.life--;
    const c = cellAt(s, Math.floor(fl.x / s.cell), Math.floor(fl.y / s.cell));
    if (c === Cell.Cardboard) {
      hitCard(s, Math.floor(fl.x / s.cell), Math.floor(fl.y / s.cell));
      fl.life -= 6;
    } else if (c === Cell.Tape) {
      fl.life = 0;
    }
    for (const f of s.foes) {
      if (f.dead) continue;
      const dx = fl.x - f.x;
      const dy = fl.y - f.y;
      if (dx * dx + dy * dy < (f.r + 6) ** 2) {
        f.dead = true;
        for (let i = 0; i < 12; i++) puff(s, rng, f.x, f.y, 'foe');
      }
    }
  }
  s.flames = s.flames.filter((f) => f.life > 0);
};

const updateFoes = (s: GameState, rng: Rng): void => {
  for (const f of s.foes) {
    if (f.dead) continue;
    f.turn--;
    if (f.turn <= 0) {
      f.dir = rng.range(0, Math.PI * 2);
      f.turn = 30 + rng.range(0, 50);
    }
    moveCircle(s, f, f.x + Math.cos(f.dir) * FOE.speed, f.y + Math.sin(f.dir) * FOE.speed);
    f.ang += (((f.dir - f.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * FOE.turnLerp;
    f.fire--;
    if (f.fire <= 0 && s.player.hp > 0) {
      f.fire = 70 + rng.range(0, 70);
      const a = Math.atan2(s.player.y - f.y, s.player.x - f.x);
      s.bullets.push({
        x: f.x + Math.cos(a) * 16,
        y: f.y + Math.sin(a) * 16,
        vx: Math.cos(a) * FOE_BULLET.speed,
        vy: Math.sin(a) * FOE_BULLET.speed,
        bnc: 0,
        life: FOE_BULLET.life,
        foe: true,
      });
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

/** Place the exit tear once the room is clear, then check if the player has reached it. */
const updateExit = (game: Game): void => {
  const s = game.state;
  if (s.foes.length === 0 && !s.exit) {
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
  if (s.exit && s.player.hp > 0) {
    const dx = s.exit.x - s.player.x;
    const dy = s.exit.y - s.player.y;
    if (dx * dx + dy * dy < (s.exit.r + s.player.r) ** 2) {
      nextRoom(game);
    }
  }
};

/**
 * One fixed sim tick. Order matters and is fixed so determinism holds. Edge-triggered inputs
 * (swap/restart) are handled here; the caller is responsible for only setting them true on the
 * frame of the key press.
 */
export const update = (game: Game, input: Input): void => {
  const s = game.state;
  s.tick++;

  if (input.swap && s.player.hp > 0) {
    s.player.gun = s.player.gun === PenId.Pencil ? PenId.Scorch : PenId.Pencil;
  }
  if (input.restart && s.player.hp <= 0) {
    restart(game);
    return;
  }

  updatePlayer(s, input);
  if (s.player.hp > 0 && input.fire) shoot(s, game.rng);

  updatePlayerBullets(s, game.rng);
  updateFlames(s, game.rng);
  updateFoes(s, game.rng);
  updateFoeBullets(s, game.rng);
  updateParticles(s);
  updateExit(game);
};
