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
  STAT_IDS,
  emptyStyle,
  type Dungeon,
  type GameState,
  type Offer,
} from './types';
import { PLAYER, FLOOR_INTRO_FRAMES, PENCIL_CLIP_BASE } from './constants';
import { generateDungeon } from './gen';
import { buildRoom, clearPocket } from './world';
import { spawnFoes, foeCount } from './foes';
import { spawnBoss } from './boss';
import { stampSerializedRoom } from './ugc';

/** A community room available to inject: its author + serialized tiles. */
export type PoolRoom = { author: string; data: string };

export type Game = {
  state: GameState;
  rng: Rng;
  /** approved community rooms eligible for injection into enemy slots (design §10B) */
  pool: PoolRoom[];
  /** when set, the game is a single-room sandbox testing this authored room (editor preview) */
  testRoom?: string;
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
  pens: [PenId.Pencil] as PenId[], // start with one pen; gain a second from a Barracks
  fireCd: 0,
  ammo: PENCIL_CLIP_BASE, // PENCIL starts with a full clip
  reload: 0,
  stats: [0, 0, 0, 0, 0, 0, 0],
  glue: 0,
});

const OFFERABLE_PENS: readonly PenId[] = [PenId.Scorch, PenId.InkBlot, PenId.Eraser];

/**
 * Adjust a Barracks' planned offers to the player's current loadout: any pen the player ALREADY
 * holds is swapped for an unowned pen (or a fresh stat if every pen is owned). Deterministic from the
 * room rng, so two clients with the same seed AND the same prior picks see the same notes — but a
 * pen you took earlier never shows up again. (Fixes "offered SCORCH after I already took SCORCH".)
 */
const resolveOffers = (planned: Offer[], owned: PenId[], rng: Rng): Offer[] => {
  const taken = new Set(owned);
  return planned.map((o) => {
    if (o.type !== 'pen' || !taken.has(o.pen)) {
      if (o.type === 'pen') taken.add(o.pen);
      return o;
    }
    const unowned = OFFERABLE_PENS.filter((p) => !taken.has(p));
    if (unowned.length > 0) {
      const pen = rng.pick(unowned);
      taken.add(pen);
      return { type: 'pen', pen };
    }
    // all pens owned — fall back to a stat
    return { type: 'stat', stat: rng.pick(STAT_IDS) };
  });
};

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
  s.boss = null;
  s.roomAuthor = null;
  s.authoredTear = null;
  s.player.glue = 0;

  // sandbox: every room is the author's room (re-stamped on clear) so they can keep testing it
  if (game.testRoom) {
    stampSerializedRoom(s, game.testRoom, 'you', game.rng);
    s.phase = Phase.Playing;
    return;
  }

  buildRoom(s, game.rng, s.surface);

  if (plan.kind === RoomKind.Barracks) {
    s.offers = resolveOffers(plan.offers ?? [], s.player.pens, game.rng);
    s.foes = [];
    s.phase = Phase.Barracks;
  } else if (plan.kind === RoomKind.Boss) {
    spawnBoss(s, s.floor);
    // stand the player down in the lower arena, a safe gap from the boss, so the fight opens with
    // room to read it (bosses sit in the upper third). buildRoom put the player at centre.
    s.player.x = (s.cols / 2) * s.cell;
    s.player.y = (s.rows - 2.5) * s.cell;
    clearPocket(s, s.player.x, s.player.y, 1); // never spawn inside a wall
    s.phase = Phase.Playing;
  } else {
    // Enemy room: deterministically maybe swap in a community-authored room (design §10B).
    // Never on floor 1 room 1 (keep the opening clean), ~35% chance elsewhere when a pool exists.
    const eligible = game.pool.length > 0 && !(s.floor === 0 && s.roomIndex === 0);
    if (eligible && game.rng.next() < 0.35) {
      const picked = game.pool[game.rng.int(game.pool.length)]!;
      stampSerializedRoom(s, picked.data, picked.author, game.rng);
    } else {
      spawnFoes(s, game.rng, s.floor, foeCount(s.floor, s.roomIndex));
    }
    s.phase = Phase.Playing;
  }
};

/**
 * A self-contained sandbox for testing an authored room before submitting it (design §10B editor).
 * Reuses the full sim, but every room IS the author's room — clearing it just re-stamps it, so the
 * author can keep playing/iterating. `testRoom` on the Game flags this mode for the room loader.
 */
export const createTestGame = (
  data: string,
  cols: number,
  rows: number,
  cell: number
): Game => {
  const game = createGame(0x7e57, cols, rows, cell);
  game.testRoom = data;
  stampSerializedRoom(game.state, data, 'you', game.rng);
  game.state.phase = Phase.Playing;
  return game;
};

export const createGame = (
  seed: number,
  cols: number,
  rows: number,
  cell: number,
  pool: PoolRoom[] = []
): Game => {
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
    boss: null,
    flames: [],
    inkPools: [],
    parts: [],
    exit: null,
    authoredTear: null,
    offers: [],
    depth: 0,
    phase: Phase.Playing,
    floorIntro: FLOOR_INTRO_FRAMES,
    style: emptyStyle(),
    roomAuthor: null,
    tick: 0,
  };
  const game: Game = { state, rng: makeRng(seed), pool };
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
  const p = game.state.player;
  if (offer.type === 'stat') {
    p.stats[offer.stat] = (p.stats[offer.stat] ?? 0) + 1;
  } else if (!p.pens.includes(offer.pen)) {
    if (p.pens.length < 2) {
      // gain your second pen
      p.pens.push(offer.pen);
    } else {
      // already holding two: swap the new one into the inactive slot (deliberate loadout choice)
      const inactive = p.gun === p.pens[0] ? 1 : 0;
      p.pens[inactive] = offer.pen;
    }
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
  s.style = emptyStyle();
  s.tick = 0;
  s.player = freshPlayer(s.cell, s.cols, s.rows);
  loadCurrentRoom(game);
};
