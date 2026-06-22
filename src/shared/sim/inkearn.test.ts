import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom } from './state';
import { update } from './update';
import { runInkFromState } from './ink';
import { bossHp } from './boss';
import { emptyInput, RoomKind, type Bullet } from './types';

const COLS = 20;
const ROWS = 15;
const CELL = 44;

/** Place a foe-killing player bullet right on the first foe and step until it dies. */
describe('ink earning — live sim integration', () => {
  it('killing a grunt tallies a floor-0 kill, spills a drop, and earns ink on collect', () => {
    const game = createGame(123, COLS, ROWS, CELL);
    const s = game.state;
    // make sure we're on an enemy room with at least one foe
    expect(s.foes.length).toBeGreaterThan(0);
    const f = s.foes[0]!;
    const before = s.killsByFloor[0] ?? 0;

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

    expect((s.killsByFloor[0] ?? 0)).toBe(before + 1); // kill tallied on floor 0
    // a drop spilled (it may still be in flight or already collected)
    expect(s.inkDrops.length + s.inkCollected).toBeGreaterThan(0);
    // floor-0 grunt is worth 1 base ink (× style ≥ 1.0)
    expect(runInkFromState(s)).toBeGreaterThanOrEqual(1);
  });

  it('a run that dies still earns ink for the floors it reached (never zero)', () => {
    const game = createGame(123, COLS, ROWS, CELL);
    const s = game.state;
    // simulate having cleared some kills across the floors reached
    s.killsByFloor = [3, 2]; // floor 0 + floor 1 kills
    // now zero the player's hp to force death on the next tick
    s.player.hp = 0;
    update(game, emptyInput());
    // the run is over, but the ink for floors reached is intact
    expect(runInkFromState(s)).toBe(3 * 1 + 2 * 2); // 3×F1 + 2×F2 = 7
  });

  it('a boss kill spills a 10-drop geyser and tallies a boss kill', () => {
    // find a floor-0 seed whose boss is THE BLOT (a vulnerable-core body we can shoot to death)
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
    const collectedBefore = s.inkCollected;
    s.bullets.push({
      x: s.boss!.x,
      y: s.boss!.y,
      vx: 0,
      vy: 0,
      bnc: 0,
      life: 6,
      foe: false,
      pen: 0,
      pierce: 0,
      bounced: false,
      boxBounced: false,
    });
    update(game, emptyInput());
    expect(s.boss!.dead).toBe(true);
    expect(s.bossKillsByFloor[0] ?? 0).toBe(1); // boss kill tallied on floor 0
    // a 10-drop geyser spilled (some may already be magneting/collected)
    expect(s.inkDrops.length + (s.inkCollected - collectedBefore)).toBeGreaterThanOrEqual(10);
    // boss is worth 10 × floor_number = 10 on floor 0
    expect(runInkFromState(s)).toBeGreaterThanOrEqual(10);
    expect(bossHp(0)).toBeGreaterThan(0); // sanity
  });
});
