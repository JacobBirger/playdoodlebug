import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom } from './state';
import { bossHp, damageBoss, bossVulnerable, damageWorm } from './boss';
import { makeRng } from './rng';
import { update } from './update';
import { emptyInput, BossKind, Cell, PenId, RoomKind, type Bullet } from './types';
import { setCell, solidAt } from './world';
import { spawnBoss } from './boss';
import { BOSS_BASE_HP, ERASER, PLAYER, SCORCH, WORM, DICE_TOWER } from './constants';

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

/** Find a seed on `floor` whose deterministic boss roll lands on `kind`. */
const seedForFloor = (kind: number, floor: number): number => {
  for (let seed = 1; seed < 2000; seed++) {
    if (enterBoss(seed, floor).state.boss?.kind === kind) return seed;
  }
  throw new Error(`no seed found for boss kind ${kind} on floor ${floor}`);
};

/** Find a floor-0 seed whose deterministic boss roll lands on `kind` (Blot or CrayonWorm). */
const seedFor = (kind: number): number => seedForFloor(kind, 0);

describe('bosses', () => {
  it('HP = base × floor (1-indexed)', () => {
    expect(bossHp(0)).toBe(BOSS_BASE_HP * 1);
    expect(bossHp(1)).toBe(BOSS_BASE_HP * 2);
    expect(bossHp(3)).toBe(BOSS_BASE_HP * 4);
  });

  it('a Boss room spawns the floor-appropriate boss, not a foe squad', () => {
    // floors 0–2 each roll their primary OR an alternative (deterministic from the room seed);
    // floor 3 (THE HAND) is constant — the final reveal has no alternative.
    expect([BossKind.Blot, BossKind.CrayonWorm]).toContain(enterBoss(1, 0).state.boss?.kind);
    expect([BossKind.Fortress, BossKind.ThreeRs]).toContain(enterBoss(1, 1).state.boss?.kind);
    expect([BossKind.CootieCatcher, BossKind.DiceTower]).toContain(enterBoss(1, 2).state.boss?.kind);
    expect(enterBoss(1, 3).state.boss?.kind).toBe(BossKind.Hand);
  });

  it('THE HAND is constant on floor 3 — no alternative ever rolls', () => {
    for (let seed = 1; seed < 80; seed++) {
      expect(enterBoss(seed, 3).state.boss?.kind).toBe(BossKind.Hand);
    }
  });

  it('the Fortress core is invulnerable until all turrets are destroyed', () => {
    const game = enterBoss(seedForFloor(BossKind.Fortress, 1), 1);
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

  // land a lethal blow on a Blot (always-vulnerable core) so the boss dies DURING the tick — that's
  // what triggers the on-death drop (the death TRANSITION, not a pre-set dead flag).
  const killBlotInTick = (game: ReturnType<typeof enterBoss>): void => {
    const boss = game.state.boss!;
    boss.hp = 1;
    const bullet: Bullet = {
      x: boss.x,
      y: boss.y,
      vx: 0,
      vy: 0,
      bnc: 0,
      life: 10,
      foe: false,
      pen: PenId.Pencil,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    };
    game.state.bullets.push(bullet);
    update(game, emptyInput());
  };

  it('a slain boss drops a health pickup that heals the player (capped at 3)', () => {
    const game = enterBoss(seedFor(BossKind.Blot), 0);
    const s = game.state;
    s.player.x = 2 * CELL; // park the player away from the boss core so it isn't grabbed instantly
    s.player.y = 2 * CELL;
    s.player.hp = 1; // hurt going into the kill
    killBlotInTick(game);
    expect(s.boss!.dead).toBe(true);
    expect(s.healthDrops.length).toBe(1); // one heart dropped at the boss core
    // walk onto the pickup
    s.player.x = s.healthDrops[0]!.x;
    s.player.y = s.healthDrops[0]!.y;
    update(game, emptyInput());
    expect(s.player.hp).toBe(2); // restored exactly 1
    expect(s.healthDrops.length).toBe(0); // consumed
  });

  it('the boss health pickup never takes the player above the max (no-op when full)', () => {
    const game = enterBoss(seedFor(BossKind.Blot), 0);
    const s = game.state;
    s.player.x = 2 * CELL;
    s.player.y = 2 * CELL;
    s.player.hp = PLAYER.startHp; // already full
    killBlotInTick(game);
    expect(s.healthDrops.length).toBe(1);
    s.player.x = s.healthDrops[0]!.x;
    s.player.y = s.healthDrops[0]!.y;
    update(game, emptyInput());
    expect(s.player.hp).toBe(PLAYER.startHp); // capped — never exceeds the max
    expect(s.healthDrops.length).toBe(0); // still consumed
  });

  it('killing the boss + reaching the tear advances to the next room', () => {
    // ENDGAME: floor 0's boss is followed by the Altar, so clearing it advances within the floor to
    // the Altar (not straight to floor 1). On a floor WITHOUT an Altar the boss is still last.
    const game = enterBoss(3, 0);
    const idle = emptyInput();
    const bossIndex = game.state.roomIndex;
    game.state.boss!.dead = true;
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.floor).toBe(0); // still on floor 0…
    expect(game.state.roomIndex).toBe(bossIndex + 1); // …now in the Altar that follows the boss
    expect(game.state.roomKind).toBe(RoomKind.Altar);
  });

  it('clearing the last boss page (floor 1, no Altar) advances the floor', () => {
    const game = enterBoss(seedForFloor(BossKind.Fortress, 1), 1);
    const idle = emptyInput();
    game.state.boss!.turrets.forEach((t) => (t.dead = true));
    game.state.boss!.dead = true;
    update(game, idle);
    expect(game.state.exit).not.toBeNull();
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.floor).toBe(2); // floor 1 has no Altar — the boss is its last room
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

    it('a player bullet damages the worm anywhere along its body (head OR tail)', () => {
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
      // a bullet on a TAIL link now chips one hp (any segment is a weak point)
      const g1 = enterWorm();
      const tail = g1.state.boss!.worms[0]!.segs[g1.state.boss!.worms[0]!.segs.length - 1]!;
      const beforeTail = g1.state.boss!.worms[0]!.hp;
      g1.state.bullets.push(mkBullet(tail.x, tail.y));
      update(g1, emptyInput());
      expect(g1.state.boss!.worms[0]!.hp).toBe(beforeTail - 1);
      // a bullet on the HEAD also chips one hp
      const g2 = enterWorm();
      const head = g2.state.boss!.worms[0]!.segs[0]!;
      const beforeHead = g2.state.boss!.worms[0]!.hp;
      g2.state.bullets.push(mkBullet(head.x, head.y));
      update(g2, emptyInput());
      expect(g2.state.boss!.worms[0]!.hp).toBe(beforeHead - 1);
    });

    it('killing a long body SPLITS it into two shorter worms (Larry Jr.)', () => {
      const boss = enterWorm().state.boss!;
      const rng = makeRng(7);
      const body = boss.worms[0]!;
      const startSegs = body.segs.length;
      const parentSpeed = body.speed;
      // drain the body to 0 — it should split, not die
      while (boss.worms.length === 1 && body.hp > 0) damageWorm(boss, boss.worms[0]!, rng);
      expect(boss.dead).toBe(false);
      expect(boss.worms.length).toBe(2);
      // each half is shorter than the original
      expect(boss.worms[0]!.segs.length).toBeLessThan(startSegs);
      expect(boss.worms[1]!.segs.length).toBeLessThan(startSegs);
      // …and keep the parent's speed EXACTLY — splitting never accelerates the worm (it's already fast
      // from the start; see WORM.speed / speedSplitGain === 1).
      expect(boss.worms[0]!.speed).toBe(parentSpeed);
      expect(boss.worms[1]!.speed).toBe(parentSpeed);
    });

    it('the boss is dead only when every worm body is gone', () => {
      const boss = enterWorm().state.boss!;
      const rng = makeRng(9);
      let guard = 0;
      while (!boss.dead && guard++ < 200) {
        // always damage the first surviving body
        damageWorm(boss, boss.worms[0]!, rng);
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

    it('the worm bounces off solid terrain (tape walls / boxes) instead of passing through', () => {
      const game = enterWorm();
      const s = game.state;
      const w = s.boss!.worms[0]!;
      const head = w.segs[0]!;
      // aim the head straight right and plant a tape wall in the cell just ahead of it
      w.dir = 0;
      const ahead = Math.floor(head.x / CELL) + 1;
      const gy = Math.floor(head.y / CELL);
      setCell(s, ahead, gy, Cell.Tape);
      // park the player far away so contact/AI re-rolls don't dominate the heading
      s.player.x = 1.5 * CELL;
      s.player.y = 1.5 * CELL;
      w.turn = 999; // don't let the wander re-roll mask the bounce
      let bounced = false;
      for (let i = 0; i < 30; i++) {
        update(game, emptyInput());
        const cur = s.boss!.worms[0];
        if (cur && Math.cos(cur.dir) < 0) bounced = true; // heading reversed off the wall
        // the head must never sit inside the solid tape cell
        if (cur) expect(Math.floor(cur.segs[0]!.x / CELL)).not.toBe(ahead);
      }
      expect(bounced).toBe(true);
    });

    it('spawns in open floor even when a wall covers the spawn point (no embedded-worm softlock)', () => {
      // Regression: scatterClusters could stamp cardboard/tape onto the worm's spawn point, embedding the
      // head. Since only the head collides and stepWormBody reverts into the wall each frame, the worm
      // never escaped and couldn't be shot — a softlock. spawnBoss now carves a clear pocket at the head.
      const game = enterWorm();
      const s = game.state;
      // WORST CASE: paint the ENTIRE arena solid tape, then re-spawn the worm on top of it.
      for (let y = 1; y < s.rows - 1; y++) for (let x = 1; x < s.cols - 1; x++) setCell(s, x, y, Cell.Tape);
      // re-roll spawns until we get a worm again (the pocket-carve runs inside spawnBoss). The kind roll is
      // rng-driven, so try seeds until CrayonWorm comes up — each attempt re-paints the wall first.
      let spawned = false;
      for (let seed = 1; seed < 2000 && !spawned; seed++) {
        for (let y = 1; y < s.rows - 1; y++) for (let x = 1; x < s.cols - 1; x++) setCell(s, x, y, Cell.Tape);
        spawnBoss(s, 0, makeRng(seed));
        if (s.boss!.kind === BossKind.CrayonWorm) spawned = true;
      }
      expect(spawned).toBe(true);
      const head = s.boss!.worms[0]!.segs[0]!;
      // the head must NOT be embedded in a wall — the pocket cleared its cell
      expect(solidAt(s, head.x, head.y)).toBe(false);
      // and it must actually MOVE (escape) rather than sit reverting into a wall every frame
      const x0 = s.boss!.worms[0]!.segs[0]!.x;
      const y0 = s.boss!.worms[0]!.segs[0]!.y;
      s.player.x = 2 * CELL; // pull the player aside so the head isn't just camping on it
      s.player.y = 2 * CELL;
      let moved = false;
      for (let i = 0; i < 30 && !moved; i++) {
        update(game, emptyInput());
        const h = s.boss!.worms[0]?.segs[0];
        if (h && (h.x !== x0 || h.y !== y0)) moved = true;
      }
      expect(moved).toBe(true);
    });
  });

  describe('THE THREE Rs (alt floor 1)', () => {
    it('rolls on floor 1 for some seed and seats three chalk eyes', () => {
      const game = enterBoss(seedForFloor(BossKind.ThreeRs, 1), 1);
      const boss = game.state.boss!;
      expect(boss.kind).toBe(BossKind.ThreeRs);
      expect(boss.turrets.length).toBe(3);
      expect(boss.turrets.every((t) => !t.dead)).toBe(true);
    });

    it('the core is invulnerable until every eye is popped', () => {
      const game = enterBoss(seedForFloor(BossKind.ThreeRs, 1), 1);
      const boss = game.state.boss!;
      expect(bossVulnerable(boss)).toBe(false);
      const before = boss.hp;
      damageBoss(boss, 5); // no-op while any eye lives
      expect(boss.hp).toBe(before);
      boss.turrets.forEach((t) => (t.dead = true));
      expect(bossVulnerable(boss)).toBe(true);
      damageBoss(boss, 5);
      expect(boss.hp).toBe(before - 5);
    });
  });

  describe('THE DICE TOWER (alt floor 2)', () => {
    it('rolls on floor 2 for some seed and starts vulnerable at full tiers', () => {
      const game = enterBoss(seedForFloor(BossKind.DiceTower, 2), 2);
      const boss = game.state.boss!;
      expect(boss.kind).toBe(BossKind.DiceTower);
      expect(bossVulnerable(boss)).toBe(true); // no shield — always hittable
      expect(boss.stage).toBe(DICE_TOWER.tiers);
    });

    it('sheds a cube minion and drops a tier when HP crosses a threshold', () => {
      const game = enterBoss(seedForFloor(BossKind.DiceTower, 2), 2);
      const s = game.state;
      const boss = s.boss!;
      const foesBefore = s.foes.length;
      // knock it just past the first tier threshold (maxHp*2/3), then step once to process the shed
      boss.hp = Math.floor(boss.maxHp * 0.66) - 1;
      update(game, emptyInput());
      expect(boss.stage).toBe(DICE_TOWER.tiers - 1); // lost a tier
      expect(s.foes.length).toBeGreaterThan(foesBefore); // spat out a cube minion
    });

    it('its room only opens a tear once the boss is dead', () => {
      const game = enterBoss(seedForFloor(BossKind.DiceTower, 2), 2);
      const idle = emptyInput();
      for (let i = 0; i < 20; i++) update(game, idle);
      expect(game.state.exit).toBeNull();
      game.state.boss!.dead = true;
      update(game, idle);
      expect(game.state.exit).not.toBeNull();
    });
  });

  it('the new alt bosses step deterministically for a fixed seed', () => {
    const run = (kind: number, floor: number) => {
      const game = enterBoss(seedForFloor(kind, floor), floor);
      const idle = emptyInput();
      for (let i = 0; i < 300; i++) update(game, idle);
      return JSON.stringify(game.state);
    };
    expect(run(BossKind.ThreeRs, 1)).toBe(run(BossKind.ThreeRs, 1));
    expect(run(BossKind.DiceTower, 2)).toBe(run(BossKind.DiceTower, 2));
  });
});
