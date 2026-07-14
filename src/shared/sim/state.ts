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
  Mode,
  Stat,
  STAT_IDS,
  emptyStyle,
  type Dungeon,
  type GameState,
  type ModeId,
  type Offer,
  type PactOffer,
} from './types';
import {
  PLAYER,
  FLOOR_INTRO_FRAMES,
  ROOM_FREEZE_FRAMES,
  PENCIL_CLIP_BASE,
  PACT,
  LAMINATION_LAYERS,
  COVER_SURFACE,
  SCORCH,
  clipSize,
  usesMagazine,
} from './constants';
import { generateDungeon, buildInfiniteSection } from './gen';
import { buildRoom, clearPocket } from './world';
import { spawnFoes, floorBudget, infiniteBudget } from './foes';
import { spawnBoss, spawnMonument, spawnStudent } from './boss';
import { stampSerializedRoom } from './ugc';
import { roomFloor } from '../room';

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
  stats: [0, 0, 0, 0, 0, 0, 0, 0], // one slot per Stat id (incl. PressHarder at 7)
  glue: 0,
  fuel: SCORCH.fuelMax, // SCORCH starts with a full tank
  fuelLock: false,
  pvx: 0,
  pvy: 0,
  lamination: 0, // over-cap layers; only ever set on entering The Cover
});

const OFFERABLE_PENS: readonly PenId[] = [PenId.Scorch, PenId.InkBlot, PenId.Eraser, PenId.Laser];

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

/** Is this floor the LAST Altar of a Daily run? (Altars are on floors 0 & 2; floor 2 is the last.) */
const isLastAltarFloor = (floor: number): boolean => floor === 2;

/**
 * Resolve an Altar's Red-Pen Pact offers, enforcing the Press-Harder guarantee deterministically:
 * Press Harder must be OFFERED at least once across a run's two Altars. If this is the last Altar and
 * it still hasn't been offered (`pressHarderOffered` false) and isn't already in this pool, force it
 * in — replacing the LAST non-Press-Harder slot (stable, deterministic). The roll itself came from
 * the seed (gen.ts), so two clients on the same seed + same prior picks resolve identically.
 */
export const resolvePactOffers = (
  planned: PactOffer[],
  pressHarderOffered: boolean,
  floor: number
): PactOffer[] => {
  const offers = planned.map((o) => ({ ...o }));
  const hasPressHarder = offers.some((o) => o.stat === Stat.PressHarder);
  if (!hasPressHarder && !pressHarderOffered && isLastAltarFloor(floor)) {
    // force it into the last replaceable slot
    for (let i = offers.length - 1; i >= 0; i--) {
      if (offers[i]!.stat !== Stat.PressHarder) {
        offers[i] = { stat: Stat.PressHarder, levels: PACT.boostLevels };
        break;
      }
    }
  }
  return offers;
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
  // INFINITE: each room can override the surface (stages drawn from any area); Daily uses the floor's.
  s.surface = plan.surface ?? floor.surface;
  s.roomKind = plan.kind;

  // isolate this room's randomness from a stable sub-seed
  game.rng = makeRng(plan.seed >>> 0);

  s.bullets = [];
  s.spawnQueue = [];
  s.flames = [];
  s.inkPools = [];
  s.parts = [];
  s.inkDrops = []; // run totals (inkCollected/killsByFloor) persist; in-flight drops don't cross rooms
  s.healthDrops = []; // boss health pickups don't carry into the next room
  s.pencilDrops = []; // an uncollected Monument pencil piece doesn't carry over (grab it before the tear)
  s.laser = null;
  s.offers = [];
  s.pactOffers = [];
  s.pendingPen = null;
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

  if (plan.kind === RoomKind.Barracks || plan.kind === RoomKind.Item) {
    // Barracks (Daily) and Item (Infinite) both gate on a one-of-three pick; the offers differ.
    s.offers = resolveOffers(plan.offers ?? [], s.player.pens, game.rng);
    s.foes = [];
    s.phase = Phase.Barracks;
  } else if (plan.kind === RoomKind.Altar) {
    // ENDGAME: the Altar (after Boss 1 & 3) holds BOTH aspects side by side. Resolve the Red-Pen Pact
    // offers (enforcing the Press-Harder guarantee) and mark whether Press Harder was offered here so
    // the second Altar can honour the ≥1/run promise. The Pact is a Playing-phase overlay (pick 1/2/3
    // to take one, costing a heart — optional). The angel aspect, THE MONUMENT, is spawned as a boss:
    // the room only "clears" (and the tear opens) once it's woken and beaten. Taking Press Harder
    // before waking it is allowed — that order/tension is meant to emerge, not be scripted.
    s.pactOffers = resolvePactOffers(plan.pactOffers ?? [], s.pressHarderOffered, s.floor);
    if (s.pactOffers.some((o) => o.stat === Stat.PressHarder)) s.pressHarderOffered = true;
    spawnMonument(s, game.rng);
    // stand the player down in the lower arena (like a boss room) so the Monument reads on entry.
    s.player.x = (s.cols / 2) * s.cell;
    s.player.y = (s.rows - 2.5) * s.cell;
    clearPocket(s, s.player.x, s.player.y, 1);
    s.phase = Phase.Playing;
  } else if (plan.kind === RoomKind.Cover) {
    // ENDGAME: THE COVER — the secret true-final room (entered only with the full pencil; the gate
    // lives in advanceRoom). On entry the player is LAMINATED: +LAMINATION_LAYERS over-cap layers,
    // regardless of current/max hp (the only place hp representation exceeds the cap). Mark
    // reachedCover (sim-derived → the server re-sim reproduces it; the badge's trust anchor).
    s.reachedCover = true;
    s.player.lamination = LAMINATION_LAYERS;
    // THE STUDENT — the secret true-final boss (a pure bullet-hell, no adds). Beating it clears the
    // Cover → Won (the secret ending). The lamination buffer + a likely Press-Harder build are what
    // make the fight survivable.
    spawnStudent(s);
    s.player.x = (s.cols / 2) * s.cell;
    s.player.y = (s.rows - 2.5) * s.cell;
    clearPocket(s, s.player.x, s.player.y, 1);
    s.phase = Phase.Playing;
  } else if (plan.kind === RoomKind.Boss) {
    // INFINITE bosses are drawn from any area; Daily bosses key off the current floor.
    spawnBoss(s, plan.bossFloor ?? s.floor, game.rng, plan.difficulty ?? 0);
    // stand the player down in the lower arena, a safe gap from the boss, so the fight opens with
    // room to read it (bosses sit in the upper third). buildRoom put the player at centre.
    s.player.x = (s.cols / 2) * s.cell;
    s.player.y = (s.rows - 2.5) * s.cell;
    clearPocket(s, s.player.x, s.player.y, 1); // never spawn inside a wall
    s.phase = Phase.Playing;
  } else if (s.mode === Mode.Infinite) {
    // INFINITE enemy stage: full enemy roster, escalating DIFFICULTY by section. (No community injection.)
    spawnFoes(s, game.rng, 3, infiniteBudget(plan.difficulty ?? 0, game.rng));
    s.phase = Phase.Playing;
  } else {
    // Daily enemy room: deterministically maybe swap in a community-authored room (design §10B).
    // Never on floor 1 room 1 (keep the opening clean), ~35% chance elsewhere when a pool exists.
    // A community room only injects on the AREA (floor) it was authored for, so its enemies always
    // fit the page they appear on.
    const forThisFloor = game.pool.filter((r) => roomFloor(r.data) === s.floor);
    const eligible = forThisFloor.length > 0 && !(s.floor === 0 && s.roomIndex === 0);
    if (eligible && game.rng.next() < 0.35) {
      const picked = forThisFloor[game.rng.int(forThisFloor.length)]!;
      stampSerializedRoom(s, picked.data, picked.author, game.rng);
    } else {
      spawnFoes(s, game.rng, s.floor, floorBudget(s.floor, game.rng));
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
  pool: PoolRoom[] = [],
  mode: ModeId = Mode.Daily
): Game => {
  // Daily: the fixed 4-page dungeon. Infinite: start with just section 0; more are appended on advance.
  // CoverTest (TEMPORARY): a single Cover room — drop straight onto The Cover vs. the Student.
  const dungeon: Dungeon =
    mode === Mode.Infinite
      ? { seed, floors: [buildInfiniteSection((seed ^ 0x9e3779b1) >>> 0, 0)] }
      : mode === Mode.CoverTest
        ? { seed, floors: [{ surface: COVER_SURFACE, rooms: [{ kind: RoomKind.Cover, seed, surface: COVER_SURFACE }] }] }
        : generateDungeon(seed);
  const state: GameState = {
    seed,
    mode,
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
    spawnQueue: [],
    boss: null,
    flames: [],
    inkPools: [],
    parts: [],
    inkDrops: [],
    healthDrops: [],
    pencilDrops: [],
    inkCollected: 0,
    killsByFloor: [],
    bossKillsByFloor: [],
    exit: null,
    finishExit: null,
    authoredTear: null,
    offers: [],
    pactOffers: [],
    pactsTaken: 0,
    pressHarderOffered: false,
    pencilPieces: 0,
    reachedCover: false,
    pendingPen: null,
    laser: null,
    depth: 0,
    phase: Phase.Playing,
    floorIntro: FLOOR_INTRO_FRAMES,
    roomFreeze: 0, // set per room in loadCurrentRoom (called just below)
    style: emptyStyle(),
    roomAuthor: null,
    tick: 0,
  };
  const game: Game = { state, rng: makeRng(seed), pool };
  loadCurrentRoom(game);
  return game;
};

/** The full pencil (both Altar Monuments cleared) is the key that opens the Cover tear. */
export const PENCIL_COMPLETE = 2;
export const hasFullPencil = (s: GameState): boolean => s.pencilPieces >= PENCIL_COMPLETE;

/** Does the current room's exit lead to The Cover? (i.e. the NEXT room is the Cover — the post-Boss-4
 *  tear.) The renderer reads this to draw the Cover tear open (with the pencil) or sealed (without). */
export const exitLeadsToCover = (s: GameState): boolean =>
  s.dungeon.floors[s.floor]?.rooms[s.roomIndex + 1]?.kind === RoomKind.Cover;

/** Advance the cursor to the next room / floor, or (Daily) declare the run won. */
export const advanceRoom = (game: Game): void => {
  const s = game.state;
  const floor = s.dungeon.floors[s.floor]!;
  const prevKind = floor.rooms[s.roomIndex]!.kind;
  if (prevKind === RoomKind.Enemy) s.depth++;

  // ENDGAME: the Cover tear (after Boss 4) opens ONLY with the full pencil. If the next room is the
  // Cover and the player doesn't hold the pencil, the run ends at the normal Won instead of entering
  // it — the tear was rendered sealed/locked. (Clearing the Cover itself also ends the run as Won.)
  const next = floor.rooms[s.roomIndex + 1];
  if (next?.kind === RoomKind.Cover && !hasFullPencil(s)) {
    s.phase = Phase.Won;
    return;
  }
  if (prevKind === RoomKind.Cover) {
    // beat The Student — the secret true ending. (Win flagged; Phase 4 builds the fight, Phase 5 the
    // score/badge. reachedCover lives on the run state, set on entry — see loadCurrentRoom.)
    s.phase = Phase.Won;
    return;
  }

  if (s.roomIndex + 1 < floor.rooms.length) {
    s.roomIndex++;
  } else if (s.mode === Mode.Infinite) {
    // INFINITE NOTEBOOK: there's no end. Generate the next section on demand and step into it. Each
    // section is harder (its difficulty index = the new floor number). The run only ends on death.
    const nextSection = s.floor + 1;
    s.dungeon.floors.push(
      buildInfiniteSection((s.seed ^ (nextSection * 0x9e3779b1)) >>> 0, nextSection)
    );
    s.floor = nextSection;
    s.roomIndex = 0;
    s.floorIntro = FLOOR_INTRO_FRAMES; // announce the new section
  } else if (s.floor + 1 < s.dungeon.floors.length) {
    s.floor++;
    s.roomIndex = 0;
    s.floorIntro = FLOOR_INTRO_FRAMES; // announce the new page
  } else {
    s.phase = Phase.Won;
    return;
  }
  loadCurrentRoom(game);
  // hold the new room still for a beat (~1s) so the player can read it after stepping through the tear
  // before anything moves — the player can't act and no enemy/boss/bullet updates (see update.ts). Armed
  // ONLY here (a real room advance): the run's FIRST room isn't reached through a tear, so it's live at once.
  s.roomFreeze = ROOM_FREEZE_FRAMES;
};

/** Most pens the player can carry at once (Q cycles through them). */
export const MAX_PENS = 3;

/**
 * Apply a Barracks offer. Stat / duplicate / room-for-it pens resolve immediately and we leave the
 * Barracks. Taking a NEW pen while already holding the max stashes it as `pendingPen` and KEEPS us in
 * the Barracks so the player can choose which held pen to drop (see dropPendingPen).
 */
export const takeOffer = (game: Game, offer: Offer): void => {
  const s = game.state;
  const p = s.player;
  if (offer.type === 'heal') {
    p.hp = Math.min(PLAYER.startHp, p.hp + 1); // regen 1, capped at the max (5)
  } else if (offer.type === 'stat') {
    p.stats[offer.stat] = (p.stats[offer.stat] ?? 0) + 1;
  } else if (!p.pens.includes(offer.pen)) {
    if (p.pens.length < MAX_PENS) {
      p.pens.push(offer.pen); // room to spare — just gain it
    } else {
      // full loadout: ask which pen to discard. Stay in the Barracks for the follow-up pick.
      s.pendingPen = offer.pen;
      return;
    }
  }
  advanceRoom(game);
};

/** ENDGAME — can the player currently accept a Red-Pen Pact? The Pact can NEVER take the player
 *  below 1 heart, so it's unavailable at 1 hp (the offer is greyed/declined). */
export const canTakePact = (game: Game): boolean => game.state.player.hp > PACT.heartCost;

/**
 * ENDGAME — accept a Red-Pen Pact boost (index into `pactOffers`). Applies the (large) stat boost
 * and pays the heart cost (a red strikethrough; recoverable like normal damage). Hard rule: never
 * drops below 1 heart — a no-op if the player can't afford it. The Pact is optional, so taking one
 * does NOT auto-advance: the player may stack nothing/everything and then leave via the tear.
 */
export const takePact = (game: Game, index: number): void => {
  const s = game.state;
  const p = s.player;
  const offer = s.pactOffers[index];
  if (!offer || !canTakePact(game)) return;
  p.stats[offer.stat] = (p.stats[offer.stat] ?? 0) + offer.levels;
  p.hp -= PACT.heartCost; // the red strikethrough (gated >1 above, so never below 1)
  s.pactsTaken++;
  // one Pact per Altar visit: consume the offers so it can't be taken twice
  s.pactOffers = [];
};

/**
 * Resolve a pending 4th-pen choice: replace the held pen at `slot` (0-based) with the pending pen,
 * keeping it active if you dropped the active one, then leave the Barracks.
 */
export const dropPendingPen = (game: Game, slot: number): void => {
  const s = game.state;
  const p = s.player;
  if (s.pendingPen === null || slot < 0 || slot >= p.pens.length) return;
  const wasActive = p.pens[slot] === p.gun;
  p.pens[slot] = s.pendingPen;
  if (wasActive) {
    // the active pen changed — come up with a fresh clip so the old pen's ammo doesn't carry over
    p.gun = s.pendingPen;
    p.reload = 0;
    if (usesMagazine(p.gun)) p.ammo = clipSize(p.gun, p.stats[Stat.ClipSize] ?? 0);
  }
  s.pendingPen = null;
  advanceRoom(game);
};

/** Restart the run from the very beginning with the same seed (used on death). */
export const restart = (game: Game): void => {
  const s = game.state;
  s.floor = 0;
  s.roomIndex = 0;
  s.depth = 0;
  s.floorIntro = FLOOR_INTRO_FRAMES;
  s.roomFreeze = 0; // the start room isn't reached through a tear — it's live immediately (like a fresh run)
  s.style = emptyStyle();
  s.tick = 0;
  // a fresh run earns ink from scratch — clear the tallies and any in-flight drops
  s.inkDrops = [];
  s.inkCollected = 0;
  s.killsByFloor = [];
  s.bossKillsByFloor = [];
  // ENDGAME run-scoped state resets with the run (Pact picks, the guarantee, pencil pieces)
  s.pactOffers = [];
  s.pactsTaken = 0;
  s.pressHarderOffered = false;
  s.pencilPieces = 0;
  s.reachedCover = false;
  // INFINITE: drop the appended sections and regenerate section 0, so a restart is a clean run.
  if (s.mode === Mode.Infinite) {
    s.dungeon = { seed: s.seed, floors: [buildInfiniteSection((s.seed ^ 0x9e3779b1) >>> 0, 0)] };
  }
  s.player = freshPlayer(s.cell, s.cols, s.rows);
  loadCurrentRoom(game);
};
