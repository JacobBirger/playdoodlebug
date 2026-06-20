import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom } from './state';
import { bossHp, damageBoss, bossVulnerable } from './boss';
import { update } from './update';
import { emptyInput, BossKind, RoomKind } from './types';
import { BOSS_BASE_HP } from './constants';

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

describe('bosses', () => {
  it('HP = base × floor (1-indexed)', () => {
    expect(bossHp(0)).toBe(BOSS_BASE_HP * 1);
    expect(bossHp(1)).toBe(BOSS_BASE_HP * 2);
    expect(bossHp(3)).toBe(BOSS_BASE_HP * 4);
  });

  it('a Boss room spawns the floor-appropriate boss, not a foe squad', () => {
    expect(enterBoss(1, 0).state.boss?.kind).toBe(BossKind.Blot);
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
});
