/**
 * Tunable sim constants. All gameplay numbers live here so balance passes touch one file and the
 * sim stays free of magic numbers. Values ported from doodlebug-demo.html where applicable.
 */
import { PenId } from './types';

export const CELL = 44;

export const PLAYER = {
  radius: 14,
  speed: 3.0,
  invFrames: 70, // i-frames after a hit
  startHp: 3,
} as const;

export const FOE = {
  radius: 13,
  speed: 1.25,
  /** turret turn-rate toward heading */
  turnLerp: 0.15,
} as const;

export type PenSpec = {
  name: string;
  bounces: number;
  /** fire cooldown in frames */
  cd: number;
  /** projectile speed (0 = not a projectile, e.g. flame cone) */
  speed: number;
  /** palette key for the round */
  col: string;
  blurb: string;
};

/** Phase-1 pens. Pencil ricochets (bounce stat); Scorch is a short flame cone. */
export const PENS: Record<PenId, PenSpec> = {
  [PenId.Pencil]: {
    name: 'PENCIL',
    bounces: 2,
    // ~2.2 shots/sec at 60Hz — deliberate cadence so each ricochet shot reads & matters
    cd: 27,
    speed: 7.2,
    col: 'graphite',
    blurb: 'ricochet',
  },
  [PenId.Scorch]: {
    name: 'SCORCH',
    bounces: 0,
    cd: 6,
    speed: 0,
    col: 'scorch',
    blurb: 'ignites cardboard',
  },
};

export const BULLET = {
  life: 160,
  radius: 3,
} as const;

export const FOE_BULLET = {
  speed: 4,
  life: 150,
} as const;

export const SCORCH = {
  /** flames emitted per shot */
  count: 7,
  spread: 0.7,
  minSpeed: 2,
  maxSpeed: 3,
  minLife: 16,
  maxLife: 24,
} as const;
