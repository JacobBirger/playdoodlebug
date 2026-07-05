/**
 * The BESTIARY — a static catalog of every enemy + boss for the in-game field guide. Presentation
 * data only (names / blurbs / which pages they haunt); the difficulty VALUE is pulled straight from
 * the sim's `FOE_VALUE` so the guide can never drift from the balance table. NOT part of the sim —
 * nothing here feeds `update`, so it can live outside the determinism contract.
 *
 * Floors are 0-indexed pages: 0 The Margins · 1 Detention · 2 The Box Fort · 3 The Last Page. The
 * `floors` list mirrors `foes.ts` KINDS_BY_FLOOR (and, for the tanks, their spawn rules). The secret
 * ENDGAME bosses are DELIBERATELY omitted — the Student (the Cover's final boss) and the Monument (the
 * Altar statue) both stay a surprise until you find them, so the guide only lists the normal-run roster.
 */
import { FoeKind, BossKind, type FoeKindId, type BossKindId } from './sim/types';
import { foeValue, BOSS_INK_VALUE } from './sim/constants';

export const PAGE_NAMES = ['The Margins', 'Detention', 'The Box Fort', 'The Last Page'] as const;

/** A single enemy entry. `value` is its difficulty (== ink) worth; `floors` are the pages it haunts. */
export type BeastEntry = {
  kind: FoeKindId;
  name: string;
  blurb: string;
  floors: readonly number[];
  value: number;
};

/** A boss entry. Bosses are worth a flat BOSS_INK_VALUE; `floors` is where the fight gates the page. */
export type BossEntry = {
  kind: BossKindId;
  name: string;
  blurb: string;
  floors: readonly number[];
  value: number;
  /** true for the two "alternate" bosses a page can coin-flip to (shown as a variant tell). */
  alt?: boolean;
};

const ALL = [0, 1, 2, 3] as const;

/** Every enemy, in roughly the order a player meets them. Values come from FOE_VALUE (single source). */
export const BEASTS: readonly BeastEntry[] = [
  {
    kind: FoeKind.Scribble,
    name: 'Scribble-Tank',
    blurb: 'The baseline grunt: a scrawled tank that wanders and fires on a timer. One hit and it’s gone — the threat is in the numbers.',
    floors: ALL,
    value: foeValue(FoeKind.Scribble),
  },
  {
    kind: FoeKind.Spiral,
    name: 'Spiral Turret',
    blurb: 'A stationary star that spews a slow, rotating spiral of shots. Dig it out of a corner before it fills the room.',
    floors: ALL,
    value: foeValue(FoeKind.Spiral),
  },
  {
    kind: FoeKind.Plane,
    name: 'Paper Plane',
    blurb: 'A fast flyer that lines up on you and dive-bombs in a straight line. Sidestep the run-up.',
    floors: [1, 2, 3],
    value: foeValue(FoeKind.Plane),
  },
  {
    kind: FoeKind.Spitwad,
    name: 'Spitwad',
    blurb: 'Lurks in pencil-smudge, pops out to spit, then hides again. Flush it into the open.',
    floors: [1, 2, 3],
    value: foeValue(FoeKind.Spitwad),
  },
  {
    kind: FoeKind.Pushpin,
    name: 'Pushpin',
    blurb: 'Invulnerable while pinned down — vulnerable only the instant it pops up to fire. Punish the peek.',
    floors: [2, 3],
    value: foeValue(FoeKind.Pushpin),
  },
  {
    kind: FoeKind.Eraser,
    name: 'Eraser Drone',
    blurb: 'A support drone that rubs out your shots and your cover. Kill it first — it un-draws the battlefield.',
    floors: [3],
    value: foeValue(FoeKind.Eraser),
  },
  {
    kind: FoeKind.Doodlebug,
    name: 'Doodlebug',
    blurb: 'The namesake V-1: it buzzes overhead (an audio tell), then goes silent and dive-bombs. When the buzzing stops, move.',
    floors: [2, 3],
    value: foeValue(FoeKind.Doodlebug),
  },
  {
    kind: FoeKind.RedTank,
    name: 'Red Tank',
    blurb: 'A red-ballpoint tank that wanders and lobs wall-bouncing shots that also bust breakable boxes. Its fire runs red so you can read it.',
    floors: [2, 3],
    value: foeValue(FoeKind.RedTank),
  },
  {
    kind: FoeKind.BlackTank,
    name: 'Black Tank',
    blurb: 'A rare 2-HP bruiser with a tactical brain: it leads its shots, kites, and dodges, and its bouncing fire breaks boxes. At most one per room.',
    floors: [3],
    value: foeValue(FoeKind.BlackTank),
  },
  {
    kind: FoeKind.Crumple,
    name: 'Crumple',
    blurb: 'A wad of paper that rolls in a straight line, ricocheting off walls like a stray bullet. Harmless unless it rolls over you.',
    floors: [0, 1],
    value: foeValue(FoeKind.Crumple),
  },
  {
    kind: FoeKind.Inkling,
    name: 'Inkling',
    blurb: 'A timid ink-blot that drifts away from you and only fires when cornered. Herd it into a wall.',
    floors: [0, 1],
    value: foeValue(FoeKind.Inkling),
  },
  {
    kind: FoeKind.PaperClip,
    name: 'Paper Clip',
    blurb: 'A flailing wire clip that skitters around in quick random hops. It can’t shoot — but its bent ends jab you on contact, so don’t let it skitter into you.',
    floors: [0, 1],
    value: foeValue(FoeKind.PaperClip),
  },
  {
    kind: FoeKind.DoodleSprout,
    name: 'Doodle Sprout',
    blurb: 'A rooted blob that keeps budding weak scribbles into the open. Kill the source or drown in grunts.',
    floors: [0, 1],
    value: foeValue(FoeKind.DoodleSprout),
  },
  {
    kind: FoeKind.StapleGun,
    name: 'Staple Gun',
    blurb: 'A stationary turret that fires a fast three-staple burst, then a long reload. Rush it during the reload.',
    floors: [2, 3],
    value: foeValue(FoeKind.StapleGun),
  },
  {
    kind: FoeKind.SmudgeWraith,
    name: 'Smudge Wraith',
    blurb: 'A stalker that’s untouchable while standing on pencil-shading — and smears its own. Catch it on clean paper.',
    floors: [2, 3],
    value: foeValue(FoeKind.SmudgeWraith),
  },
  {
    kind: FoeKind.GlobMother,
    name: 'Glob Mother',
    blurb: 'A heavy 2-HP ink glob that splits into two weak children when it dies. Mind the second wave.',
    floors: [3],
    value: foeValue(FoeKind.GlobMother),
  },
  {
    kind: FoeKind.GlueGunner,
    name: 'Glue Gunner',
    blurb: 'A Box-Fort tank whose slow shots do NO damage — but they stamp glue tiles and, on a direct hit, gum you to a crawl. Amber fire, real nuisance.',
    floors: [2],
    value: foeValue(FoeKind.GlueGunner),
  },
];

/**
 * Every boss EXCEPT The Student (the Cover's secret final boss — left out on purpose). Each page's
 * first three fights coin-flip between a primary and an `alt`; The Hand is the constant floor-4 reveal.
 */
export const BOSSES: readonly BossEntry[] = [
  {
    kind: BossKind.Blot,
    name: 'The Blot',
    blurb: 'A growing ink-blob that swallows the page; the clean ground shrinks toward the centre as it feeds.',
    floors: [0],
    value: BOSS_INK_VALUE,
  },
  {
    kind: BossKind.CrayonWorm,
    name: 'The Crayon Worm',
    blurb: 'A fast segmented worm of crayons. Hit it anywhere; it splits into more pieces (just as quick) and caroms off boxes and walls.',
    floors: [0],
    value: BOSS_INK_VALUE,
    alt: true,
  },
  {
    kind: BossKind.Fortress,
    name: 'The Fortress',
    blurb: 'A cardboard keep — shoot out its four turrets to drop the shield, then crack the core.',
    floors: [1],
    value: BOSS_INK_VALUE,
  },
  {
    kind: BossKind.ThreeRs,
    name: 'The Three Rs',
    blurb: 'A chalkboard with three roaming, firing chalk “eyes.” Pop all three to expose the core.',
    floors: [1],
    value: BOSS_INK_VALUE,
    alt: true,
  },
  {
    kind: BossKind.CootieCatcher,
    name: 'The Cootie-Catcher',
    blurb: 'A folded fortune-teller. Only the open facet is a weak point — read which one gapes and hit it.',
    floors: [2],
    value: BOSS_INK_VALUE,
  },
  {
    kind: BossKind.DiceTower,
    name: 'The Dice Tower',
    blurb: 'A stack of cardboard cubes that telegraphs a slam and sheds a tumbling cube-minion each time you knock off a tier.',
    floors: [2],
    value: BOSS_INK_VALUE,
    alt: true,
  },
  {
    kind: BossKind.Hand,
    name: 'The Hand',
    blurb: 'The kid holding the pen. It draws in fresh adds and erases your cover. The reveal at the end of the run.',
    floors: [3],
    value: BOSS_INK_VALUE,
  },
];
