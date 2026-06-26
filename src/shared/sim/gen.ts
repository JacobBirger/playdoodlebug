/**
 * Seeded dungeon generation. Produces the WHOLE run up-front from a single seed so that two clients
 * with the same seed get byte-identical dungeons (the Daily Doodle promise, design §10A).
 *
 * Structure per the design (§5): 4 floors with 5 / 7 / 9 / 11 enemy rooms, each floor with one
 * Barracks (§9) before a Boss room that gates the next page. Each room carries its own sub-seed so
 * its grid + spawns can be built on demand without re-deriving the whole dungeon.
 */
import { makeRng, type Rng } from './rng';
import {
  PenId,
  RoomKind,
  Stat,
  STAT_IDS,
  PACT_STAT_IDS,
  type Dungeon,
  type FloorPlan,
  type Offer,
  type PactOffer,
  type RoomPlan,
} from './types';
import { PACT, COVER_SURFACE } from './constants';

/** Exact enemy-room ramp, design §5. Index = floor. */
export const ENEMY_ROOMS_PER_FLOOR = [5, 7, 9, 11] as const;
export const FLOOR_COUNT = ENEMY_ROOMS_PER_FLOOR.length;

/** Pens that can drop in a Barracks (PENCIL is the starter, so it isn't offered). */
const OFFERABLE_PENS: readonly PenId[] = [PenId.Scorch, PenId.InkBlot, PenId.Eraser];

/**
 * Three Barracks offers as a "deliberate mix" (§9): typically one stat, one pen, one wildcard stat.
 * Deterministic from the supplied rng. We avoid duplicate offers within a single sticky-note set.
 */
const rollOffers = (rng: Rng): Offer[] => {
  const offers: Offer[] = [];
  const usedStats = new Set<number>();

  const rollStat = (): Offer => {
    let s = rng.pick(STAT_IDS);
    let guard = 0;
    while (usedStats.has(s) && guard++ < 8) s = rng.pick(STAT_IDS);
    usedStats.add(s);
    return { type: 'stat', stat: s };
  };

  offers.push(rollStat());
  offers.push({ type: 'pen', pen: rng.pick(OFFERABLE_PENS) });
  // wildcard slot: 60% another stat, 40% another pen
  offers.push(rng.next() < 0.6 ? rollStat() : { type: 'pen', pen: rng.pick(OFFERABLE_PENS) });

  return offers;
};

/**
 * ENDGAME — the Altar appears after Boss 1 (floor 0) and Boss 3 (floor 2). Its Red-Pen Pact offers
 * three DISTINCT stat boosts to choose one of. Deterministic from the supplied rng. Press Harder may
 * appear here, and its ≥1-per-run guarantee is enforced at load time (state.ts) using a run flag.
 */
const ALTAR_FLOORS: ReadonlySet<number> = new Set([0, 2]);

const rollPactOffers = (rng: Rng): PactOffer[] => {
  const offers: PactOffer[] = [];
  const used = new Set<number>();
  while (offers.length < 3) {
    const stat = rng.pick(PACT_STAT_IDS);
    if (used.has(stat)) continue;
    used.add(stat);
    offers.push({ stat, levels: PACT.boostLevels });
  }
  return offers;
};

const buildFloor = (rng: Rng, surface: number, enemyRooms: number, floor: number): FloorPlan => {
  const rooms: RoomPlan[] = [];
  for (let i = 0; i < enemyRooms; i++) {
    rooms.push({ kind: RoomKind.Enemy, seed: rng.state() ^ (rng.int(0xffffffff) >>> 0) });
  }
  rooms.push({
    kind: RoomKind.Barracks,
    seed: rng.int(0xffffffff) >>> 0,
    offers: rollOffers(rng),
  });
  rooms.push({ kind: RoomKind.Boss, seed: rng.int(0xffffffff) >>> 0 });
  // the Altar follows the boss it appears after (Boss 1 / Boss 3). It's the floor's final room, so
  // the boss still gates the page — the player only reaches the Altar by beating that boss.
  if (ALTAR_FLOORS.has(floor)) {
    rooms.push({
      kind: RoomKind.Altar,
      seed: rng.int(0xffffffff) >>> 0,
      pactOffers: rollPactOffers(rng),
    });
  }
  // ENDGAME: the LAST page (floor 3) carries the secret Cover room after Boss 4. It's reachable ONLY
  // through the Cover tear, which opens only with the full pencil — without it the run ends at Won
  // after the boss (advanceRoom skips this room). See state.ts advanceRoom / updateExit.
  if (floor === FLOOR_COUNT - 1) {
    rooms.push({ kind: RoomKind.Cover, seed: rng.int(0xffffffff) >>> 0, surface: COVER_SURFACE });
  }
  return { surface, rooms };
};

export const generateDungeon = (seed: number): Dungeon => {
  const rng = makeRng(seed);
  const floors: FloorPlan[] = [];
  for (let f = 0; f < FLOOR_COUNT; f++) {
    floors.push(buildFloor(rng, f, ENEMY_ROOMS_PER_FLOOR[f]!, f));
  }
  return { seed, floors };
};

/** Total enemy rooms across the run — the max possible depth score (5+7+9+11 = 32). */
export const MAX_DEPTH = ENEMY_ROOMS_PER_FLOOR.reduce((a, b) => a + b, 0);

// ───────────────────────────── INFINITE NOTEBOOK ─────────────────────────────

/** Enemy stages per infinite section (the request: 9 random stages before the boss). */
export const INFINITE_STAGES = 9;

/** Three Item-room offers: a heal, a new gun, and a stat-up (resolved against the player's loadout
 * at load time, like Barracks offers). Deterministic from the rng. */
const rollItemOffers = (rng: Rng): Offer[] => {
  const stat: Offer = { type: 'stat', stat: rng.pick(STAT_IDS) };
  const pen: Offer = { type: 'pen', pen: rng.pick(OFFERABLE_PENS) };
  return [{ type: 'heal' }, pen, stat];
};

/**
 * One infinite "section": INFINITE_STAGES random enemy stages, then a boss, then an Item reward room.
 * Each enemy room carries a random surface (so stages come from ANY area) and the section's overall
 * difficulty index drives how many foes spawn (handled at spawn time via the room's `difficulty`).
 * `section` is 0-based and only ever grows, so later sections are harder.
 */
export const buildInfiniteSection = (seed: number, section: number): FloorPlan => {
  const rng = makeRng(seed);
  const rooms: RoomPlan[] = [];
  for (let i = 0; i < INFINITE_STAGES; i++) {
    rooms.push({
      kind: RoomKind.Enemy,
      seed: rng.int(0xffffffff) >>> 0,
      surface: rng.int(4), // any area's surface/palette
      difficulty: section, // more enemies the deeper you are (see spawnFoes / foeCountInfinite)
    });
  }
  rooms.push({
    kind: RoomKind.Boss,
    seed: rng.int(0xffffffff) >>> 0,
    bossFloor: rng.int(4), // boss drawn from ANY area (its kind + base scaling)
    difficulty: section,
  });
  rooms.push({
    kind: RoomKind.Item,
    seed: rng.int(0xffffffff) >>> 0,
    surface: rng.int(4),
    offers: rollItemOffers(rng),
  });
  // the section's own surface is just the first stage's, for the page-intro flavour
  return { surface: rng.int(4), rooms };
};

export { Stat };
