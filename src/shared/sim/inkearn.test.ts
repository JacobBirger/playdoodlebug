import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom } from './state';
import { update } from './update';
import { runInkFromState } from './ink';
import { bossHp } from './boss';
import { foeValue, BOSS_INK_VALUE } from './constants';
import { emptyInput, RoomKind, type Bullet } from './types';

const COLS = 20;
const ROWS = 15;
const CELL = 44;

describe('ink earning — live sim integration', () => {
  it('killing a foe adds exactly its difficulty value straight to inkCollected (no drops)', () => {
    const game = createGame(123, COLS, ROWS, CELL);
    const s = game.state;
    expect(s.foes.length).toBeGreaterThan(0);
    const f = s.foes[0]!;
    const value = foeValue(f.kind);
    const before = s.inkCollected;

    const bullet: Bullet = {
      x: f.x,
      y: f.y,
      vx: 0,
      vy: 0,
      bnc: 0,
      life: 6,
      foe: false,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    };
    s.bullets.push(bullet);
    update(game, emptyInput());

    expect((s.killsByFloor[0] ?? 0)).toBe(1); // kill still tallied (for stats)
    expect(s.inkDrops.length).toBe(0); // NO physical pellets anymore
    expect(s.inkCollected - before).toBe(value); // ink == the enemy's difficulty value, instantly
    expect(runInkFromState(s)).toBe(s.inkCollected); // the live well IS the banked total
  });

  it('ink does not depend on depth — the same kill is worth the same on any floor', () => {
    const kill = (floor: number): number => {
      const game = createGame(123, COLS, ROWS, CELL);
      const s = game.state;
      s.floor = floor;
      const f = s.foes[0]!;
      s.inkCollected = 0;
      s.bullets.push({
        x: f.x, y: f.y, vx: 0, vy: 0, bnc: 0, life: 6,
        foe: false, pen: 0, pierce: 0, bounced: false, boxBounced: false,
      });
      update(game, emptyInput());
      return s.inkCollected;
    };
    // killing the same first foe earns the same ink whether it's "on" floor 0 or floor 3
    expect(kill(0)).toBe(kill(3));
  });

  it('a boss kill adds a flat BOSS_INK_VALUE to the run (no geyser of pellets)', () => {
    let game = createGame(1, COLS, ROWS, CELL);
    for (let seed = 1; seed < 500; seed++) {
      const g = createGame(seed, COLS, ROWS, CELL);
      g.state.floor = 0;
      const rs = g.state.dungeon.floors[0]!.rooms;
      g.state.roomIndex = rs.findIndex((r) => r.kind === RoomKind.Boss);
      loadCurrentRoom(g);
      if (g.state.boss && g.state.boss.kind === 0 /* BossKind.Blot */) {
        game = g;
        break;
      }
    }
    const s = game.state;
    expect(s.boss?.kind).toBe(0);
    s.boss!.hp = 1; // one hit from death
    const before = s.inkCollected;
    s.bullets.push({
      x: s.boss!.x, y: s.boss!.y, vx: 0, vy: 0, bnc: 0, life: 6,
      foe: false, pen: 0, pierce: 0, bounced: false, boxBounced: false,
    });
    update(game, emptyInput());
    expect(s.boss!.dead).toBe(true);
    expect(s.bossKillsByFloor[0] ?? 0).toBe(1); // boss kill tallied (for stats)
    expect(s.inkDrops.length).toBe(0); // no pellets
    expect(s.inkCollected - before).toBe(BOSS_INK_VALUE); // flat 25 ink
    expect(bossHp(0)).toBeGreaterThan(0); // sanity
  });
});
