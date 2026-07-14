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
  Laser: 4, // hitscan beam: no damage, marks foes so a real bullet detonates them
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
  // PRESS HARDER (the red correction pen): the ONLY damage-up in the game, boss-only. Trash is
  // one-hit so this is scoped to bosses by design. Altar-exclusive — see STAT_IDS below.
  PressHarder: 7,
} as const;
export type StatId = (typeof Stat)[keyof typeof Stat];
/**
 * The stats eligible for a normal Barracks/Item roll. PRESS HARDER is DELIBERATELY excluded — it's
 * offered ONLY by the Altar's Red-Pen Pact (and guaranteed at least once per run), never by the
 * regular offer pool. Anything that rolls a "random stat" iterates THIS list, so adding it to the
 * Stat map (for the player.stats slot) without adding it here keeps it Altar-exclusive automatically.
 */
export const STAT_IDS: readonly StatId[] = [
  Stat.MoveSpeed,
  Stat.FireRate,
  Stat.ShotSpeed,
  Stat.Range,
  Stat.Bounce,
  Stat.ClipSize,
  Stat.Reload,
];
/** Stats offerable by the Altar's Red-Pen Pact: the normal pool PLUS the exclusive Press Harder. */
export const PACT_STAT_IDS: readonly StatId[] = [...STAT_IDS, Stat.PressHarder];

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
  /** equipped pens (1 to MAX_PENS); Q cycles which is active (gun). Start with just PENCIL. */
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
  /** SCORCH fuel remaining (frames of flame). Drains while firing, recharges while not. */
  fuel: number;
  /** when true, SCORCH ran dry and must recharge to full before it can fire again */
  fuelLock: boolean;
  /** this-frame movement (px/frame) — measured each tick; smart foes use it to LEAD their shots */
  pvx: number;
  pvy: number;
  /** ENDGAME: over-cap "lamination" layers (glossy taped-on sheets), granted on entering The Cover.
   *  Absorbs hits BEFORE hp (so it exceeds the normal HP cap) and pops first. 0 outside the Cover. */
  lamination: number;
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
  RedTank: 7, // red ballpoint tank: wanders like a scribble, lobs wall-bouncing box-busting shots
  BlackTank: 8, // black tank: chases the player, 2 HP, fires shots that pass THROUGH walls + break boxes
  // ── early-area creatures (floors 0–1 only): the opening pages have their own bestiary ──
  Crumple: 9, // a wad of paper that rolls in a straight line, ricocheting off walls; contact-only
  Inkling: 10, // timid ink-blot: drifts AWAY from the player, only fires when cornered
  PaperClip: 11, // skitters in quick random hops; no shot, but JABS the player on contact (CONTACT_FOE)
  DoodleSprout: 12, // stationary blob that buds weak scribbles (capped); a "kill the source" puzzle
  // ── late-area creatures (floors 2–3) ──
  StapleGun: 13, // stationary turret: fires a 3-shot burst of fast staples, then a long reload
  SmudgeWraith: 14, // stalker, invulnerable while standing on a smudge cell; killable only in the open
  GlobMother: 15, // 2-HP ink glob that splits into two weak children on death
  GlueGunner: 16, // Box Fort tank: fires slow harmless glue shots that stamp glue tiles & gum the player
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
  /** true once a PENCIL shot has bounced off a breakable box: it can no longer bounce off anything,
   * so its next contact (box/wall/foe) ends it. Rendered slightly lighter as the tell. */
  boxBounced: boolean;
  /** GLUE GUNNER shot: does NO damage. Where it lands it stamps a Glue tile; if it hits the player it
   * gums them (glue-speed for a few seconds) instead of dealing a hit. Rendered amber. */
  glue?: boolean;
  /** the FoeKind that fired this (foe bullets) — presentation only, tints the shot to its tank's colour
   * (Red Tank shots red, Black Tank shots black). Absent ⇒ the default foe-shot green. */
  src?: FoeKindId;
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
  /** painted by the LASER POINTER: a real bullet that kills a marked foe detonates it (chain blast) */
  marked: boolean;
  /** hit points — almost every grunt is 1 (one-hit, design §8); the BLACK TANK is the exception (2) */
  hp: number;
  /** frames of flame-invulnerability remaining after a SCORCH hit. Stops the flame STREAM (many flames
   *  per tick) from stripping a multi-HP foe (BLACK TANK / GLOB MOTHER) in one pass — it must take the
   *  intended number of separate flame hits. 0 = vulnerable. (Mirrors the boss's flameCd.) */
  flameCd: number;
  dead: boolean;
};

/** The page-filling bosses (design §11). Stable, append-only ids (serialized into seeds/plans). */
export const BossKind = {
  Blot: 0, // floor 1 — growing ink-blob; clean ground shrinks
  Fortress: 1, // floor 2 — shoot out cardboard turrets to expose the core
  CootieCatcher: 2, // floor 3 — folded fortune-teller serpent; facets are weak points
  Hand: 3, // floor 4 — the kid's hand; draws adds, erases cover; the reveal
  CrayonWorm: 4, // alt floor/section 1 — a segmented worm of crayons; contact damage; splits like Larry Jr.
  ThreeRs: 5, // alt floor 2 (Detention) — chalkboard with 3 roaming, firing chalk "eyes"; pop all to expose the core
  DiceTower: 6, // alt floor 3 (Box Fort) — stacked cardboard cubes that hop/charge & shed a cube minion per tier
  Monument: 7, // ENDGAME (the Altar) — a pristine graphite "ideal tank"; shoot it 5× to wake, then a
  //              spread-shot tank-boss. Drops a pencil piece on defeat (no heal). See boss.ts.
  Student: 8, // ENDGAME (The Cover) — the secret true-final boss: a pure bullet-hell with NO adds,
  //             multi-phase by tool (pencil→pen→compass→eraser) with ruler sweeps between. See boss.ts.
} as const;
export type BossKindId = (typeof BossKind)[keyof typeof BossKind];

/** A turret on The Fortress: destructible cardboard node; while any stand, the core is shielded. */
export type BossTurret = { x: number; y: number; hp: number; dead: boolean };

/** A facet on The Cootie-Catcher: only the currently-open facet is the weak point. */
export type BossFacet = { ang: number; open: boolean };

/** One crayon link in a worm body. `col` is a PALETTE key the renderer maps to a crayon colour. */
export type WormSeg = { x: number; y: number; col: string };

/**
 * One independent worm of THE CRAYON WORM. The head (segs[0]) is the only weak point; every segment
 * does contact damage. When the head's hp hits 0 a long-enough body SPLITS into two shorter bodies
 * (Larry Jr.); too-short bodies die. The boss is dead only when no bodies remain.
 */
export type WormBody = {
  /** head-first chain of crayon links; any link can be shot (the whole body shares hp) */
  segs: WormSeg[];
  /** shared hit points for this body */
  hp: number;
  /** head heading (radians); re-rolled on a timer + on bounce for a roaming slither */
  dir: number;
  /** head travel speed (px/frame) — shorter split worms move FASTER, so this is per-body */
  speed: number;
  /** frames until the head re-rolls its wander heading */
  turn: number;
  /** recent head positions (newest first) — tail segments sample this buffer to follow with lag */
  trail: { x: number; y: number }[];
};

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
  /** cooldown (frames) before SCORCH flame can damage the boss again — rate-limits the flamethrower */
  flameCd: number;
  /** Fortress turrets (empty for other bosses) */
  turrets: BossTurret[];
  /** Cootie-Catcher facets (empty for other bosses) */
  facets: BossFacet[];
  /** Crayon Worm bodies (empty for other bosses); split adds a body, dead when none remain */
  worms: WormBody[];
  /** The Blot's clean-ground radius shrinks; Hand's erase reach; reused per boss */
  field: number;
  /** a locked heading (radians) for bosses that charge in a straight line (THE DICE TOWER's hop) */
  dir: number;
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

/**
 * An ink-blot droplet dropped by a dying enemy/boss — the currency pickup (Enter-the-Gungeon feel).
 * Deterministic motion (lives in the sim, replayed on the server): a brief scatter, then it's drawn
 * toward the player by the magnet, and absorbed on contact (incrementing the run's live tally). On
 * room clear, every remaining drop is flagged `sweep` so it homes to the player in one pull.
 *
 * NOTE: `inkDrops`/`inkCollected` are presentation-grade running tallies. The BANKED ink total is
 * always recomputed server-side from the replayed kill counts × style — never from these fields.
 */
export type InkDrop = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** scatter frames remaining before the magnet can grab it (so a fresh geyser splatters first) */
  scatter: number;
  /** once true (room clear), the drop ignores range and homes straight to the player */
  sweep: boolean;
};

/** A health pickup dropped by a slain boss. Sits at the death point; touching it restores 1 HP
 *  (capped at PLAYER.startHp). Plain {x,y} — it doesn't magnet or scatter like ink. */
export type HealthDrop = { x: number; y: number };

/** ENDGAME: a snapped-pencil half dropped by a slain Monument. The player must physically WALK OVER it
 *  to add it to `pencilPieces` (it doesn't magnet). Plain {x,y}; rendered large with a white outline. */
export type PencilDrop = { x: number; y: number };

export type Exit = { x: number; y: number; r: number } | null;

/** What a room is for. Enemy rooms gate on a clear; Barracks/Boss/Item have their own gates. */
export const RoomKind = {
  Enemy: 0,
  Barracks: 1, // pick-one-of-three sticky notes
  Boss: 2, // floor gate (placeholder bosses in Phase 2, real in Phase 3)
  Item: 3, // INFINITE NOTEBOOK reward room: heal / new gun / stat-up (after each boss)
  Altar: 4, // ENDGAME: a page-corner after bosses 1 & 3 — the Red-Pen Pact + the Monument
  Cover: 5, // ENDGAME: the secret true-final room — the notebook's front cover (The Student). Reached
  //           only through the Cover tear, which opens only with the full pencil. See gen/state.
} as const;
export type RoomKindId = (typeof RoomKind)[keyof typeof RoomKind];

/**
 * Which run a Game is playing. Daily = the fixed 4-page dungeon (the ONLY mode offered in the menu).
 * Infinite and CoverTest are NO LONGER SELECTABLE (removed from the menu) but their ids are kept —
 * Mode ids are serialized into replays/Redis, so the enum is append-only; don't renumber or delete.
 */
export const Mode = {
  Daily: 0,
  Infinite: 1, // RETIRED (menu-hidden): endless "infinite notebook" — id kept for replay back-compat
  CoverTest: 2, // RETIRED (menu-hidden): straight-to-the-Cover tuning mode — id kept for back-compat
} as const;
export type ModeId = (typeof Mode)[keyof typeof Mode];

/** A pickup offered on a Barracks/Item sticky-note: a pen, a passive stat, or (Item rooms) a heal. */
export type Offer =
  | { type: 'pen'; pen: PenId }
  | { type: 'stat'; stat: StatId }
  | { type: 'heal' }; // INFINITE: restore 1 hp (capped at the max), an Item-room option

/**
 * One Red-Pen Pact boost (ENDGAME). Always a stat-up (from PACT_STAT_IDS, which includes the
 * Altar-exclusive Press Harder). `levels` is how many stat levels it grants — a Pact boost is large
 * (build-defining), unlike a +1 Barracks stat. Picking one costs a heart (handled at apply time).
 */
export type PactOffer = { stat: StatId; levels: number };

export type RoomPlan = {
  kind: RoomKindId;
  /** sub-seed used to build this room's grid + spawns deterministically */
  seed: number;
  /** Barracks/Item only: the three offers, choose one */
  offers?: Offer[];
  /** Altar only: the three Red-Pen Pact boosts, choose one (deterministic from the seed). The
   *  Press-Harder guarantee may inject it at load time, so the final pool is resolved in state.ts. */
  pactOffers?: PactOffer[];
  /** INFINITE: per-room surface override (stages/bosses drawn from any area). Daily uses the floor's. */
  surface?: number;
  /** INFINITE: 0-based section index — drives escalating foe counts (more enemies the deeper you go). */
  difficulty?: number;
  /** INFINITE boss rooms: which area's boss to spawn (0..3). Daily uses the floor. */
  bossFloor?: number;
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
  /** edge-triggered: manually trigger a PENCIL reload while playing (R) */
  reload: boolean;
  /** edge-triggered Barracks pick: 0 = none, 1/2/3 = chosen sticky-note */
  pick: 0 | 1 | 2 | 3;
  /** aim point in world pixels */
  aimX: number;
  aimY: number;
  /** MOBILE: lock the turret to the hull facing (the gun points wherever the tank is driving), so the
   *  player aims by steering and fires with a button. When true the sim ignores aimX/aimY and sets the
   *  turret = hull angle. Held (not edge-triggered). Desktop leaves it false (mouse aims freely). */
  aimLock: boolean;
  /** MOBILE twin-stick: the RIGHT stick aims the turret directly. When true the sim points the turret
   *  along aimAngleMilli (overriding aimLock/aimX/aimY) and the player auto-fires. Held. */
  aimStick: boolean;
  /** turret angle command in integer MILLIRADIANS (atan2 of the right stick), valid when aimStick.
   *  Integer-quantised so the recorded input stream stays byte-reproducible for the server replay. */
  aimAngleMilli: number;
};

export const emptyInput = (): Input => ({
  up: false,
  down: false,
  left: false,
  right: false,
  fire: false,
  swap: false,
  restart: false,
  reload: false,
  pick: 0,
  aimX: 0,
  aimY: 0,
  aimLock: false,
  aimStick: false,
  aimAngleMilli: 0,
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
  /** which run this is — Daily (fixed dungeon) or Infinite (endless, generated section by section) */
  mode: ModeId;
  /** grid dimensions in cells */
  cols: number;
  rows: number;
  cell: number;
  /** the run so far. In Daily it's the whole 4-page dungeon; in Infinite, sections are appended as
   * the player advances (each "floor" is one section: 9 stages → boss → item room). */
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
  /** foes born THIS tick (sprout buds, glob-mother splits); drained into `foes` after the foe loop
   *  so we never mutate `foes` mid-iteration. Transient — cleared on room load, never crosses rooms. */
  spawnQueue: Foe[];
  /** the floor boss, present only in a Boss room until defeated */
  boss: Boss | null;
  flames: Flame[];
  inkPools: InkPool[];
  parts: Particle[];
  /** ink-blot currency drops in flight (spawn on kills, magneted/swept to the player). */
  inkDrops: InkDrop[];
  /** health pickups dropped by slain bosses; touching one restores 1 HP (capped at PLAYER.startHp). */
  healthDrops: HealthDrop[];
  /** ENDGAME: snapped-pencil halves dropped by a slain Monument; walk over one to bank it into
   *  `pencilPieces`. Like health drops, they don't magnet — the player chooses to grab it. */
  pencilDrops: PencilDrop[];
  /** live running ink tally = drops absorbed so far this run (presentation; NOT the banked total). */
  inkCollected: number;
  /** enemies killed this run, indexed by the floor they died on. Drives ink earning (× floor value).
   * Deterministic (sim-derived) so the server recomputes it by replaying the run. */
  killsByFloor: number[];
  /** bosses killed this run, indexed by floor — boss kills are worth far more ink than grunts. */
  bossKillsByFloor: number[];
  /** the LASER POINTER beam this frame (player → endpoint at the first wall), or null when not firing */
  laser: { x1: number; y1: number; x2: number; y2: number } | null;
  exit: Exit;
  /** ENDGAME: a SECOND tear offered only after Boss 4 when the player holds the full pencil — taking
   *  it FINISHES the run (the normal Won ending) instead of entering The Cover via `exit`. Lets the
   *  player decline the secret boss even with the key. null whenever it isn't offered. */
  finishExit: Exit;
  /** in a community room, the author-placed tear position; the exit appears here on clear (else null) */
  authoredTear: { x: number; y: number } | null;
  /** the Barracks offers currently presented (when roomKind === Barracks) */
  offers: Offer[];
  /** ENDGAME: the Red-Pen Pact boosts currently presented (when phase === Altar), choose one. */
  pactOffers: PactOffer[];
  /** ENDGAME: how many Altars' Pacts the player has accepted this run (0..2). Run-scoped. */
  pactsTaken: number;
  /** ENDGAME: has Press Harder been OFFERED at any Altar yet this run? Drives the ≥1/run guarantee:
   *  if it wasn't offered at Altar 1, the second Altar forces it into its pool. Run-scoped. */
  pressHarderOffered: boolean;
  /** ENDGAME: snapped-pencil halves assembled (0..2). At 2 the player "holds the pencil" — a pure
   *  key that unlocks The Cover. Grants NO combat power. Run-scoped (never persisted). */
  pencilPieces: number;
  /** ENDGAME: true once the player has ENTERED The Cover this run (set on Cover room load). Sim-derived
   *  so the server re-sim reproduces it — the trust anchor for the "reached The Cover" badge (Phase 5). */
  reachedCover: boolean;
  /** when a 4th pen is being taken while already holding 3, the incoming pen awaiting a "drop which?"
   * pick; the Barracks then shows the held pens and the next pick chooses the slot to replace. */
  pendingPen: PenId | null;
  /** total enemy rooms cleared this run — the depth score */
  depth: number;
  phase: PhaseId;
  /** frames remaining on the "new page" transition card (0 = not showing) */
  floorIntro: number;
  /** frames remaining on the per-room "assess the room" freeze on entry (0 = live). While > 0 the player
   *  can't move/aim/shoot and no enemy moves, fires, or acts (ROOM_FREEZE_FRAMES; set in loadCurrentRoom). */
  roomFreeze: number;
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
