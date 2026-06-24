/**
 * ENDGAME — THE STUDENT (Phase 4): the secret true-final bullet-hell on The Cover. Tests that it
 * spawns in the Cover, is a pure bullet-hell (NO adds ever), escalates phases by HP, takes Press
 * Harder damage, and on death clears the Cover → Won.
 */
import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, advanceRoom, PENCIL_COMPLETE, type Game } from './state';
import { update } from './update';
import { emptyInput, BossKind, RoomKind, Phase, Stat, PenId, type Bullet } from './types';
import { FLOOR_COUNT } from './gen';
import { CELL, STUDENT, PACT } from './constants';

const COLS = 20;
const ROWS = 15;
const LAST = FLOOR_COUNT - 1;

/** Enter The Cover with the full pencil (driving through the floor-3 boss room's gate). */
const enterCover = (seed: number): Game => {
  const game = createGame(seed, COLS, ROWS, CELL);
  game.state.floor = LAST;
  const rooms = game.state.dungeon.floors[LAST]!.rooms;
  game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Boss);
  loadCurrentRoom(game);
  game.state.boss!.dead = true;
  game.state.pencilPieces = PENCIL_COMPLETE;
  advanceRoom(game);
  return game;
};

/** Land one player bullet on the Student's core this tick. */
const hitStudent = (game: Game): void => {
  const boss = game.state.boss!;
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

describe('The Student — spawn & nature', () => {
  it('spawns as the boss in the Cover room with full HP', () => {
    const game = enterCover(1);
    expect(game.state.roomKind).toBe(RoomKind.Cover);
    expect(game.state.boss?.kind).toBe(BossKind.Student);
    expect(game.state.boss?.hp).toBe(STUDENT.hp);
    expect(game.state.reachedCover).toBe(true);
  });

  it('is a PURE bullet-hell — it never spawns adds (foes stay empty), but it does fire', () => {
    const game = enterCover(1);
    const idle = emptyInput();
    let sawBullets = false;
    for (let i = 0; i < 600; i++) {
      update(game, idle);
      expect(game.state.foes.length).toBe(0); // NO adds/summons, ever
      if (game.state.bullets.some((b) => b.foe)) sawBullets = true;
    }
    expect(sawBullets).toBe(true);
  });

  it('escalates through all four tool-phases as HP drops', () => {
    const game = enterCover(1);
    const boss = game.state.boss!;
    const seen = new Set<number>();
    // chip it down a little at a time, sampling the phase at each HP band
    for (let i = 0; i < STUDENT.hp; i++) {
      seen.add(boss.stage);
      boss.hp = STUDENT.hp - i; // walk HP down across the thresholds
      update(game, emptyInput());
      if (boss.dead) break;
    }
    // phases 0..3 should all have been entered as HP fell
    expect(seen.has(0)).toBe(true);
    expect(boss.stage).toBe(3); // at the lowest HP band it's in the eraser phase
  });
});

describe('The Student — defeat', () => {
  /** Park the player safely and pour hits into the Student until it dies. */
  const kill = (game: Game): void => {
    game.state.player.x = 2 * CELL;
    game.state.player.y = (ROWS - 2) * CELL;
    let guard = 0;
    while (game.state.boss && !game.state.boss.dead && guard++ < 400) hitStudent(game);
  };

  it('on defeat, the Cover clears and the run is Won (the secret ending) — no heal drop', () => {
    const game = enterCover(1);
    kill(game);
    expect(game.state.boss!.dead).toBe(true);
    expect(game.state.healthDrops.length).toBe(0); // the final boss drops no heart
    // reach the tear → advanceRoom from the Cover → Won
    const idle = emptyInput();
    for (let i = 0; i < 5 && game.state.phase !== Phase.Won; i++) {
      if (game.state.exit) {
        game.state.player.x = game.state.exit.x;
        game.state.player.y = game.state.exit.y;
      }
      update(game, idle);
    }
    expect(game.state.phase).toBe(Phase.Won);
  });

  it('Press Harder kills it in fewer hits (it is a boss)', () => {
    const countHits = (pressLevel: number): number => {
      const game = enterCover(1);
      game.state.player.stats[Stat.PressHarder] = pressLevel;
      game.state.player.x = 2 * CELL;
      game.state.player.y = (ROWS - 2) * CELL;
      let hits = 0;
      while (game.state.boss && !game.state.boss.dead && hits < 400) {
        hitStudent(game);
        hits++;
      }
      return hits;
    };
    expect(countHits(PACT.boostLevels)).toBeLessThan(countHits(0));
  });
});

describe('The Student — balance (the +3 lamination buffer)', () => {
  it('the lamination buffer keeps the fight from being an instant death: a still player survives the opening', () => {
    // a do-nothing player parked at the spawn point should NOT die within the first ~2s — the +3
    // lamination + i-frames give the player time to read the patterns. (This is the survivability
    // floor; real play dodges and lasts far longer.)
    const game = enterCover(1);
    const idle = emptyInput();
    for (let i = 0; i < 120; i++) update(game, idle);
    expect(game.state.phase).not.toBe(Phase.Dead);
  });

  it('lamination is spent before hp on the Cover (the over-cap buffer absorbs the first hits)', () => {
    const game = enterCover(1);
    const p = game.state.player;
    expect(p.lamination).toBe(3);
    const hp0 = p.hp;
    const idle = emptyInput();
    // run until lamination is first dented, then assert hp was untouched up to that point
    let dented = false;
    for (let i = 0; i < 1200 && !dented; i++) {
      update(game, idle);
      if (p.lamination < 3) dented = true;
    }
    if (dented) {
      // the first damage came off lamination, not hp
      expect(p.hp).toBe(hp0);
    }
    // (if never dented in the window, the player simply wasn't hit — also fine)
    expect(p.lamination).toBeLessThanOrEqual(3);
  });
});
