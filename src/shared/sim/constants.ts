/**
 * Tunable sim constants. All gameplay numbers live here so balance passes touch one file and the
 * sim stays free of magic numbers. Base values ported from doodlebug-demo.html; the rest follow the
 * design doc (§3 pens, §4 stats, §1/§6 terrain, §8 enemies, §11 bosses).
 */
import { FoeKind, PenId, Stat, type StatId } from './types';

export const CELL = 44;

export const PLAYER = {
  radius: 14,
  speed: 3.0,
  invFrames: 70, // i-frames after a hit
  startHp: 3,
  glueSlow: 0.42, // movement multiplier while stuck in glue
  glueFrames: 30, // how long a glue touch sticks
} as const;

export const FOE = {
  radius: 13,
  speed: 1.25,
  turnLerp: 0.15,
} as const;

export type PenSpec = {
  name: string;
  bounces: number;
  /** fire cooldown in frames */
  cd: number;
  /** projectile speed (0 = special, handled in fire logic) */
  speed: number;
  /** bullet life in frames (range) — for projectile pens */
  life: number;
  /** palette key for the round */
  col: string;
  blurb: string;
};

/** The full pen roster (design §3). */
export const PENS: Record<PenId, PenSpec> = {
  [PenId.Pencil]: {
    name: 'PENCIL',
    bounces: 2,
    // ~2.2 shots/sec at 60Hz — deliberate cadence so each ricochet shot reads & matters
    cd: 27,
    speed: 7.2,
    life: 80, // ~half-room reach: the default shot was crossing too much of the page

    col: 'graphite',
    blurb: 'ricochet',
  },
  [PenId.Scorch]: {
    name: 'SCORCH',
    bounces: 0,
    cd: 9,
    speed: 0,
    life: 0,
    col: 'scorch',
    blurb: 'ignites cardboard',
  },
  [PenId.InkBlot]: {
    name: 'INK BLOT',
    bounces: 0,
    cd: 40,
    speed: 3.4, // slow heavy glob
    life: 120,
    col: 'ink',
    blurb: 'splatters — area denial',
  },
  [PenId.Eraser]: {
    name: 'ERASER',
    bounces: 0,
    cd: 30,
    speed: 6.0,
    life: 90,
    col: 'graphite',
    blurb: 'erases cardboard + pierces',
  },
  [PenId.Laser]: {
    name: 'LASER POINTER',
    bounces: 0,
    cd: 0, // hitscan beam — hold it indefinitely, no cooldown
    speed: 0, // special: no projectile (see the raycast in update.ts)
    life: 0,
    col: 'laser',
    blurb: 'marks foes — a real shot detonates them',
  },
};

export const LASER = {
  /** radius (px) around the beam line that counts as "touching" a foe (marks it) */
  hitRadius: 10,
  /** blast radius (px) when a marked foe is detonated by a real bullet: clears boxes + kills foes */
  blastRadius: 70,
} as const;

export const ERASER = {
  /** foes a single eraser shot rubs out before dying */
  pierce: 3,
} as const;

export const INKBLOT = {
  /** ink pool radius on splatter */
  radius: 46,
  life: 280,
  /** frames between pool damage ticks to a foe inside it */
  damageEvery: 18,
} as const;

export const BULLET = {
  radius: 3,
} as const;

export const FOE_BULLET = {
  speed: 4,
  life: 150,
} as const;

/**
 * RED TANK (FoeKind.RedTank): moves like a scribble grunt but lobs a heavier shot that chips boxes
 * and ricochets off a wall once. Aims only in the player's *general* direction (wide spread).
 */
export const RED_TANK = {
  /** aim error each shot (radians, ±) — "general direction", not a precise lock */
  aimSpread: 0.5,
  /** wall bounces its shot gets before expiring */
  bounces: 1,
  /** frames between shots (min + rng up to range) */
  fireMin: 80,
  fireRange: 60,
} as const;

/**
 * BLACK TANK (FoeKind.BlackTank): a 2-HP bruiser that chases the player. Its shots BOUNCE off walls
 * (once) and break breakable boxes the same way the player's do. Rare: last area only, capped at one
 * alive per room.
 */
export const BLACK_TANK = {
  hp: 2,
  /** chase speed toward the player (px/frame) — 50% of the player tank's base speed */
  speed: PLAYER.speed * 0.5,
  /** wall bounces its shot gets before expiring (it bounces off walls; it does NOT pierce them) */
  bounces: 1,
  /** frames between shots */
  fireMin: 70,
  fireRange: 50,
  /** the only floor it appears on (0-indexed): the last area, "The Last Page" */
  floor: 3,
  /** chance a last-area room contains its (single) black tank */
  spawnChance: 0.5,

  // ── tactical AI (smart-but-beatable) ──
  /** preferred standoff range, in cells: kite to roughly here (back off if closer, close if farther) */
  rangeMin: 3.2,
  rangeMax: 5.0,
  /** how far ahead (frames) it leads a moving target when aiming — capped by distance/bullet speed */
  leadFrames: 22,
  /** aim error (radians, ±) so its lead isn't pixel-perfect — the "beatable" knob */
  aimJitter: 0.12,
  /** dodge: react to a player bullet within this many px of its path, this many frames out. Kept
   * tight + short-sighted on purpose so it's a sloppy, late dodger you can out-shoot. */
  dodgeRadius: 18,
  dodgeLookahead: 12,
  /** chance per threatened frame that it actually commits to a dodge (low = often just eats the shot) */
  dodgeChance: 0.18,
  /** frames it commits to a dodge once started (short ⇒ frequently doesn't fully clear the line) */
  dodgeCommit: 6,
  /** speed while actively dodging (multiplier on its base speed) — barely above its slow base */
  dodgeSpeed: 1.1,
  /** only shoots when it has line of sight AND is roughly facing the target (cos threshold) */
  losAimDot: 0.5,
} as const;

/** Base hit points for a foe kind — 1 for every grunt (one-hit), 2 for the BLACK TANK. */
export const foeBaseHp = (kind: number): number => (kind === FoeKind.BlackTank ? BLACK_TANK.hp : 1);

export const SCORCH = {
  count: 7,
  spread: 0.7,
  // REACH = flame speed (not lifetime): flames cover the distance in the same short life, so the
  // stream is longer without lots of flames alive at once (which flooded the page with fire and
  // tanked the sim). Range, not duration. Speeds are -15% from the prior 6/9 tuning.
  minSpeed: 5.1,
  maxSpeed: 7.65,
  minLife: 16,
  maxLife: 24,
  /** SCORCH fuel: a meter you can hold down for FUEL_MAX frames, then must recharge. */
  fuelMax: 180, // 3s at 60Hz of continuous fire
  /** recharge rate (fuel/frame) while NOT firing — 1/frame ⇒ empty→full in ~3s (the cooldown) */
  rechargeRate: 1,
  /** frames between boss-damage ticks from the flame (rate-limits SCORCH-vs-boss; see updateFlames) */
  bossDamageEvery: 14,
} as const;

/** Hits to break a cardboard box (each non-erasing shot chips one stage). */
export const CARD_HP = 3;

/** Fire spread (design §1): burning cardboard ignites connected cardboard cell-to-cell. */
export const FIRE = {
  /** frames a cell burns before collapsing to Empty */
  burnFrames: 90,
  /** at this many frames remaining, the cell tries to ignite its orthogonal cardboard neighbours */
  spreadAt: 60,
} as const;

/**
 * Per-stat effect model. Each level nudges one number. Kept multiplicative/additive and small so a
 * full build is strong but not degenerate. Visible tank modification is handled in render.
 */
export const STAT_STEP: Record<StatId, number> = {
  [Stat.MoveSpeed]: 0.45, // +px/frame per level
  [Stat.FireRate]: 0.16, // cooldown *= (1 - step*level), clamped
  [Stat.ShotSpeed]: 0.9, // +bullet speed per level
  [Stat.Range]: 0.18, // bullet life *= (1 + step*level)
  [Stat.Bounce]: 1, // +1 ricochet per level (PENCIL)
  [Stat.ClipSize]: 2, // +2 rounds in the magazine per level (PENCIL)
  [Stat.Reload]: 0.18, // reload time *= (1 - step*level), clamped
};

/**
 * Magazine pens: fire a clip, then a forced reload. Ammo is UNLIMITED overall — this is just a clip
 * you reload. PENCIL and ERASER use a magazine; the others are stream/heavy shots on their own cd.
 * Only PENCIL's clip/reload scale with the ClipSize/Reload stats (those are the pencil build);
 * ERASER uses a fixed 5-round clip with a flat ~1s reload.
 */
export const PENCIL_CLIP_BASE = 7;
export const PENCIL_RELOAD_BASE = 60; // ~1s at 60Hz
export const ERASER_CLIP = 5;
export const ERASER_RELOAD = 60; // ~1s at 60Hz

/** Pens that fire from a magazine (clip + forced reload). */
export const MAGAZINE_PENS: ReadonlySet<PenId> = new Set([PenId.Pencil, PenId.Eraser]);
export const usesMagazine = (gun: PenId): boolean => MAGAZINE_PENS.has(gun);

/** Derived player movement speed given MoveSpeed stat level. */
export const playerSpeed = (lvl: number): number => PLAYER.speed + STAT_STEP[Stat.MoveSpeed] * lvl;

/** Derived fire cooldown for a pen given the FireRate stat level (min 4 frames). */
export const firedCooldown = (baseCd: number, lvl: number): number =>
  Math.max(4, Math.round(baseCd * (1 - STAT_STEP[Stat.FireRate] * lvl)));

/** Magazine size for a gun given the ClipSize stat level (ERASER is a fixed 5; only PENCIL scales). */
export const clipSize = (gun: PenId, lvl: number): number =>
  gun === PenId.Eraser ? ERASER_CLIP : PENCIL_CLIP_BASE + STAT_STEP[Stat.ClipSize] * lvl;

/** Reload duration (frames) for a gun given the Reload stat level (ERASER is a flat ~1s). */
export const reloadFrames = (gun: PenId, lvl: number): number =>
  gun === PenId.Eraser
    ? ERASER_RELOAD
    : Math.max(18, Math.round(PENCIL_RELOAD_BASE * (1 - STAT_STEP[Stat.Reload] * lvl)));

/**
 * Bosses: HP = base × floor (design §11). base tuned so a boss is tense, not a slog: at ~2.2
 * shots/sec the floor-1 boss (12) is ~5s of fire, the floor-4 boss (48) ~22s — and most pens/stat
 * builds beat that comfortably. The Cootie-Catcher's facet gating makes its effective HP feel higher.
 */
export const BOSS_BASE_HP = 12;

/**
 * THE CRAYON WORM (alt section-1 boss). A roaming segmented worm of crayons that does contact damage
 * and splits when its head dies (Larry Jr.). Numbers tuned so the chase reads clearly and the split
 * never runaway-multiplies: a body only splits while long enough, and each half is shorter + softer.
 */
export const WORM = {
  /** crayon links in the starting worm (head + tail) */
  startSegs: 10,
  /** gap between segment centres, in px (also the per-link trail sampling stride) */
  spacing: 16,
  /** head radius (the weak point); tail links taper toward this from a slightly larger barrel */
  headR: 13,
  segR: 11,
  /** head travel speed, px/frame */
  speed: 1.9,
  /** how sharply the head steers toward its current heading each frame (0..1) */
  steer: 0.06,
  /** frames between wander-heading re-rolls; the new heading biases toward the player */
  turnEvery: 70,
  /** max heading jitter (radians) added on a re-roll */
  turnJitter: 1.1,
  /** a body splits on head-death only while it has at least this many segments; else it dies */
  minSplitSegs: 5,
  /** trail buffer length — enough head history for the longest body to follow with lag */
  trailLen: 200,
} as const;

/**
 * INK AMMO — the currency. Enemies drop ink-blot droplets on death (Enter-the-Gungeon feel); a small
 * magnet vacuums nearby drops while you fight, and a room clear sweeps the rest to you. These numbers
 * shape the PICKUP FEEL only — the banked ink total is recomputed server-side from kill counts × style
 * (see ink.ts / computeRunInk), never from how many drops the client animates absorbing.
 */
export const INK = {
  /** droplets a normal enemy spills on death */
  dropsPerFoe: 1,
  /** droplets a boss spills — a splattering geyser */
  dropsPerBoss: 10,
  /** frames a fresh drop scatters before the magnet may grab it (lets a geyser splatter first) */
  scatterFrames: 14,
  /** initial scatter speed range (px/frame) */
  scatterMin: 1.2,
  scatterMax: 4.5,
  /** the player's vacuum radius (px) — drops inside this are pulled in while fighting */
  magnetRadius: 70,
  /** pull acceleration toward the player while magneted (px/frame²) */
  pullAccel: 0.6,
  /** max pull speed while magneted (px/frame) */
  pullMax: 9,
  /** on room clear every remaining drop sweeps in at this speed (px/frame), ignoring range */
  sweepSpeed: 11,
  /** absorb when within this distance of the player (px) */
  absorbDist: 10,
  /** drag applied to a scattering drop each frame so it settles before the magnet takes over */
  scatterDrag: 0.86,
} as const;

/** Frames the "new page" transition card lingers when entering a floor (~2.3s at 60Hz). */
export const FLOOR_INTRO_FRAMES = 140;

/** The red margin rule's position (cells from the left) — shared by sim hazard + paper render. */
export const MARGIN_CELLS = 1.5;
/** Half-width of the electrified margin's damage band, in px. */
export const MARGIN_HALF_WIDTH = 7;
/** The floor surface on which the margin is electrified (Detention, design §5). */
export const MARGIN_SURFACE = 1;
