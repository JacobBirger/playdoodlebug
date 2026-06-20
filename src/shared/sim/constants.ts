/**
 * Tunable sim constants. All gameplay numbers live here so balance passes touch one file and the
 * sim stays free of magic numbers. Base values ported from doodlebug-demo.html; the rest follow the
 * design doc (§3 pens, §4 stats, §1/§6 terrain, §8 enemies, §11 bosses).
 */
import { PenId, Stat, type StatId } from './types';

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
    life: 160,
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
};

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

export const SCORCH = {
  count: 7,
  spread: 0.7,
  minSpeed: 2,
  maxSpeed: 3,
  minLife: 16,
  maxLife: 24,
} as const;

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
 * PENCIL magazine: fire a clip, then a forced reload. Ammo is UNLIMITED overall — this is just a
 * clip you reload. Other pens don't use a magazine (they're stream/heavy shots on their own cd).
 */
export const PENCIL_CLIP_BASE = 7;
export const PENCIL_RELOAD_BASE = 60; // ~1s at 60Hz

/** Derived player movement speed given MoveSpeed stat level. */
export const playerSpeed = (lvl: number): number => PLAYER.speed + STAT_STEP[Stat.MoveSpeed] * lvl;

/** Derived fire cooldown for a pen given the FireRate stat level (min 4 frames). */
export const firedCooldown = (baseCd: number, lvl: number): number =>
  Math.max(4, Math.round(baseCd * (1 - STAT_STEP[Stat.FireRate] * lvl)));

/** PENCIL magazine size given the ClipSize stat level. */
export const clipSize = (lvl: number): number => PENCIL_CLIP_BASE + STAT_STEP[Stat.ClipSize] * lvl;

/** PENCIL reload duration (frames) given the Reload stat level (min 18 frames). */
export const reloadFrames = (lvl: number): number =>
  Math.max(18, Math.round(PENCIL_RELOAD_BASE * (1 - STAT_STEP[Stat.Reload] * lvl)));

/**
 * Bosses: HP = base × floor (design §11). base tuned so a boss is tense, not a slog: at ~2.2
 * shots/sec the floor-1 boss (12) is ~5s of fire, the floor-4 boss (48) ~22s — and most pens/stat
 * builds beat that comfortably. The Cootie-Catcher's facet gating makes its effective HP feel higher.
 */
export const BOSS_BASE_HP = 12;

/** Frames the "new page" transition card lingers when entering a floor (~2.3s at 60Hz). */
export const FLOOR_INTRO_FRAMES = 140;

/** The red margin rule's position (cells from the left) — shared by sim hazard + paper render. */
export const MARGIN_CELLS = 1.5;
/** Half-width of the electrified margin's damage band, in px. */
export const MARGIN_HALF_WIDTH = 7;
/** The floor surface on which the margin is electrified (Detention, design §5). */
export const MARGIN_SURFACE = 1;
