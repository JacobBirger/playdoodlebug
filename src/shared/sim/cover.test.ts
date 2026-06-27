/**
 * ENDGAME — THE COVER gate + entry (Phase 3). Tests the pencil gate after Boss 4 (sealed without the
 * full pencil → Won; open with it → the Cover room), the +3 over-cap lamination granted on entry, and
 * that lamination absorbs hits before hp (popping first).
 */
import { describe, expect, it } from 'vitest';
import {
  createGame,
  loadCurrentRoom,
  advanceRoom,
  hasFullPencil,
  exitLeadsToCover,
  PENCIL_COMPLETE,
  type Game,
} from './state';
import { hurtPlayer } from './world';
import { update } from './update';
import { emptyInput, RoomKind, Phase } from './types';
import { FLOOR_COUNT } from './gen';
import { CELL, LAMINATION_LAYERS, PLAYER } from './constants';

const COLS = 20;
const ROWS = 15;
const LAST = FLOOR_COUNT - 1;

/** Build a game parked in the floor-3 BOSS room (the room whose tear leads to the Cover). */
const enterLastBoss = (seed: number): Game => {
  const game = createGame(seed, COLS, ROWS, CELL);
  game.state.floor = LAST;
  const rooms = game.state.dungeon.floors[LAST]!.rooms;
  game.state.roomIndex = rooms.findIndex((r) => r.kind === RoomKind.Boss);
  loadCurrentRoom(game);
  return game;
};

describe('The Cover gate', () => {
  it("the post-Boss-4 tear leads to the Cover, and is sealed without the full pencil", () => {
    const game = enterLastBoss(1);
    expect(exitLeadsToCover(game.state)).toBe(true);
    expect(hasFullPencil(game.state)).toBe(false); // no Monuments cleared in this constructed run
  });

  it('without the full pencil, clearing Boss 4 ends the run at Won (the Cover stays sealed)', () => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = 0;
    advanceRoom(game); // walking the boss-room tear
    expect(game.state.phase).toBe(Phase.Won);
    expect(game.state.reachedCover).toBe(false);
    expect(game.state.roomKind).not.toBe(RoomKind.Cover);
  });

  it('with the full pencil, the tear opens into the Cover room', () => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = PENCIL_COMPLETE; // both Monuments cleared
    advanceRoom(game);
    expect(game.state.phase).toBe(Phase.Playing);
    expect(game.state.roomKind).toBe(RoomKind.Cover);
    expect(game.state.reachedCover).toBe(true);
  });
});

describe('The Cover — lamination', () => {
  const enterCover = (): Game => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = PENCIL_COMPLETE;
    advanceRoom(game);
    return game;
  };

  it('grants +LAMINATION_LAYERS over-cap on entry, regardless of hp', () => {
    const game = enterCover();
    expect(game.state.roomKind).toBe(RoomKind.Cover);
    expect(game.state.player.lamination).toBe(LAMINATION_LAYERS);
    // hp itself is untouched (lamination sits ABOVE the cap)
    expect(game.state.player.hp).toBeLessThanOrEqual(PLAYER.startHp);
  });

  it('lamination absorbs hits BEFORE hp, and pops first', () => {
    const game = enterCover();
    const p = game.state.player;
    const hp0 = p.hp;
    // first LAMINATION_LAYERS hits eat lamination, not hp
    for (let i = LAMINATION_LAYERS; i > 0; i--) {
      p.inv = 0; // clear i-frames so the hit lands
      hurtPlayer(p);
      expect(p.lamination).toBe(i - 1);
      expect(p.hp).toBe(hp0);
    }
    // the next hit finally costs hp
    p.inv = 0;
    hurtPlayer(p);
    expect(p.lamination).toBe(0);
    expect(p.hp).toBe(hp0 - 1);
  });

  it('lamination resets to 0 on a fresh run (run-scoped, never persisted)', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    expect(game.state.player.lamination).toBe(0);
  });
});

describe('The Cover — skipping it with the pencil', () => {
  it('after Boss 4 with the pencil, a SECOND "finish" tear is offered alongside the Cover tear', () => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = PENCIL_COMPLETE;
    update(game, emptyInput()); // clears the room → places both tears
    expect(game.state.exit).not.toBeNull(); // the Cover tear
    expect(game.state.finishExit).not.toBeNull(); // the decline/finish tear
  });

  it('walking the finish tear ends the run at Won WITHOUT entering the Cover (declines the Student)', () => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = PENCIL_COMPLETE;
    update(game, emptyInput());
    const fin = game.state.finishExit!;
    game.state.player.x = fin.x;
    game.state.player.y = fin.y;
    update(game, emptyInput());
    expect(game.state.phase).toBe(Phase.Won);
    expect(game.state.reachedCover).toBe(false); // never set foot on the Cover
    expect(game.state.roomKind).not.toBe(RoomKind.Cover);
  });

  it('without the pencil there is no finish tear (only the sealed Cover tear)', () => {
    const game = enterLastBoss(1);
    game.state.boss!.dead = true;
    game.state.pencilPieces = 0;
    update(game, emptyInput());
    expect(game.state.finishExit).toBeNull();
  });
});
