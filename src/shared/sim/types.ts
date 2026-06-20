/**
 * Core simulation types. PURE — no DOM, no Devvit. The shared tsconfig compiles this with a
 * DOM-free lib, so any accidental browser API use fails to compile. Render reads these; it never
 * writes them.
 *
 * Style: type aliases (not interfaces), per AGENTS.md.
 */

/** A wall/terrain cell. Indices are stable — they're serialized into UGC rooms and saved seeds. */
export const Cell = {
  Empty: 0,
  Cardboard: 1, // 2-stage destructible, flammable
  Tape: 2, // indestructible, ricochet surface
} as const;
export type CellId = (typeof Cell)[keyof typeof Cell];

/** The two pens a Phase-1 player holds. The full pen roster arrives in Phase 2. */
export const PenId = {
  Pencil: 0, // ricochet baseline — the bounce stat lives here
  Scorch: 1, // short flame cone, ignites cardboard
} as const;
// Intentional const+type merge so `PenId.Pencil` (value) and `: PenId` (type) both read naturally.
// eslint-disable-next-line no-redeclare
export type PenId = (typeof PenId)[keyof typeof PenId];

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
  /** index into the equipped pens array */
  gun: PenId;
  /** fire cooldown countdown in frames */
  fireCd: number;
};

export type Bullet = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** remaining ricochet bounces; <0 => expire */
  bnc: number;
  /** life in frames */
  life: number;
  /** true = fired by an enemy (hurts the player), false = player's */
  foe: boolean;
};

export type Flame = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
};

export type Foe = {
  x: number;
  y: number;
  r: number;
  ang: number;
  /** current wander heading */
  dir: number;
  /** frames until it re-rolls its wander heading */
  turn: number;
  /** frames until it next fires */
  fire: number;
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
  aimX: 0,
  aimY: 0,
});

export type GameState = {
  seed: number;
  /** grid dimensions in cells */
  cols: number;
  rows: number;
  cell: number;
  /** row-major grid[y][x] of CellId */
  grid: CellId[][];
  /** cardboard hp keyed "x,y" — absent => full (2) */
  cardHp: Record<string, number>;
  player: Player;
  bullets: Bullet[];
  foes: Foe[];
  flames: Flame[];
  parts: Particle[];
  exit: Exit;
  /** zero-based room index within the run */
  room: number;
  /** monotonically increasing sim tick — drives any time-based determinism */
  tick: number;
};
