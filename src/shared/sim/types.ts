/**
 * Core simulation types. PURE — no DOM, no Devvit. The shared tsconfig compiles this with a
 * DOM-free lib, so any accidental browser API use fails to compile. Render reads these; it never
 * writes them.
 *
 * Style: type aliases (not interfaces), per AGENTS.md.
 */

/**
 * A wall/terrain cell. Indices are STABLE — they're serialized into UGC rooms and saved seeds, so
 * never renumber an existing value; only append. (material = mechanic, design §1/§6)
 */
export const Cell = {
  Empty: 0,
  Cardboard: 1, // 2-stage destructible, flammable
  Tape: 2, // tape-steel: indestructible, ricochet surface
  Glue: 3, // spilled glue: sticks/slows the tank briefly (passable)
  Smudge: 4, // pencil-smudge: two-way concealment (passable)
  Staples: 5, // loose staples/pins: touch hazard (passable but damages)
  Tear: 6, // a tear in the page: pit/exit; bullets cross it (passable)
  Fire: 7, // burning cardboard mid-burn; spreads to neighbours, then leaves Empty
} as const;
export type CellId = (typeof Cell)[keyof typeof Cell];

/** Cells that block movement (solid). */
export const isSolidCell = (c: CellId): boolean => c === Cell.Cardboard || c === Cell.Tape;
/** Cells that block/ricochet bullets. */
export const isBulletBlockerCell = (c: CellId): boolean => c === Cell.Cardboard || c === Cell.Tape;

/** The full pen roster. Stable indices (serialized into saved builds). */
export const PenId = {
  Pencil: 0, // ricochet baseline — the bounce stat lives here
  Scorch: 1, // short flame cone, ignites cardboard
  InkBlot: 2, // slow glob -> splatters into a vision-blocking damage pool
  Eraser: 3, // erases cardboard + pierces enemies
} as const;
// Intentional const+type merge so `PenId.Pencil` (value) and `: PenId` (type) both read naturally.
// eslint-disable-next-line no-redeclare
export type PenId = (typeof PenId)[keyof typeof PenId];

/**
 * Passive stat-ups ("kid logic" doodle physics, design §4). Each is drawn visibly onto the tank so
 * a build reads at a glance. Stored as integer levels on the player.
 */
export const Stat = {
  MoveSpeed: 0, // racing stripes
  FireRate: 1, // mechanical pencil
  ShotSpeed: 2, // sharpened tip
  Range: 3, // ruler-straight
  Bounce: 4, // protractor physics — the signature stat
  ClipSize: 5, // +1 lead in the magazine (PENCIL)
  Reload: 6, // faster reload (sharpener)
} as const;
export type StatId = (typeof Stat)[keyof typeof Stat];
export const STAT_IDS: readonly StatId[] = [
  Stat.MoveSpeed,
  Stat.FireRate,
  Stat.ShotSpeed,
  Stat.Range,
  Stat.Bounce,
  Stat.ClipSize,
  Stat.Reload,
];

export type Vec = { x: number; y: number };

export type Player = {
  x: number;
  y: number;
  r: number;
  /** hull facing — eases toward travel direction (tank-feel) */
  ang: number;
  /** turret facing — snaps toward the aim point */
  tang: number;
  hp: number;
  /** invulnerability frames after a hit (i-frames) */
  inv: number;
  /** the currently-firing pen */
  gun: PenId;
  /** equipped pens (1 or 2); Q swaps which is active (gun). Start with just PENCIL. */
  pens: PenId[];
  /** fire cooldown countdown in frames (between shots within a clip) */
  fireCd: number;
  /** rounds left in the PENCIL magazine (ammo is unlimited overall — this is just the clip) */
  ammo: number;
  /** frames left in a forced reload (0 = ready). PENCIL only. */
  reload: number;
  /** passive stat levels, indexed by StatId */
  stats: number[];
  /** frames of glue-stick remaining (movement slowed while > 0) */
  glue: number;
};

/** Enemy archetypes (design §8). All grunts are one-hit; threat is numbers/patterns. */
export const FoeKind = {
  Scribble: 0, // wanders, fires on a timer — the baseline grunt
  Spiral: 1, // stationary turret, fires a rotating spiral
  Plane: 2, // fast flyer that lines up and dive-bombs
  Spitwad: 3, // pops out of smudge cover, fires, hides
  Pushpin: 4, // invulnerable except the moment it pops out to fire
  Eraser: 5, // support drone: rubs out the player's shots & cover
  Doodlebug: 6, // the namesake: buzzes, then goes silent and dive-bombs (audio-tell)
} as const;
export type FoeKindId = (typeof FoeKind)[keyof typeof FoeKind];

export type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** remaining ricochet bounces; <0 => expire */
  bnc: number;
  /** life in frames (also encodes range when shorter) */
  life: number;
  /** true = fired by an enemy (hurts the player), false = player's */
  foe: boolean;
  /** which pen fired it (player bullets) — drives pierce/erase/blot behaviour */
  pen: PenId;
  /** remaining pierces (ERASER) — passes through this many foes before dying */
  pierce: number;
  /** true once this bullet has ricocheted ≥1 time (for the ricochet-kill style metric) */
  bounced: boolean;
};

export type Flame = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
};

/** A spreading ink pool from an INK BLOT splatter: damages foes, blacks out vision over its area. */
export type InkPool = {
  x: number;
  y: number;
  r: number;
  life: number;
};

export type Foe = {
  kind: FoeKindId;
  x: number;
  y: number;
  r: number;
  ang: number;
  /** current wander/aim heading */
  dir: number;
  /** frames until it re-rolls its wander heading */
  turn: number;
  /** frames until it next fires */
  fire: number;
  /** generic phase accumulator (spiral angle, pop-out timer, dive state, …) */
  phase: number;
  /** true while temporarily invulnerable (pushpin in cover, etc.) */
  shielded: boolean;
  dead: boolean;
};

/** The four page-filling bosses (design §11). One per floor; HP = base × floor. */
export const BossKind = {
  Blot: 0, // floor 1 — growing ink-blob; clean ground shrinks
  Fortress: 1, // floor 2 — shoot out cardboard turrets to expose the core
  CootieCatcher: 2, // floor 3 — folded fortune-teller serpent; facets are weak points
  Hand: 3, // floor 4 — the kid's hand; draws adds, erases cover; the reveal
} as const;
export type BossKindId = (typeof BossKind)[keyof typeof BossKind];

/** A turret on The Fortress: destructible cardboard node; while any stand, the core is shielded. */
export type BossTurret = { x: number; y: number; hp: number; dead: boolean };

/** A facet on The Cootie-Catcher: only the currently-open facet is the weak point. */
export type BossFacet = { ang: number; open: boolean };

export type Boss = {
  kind: BossKindId;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  /** sub-phase index (escalating patterns) */
  stage: number;
  /** generic timer/accumulator for the active pattern */
  phase: number;
  /** frames until the next attack */
  fire: number;
  /** brief flash frames after taking a hit (render feedback) */
  hitFlash: number;
  /** Fortress turrets (empty for other bosses) */
  turrets: BossTurret[];
  /** Cootie-Catcher facets (empty for other bosses) */
  facets: BossFacet[];
  /** The Blot's clean-ground radius shrinks; Hand's erase reach; reused per boss */
  field: number;
  dead: boolean;
};

/** A short-lived visual particle. Lives in sim so its motion is deterministic (used by tests too). */
export type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** palette key the renderer maps to a colour */
  col: string;
};

export type Exit = { x: number; y: number; r: number } | null;

/** What a room is for. Enemy rooms gate on a clear; Barracks/Boss have their own gates. */
export const RoomKind = {
  Enemy: 0,
  Barracks: 1, // pick-one-of-three sticky notes
  Boss: 2, // floor gate (placeholder bosses in Phase 2, real in Phase 3)
} as const;
export type RoomKindId = (typeof RoomKind)[keyof typeof RoomKind];

/** A pickup offered on a Barracks sticky-note: either a pen cartridge or a passive stat. */
export type Offer =
  | { type: 'pen'; pen: PenId }
  | { type: 'stat'; stat: StatId };

export type RoomPlan = {
  kind: RoomKindId;
  /** sub-seed used to build this room's grid + spawns deterministically */
  seed: number;
  /** Barracks only: the three offers, choose one */
  offers?: Offer[];
};

/** One page of the notebook. Surface index drives the floor's special rule + palette. */
export type FloorPlan = {
  /** 0..3 — graph / ruled / cardboard-maze / scorched */
  surface: number;
  rooms: RoomPlan[];
};

export type Dungeon = {
  seed: number;
  floors: FloorPlan[];
};

/** Per-frame input the sim consumes. Keeping it a plain value makes runs replayable & testable. */
export type Input = {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  /** edge-triggered: true only on the frame the swap key was pressed */
  swap: boolean;
  /** edge-triggered: restart after death */
  restart: boolean;
  /** edge-triggered Barracks pick: 0 = none, 1/2/3 = chosen sticky-note */
  pick: 0 | 1 | 2 | 3;
  /** aim point in world pixels */
  aimX: number;
  aimY: number;
};

export const emptyInput = (): Input => ({
  up: false,
  down: false,
  left: false,
  right: false,
  fire: false,
  swap: false,
  restart: false,
  pick: 0,
  aimX: 0,
  aimY: 0,
});

/** Phase the run is in (drives gating + render overlays). */
export const Phase = {
  Playing: 0,
  Barracks: 1, // awaiting the player's sticky-note pick
  Dead: 2,
  Won: 3, // cleared the final floor
} as const;
export type PhaseId = (typeof Phase)[keyof typeof Phase];

export type GameState = {
  seed: number;
  /** grid dimensions in cells */
  cols: number;
  rows: number;
  cell: number;
  /** the whole run, generated up-front from the seed (determinism-friendly) */
  dungeon: Dungeon;
  /** cursor into the dungeon */
  floor: number;
  /** index into the current floor's rooms */
  roomIndex: number;
  /** convenience: current floor surface (0..3) */
  surface: number;
  /** convenience: kind of the current room */
  roomKind: RoomKindId;
  /** row-major grid[y][x] of CellId */
  grid: CellId[][];
  /** cardboard hp keyed "x,y" — absent => full (2) */
  cardHp: Record<string, number>;
  /** fire timers keyed "x,y" — frames until a burning cell collapses to Empty */
  fire: Record<string, number>;
  player: Player;
  bullets: Bullet[];
  foes: Foe[];
  /** the floor boss, present only in a Boss room until defeated */
  boss: Boss | null;
  flames: Flame[];
  inkPools: InkPool[];
  parts: Particle[];
  exit: Exit;
  /** in a community room, the author-placed tear position; the exit appears here on clear (else null) */
  authoredTear: { x: number; y: number } | null;
  /** the Barracks offers currently presented (when roomKind === Barracks) */
  offers: Offer[];
  /** total enemy rooms cleared this run — the depth score */
  depth: number;
  phase: PhaseId;
  /** frames remaining on the "new page" transition card (0 = not showing) */
  floorIntro: number;
  /** style metrics for the leaderboard "style" score (design §10A) */
  style: StyleTally;
  /** if the current room is a community submission, the author to credit on the wall (else null) */
  roomAuthor: string | null;
  /** monotonically increasing sim tick — drives any time-based determinism */
  tick: number;
};

/** Counters that feed the style score — kills with flair, not just survival. */
export type StyleTally = {
  /** distinct pens the player has fired this run (bitmask over PenId) */
  pensUsed: number;
  /** enemies killed by a bullet that had ricocheted at least once */
  ricochetKills: number;
  /** cardboard cells set alight */
  terrainIgnited: number;
  /** enemies killed while standing in a smudge / by fire / ink pool, etc. */
  flashyKills: number;
};

export const emptyStyle = (): StyleTally => ({
  pensUsed: 0,
  ricochetKills: 0,
  terrainIgnited: 0,
  flashyKills: 0,
});
