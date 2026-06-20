import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, takeOffer } from './state';
import { PenId, RoomKind } from './types';

const COLS = 18;
const ROWS = 13;
const CELL = 44;

describe('pen loadout', () => {
  it('the run starts with exactly one pen (PENCIL)', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    expect(game.state.player.pens).toEqual([PenId.Pencil]);
    expect(game.state.player.gun).toBe(PenId.Pencil);
  });

  it('taking a pen offer fills the second slot, not replaces the first', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    takeOffer(game, { type: 'pen', pen: PenId.Scorch });
    expect(game.state.player.pens).toContain(PenId.Pencil);
    expect(game.state.player.pens).toContain(PenId.Scorch);
    expect(game.state.player.pens.length).toBe(2);
  });

  it('never offers a pen the player already holds', () => {
    const game = createGame(42, COLS, ROWS, CELL);
    // give the player both PENCIL and SCORCH
    game.state.player.pens = [PenId.Pencil, PenId.Scorch];
    // jump the cursor to a Barracks and load it
    const floor = game.state.dungeon.floors[0]!;
    const barracksIndex = floor.rooms.findIndex((r) => r.kind === RoomKind.Barracks);
    game.state.roomIndex = barracksIndex;
    loadCurrentRoom(game);
    for (const offer of game.state.offers) {
      if (offer.type === 'pen') {
        expect(offer.pen).not.toBe(PenId.Pencil);
        expect(offer.pen).not.toBe(PenId.Scorch);
      }
    }
  });

  it('offer resolution stays deterministic for the same seed + same owned pens', () => {
    const make = () => {
      const g = createGame(7, COLS, ROWS, CELL);
      g.state.player.pens = [PenId.Pencil, PenId.Scorch];
      const idx = g.state.dungeon.floors[0]!.rooms.findIndex((r) => r.kind === RoomKind.Barracks);
      g.state.roomIndex = idx;
      loadCurrentRoom(g);
      return g.state.offers;
    };
    expect(JSON.stringify(make())).toBe(JSON.stringify(make()));
  });
});
