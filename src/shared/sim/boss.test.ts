import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom } from './state';
import { bossHp, damageBoss, bossVulnerable, damageWormHead } from './boss';
import { makeRng } from './rng';
import { update } from './update';
import { emptyInput, BossKind, PenId, RoomKind, type Bullet } from './types';
import { BOSS_BASE_HP, ERASER, SCORCH, WORM } from './constants';

const COLS = 20;
const ROWS = 15;
const CELL = 44;

const enterBoss = (seed: number, floor: number) => {
  const game = createGame(seed, COLS, ROWS, CELL);
  game.state.floor = floor;
  const rooms = game.state.dungeon.floors[floor]!.rooms;
  game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Boss);
  loadCurrentRoom(game);
  return game;
};

/** Find a floor-0 seed whose deterministic boss roll lands on `kind` (Blot or CrayonWorm). */
const seedFor = (kind: number): number => {
  for (let seed = 1; seed < 500; seed++) {
    if (enterBoss(seed, 0).state.boss?.kind === kind) return seed;
  }
  throw new Error('no seed found for boss kind ' + kind);
};

describe('bosses', () => {
  it('HP = base × floor (1-indexed)', () => {
    expect(bossHp(0)).toBe(BOSS_BASE_HP * 1);
    expect(bossHp(1)).toBe(BOSS_BASE_HP * 2);
    expect(bossHp(3)).toBe(BOSS_BASE_HP * 4);
  });

  it('a Boss room spawns the floor-appropriate boss, not a foe squad', () => {
    // floor 0 rolls Blot OR the alternative Crayon Worm (deterministic from the room seed)
    expect([BossKind.Blot, BossKind.CrayonWorm]).toContain(enterBoss(1, 0).state.boss?.kind);
    expect(enterBoss(1, 1).state.boss?.kind).toBe(BossKind.Fortress);
    expect(enterBoss(1, 2).state.boss?.kind).toBe(BossKind.CootieCatcher);
    expect(enterBoss(1, 3).state.boss?.kind).toBe(BossKind.Hand);
  });

  it('the Fortress core is invulnerable until all turrets are destroyed', () => {
    const game = enterBoss(2, 1);
    const boss = game.state.boss!;
    expect(boss.turrets.length).toBe(4);
    expect(bossVulnerable(boss)).toBe(false);
    const before = boss.hp;
    damageBoss(boss, 5); // should no-op while shielded
    expect(boss.hp).toBe(before);
    boss.turrets.forEach((t) => (t.dead = true));
    expect(bossVulnerable(boss)).toBe(true);
    damageBoss(boss, 5);
    expect(boss.hp).toBe(before - 5);
  });

  it('the room does not open a tear until the boss is dead', () => {
    const game = enterBoss(3, 0);
    const idle = emptyInput();
    for (let i = 0; i < 30; i++) update(game, idle);
    expect(game.state.exit).toBeNull(); // boss alive => no exit
    game.state.boss!.dead = true;
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
  });

  it('killing the boss + reaching the tear advances the floor', () => {
    const game = enterBoss(3, 0);
    const idle = emptyInput();
    game.state.boss!.dead = true;
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.floor).toBe(1); // advanced off floor 0 (boss was last room)
  });

  it('an ERASER shot only damages the boss ONCE despite its pierce', () => {
    const game = enterBoss(seedFor(BossKind.Blot), 0); // Blot: vulnerable body
    const boss = game.state.boss!;
    const before = boss.hp;
    // an eraser bullet sitting right on the boss core, with pierce to spare
    const bullet: Bullet = {
      x: boss.x,
      y: boss.y,
      vx: 0,
      vy: 0,
      bnc: 0,
      life: 10,
      foe: false,
      pen: PenId.Eraser,
      pierce: ERASER.pierce,
      bounced: false,
      boxBounced: false,
    };
    game.state.bullets.push(bullet);
    update(game, emptyInput());
    expect(boss.hp).toBe(before - 1); // exactly one hit, not pierce+1
    expect(game.state.bullets.length).toBe(0); // bullet consumed on the boss
  });

  it('SCORCH chips the boss slowly (rate-limited, not once-per-flame)', () => {
    const game = enterBoss(seedFor(BossKind.Blot), 0);
    const boss = game.state.boss!;
    boss.x = game.state.player.x;
    boss.y = game.state.player.y - 30; // boss right above the player so flames land on it
    const before = boss.hp;
    const fire = { ...emptyInput(), fire: true, aimX: boss.x, aimY: boss.y };
    for (let i = 0; i < SCORCH.bossDamageEvery * 2 + 2; i++) update(game, fire);
    const dealt = before - boss.hp;
    // ~2 damage windows over ~2 cooldowns — nowhere near the old 7-per-tick meltdown
    expect(dealt).toBeGreaterThan(0);
    expect(dealt).toBeLessThanOrEqual(4);
  });

  it('boss stepping is deterministic for a fixed seed', () => {
    const run = () => {
      const game = createGame(0xb0, COLS, ROWS, CELL);
      game.state.floor = 0;
      const rooms = game.state.dungeon.floors[0]!.rooms;
      game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Boss);
      loadCurrentRoom(game);
      const idle = emptyInput();
      for (let i = 0; i < 300; i++) update(game, idle);
      return game.state;
    };
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  describe('THE CRAYON WORM', () => {
    const enterWorm = () => enterBoss(seedFor(BossKind.CrayonWorm), 0);

    it('spawns one segmented worm body and is not a vulnerable-core boss', () => {
      const boss = enterWorm().state.boss!;
      expect(boss.kind).toBe(BossKind.CrayonWorm);
      expect(boss.worms.length).toBe(1);
      expect(boss.worms[0]!.segs.length).toBe(WORM.startSegs);
      // its core is never a generic weak point — only the heads are (routed in hitBoss)
      expect(bossVulnerable(boss)).toBe(false);
    });

    it('a player bullet only damages the worm HEAD, never a tail link', () => {
      const game = enterWorm();
      const boss = game.state.boss!;
      const tail = boss.worms[0]!.segs[boss.worms[0]!.segs.length - 1]!;
      const mkBullet = (x: number, y: number): Bullet => ({
        x,
        y,
        vx: 0,
        vy: 0,
        bnc: 0,
        life: 10,
        foe: false,
        pen: PenId.Pencil,
        pierce: 0,
        bounced: false,
        boxBounced: false,
      });
      // a bullet on a tail link does nothing
      const beforeTail = boss.worms[0]!.hp;
      game.state.bullets.push(mkBullet(tail.x, tail.y));
      update(game, emptyInput());
      expect(game.state.boss!.worms[0]!.hp).toBe(beforeTail);
      // a bullet on the head chips one hp
      const b2 = game.state.boss!;
      const h2 = b2.worms[0]!.segs[0]!;
      const beforeHead = b2.worms[0]!.hp;
      game.state.bullets.push(mkBullet(h2.x, h2.y));
      update(game, emptyInput());
      expect(game.state.boss!.worms[0]!.hp).toBe(beforeHead - 1);
    });

    it('killing a long body SPLITS it into two shorter worms (Larry Jr.)', () => {
      const boss = enterWorm().state.boss!;
      const rng = makeRng(7);
      const body = boss.worms[0]!;
      const startSegs = body.segs.length;
      // drain the head to 0 — it should split, not die
      while (boss.worms.length === 1 && body.hp > 0) damageWormHead(boss, boss.worms[0]!, rng);
      expect(boss.dead).toBe(false);
      expect(boss.worms.length).toBe(2);
      // each half is shorter than the original
      expect(boss.worms[0]!.segs.length).toBeLessThan(startSegs);
      expect(boss.worms[1]!.segs.length).toBeLessThan(startSegs);
    });

    it('the boss is dead only when every worm body is gone', () => {
      const boss = enterWorm().state.boss!;
      const rng = makeRng(9);
      let guard = 0;
      while (!boss.dead && guard++ < 200) {
        // always damage the first surviving body's head
        damageWormHead(boss, boss.worms[0]!, rng);
      }
      expect(boss.dead).toBe(true);
      expect(boss.worms.length).toBe(0);
    });

    it('a worm segment does contact damage to the player', () => {
      const game = enterWorm();
      const s = game.state;
      // drop the player onto a tail segment with no i-frames
      const seg = s.boss!.worms[0]!.segs[3]!;
      s.player.x = seg.x;
      s.player.y = seg.y;
      s.player.inv = 0;
      const before = s.player.hp;
      update(game, emptyInput());
      expect(s.player.hp).toBeLessThan(before);
    });
  });
});
