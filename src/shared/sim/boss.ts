/**
 * The four bosses (design §11). Pure + deterministic via the passed Rng. Each is a giant doodle
 * filling the sheet, with HP = base × floor and an escalating pattern. Defeating the boss clears the
 * room (the normal clear→tear gate then advances the floor).
 *
 *   floor 1 — THE BLOT: a growing ink-blob; the clean ground you can stand on shrinks.
 *   floor 2 — THE FORTRESS: shoot out the cardboard turrets to expose the core.
 *   floor 3 — THE COOTIE-CATCHER: a folded fortune-teller; only the open facet is the weak point.
 *   floor 4 — THE HAND: draws reinforcements, erases your cover, scribbles you out — the reveal.
 */
import type { Rng } from './rng';
import { BOSS_BASE_HP, FOE, WORM, THREE_RS, DICE_TOWER, MONUMENT, STUDENT, foeBaseHp } from './constants';
import {
  Boss,
  BossKind,
  BossKindId,
  Cell,
  FoeKind,
  GameState,
  PenId,
  type Foe,
  type WormBody,
} from './types';
import { setCell, cellAt, solidAt, hurtPlayer, clearPocket } from './world';

/** Crayon barrel colours for THE CRAYON WORM — PALETTE keys cycled along a body so it reads as a
 * box of crayons. Only existing palette colours (the Aesthetic Contract) are used. */
const CRAYON_COLS = ['crimson', 'scorch', 'margin', 'foe', 'ink', 'board'] as const;

/** HP = base × floor (1-indexed). design §11. */
export const bossHp = (floor: number): number => BOSS_BASE_HP * (floor + 1);

/**
 * The boss kind for an area `floor`. Floors 0–2 each roll a deterministic 50/50 between their primary
 * boss and an alternative — the roll is drawn from the boss room's own seeded rng so it's identical
 * for everyone on a given seed (the Daily Doodle promise still holds). Floor 3 (THE HAND) is constant:
 * it's the final reveal and intentionally has no alternative.
 */
const bossKindForFloor = (floor: number, rng: Rng): BossKindId => {
  switch (floor) {
    case 0:
      return rng.next() < 0.5 ? BossKind.Blot : BossKind.CrayonWorm;
    case 1:
      return rng.next() < 0.5 ? BossKind.Fortress : BossKind.ThreeRs;
    case 2:
      return rng.next() < 0.5 ? BossKind.CootieCatcher : BossKind.DiceTower;
    default:
      return BossKind.Hand;
  }
};

const fireBullet = (s: GameState, x: number, y: number, ang: number, speed: number): void => {
  s.bullets.push({
    x,
    y,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    bnc: 0,
    life: 240,
    foe: true,
    pen: PenId.Pencil,
    pierce: 0,
    bounced: false,
    boxBounced: false,
  });
};

const addFoe = (s: GameState, kind: number, x: number, y: number, rng: Rng): void => {
  s.foes.push({
    kind: kind as Foe['kind'],
    x,
    y,
    r: 13,
    ang: rng.range(0, Math.PI * 2),
    dir: rng.range(0, Math.PI * 2),
    turn: 0,
    fire: 40 + rng.range(0, 60),
    phase: rng.range(0, Math.PI * 2),
    shielded: false,
    marked: false,
    hp: foeBaseHp(kind),
    flameCd: 0,
    dead: false,
  });
};

/**
 * Build one worm body of `segLen` crayon links, head at (hx,hy) heading `dir`, laid out straight
 * behind the head so it follows cleanly on the first ticks. `colStart` cycles the crayon colours so a
 * split worm keeps a coherent stripe rather than re-randomising.
 */
const makeWormBody = (
  hx: number,
  hy: number,
  dir: number,
  segLen: number,
  hp: number,
  colStart: number,
  speed: number = WORM.speed
): WormBody => {
  const segs = [];
  for (let i = 0; i < segLen; i++) {
    segs.push({
      x: hx - Math.cos(dir) * WORM.spacing * i,
      y: hy - Math.sin(dir) * WORM.spacing * i,
      col: CRAYON_COLS[(colStart + i) % CRAYON_COLS.length]!,
    });
  }
  // Seed the trail with a DENSE straight tail (one entry per `speed` px travelled) so tail links map
  // to the right lag from frame one — otherwise they collapse onto the oldest point until the buffer
  // fills. Trail index for link i is round(i*spacing/speed), so we need that many entries behind it.
  const trail = [];
  const need = Math.min(WORM.trailLen, Math.ceil((segLen * WORM.spacing) / speed) + 1);
  for (let k = 0; k < need; k++) {
    trail.push({ x: hx - Math.cos(dir) * speed * k, y: hy - Math.sin(dir) * speed * k });
  }
  return { segs, hp, dir, speed, turn: WORM.turnEvery, trail };
};

/**
 * Spawn the boss for a given area `floor` (its kind + base HP). `extraScale` (0 in Daily) bumps HP for
 * INFINITE NOTEBOOK: each section's boss is tougher than the last (HP grows with the section index).
 * `rng` (the room's seeded rng) only matters for floor 0, where the boss kind is rolled (Blot/Worm).
 */
export const spawnBoss = (s: GameState, floor: number, rng: Rng, extraScale = 0): void => {
  const kind = bossKindForFloor(floor, rng);
  const cx = (s.cols / 2) * s.cell;
  const cy = (s.rows / 2) * s.cell;
  const hp = bossHp(floor) + BOSS_BASE_HP * extraScale;

  const boss: Boss = {
    kind,
    x: cx,
    y: s.rows * s.cell * 0.32,
    r: 34,
    hp,
    maxHp: hp,
    stage: 0,
    phase: 0,
    fire: 60,
    hitFlash: 0,
    flameCd: 0,
    turrets: [],
    facets: [],
    worms: [],
    field: 0,
    dir: 0,
    dead: false,
  };

  if (kind === BossKind.CrayonWorm) {
    // a single roaming worm in the upper arena; head is the weak point, splits when killed
    boss.x = cx;
    boss.y = s.rows * s.cell * 0.3;
    boss.r = WORM.headR;
    // The head is the ONLY part that collides (tail links just sample the head's trail). If a cardboard/
    // tape cluster from scatterClusters lands on the spawn point the head starts embedded, and stepWormBody
    // keeps reverting into the wall every frame — the worm never escapes and can't be shot (softlock).
    // Carve a small clear pocket around the head so it always spawns in open floor and can move out.
    clearPocket(s, boss.x, boss.y, 1);
    boss.worms = [makeWormBody(boss.x, boss.y, Math.PI / 2, WORM.startSegs, hp, 0)];
  } else if (kind === BossKind.Fortress) {
    // four cardboard turrets around the core; the core is shielded while any survive
    const positions = [
      [cx - s.cell * 4, cy - s.cell * 2],
      [cx + s.cell * 4, cy - s.cell * 2],
      [cx - s.cell * 4, cy + s.cell * 2],
      [cx + s.cell * 4, cy + s.cell * 2],
    ];
    boss.x = cx;
    boss.y = cy;
    boss.turrets = positions.map(([tx, ty]) => ({ x: tx!, y: ty!, hp: 3, dead: false }));
  } else if (kind === BossKind.CootieCatcher) {
    // four facets; one opens at a time as the weak point
    boss.x = cx;
    boss.y = cy;
    boss.facets = [0, 1, 2, 3].map((i) => ({ ang: (i / 4) * Math.PI * 2, open: i === 0 }));
  } else if (kind === BossKind.ThreeRs) {
    // a chalkboard core at centre; three chalk "eyes" orbit it (reuse the turret array). The core is
    // shielded until every eye is popped (Fortress-style gating).
    boss.x = cx;
    boss.y = cy;
    boss.r = 30;
    const rad = THREE_RS.orbitCells * s.cell;
    boss.turrets = Array.from({ length: THREE_RS.eyes }, (_, i) => {
      const a = (i / THREE_RS.eyes) * Math.PI * 2;
      return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, hp: THREE_RS.eyeHp, dead: false };
    });
  } else if (kind === BossKind.DiceTower) {
    // a stack of cardboard cubes that hops at the player and sheds a cube minion per lost tier.
    // stage = current tier count; field = telegraph/landing radius (0 while resting); fire = rest timer.
    boss.x = cx;
    boss.y = cy;
    boss.r = 30;
    boss.stage = DICE_TOWER.tiers;
    boss.field = 0;
    boss.fire = DICE_TOWER.restFrames;
  } else if (kind === BossKind.Blot) {
    // the clean ground starts large and shrinks toward the centre
    boss.field = Math.min(s.cols, s.rows) * s.cell * 0.55;
  } else {
    // The Hand hovers and reaches
    boss.field = s.cell * 3;
  }

  s.boss = boss;
  s.foes = [];
};

/**
 * ENDGAME — spawn THE MONUMENT in the Altar. It starts DORMANT (a pristine graphite statue): `stage`
 * holds the wake-hits remaining (MONUMENT.wakeHits → 0). While dormant it takes no HP damage and
 * doesn't fire; landing `wakeHits` shots rouses it into a spread-shot tank-boss with `MONUMENT.hp`.
 * Sits in the upper arena like the other bosses so the fight opens with room to read it.
 */
export const spawnMonument = (s: GameState, rng: Rng): void => {
  void rng; // (kept for signature parity with spawnBoss; the Monument needs no rolled variation)
  const cx = (s.cols / 2) * s.cell;
  const boss: Boss = {
    kind: BossKind.Monument,
    x: cx,
    y: s.rows * s.cell * 0.32,
    r: MONUMENT.radius,
    hp: MONUMENT.hp,
    maxHp: MONUMENT.hp,
    stage: MONUMENT.wakeHits, // wake-hits remaining; 0 ⇒ awake
    phase: Math.PI / 2, // hull faces down (toward the player's arena) while it's a statue
    fire: MONUMENT.fire,
    hitFlash: 0,
    flameCd: 0,
    turrets: [],
    facets: [],
    worms: [],
    field: 1, // wander re-roll timer — ticks to 0 on the first awake frame to pick a heading
    dir: Math.PI / 2,
    dead: false,
  };
  s.boss = boss;
  s.foes = [];
};

/** Is THE MONUMENT still dormant (not yet woken by the required hits)? */
export const monumentDormant = (boss: Boss): boolean =>
  boss.kind === BossKind.Monument && boss.stage > 0;

/**
 * ENDGAME — spawn THE STUDENT in The Cover (the secret true-final boss). A big-HP bullet-hell hovering
 * over the front cover. `field` is the ruler-sweep countdown (counts down to a telegraph then a beam),
 * `dir` the locked ruler angle, `stage` the tool-phase (recomputed from HP each tick in stepStudent).
 */
export const spawnStudent = (s: GameState): void => {
  const cx = (s.cols / 2) * s.cell;
  const boss: Boss = {
    kind: BossKind.Student,
    x: cx,
    y: s.rows * s.cell * 0.28,
    r: STUDENT.radius,
    hp: STUDENT.hp,
    maxHp: STUDENT.hp,
    stage: 0,
    phase: 0,
    fire: STUDENT.pencilGap,
    hitFlash: 0,
    flameCd: 0,
    turrets: [],
    facets: [],
    worms: [],
    field: STUDENT.rulerEvery, // ruler-sweep cooldown
    dir: 0,
    dead: false,
  };
  s.boss = boss;
  s.foes = [];
};

/** THE STUDENT's current tool-phase (0..3) from its HP fraction — escalates as it's worn down. */
const studentPhase = (boss: Boss): number => {
  const frac = boss.hp / boss.maxHp;
  if (frac > STUDENT.phaseAt[0]) return 0;
  if (frac > STUDENT.phaseAt[1]) return 1;
  if (frac > STUDENT.phaseAt[2]) return 2;
  return 3;
};

/**
 * Is the boss's CORE (boss.x/y body circle) currently damageable by a bullet/flame? The Fortress core
 * is shielded until its turrets fall. THE CRAYON WORM has no central core — its only weak points are
 * the per-body heads (handled in hitBoss), so the generic body/flame collision must skip it.
 */
export const bossVulnerable = (boss: Boss): boolean => {
  // Fortress AND THE THREE Rs shield their core until every part (turret / chalk eye) is destroyed.
  if (boss.kind === BossKind.Fortress || boss.kind === BossKind.ThreeRs) {
    return boss.turrets.every((t) => t.dead);
  }
  if (boss.kind === BossKind.CrayonWorm) return false;
  // THE MONUMENT takes no HP damage until it's been woken (the wake hits are handled in hitBoss).
  if (boss.kind === BossKind.Monument) return boss.stage <= 0;
  return true;
};

/** Apply damage to the boss core (callers handle turret/facet hits separately). */
export const damageBoss = (boss: Boss, amount: number): void => {
  if (!bossVulnerable(boss)) return;
  boss.hp -= amount;
  boss.hitFlash = 9; // clearly visible flash so hits register to the player
  if (boss.hp <= 0) boss.dead = true;
};

const stepBlot = (s: GameState, boss: Boss): void => {
  // The blob drifts gently; the CLEAN ground is the ring AROUND the blob, so the player naturally
  // orbits the thing they're shooting. The safe radius shrinks as the blot weakens (escalation), but
  // starts generous so the rule is learnable before it bites.
  boss.phase += 0.025;
  boss.x = (s.cols / 2) * s.cell + Math.cos(boss.phase) * s.cell * 2;
  boss.y = (s.rows / 2) * s.cell + Math.sin(boss.phase * 0.8) * s.cell * 1.5;
  const minField = Math.min(s.cols, s.rows) * s.cell * 0.34;
  const maxField = Math.min(s.cols, s.rows) * s.cell * 0.62;
  boss.field = minField + (maxField - minField) * (boss.hp / boss.maxHp);
  // outside the clean ring (centred on the blob) the spilled ink hurts — but never instantly:
  // a short grace beyond i-frames so a quick clip back inside is survivable.
  const p = s.player;
  if (p.inv <= 0 && Math.hypot(p.x - boss.x, p.y - boss.y) > boss.field) {
    hurtPlayer(p);
  }
  boss.fire--;
  if (boss.fire <= 0) {
    boss.fire = 85;
    const a = Math.atan2(p.y - boss.y, p.x - boss.x);
    for (let i = -1; i <= 1; i++) fireBullet(s, boss.x, boss.y, a + i * 0.25, 3.0);
  }
};

const stepFortress = (s: GameState, boss: Boss): void => {
  // turrets fire while alive; once all are gone the exposed core fires faster
  boss.phase += 1;
  const exposed = boss.turrets.every((t) => t.dead);
  boss.fire--;
  if (boss.fire <= 0) {
    if (exposed) {
      boss.fire = 26;
      const a = Math.atan2(s.player.y - boss.y, s.player.x - boss.x);
      fireBullet(s, boss.x, boss.y, a, 4);
    } else {
      boss.fire = 40;
      for (const t of boss.turrets) {
        if (t.dead) continue;
        const a = Math.atan2(s.player.y - t.y, s.player.x - t.x);
        fireBullet(s, t.x, t.y, a, 3.2);
      }
    }
  }
};

const stepCootie = (s: GameState, boss: Boss, rng: Rng): void => {
  // the fortune-teller chomps: facets rotate, the open one cycles every chomp
  boss.phase += 0.02;
  boss.x = (s.cols / 2) * s.cell + Math.cos(boss.phase) * s.cell * 3;
  boss.y = (s.rows / 2) * s.cell + Math.sin(boss.phase * 1.3) * s.cell * 2;
  for (const f of boss.facets) f.ang += 0.02;
  boss.fire--;
  if (boss.fire <= 0) {
    boss.fire = 55;
    // chomp: open a different facet (the weak point) and spit shots from the others
    const open = boss.facets.findIndex((f) => f.open);
    boss.facets.forEach((f) => (f.open = false));
    const next = (open + 1 + rng.int(boss.facets.length - 1)) % boss.facets.length;
    boss.facets[next]!.open = true;
    boss.facets.forEach((f) => {
      if (!f.open) fireBullet(s, boss.x, boss.y, f.ang + boss.phase, 3.4);
    });
  }
};

const stepHand = (s: GameState, boss: Boss, rng: Rng): void => {
  // the hand hovers above, draws adds, erases the player's cover, and scribbles down at the player
  boss.phase += 0.02;
  boss.x = (s.cols / 2) * s.cell + Math.cos(boss.phase) * s.cell * 4;
  boss.y = s.rows * s.cell * 0.28 + Math.sin(boss.phase * 1.5) * s.cell;
  boss.fire--;
  if (boss.fire <= 0) {
    boss.fire = 90;
    boss.stage = (boss.stage + 1) % 3;
    if (boss.stage === 0) {
      // draw reinforcements
      for (let i = 0; i < 2; i++) {
        addFoe(s, FoeKind.Scribble, s.cell * (2 + rng.int(s.cols - 4)), s.cell * (s.rows - 3), rng);
      }
    } else if (boss.stage === 1) {
      // erase a patch of the player's cover near them
      const gx = Math.floor(s.player.x / s.cell);
      const gy = Math.floor(s.player.y / s.cell);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (cellAt(s, gx + ox, gy + oy) === Cell.Cardboard) setCell(s, gx + ox, gy + oy, Cell.Empty);
        }
      }
    } else {
      // scribble down: a burst aimed at the player
      const a = Math.atan2(s.player.y - boss.y, s.player.x - boss.x);
      for (let i = -2; i <= 2; i++) fireBullet(s, boss.x, boss.y, a + i * 0.18, 3.8);
    }
  }
};

const stepThreeRs = (s: GameState, boss: Boss): void => {
  // THE THREE Rs: the board core sits still; the chalk eyes orbit it and fire while alive. Once every
  // eye is popped the core is exposed and fires a faster aimed shot (the finish). Eyes live in turrets[].
  boss.phase += THREE_RS.orbitSpeed;
  const rad = THREE_RS.orbitCells * s.cell;
  boss.turrets.forEach((t, i) => {
    if (t.dead) return;
    const a = boss.phase + (i / boss.turrets.length) * Math.PI * 2;
    t.x = boss.x + Math.cos(a) * rad;
    t.y = boss.y + Math.sin(a) * rad;
  });
  const exposed = boss.turrets.every((t) => t.dead);
  boss.fire--;
  if (boss.fire <= 0) {
    if (exposed) {
      boss.fire = THREE_RS.coreFire;
      const a = Math.atan2(s.player.y - boss.y, s.player.x - boss.x);
      fireBullet(s, boss.x, boss.y, a, THREE_RS.coreShot);
    } else {
      boss.fire = THREE_RS.eyeFire;
      for (const t of boss.turrets) {
        if (t.dead) continue;
        const a = Math.atan2(s.player.y - t.y, s.player.x - t.x);
        fireBullet(s, t.x, t.y, a, THREE_RS.eyeShot);
      }
    }
  }
};

const stepDiceTower = (s: GameState, boss: Boss, rng: Rng): void => {
  // THE DICE TOWER: a hop/charge state machine. stage = current tier; field = telegraph/landing
  // radius (also reused as the hop phase signal: while charging, field stays at its peak). The three
  // states are driven off boss.fire + boss.phase so no new Boss fields are needed:
  //   resting (phase 0): drift, count down boss.fire → enter wind-up
  //   wind-up  (phase 1): shake in place, grow the telegraph, lock the target → enter charge
  //   charge   (phase 2): leap toward the locked heading, then slam (ring of bullets) → back to rest
  const p = s.player;
  // shed a cube minion each time HP drops past an evenly-spaced tier threshold (Dingle "split").
  const tierByHp = 1 + Math.floor((boss.hp / boss.maxHp) * DICE_TOWER.tiers - 1e-6);
  if (tierByHp < boss.stage && boss.stage > 1) {
    boss.stage--;
    addFoe(s, FoeKind.Crumple, boss.x, boss.y, rng); // a tumbling cube minion
  }

  if (boss.phase < 1) {
    // RESTING: gentle drift toward the player; tick toward the next hop
    const a = Math.atan2(p.y - boss.y, p.x - boss.x);
    boss.x += Math.cos(a) * DICE_TOWER.driftSpeed;
    boss.y += Math.sin(a) * DICE_TOWER.driftSpeed;
    boss.field = 0;
    boss.fire--;
    if (boss.fire <= 0) {
      boss.phase = 1; // begin wind-up
      boss.fire = DICE_TOWER.windupFrames;
      boss.dir = a; // lock the hop heading toward where the player is now
    }
  } else if (boss.phase < 2) {
    // WIND-UP: shake in place, grow the telegraph radius (renderer reads boss.field)
    boss.field = (1 - boss.fire / DICE_TOWER.windupFrames) * (s.cell * 2.2);
    boss.fire--;
    if (boss.fire <= 0) {
      boss.phase = 2; // begin the charge
      boss.fire = DICE_TOWER.chargeFrames;
    }
  } else {
    // CHARGE: leap along the locked heading; on landing, slam a ring of bullets and reset
    boss.x += Math.cos(boss.dir) * DICE_TOWER.chargeSpeed;
    boss.y += Math.sin(boss.dir) * DICE_TOWER.chargeSpeed;
    // keep it inside the page
    const pad = boss.r + s.cell;
    boss.x = Math.max(pad, Math.min(s.cols * s.cell - pad, boss.x));
    boss.y = Math.max(pad, Math.min(s.rows * s.cell - pad, boss.y));
    boss.fire--;
    if (boss.fire <= 0) {
      // SLAM: a ring of bullets bursts from the landing point
      for (let i = 0; i < DICE_TOWER.slamRing; i++) {
        fireBullet(s, boss.x, boss.y, (i / DICE_TOWER.slamRing) * Math.PI * 2, DICE_TOWER.slamShot);
      }
      boss.phase = 0; // back to resting
      boss.field = 0;
      boss.fire = DICE_TOWER.restFrames;
    }
  }
};

/**
 * Move one worm body: steer the head toward its heading (periodically re-rolled with a bias toward
 * the player), bounce off the arena bounds, push the new head onto the trail, then lay each tail link
 * along the trail at a fixed spacing so the body follows the head with lag (the slither).
 */
const stepWormBody = (s: GameState, w: WormBody, rng: Rng): void => {
  const p = s.player;
  const head = w.segs[0]!;

  w.turn--;
  if (w.turn <= 0) {
    w.turn = WORM.turnEvery;
    // bias the new heading toward the player, then add deterministic jitter
    const toP = Math.atan2(p.y - head.y, p.x - head.x);
    w.dir = toP + rng.range(-WORM.turnJitter, WORM.turnJitter);
  }

  // steer current heading toward dir, then advance (per-body speed: split worms move faster)
  let hx = head.x + Math.cos(w.dir) * w.speed;
  let hy = head.y + Math.sin(w.dir) * w.speed;
  // bounce off the arena edges (a margin in from the walls) so the worm stays on the page
  const pad = WORM.headR + s.cell * 0.5;
  const maxX = s.cols * s.cell - pad;
  const maxY = s.rows * s.cell - pad;
  if (hx < pad || hx > maxX) {
    w.dir = Math.PI - w.dir;
    hx = Math.min(maxX, Math.max(pad, hx));
  }
  if (hy < pad || hy > maxY) {
    w.dir = -w.dir;
    hy = Math.min(maxY, Math.max(pad, hy));
  }
  // bounce off solid terrain too (cardboard boxes + tape walls) — axis-separated reflection so the
  // head deflects off whichever side it hit instead of burrowing through it.
  if (solidAt(s, hx, head.y)) {
    w.dir = Math.PI - w.dir;
    hx = head.x; // don't enter the blocked cell this frame
  }
  if (solidAt(s, head.x, hy)) {
    w.dir = -w.dir;
    hy = head.y;
  }
  head.x = hx;
  head.y = hy;

  // record head history; tail links sample it at increasing lag for a smooth follow
  w.trail.unshift({ x: hx, y: hy });
  if (w.trail.length > WORM.trailLen) w.trail.pop();
  for (let i = 1; i < w.segs.length; i++) {
    const idx = Math.min(w.trail.length - 1, Math.round((i * WORM.spacing) / w.speed));
    const t = w.trail[idx]!;
    w.segs[i]!.x = t.x;
    w.segs[i]!.y = t.y;
  }

  // every crayon link does contact damage (i-frame gated, like the other bosses' bodies)
  if (p.hp > 0 && p.inv <= 0) {
    for (const seg of w.segs) {
      if (Math.hypot(p.x - seg.x, p.y - seg.y) < WORM.segR + p.r) {
        hurtPlayer(p);
        break;
      }
    }
  }
};

const stepCrayonWorm = (s: GameState, boss: Boss, rng: Rng): void => {
  for (const w of boss.worms) stepWormBody(s, w, rng);
  // keep the shared health bar honest: total HP is the sum across surviving bodies
  boss.hp = boss.worms.reduce((sum, w) => sum + Math.max(0, w.hp), 0);
  // mirror the lead head onto the boss core (for the health-bar label position etc.)
  const lead = boss.worms[0]?.segs[0];
  if (lead) {
    boss.x = lead.x;
    boss.y = lead.y;
  }
  if (boss.worms.length === 0) boss.dead = true;
};

/**
 * Damage worm body `w` (a hit on ANY of its crayon links chips the whole body's shared hp). At/below
 * 0 hp a body that is still long enough SPLITS into two shorter, softer — and FASTER — worms (Larry
 * Jr.); a too-short body simply dies. Deterministic via the passed rng.
 */
export const damageWorm = (boss: Boss, w: WormBody, rng: Rng, amount = 1): void => {
  w.hp -= amount;
  boss.hitFlash = 9;
  if (w.hp > 0) return;

  const i = boss.worms.indexOf(w);
  if (i < 0) return;
  if (w.segs.length >= WORM.minSplitSegs) {
    // cut the chain in two; each half becomes its own worm heading apart, with ~half the hp. Children
    // INHERIT the parent's speed unchanged (WORM.speedSplitGain is 1) — splitting never accelerates it.
    const mid = Math.floor(w.segs.length / 2);
    const front = w.segs.slice(0, mid);
    const back = w.segs.slice(mid);
    const half = Math.max(1, Math.ceil(WORM.startSegs / 4));
    const childSpeed = Math.min(WORM.maxSpeed, w.speed * WORM.speedSplitGain);
    const fh = front[0]!;
    const bh = back[0]!;
    const a = makeWormBody(fh.x, fh.y, rng.range(0, Math.PI * 2), front.length, half, 0, childSpeed);
    const b = makeWormBody(bh.x, bh.y, rng.range(0, Math.PI * 2), back.length, half, mid, childSpeed);
    boss.worms.splice(i, 1, a, b);
  } else {
    // too short to split — this worm dies
    boss.worms.splice(i, 1);
  }
  if (boss.worms.length === 0) boss.dead = true;
};

const stepMonument = (s: GameState, boss: Boss, rng: Rng): void => {
  // DORMANT: a still statue — it neither moves nor fires until woken (wake hits land in hitBoss).
  if (boss.stage > 0) return;
  // AWAKE: it behaves like the tank ENEMY (a RedTank-style wanderer) — just big, and it fires a
  // 3-shot spread instead of one. boss.dir = wander heading (re-rolled on a timer), boss.phase = the
  // hull facing eased toward travel (the tank-feel; the renderer reads it), boss.field = re-roll timer.
  const p = s.player;
  const toP = Math.atan2(p.y - boss.y, p.x - boss.x);

  // wander: periodically pick a new random heading (same cadence/feel as the RedTank grunt)
  boss.field--;
  if (boss.field <= 0) {
    boss.dir = rng.range(0, Math.PI * 2);
    boss.field = 40 + rng.range(0, 60);
  }
  let nx = boss.x + Math.cos(boss.dir) * MONUMENT.driftSpeed;
  let ny = boss.y + Math.sin(boss.dir) * MONUMENT.driftSpeed;
  // bounce off the arena bounds (and a solid cell) instead of grinding into them, then keep clear
  const pad = boss.r + s.cell * 0.5;
  if (nx < pad || nx > s.cols * s.cell - pad) {
    boss.dir = Math.PI - boss.dir;
    nx = boss.x;
  }
  if (ny < pad || ny > s.rows * s.cell - pad) {
    boss.dir = -boss.dir;
    ny = boss.y;
  }
  if (!solidAt(s, nx, ny)) {
    boss.x = nx;
    boss.y = ny;
  } else {
    boss.dir = rng.range(0, Math.PI * 2); // nudged into a box — pick a fresh heading next frame
  }
  // ease the hull facing toward the travel direction (the same tank-feel the player + RedTank have)
  boss.phase += (((boss.dir - boss.phase + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * FOE.turnLerp;

  // fire a 3-shot spread toward the player on a timer (the turret tracks the player — see drawMonument)
  boss.fire--;
  if (boss.fire <= 0) {
    boss.fire = MONUMENT.fire;
    const n: number = MONUMENT.spreadShots;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) - 0.5 : 0; // -0.5..0.5 across the cone
      fireBullet(s, boss.x, boss.y, toP + t * MONUMENT.spread, MONUMENT.shotSpeed);
    }
  }
};

/** Lay a line of `n` bullets along the ruler beam from (x,y) heading `ang` — a straight wall sweep. */
const fireRulerBeam = (s: GameState, x: number, y: number, ang: number): void => {
  for (let i = 0; i < STUDENT.rulerBullets; i++) {
    // bullets spaced along the beam so it reads as a solid ruler line crossing the page
    const ox = x + Math.cos(ang) * (i - STUDENT.rulerBullets / 2) * s.cell * 0.55;
    const oy = y + Math.sin(ang) * (i - STUDENT.rulerBullets / 2) * s.cell * 0.55;
    // each beam bullet travels PERPENDICULAR to the ruler line (the line sweeps forward)
    fireBullet(s, ox, oy, ang + Math.PI / 2, STUDENT.rulerSpeed);
  }
};

const stepStudent = (s: GameState, boss: Boss): void => {
  const p = s.player;
  boss.stage = studentPhase(boss); // tool-phase tracks HP

  // hover/drift gently over the cover (a slow figure-eight) so it isn't a static target
  boss.phase += 0.02;
  boss.x = (s.cols / 2) * s.cell + Math.cos(boss.phase) * s.cell * 3;
  boss.y = s.rows * s.cell * 0.28 + Math.sin(boss.phase * 2) * s.cell * 1.2;

  const toP = Math.atan2(p.y - boss.y, p.x - boss.x);

  // ── ruler-beam sweep (threads between phases, independent of the phase timer) ──
  boss.field--;
  if (boss.field === STUDENT.rulerWindup) {
    boss.dir = toP; // lock the beam toward the player as the telegraph begins
  }
  if (boss.field <= 0) {
    fireRulerBeam(s, boss.x, boss.y, boss.dir);
    boss.field = STUDENT.rulerEvery; // reset the sweep cooldown
  }

  // ── tool-phase attack (NO adds — every phase is pure bullets) ──
  boss.fire--;
  if (boss.fire > 0) return;
  switch (boss.stage) {
    case 0: {
      // PENCIL-STROKE STREAMS: a short burst of aimed shots with a hand-drawn jitter. We emit the
      // whole burst across this volley (deterministic) then wait pencilGap before the next stream.
      for (let i = 0; i < STUDENT.pencilShots; i++) {
        const jitter = (i - STUDENT.pencilShots / 2) * STUDENT.pencilJitter;
        fireBullet(s, boss.x, boss.y, toP + jitter, STUDENT.pencilSpeed);
      }
      boss.fire = STUDENT.pencilGap;
      break;
    }
    case 1: {
      // PEN-INK SPRAY: a full radial ring, rotated a little each volley so the spray sweeps around.
      const base = boss.phase * STUDENT.penSpin;
      for (let i = 0; i < STUDENT.penArms; i++) {
        fireBullet(s, boss.x, boss.y, base + (i / STUDENT.penArms) * Math.PI * 2, STUDENT.penSpeed);
      }
      boss.fire = STUDENT.penFire;
      break;
    }
    case 2: {
      // COMPASS-ARC BEAMS: a narrow arc of bullets, its centre rotating like a compass — emitted
      // rapidly so the arc reads as a continuous sweeping wall to thread.
      const centre = toP + Math.sin(boss.phase * 3) * STUDENT.compassSweepSpeed * 30;
      const n = STUDENT.compassBulletsPerArc;
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) - 0.5 : 0;
        fireBullet(s, boss.x, boss.y, centre + t * STUDENT.compassArc, STUDENT.compassSpeed);
      }
      boss.fire = STUDENT.compassFire;
      break;
    }
    default: {
      // ERASER-SHAVING SHOTGUN: a punchy aimed cone with a longer pause to dodge into.
      const n = STUDENT.eraserPellets;
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) - 0.5 : 0;
        fireBullet(s, boss.x, boss.y, toP + t * STUDENT.eraserSpread, STUDENT.eraserSpeed);
      }
      boss.fire = STUDENT.eraserFire;
      break;
    }
  }
};

/** Advance the active boss one tick. Caller guarantees boss is present and alive, player alive. */
export const stepBoss = (s: GameState, rng: Rng): void => {
  const boss = s.boss;
  if (!boss || boss.dead) return;
  if (boss.hitFlash > 0) boss.hitFlash--;
  switch (boss.kind) {
    case BossKind.Blot:
      stepBlot(s, boss);
      break;
    case BossKind.Fortress:
      stepFortress(s, boss);
      break;
    case BossKind.CootieCatcher:
      stepCootie(s, boss, rng);
      break;
    case BossKind.Hand:
      stepHand(s, boss, rng);
      break;
    case BossKind.CrayonWorm:
      stepCrayonWorm(s, boss, rng);
      break;
    case BossKind.ThreeRs:
      stepThreeRs(s, boss);
      break;
    case BossKind.DiceTower:
      stepDiceTower(s, boss, rng);
      break;
    case BossKind.Monument:
      stepMonument(s, boss, rng);
      break;
    case BossKind.Student:
      stepStudent(s, boss);
      break;
  }

  // boss body touches the player — the worm handles its own per-segment contact in its step. A
  // DORMANT Monument is an inert statue, so it deals no contact damage until it wakes.
  const p = s.player;
  if (
    boss.kind !== BossKind.CrayonWorm &&
    !monumentDormant(boss) &&
    p.hp > 0 &&
    p.inv <= 0 &&
    Math.hypot(p.x - boss.x, p.y - boss.y) < boss.r + p.r
  ) {
    hurtPlayer(p);
  }
};
