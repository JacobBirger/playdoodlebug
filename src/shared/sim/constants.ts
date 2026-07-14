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
  startHp: 5,
  glueSlow: 0.42, // movement multiplier while stuck in glue
  glueFrames: 30, // how long a glue touch sticks
} as const;

/** A boss drops one HEALTH pickup on death; touching it restores 1 HP, capped at PLAYER.startHp (5). */
export const HEALTH_DROP = {
  /** how close (px) the player must get to absorb the pickup */
  pickupDist: 22,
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

/**
 * CRUMPLE (FoeKind.Crumple): a wad of paper that rolls in a straight line and ricochets off walls
 * like a bullet. No shooting — a telegraphed, dodgeable contact hazard for the opening pages.
 */
export const CRUMPLE = {
  /** roll speed (px/frame) — slow enough to read & dodge */
  speed: 2.55,
} as const;

/**
 * INKLING (FoeKind.Inkling): a timid ink-blot that drifts AWAY from the player and only fires a
 * slow, weak shot when the player closes inside `fireRange`. Teaches the player to chase & aim.
 */
export const INKLING = {
  /** flee speed (px/frame) */
  speed: 2.25,
  /** body radius (px) — a bigger, rounder ink-blot than the standard grunt (FOE.radius is 13) */
  radius: 20,
  /** only shoots when the player is within this many cells */
  fireRange: 3,
  /** frames between shots while cornered */
  fireMin: 70,
  fireRange2: 50,
  /** its shot is slower than a standard foe bullet */
  shotSpeed: 3,
} as const;

/**
 * PAPER CLIP (FoeKind.PaperClip): skitters in quick short hops in random directions. It has no shot,
 * but it JABS you on contact (a persistent CONTACT_FOE in update.ts) — a lively warm-up target that
 * rewards leading your shots and still punishes letting it skitter into you.
 */
export const PAPERCLIP = {
  /** hop speed (px/frame) while skittering */
  speed: 2.2,
  /** frames between re-rolling a new random hop heading (min + rng up to range) */
  hopMin: 12,
  hopRange: 8,
} as const;

/**
 * DOODLE SPROUT (FoeKind.DoodleSprout): a stationary blob that buds one weak SCRIBBLE on a timer,
 * capped at `maxChildren` alive at once. A soft "kill the source" puzzle. Never moves.
 */
export const SPROUT = {
  /** frames between buds (min + rng up to range) */
  budMin: 150,
  budRange: 90,
  /** most children it keeps alive at once (tracked in f.phase) */
  maxChildren: 2,
} as const;

/**
 * STAPLE GUN (FoeKind.StapleGun): a stationary turret that fires a tight 3-shot burst of fast
 * staples, then a long reload. Punishes standing still in its lane.
 */
export const STAPLE_GUN = {
  /** shots per burst */
  burst: 3,
  /** frames between the shots WITHIN a burst */
  burstGap: 7,
  /** frames of reload after a burst (min + rng up to range) */
  reloadMin: 90,
  reloadRange: 50,
  /** staple speed (px/frame) — faster than a normal foe bullet */
  shotSpeed: 6,
  /** aim spread of the burst (radians, ±) */
  spread: 0.12,
} as const;

/**
 * SMUDGE WRAITH (FoeKind.SmudgeWraith): a stalker that drifts toward the player, hurts on contact, and
 * is invulnerable while standing on a smudge cell (it "melts" into the pencil shading). It also leaves
 * its own smudges behind at random — growing its own cover. Killable only in the open.
 */
export const SMUDGE_WRAITH = {
  /** chase speed (px/frame) */
  speed: 1.4,
  /** per-frame chance it smears a fresh smudge onto its current cell (only on Empty floor) */
  smudgeChance: 0.012,
} as const;

/**
 * GLOB MOTHER (FoeKind.GlobMother): a 2-HP ink glob that splits into two weak children on death.
 * A satisfying late finisher — clear the mother, then mop up the splatter.
 */
export const GLOB_MOTHER = {
  hp: 2,
  /** slow ooze toward the player (px/frame) */
  speed: 0.9,
  /** how many children it spits on death */
  children: 2,
  /** how far (px) the children scatter from the death point */
  scatter: 22,
} as const;

/**
 * GLUE GUNNER (FoeKind.GlueGunner): a Box-Fort tank that wanders like a scribble grunt but fires SLOW,
 * HARMLESS glue shots straight at the player at HALF the grunt's fire rate. Its shot deals no damage —
 * wherever it lands it stamps a Glue tile (slowing floor), and a direct hit GUMS the player: glue-speed
 * movement for `stickFrames` regardless of the tile underfoot, then back to normal.
 */
export const GLUE_GUNNER = {
  /** frames the player stays gummed after a direct hit (3s at 60Hz) — glue speed regardless of terrain */
  stickFrames: 180,
  /** glue-shot speed (px/frame) — a slow, easy-to-read lob */
  shotSpeed: 3,
  /** frames between shots (min + rng up to range). ~2× the Scribble grunt's cadence = "half as often". */
  fireMin: 150,
  fireRange: 120,
} as const;

/** Base hit points for a foe kind — 1 for every grunt (one-hit), 2 for the BLACK TANK & GLOB MOTHER. */
export const foeBaseHp = (kind: number): number =>
  kind === FoeKind.BlackTank
    ? BLACK_TANK.hp
    : kind === FoeKind.GlobMother
      ? GLOB_MOTHER.hp
      : 1;

/**
 * Per-kind DIFFICULTY POINTS. Room generation spends a per-floor budget (see FLOOR_DIFFICULTY) by
 * filling a room with enemies whose points sum into that range — so a room's threat is balanced by
 * the kinds it rolls, not a flat headcount. (Pushpin/Eraser/Doodlebug = 3 by design call.)
 */
export const FOE_VALUE: Record<number, number> = {
  [FoeKind.Scribble]: 3,
  [FoeKind.Spiral]: 5,
  [FoeKind.Plane]: 2,
  [FoeKind.Spitwad]: 3,
  [FoeKind.Pushpin]: 3,
  [FoeKind.Eraser]: 3,
  [FoeKind.Doodlebug]: 3,
  [FoeKind.RedTank]: 4,
  [FoeKind.BlackTank]: 8,
  [FoeKind.Crumple]: 1,
  [FoeKind.Inkling]: 2,
  [FoeKind.PaperClip]: 1,
  [FoeKind.DoodleSprout]: 5,
  [FoeKind.StapleGun]: 3,
  [FoeKind.SmudgeWraith]: 2,
  [FoeKind.GlobMother]: 4,
  [FoeKind.GlueGunner]: 3, // no damage, but the glue tiles + gum are a real area-control nuisance
};

/** Difficulty value of a single foe kind (defaults to 3 for any unlisted kind). */
export const foeValue = (kind: number): number => FOE_VALUE[kind] ?? 3;

/** Ink a boss kill is worth — a flat value (ink is directly proportionate to difficulty; see ink.ts). */
export const BOSS_INK_VALUE = 25;

/**
 * Per-floor difficulty budget [min, max] (points, see FOE_VALUE). A room rolls a random target in
 * this band and fills with enemies until the budget is (roughly) spent. Indexed by floor:
 * 0 The Margins, 1 Detention, 2 The Box Fort, 3 The Last Page.
 */
export const FLOOR_DIFFICULTY: readonly (readonly [number, number])[] = [
  [10, 18], // The Margins
  [15, 22], // Detention
  [20, 25], // The Box Fort
  [22, 26], // The Last Page
];

/** Extra budget points added per INFINITE-NOTEBOOK section, on top of the Last Page band. */
export const INFINITE_DIFFICULTY_PER_SECTION = 6;

/**
 * ENDGAME — THE MONUMENT (the Altar's angel aspect): a pristine graphite "ideal tank" statue. The
 * player shoots it `wakeHits` times to wake it (these hits deal NO HP damage — they just rouse it,
 * regardless of Press Harder). Once awake it's a spread-shot tank-boss (fires `spreadShots` in a
 * `spread` cone instead of 1) with a normal healthbar, reusing the boss framework. On defeat it drops
 * a pencil piece (a snapped-pencil half) — NO heal. Two Altars → two Monuments → the full pencil.
 */
export const MONUMENT = {
  /** shots to land on the dormant statue before it wakes (hit-count, not damage) */
  wakeHits: 5,
  /** body HP once awake (a tense fight, comparable to a floor boss; Press Harder applies) */
  hp: 14,
  /** shots per volley once awake — the spread (3 instead of 1) */
  spreadShots: 3,
  /** total spread cone width (radians) across the 3 shots */
  spread: 0.5,
  /** frames between volleys */
  fire: 70,
  /** spread-shot bullet speed (px/frame) */
  shotSpeed: 3.6,
  /** body radius (a tank-sized statue) */
  radius: 22,
  /** gentle drift speed while awake (px/frame) — it strafes, it doesn't charge */
  driftSpeed: 1.1,
} as const;

/**
 * ENDGAME — THE STUDENT (the secret true-final boss, on The Cover). A pure BULLET-HELL with NO adds/
 * summons: a Mega-Satan-style superboss reskinned as the kid who drew the notebook, fought huge on the
 * front cover. Multi-phase, escalating as HP drops, each phase themed by a TOOL, with ruler-beam sweeps
 * threading between phases. Tuned against the +3 lamination buffer and a likely Press-Harder build.
 *
 * Phases are derived from the HP fraction (boss.stage), so they escalate smoothly:
 *   0 pencil-stroke streams · 1 pen-ink spray · 2 compass-arc beams · 3 eraser-shaving shotgun.
 * Determinism note: bullet COUNTS are fixed (shared daily / replay). Reduced-motion only affects how
 * the dense patterns are DRAWN (client), never how many bullets the sim spawns.
 */
export const STUDENT = {
  /** big HP — the top of the mountain. Long fight, beatable with the lamination buffer + Press Harder. */
  hp: 90,
  /** body radius (drawn huge by the renderer; this is the damageable core) */
  radius: 30,
  /** HP-fraction thresholds for entering phases 1/2/3 (phase 0 above the first). Descending. */
  phaseAt: [0.75, 0.5, 0.25] as const,
  /** drift speed of the body as it hovers over the cover (px/frame) */
  driftSpeed: 0.9,

  // ── phase 0: pencil-stroke streams — tight aimed bursts that "scribble" toward the player ──
  pencilFire: 18, // frames between shots in a stream
  pencilShots: 5, // shots per stream burst
  pencilGap: 95, // frames between streams
  pencilSpeed: 4.2,
  pencilJitter: 0.10, // small aim jitter so the stream reads as a hand-drawn scribble

  // ── phase 1: pen-ink spray — wide radial volleys (an ink flick across the page) ──
  penFire: 70,
  penArms: 14, // bullets per ring
  penSpeed: 3.0,
  penSpin: 0.21, // each ring rotates by this (radians) so the spray sweeps

  // ── phase 2: compass-arc beams — a rotating arc of bullets swept like a compass ──
  compassFire: 7, // frames between arc emissions (rapid → a continuous sweeping wall)
  compassArc: 0.55, // angular width of the arc (radians)
  compassBulletsPerArc: 5,
  compassSweepSpeed: 0.05, // radians/frame the arc centre rotates
  compassSpeed: 3.4,

  // ── phase 3: eraser-shaving shotgun — punchy aimed shotgun cones, with pauses to dodge into ──
  eraserFire: 55,
  eraserPellets: 9,
  eraserSpread: 0.7,
  eraserSpeed: 4.6,

  // ── ruler-beam sweeps — a telegraphed straight beam line that sweeps across, between phases ──
  rulerEvery: 320, // frames between ruler sweeps (independent of phase timer)
  rulerWindup: 60, // telegraph frames before the beam fires
  rulerBullets: 16, // bullets laid along the beam line when it fires
  rulerSpeed: 3.2,
} as const;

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
  /** frames of flame-invulnerability a foe gets after a flame hit — stops the flame STREAM (many
   *  flames/tick) from melting a multi-HP foe (BLACK TANK / GLOB MOTHER) in one pass. 1-HP grunts die
   *  on the first hit regardless, so this only matters for the 2-HP foes. */
  foeDamageEvery: 16,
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
  // PRESS HARDER has no passive STAT_STEP curve — its effect is the boss-damage multiplier
  // (see PRESS_HARDER / bossHitDamage), applied in the boss-damage path, not here.
  [Stat.PressHarder]: 0,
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

/**
 * ENDGAME — THE RED-PEN PACT (the teacher's correction pen). The Altar offers a choice of 3 stat
 * boosts; the player takes ONE, paying a heart. Each boost is LARGE — build-defining, not a +1 — so
 * it grants several stat levels of an EXISTING stat (riding the tested STAT_STEP math). +3 MoveSpeed
 * ≈ +45% of base; +3 FireRate ≈ −48% cooldown — in the "~+50–100% of a base stat" target.
 */
export const PACT = {
  /** how many stat levels one accepted Pact boost grants */
  boostLevels: 3,
  /** hearts of damage paid to accept a Pact (a red strikethrough; recoverable like normal damage) */
  heartCost: 1,
} as const;

/**
 * PRESS HARDER (Stat.PressHarder): the only damage-up in the game, BOSS-ONLY (trash is one-hit).
 * Each level multiplies the damage a player hit deals to a boss/Monument. Multiplicative so stacking
 * it (the run could theoretically take it at both Altars) escalates cleanly.
 */
export const PRESS_HARDER = {
  /** per-level boss-damage multiplier: damage ×= (1 + perLevel × level) */
  perLevel: 0.6,
} as const;

/** Boss damage a single player hit deals, given the player's Press Harder level (≥1, integer). */
export const bossHitDamage = (pressHarderLvl: number): number =>
  Math.max(1, Math.round(1 + PRESS_HARDER.perLevel * pressHarderLvl));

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
  /** head travel speed, px/frame — the FULL-LENGTH starting worm now moves at what USED to be its
   *  first-split speed (old base 1.9 × old speedSplitGain 1.35), so it's a threat from the opening. */
  speed: 2.565,
  /** splits NEVER change speed now (children keep the parent's speed) — set to 1 so childSpeed = speed */
  speedSplitGain: 1,
  /** hard cap on worm speed (unused now that splits don't accelerate; kept ≥ speed so it never clamps) */
  maxSpeed: 4.2,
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
 * THE THREE Rs (alt floor-2 / Detention boss). A chalkboard with three roaming "eyes" of chalk (Isaac
 * Peep-style): each eye orbits the board and fires; the board core is shielded until all three pop.
 * Reuses the Fortress turret array (boss.turrets) for the eyes.
 */
export const THREE_RS = {
  /** number of chalk eyes (weak points to clear) */
  eyes: 3,
  /** hp per eye */
  eyeHp: 2,
  /** orbit radius of the eyes around the board core, in cells */
  orbitCells: 3.2,
  /** orbit angular speed (radians/frame) */
  orbitSpeed: 0.018,
  /** frames between eye volleys while any eye lives */
  eyeFire: 70,
  /** eye bullet speed (px/frame) */
  eyeShot: 3.2,
  /** frames between shots once the core is exposed (faster — the finish) */
  coreFire: 24,
  /** exposed-core bullet speed */
  coreShot: 4,
} as const;

/**
 * THE DICE TOWER (alt floor-3 / Box Fort boss). A stack of cardboard cubes that hops/charges at the
 * player (Isaac Dingle-style) and sheds a tumbling cube minion each time it loses a tier. Always
 * vulnerable; its threat is the telegraphed slam + the minions. Reuses boss.stage (tier), boss.field
 * (telegraph/landing radius), boss.phase (anim) and boss.fire (cadence) — no new Boss fields.
 */
export const DICE_TOWER = {
  /** starting tier count (cubes in the stack); sheds one per HP threshold crossed */
  tiers: 3,
  /** frames it drifts/rests between hops */
  restFrames: 70,
  /** frames of wind-up (shaking + growing telegraph) before a hop */
  windupFrames: 40,
  /** frames it spends charging toward the locked target point */
  chargeFrames: 18,
  /** charge speed (px/frame) while hopping toward the player */
  chargeSpeed: 6.5,
  /** drift speed while resting (px/frame) */
  driftSpeed: 0.8,
  /** number of bullets in the slam ring on landing */
  slamRing: 10,
  /** slam-ring bullet speed (px/frame) */
  slamShot: 3.2,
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

/**
 * ENDGAME — THE COVER's lamination: on entry the player is auto-granted this many OVER-CAP layers
 * (glossy taped-on sheets), regardless of current/max hp. They absorb hits before hp and pop first —
 * this is the ONLY place hp representation exceeds PLAYER.startHp. The normal post-boss heal still
 * respects the cap (owner confirm #3).
 */
export const LAMINATION_LAYERS = 3;

/** Frames the "new page" transition card lingers when entering a floor (~2.3s at 60Hz). */
export const FLOOR_INTRO_FRAMES = 140;

/**
 * Frames every room "holds its breath" on entry (0.5s at 60Hz): the player can't move/aim/shoot and no
 * enemy moves, fires, or acts — a beat to read the room after stepping through a tear. Applies to EVERY
 * room (each enemy room, Barracks, Altar, boss, the Cover), set in loadCurrentRoom.
 */
export const ROOM_FREEZE_FRAMES = 30;

/** The red margin rule's position (cells from the left) — shared by sim hazard + paper render. */
export const MARGIN_CELLS = 1.5;
/** Half-width of the electrified margin's damage band, in px. */
export const MARGIN_HALF_WIDTH = 7;
/** The floor surface on which the margin is electrified (Detention, design §5). */
export const MARGIN_SURFACE = 1;

/** ENDGAME: the surface index for THE COVER — the notebook's marble composition cover (drawPaper
 *  renders the black-and-white marble pattern + the ruled label for this surface, not graph paper). */
export const COVER_SURFACE = 4;
