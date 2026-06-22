import { describe, expect, it } from 'vitest';
import { createGame, loadCurrentRoom, takeOffer, dropPendingPen, MAX_PENS } from './state';
import { update } from './update';
import { emptyInput, Phase, PenId, RoomKind } from './types';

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

  it('carries up to three pens (MAX_PENS = 3)', () => {
    expect(MAX_PENS).toBe(3);
    const game = createGame(1, COLS, ROWS, CELL);
    takeOffer(game, { type: 'pen', pen: PenId.Scorch });
    takeOffer(game, { type: 'pen', pen: PenId.InkBlot });
    expect(game.state.player.pens.length).toBe(3);
    expect(game.state.player.pens).toEqual([PenId.Pencil, PenId.Scorch, PenId.InkBlot]);
  });

  it('Q cycles through all three pens in order', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    game.state.player.pens = [PenId.Pencil, PenId.Scorch, PenId.InkBlot];
    game.state.player.gun = PenId.Pencil;
    const swap = { ...emptyInput(), swap: true };
    update(game, swap);
    expect(game.state.player.gun).toBe(PenId.Scorch);
    update(game, swap);
    expect(game.state.player.gun).toBe(PenId.InkBlot);
    update(game, swap);
    expect(game.state.player.gun).toBe(PenId.Pencil); // wrapped around
  });

  it('a 4th pen offer asks which to drop, then replaces the chosen slot', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    game.state.player.pens = [PenId.Pencil, PenId.Scorch, PenId.InkBlot];
    game.state.player.gun = PenId.Pencil;
    game.state.phase = Phase.Barracks;
    // take the 4th (ERASER): should NOT advance — it stashes a pending pen and waits for a drop pick
    takeOffer(game, { type: 'pen', pen: PenId.Eraser });
    expect(game.state.pendingPen).toBe(PenId.Eraser);
    expect(game.state.phase).toBe(Phase.Barracks); // still choosing
    expect(game.state.player.pens.length).toBe(3);
    // drop slot 2 (the InkBlot) for the Eraser
    dropPendingPen(game, 1);
    expect(game.state.pendingPen).toBeNull();
    expect(game.state.player.pens).toEqual([PenId.Pencil, PenId.Eraser, PenId.InkBlot]);
    expect(game.state.player.pens.length).toBe(3);
  });

  it('dropping the ACTIVE pen makes the incoming pen active', () => {
    const game = createGame(1, COLS, ROWS, CELL);
    game.state.player.pens = [PenId.Pencil, PenId.Scorch, PenId.InkBlot];
    game.state.player.gun = PenId.Scorch; // active is slot 1
    game.state.phase = Phase.Barracks;
    takeOffer(game, { type: 'pen', pen: PenId.Eraser });
    dropPendingPen(game, 1); // drop the active Scorch
    expect(game.state.player.gun).toBe(PenId.Eraser);
    expect(game.state.player.pens).toContain(PenId.Eraser);
    expect(game.state.player.pens).not.toContain(PenId.Scorch);
  });
});
