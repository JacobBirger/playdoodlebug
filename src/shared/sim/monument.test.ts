/**
 * ENDGAME — THE MONUMENT (the Altar's angel aspect, Phase 2). Tests the wake mechanic (5 hits, no HP
 * damage while dormant), the spread-shot fight, the pencil-piece drop (no heal), assembling the full
 * pencil across two Altars, per-run reset, and that Press Harder speeds the kill.
 */
import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, restart, type Game } from './state';
import { monumentDormant } from './boss';
import { update } from './update';
import { emptyInput, BossKind, RoomKind, Stat, PenId, type Bullet } from './types';
import { MONUMENT, CELL, PACT } from './constants';

const COLS = 20;
const ROWS = 15;

/** Build a game and load its floor-`floor` Altar room (floors 0 & 2 carry one). */
const enterAltar = (seed: number, floor: number): Game => {
  const game = createGame(seed, COLS, ROWS, CELL);
  game.state.floor = floor;
  const rooms = game.state.dungeon.floors[floor]!.rooms;
  game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Altar);
  loadCurrentRoom(game);
  return game;
};

/** Fire one player bullet straight into the boss core this tick (used to wake/damage the Monument). */
const hitBossOnce = (game: Game): void => {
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

describe('The Monument — wake mechanic', () => {
  it('spawns dormant in the Altar with a wake counter and no HP bar yet', () => {
    const game = enterAltar(1, 0);
    const boss = game.state.boss!;
    expect(boss.kind).toBe(BossKind.Monument);
    expect(monumentDormant(boss)).toBe(true);
    expect(boss.stage).toBe(MONUMENT.wakeHits);
  });

  it('takes MONUMENT.wakeHits shots to wake — and NO hp damage while dormant', () => {
    const game = enterAltar(1, 0);
    const boss = game.state.boss!;
    for (let i = 0; i < MONUMENT.wakeHits; i++) {
      expect(monumentDormant(boss)).toBe(true);
      expect(boss.hp).toBe(MONUMENT.hp); // dormant: hits rouse, they don't damage
      hitBossOnce(game);
    }
    expect(monumentDormant(boss)).toBe(false); // awake after the required hits
    expect(boss.stage).toBe(0);
    expect(boss.hp).toBe(MONUMENT.hp); // still full hp — waking dealt none
  });

  it('a dormant Monument deals no contact damage (it is an inert statue)', () => {
    const game = enterAltar(1, 0);
    const s = game.state;
    s.player.x = s.boss!.x;
    s.player.y = s.boss!.y; // stand right on the statue
    const hp0 = s.player.hp;
    for (let i = 0; i < 10; i++) update(game, emptyInput());
    expect(s.player.hp).toBe(hp0);
  });
});

describe('The Monument — the fight & the pencil', () => {
  /** Walk the player onto a dropped pencil piece and step a tick so it's banked into pencilPieces. */
  const collectPencil = (game: Game): void => {
    const drop = game.state.pencilDrops[0];
    if (!drop) return;
    game.state.player.x = drop.x;
    game.state.player.y = drop.y;
    update(game, emptyInput());
  };

  /** Wake the Monument, kill it, then WALK OVER the dropped pencil piece to collect it. */
  const wakeAndKill = (game: Game): void => {
    for (let i = 0; i < MONUMENT.wakeHits; i++) hitBossOnce(game);
    // park the player away so the awake Monument's drift/contact doesn't interfere with the kill
    game.state.player.x = 2 * CELL;
    game.state.player.y = (ROWS - 2) * CELL;
    let guard = 0;
    while (game.state.boss && !game.state.boss.dead && guard++ < 200) hitBossOnce(game);
    collectPencil(game); // the piece is now a physical pickup — grab it
  };

  it('on death it DROPS a physical pencil piece (not banked until picked up) — NO heal', () => {
    const game = enterAltar(1, 0);
    const s = game.state;
    expect(s.pencilPieces).toBe(0);
    for (let i = 0; i < MONUMENT.wakeHits; i++) hitBossOnce(game);
    s.player.x = 2 * CELL;
    s.player.y = (ROWS - 2) * CELL;
    let guard = 0;
    while (s.boss && !s.boss.dead && guard++ < 200) hitBossOnce(game);
    expect(s.boss!.dead).toBe(true);
    // the piece is on the ground, NOT yet in the wallet — the player parked away from it
    expect(s.pencilDrops.length).toBe(1);
    expect(s.pencilPieces).toBe(0);
    expect(s.healthDrops.length).toBe(0); // the Monument drops NO heal
    // walk onto it → it banks
    game.state.player.x = s.pencilDrops[0]!.x;
    game.state.player.y = s.pencilDrops[0]!.y;
    update(game, emptyInput());
    expect(s.pencilPieces).toBe(1);
    expect(s.pencilDrops.length).toBe(0);
  });

  it('clearing both Altars assembles the full pencil (2 pieces)', () => {
    // first Altar (floor 0)
    const game = enterAltar(1, 0);
    wakeAndKill(game);
    expect(game.state.pencilPieces).toBe(1);
    // carry pencil state to the second Altar (floor 2) of the SAME run/seed
    const pieces = game.state.pencilPieces;
    game.state.floor = 2;
    const rooms = game.state.dungeon.floors[2]!.rooms;
    game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Altar);
    loadCurrentRoom(game);
    game.state.pencilPieces = pieces; // (loadCurrentRoom doesn't touch run-scoped pencil state)
    wakeAndKill(game);
    expect(game.state.pencilPieces).toBe(2); // the full pencil
  });

  it('pencil pieces reset to 0 on restart (run-scoped, never persisted)', () => {
    const game = enterAltar(1, 0);
    wakeAndKill(game);
    expect(game.state.pencilPieces).toBe(1);
    restart(game);
    expect(game.state.pencilPieces).toBe(0);
  });
});

describe('The Monument — Press Harder applies (it is a boss)', () => {
  it('with Press Harder, fewer hits are needed to kill it once awake', () => {
    const countKillHits = (pressLevel: number): number => {
      const game = enterAltar(1, 0);
      const s = game.state;
      s.player.stats[Stat.PressHarder] = pressLevel;
      for (let i = 0; i < MONUMENT.wakeHits; i++) hitBossOnce(game); // wake (unaffected by Press Harder)
      s.player.x = 2 * CELL;
      s.player.y = (ROWS - 2) * CELL;
      let hits = 0;
      while (s.boss && !s.boss.dead && hits < 200) {
        hitBossOnce(game);
        hits++;
      }
      return hits;
    };
    const plain = countKillHits(0);
    const pressed = countKillHits(PACT.boostLevels);
    expect(pressed).toBeLessThan(plain); // the damage-up makes the Monument fight faster
  });
});

describe('The Monument — skipping it', () => {
  it('while dormant the Altar is already clear: a tear opens so you can leave without fighting', () => {
    const game = enterAltar(1, 0);
    const idle = emptyInput();
    update(game, idle); // a single tick is enough for the exit to be placed (no foes, statue dormant)
    expect(monumentDormant(game.state.boss!)).toBe(true);
    expect(game.state.exit).not.toBeNull();
  });

  it('leaving a dormant Monument via the tear skips it — no pencil piece, no kill', () => {
    const game = enterAltar(1, 0);
    const idle = emptyInput();
    update(game, idle);
    expect(game.state.pencilPieces).toBe(0);
    // walk into the tear without ever waking the statue
    game.state.player.x = game.state.exit!.x;
    game.state.player.y = game.state.exit!.y;
    update(game, idle);
    expect(game.state.pencilPieces).toBe(0); // skipped — no piece earned
    expect(game.state.roomKind).not.toBe(RoomKind.Altar); // advanced past the Altar
  });

  it('once woken, the Monument is a real boss — but the tear placed while dormant lets you still bail', () => {
    const game = enterAltar(1, 0);
    update(game, emptyInput());
    const exit = game.state.exit!; // tear is up from the dormant state
    for (let i = 0; i < MONUMENT.wakeHits; i++) hitBossOnce(game); // wake it
    expect(monumentDormant(game.state.boss!)).toBe(false);
    // the player can still leave via the already-open tear (bailing out of the fight)
    game.state.player.x = exit.x;
    game.state.player.y = exit.y;
    update(game, emptyInput());
    expect(game.state.pencilPieces).toBe(0); // bailed — didn't finish the fight
  });
});
