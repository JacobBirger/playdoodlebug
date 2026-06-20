/**
 * Game construction and dungeon flow. A Game bundles GameState with its own seeded Rng so the whole
 * simulation is reproducible from one seed. The run walks the pre-generated Dungeon: enemy rooms
 * gate on a clear (tear), Barracks present three sticky-notes, Boss rooms gate the floor.
 */
import { makeRng, type Rng } from './rng';
import {
  Phase,
  PenId,
  RoomKind,
  Stat,
  type Dungeon,
  type GameState,
  type Offer,
} from './types';
import { PLAYER, FLOOR_INTRO_FRAMES } from './constants';
import { generateDungeon } from './gen';
import { buildRoom } from './world';
import { spawnFoes, foeCount } from './foes';

export type Game = {
  state: GameState;
  rng: Rng;
};

const freshPlayer = (cell: number, cols: number, rows: number) => ({
  x: (cols / 2) * cell,
  y: (rows / 2) * cell,
  r: PLAYER.radius,
  ang: 0,
  tang: 0,
  hp: PLAYER.startHp,
  inv: 0,
  gun: PenId.Pencil,
  pens: [PenId.Pencil, PenId.Scorch] as [PenId, PenId],
  fireCd: 0,
  stats: [0, 0, 0, 0, 0],
  glue: 0,
});

/**
 * Load the room at the current (floor, roomIndex) cursor into the state: build its grid from the
 * room's sub-seed, set surface/kind, and spawn foes (enemy & boss rooms) or present offers
 * (Barracks). The game's main Rng is re-seeded per room so room contents are stable & isolated.
 */
export const loadCurrentRoom = (game: Game): void => {
  const s = game.state;
  const floor = s.dungeon.floors[s.floor]!;
  const plan = floor.rooms[s.roomIndex]!;
  s.surface = floor.surface;
  s.roomKind = plan.kind;

  // isolate this room's randomness from a stable sub-seed
  game.rng = makeRng(plan.seed >>> 0);

  s.bullets = [];
  s.flames = [];
  s.inkPools = [];
  s.parts = [];
  s.offers = [];
  s.player.glue = 0;

  buildRoom(s, game.rng, s.surface);

  if (plan.kind === RoomKind.Barracks) {
    s.offers = plan.offers ?? [];
    s.foes = [];
    s.phase = Phase.Barracks;
  } else if (plan.kind === RoomKind.Boss) {
    // Phase-2 placeholder: a small squad stands in for the boss (real bosses arrive in Phase 3).
    spawnFoes(s, game.rng, s.floor, 4 + s.floor);
    s.phase = Phase.Playing;
  } else {
    spawnFoes(s, game.rng, s.floor, foeCount(s.floor, s.roomIndex));
    s.phase = Phase.Playing;
  }
};

export const createGame = (seed: number, cols: number, rows: number, cell: number): Game => {
  const dungeon: Dungeon = generateDungeon(seed);
  const state: GameState = {
    seed,
    cols,
    rows,
    cell,
    dungeon,
    floor: 0,
    roomIndex: 0,
    surface: 0,
    roomKind: RoomKind.Enemy,
    grid: [],
    cardHp: {},
    fire: {},
    player: freshPlayer(cell, cols, rows),
    bullets: [],
    foes: [],
    flames: [],
    inkPools: [],
    parts: [],
    exit: null,
    offers: [],
    depth: 0,
    phase: Phase.Playing,
    floorIntro: FLOOR_INTRO_FRAMES,
    tick: 0,
  };
  const game: Game = { state, rng: makeRng(seed) };
  loadCurrentRoom(game);
  return game;
};

/** Advance the cursor to the next room / floor, or declare the run won. */
export const advanceRoom = (game: Game): void => {
  const s = game.state;
  const floor = s.dungeon.floors[s.floor]!;
  const prevKind = floor.rooms[s.roomIndex]!.kind;
  if (prevKind === RoomKind.Enemy) s.depth++;

  if (s.roomIndex + 1 < floor.rooms.length) {
    s.roomIndex++;
  } else if (s.floor + 1 < s.dungeon.floors.length) {
    s.floor++;
    s.roomIndex = 0;
    s.floorIntro = FLOOR_INTRO_FRAMES; // announce the new page
  } else {
    s.phase = Phase.Won;
    return;
  }
  loadCurrentRoom(game);
};

/** Apply a Barracks offer to the player, then advance out of the Barracks. */
export const takeOffer = (game: Game, offer: Offer): void => {
  const s = game.state;
  if (offer.type === 'stat') {
    s.player.stats[offer.stat] = (s.player.stats[offer.stat] ?? 0) + 1;
    if (offer.stat === Stat.Bounce) {
      // protractor also visibly tops up the equipped pencil's bounce at fire-time (read from stats)
    }
  } else {
    // gain a pen: replace the *inactive* slot so you keep a deliberate two-pen loadout
    const inactive = s.player.gun === s.player.pens[0] ? 1 : 0;
    s.player.pens[inactive] = offer.pen;
  }
  advanceRoom(game);
};

/** Restart the run from the very beginning with the same seed (used on death). */
export const restart = (game: Game): void => {
  const s = game.state;
  s.floor = 0;
  s.roomIndex = 0;
  s.depth = 0;
  s.floorIntro = FLOOR_INTRO_FRAMES;
  s.player = freshPlayer(s.cell, s.cols, s.rows);
  loadCurrentRoom(game);
};
