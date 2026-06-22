/**
 * Cosmetic catalog — the shared source of truth for the Ink Ammo shop. Client (shop UI + tank render)
 * and server (purchase/equip validation) both import this so prices and ownership can never disagree.
 *
 * STABLE IDS: every cosmetic `id` and every `CosmeticSlot` value is serialized into Redis (a player's
 * owned set + equipped loadout). They are APPEND-ONLY — never renumber or rename an existing id, only
 * add new ones (same contract as PenId / BossKind / room Tile elsewhere in the codebase).
 *
 * COSMETIC-ONLY: nothing here touches gameplay. The render pipeline (Phase 3) reads the loadout; the
 * sim never sees it. Each slot has a FREE default item (price 0, implicitly owned) so an un-purchased
 * slot still resolves to a concrete look.
 */

/** The five customization slots (design §C). Stable, append-only. */
export const CosmeticSlot = {
  Ink: 'ink', // hull line colour + own-projectile tint
  Coat: 'coat', // body fill
  Hat: 'hat', // headgear (idle-animated via boil)
  Emblem: 'emblem', // insignia decal (preset or player-drawn)
  Defeat: 'defeat', // death animation / defeat card
} as const;
export type CosmeticSlotId = (typeof CosmeticSlot)[keyof typeof CosmeticSlot];

export const COSMETIC_SLOTS: readonly CosmeticSlotId[] = [
  CosmeticSlot.Ink,
  CosmeticSlot.Coat,
  CosmeticSlot.Hat,
  CosmeticSlot.Emblem,
  CosmeticSlot.Defeat,
];

export type Cosmetic = {
  id: string;
  slot: CosmeticSlotId;
  name: string;
  /** ink price; 0 = free (implicitly owned, can't be bought) */
  price: number;
  /** one-line shop blurb in the game's voice */
  blurb: string;
  /** 'default' = the slot's base look (used when nothing is equipped); 'custom' = the player-drawn
   * emblem (free, but shown with a "draw it" pad instead of a buy button). Absent = a normal buyable. */
  kind?: 'default' | 'custom';
};

/**
 * The catalog. STABLE, APPEND-ONLY: every id is serialized into a player's owned/loadout in Redis, so
 * never renumber or rename — only add. Each slot has a free default plus a price ladder (pens 50–100,
 * hats 150–300, patterns 200–400, prestige/animated 750–1500, one recognizable "chase" item 2500+).
 */
export const COSMETICS: readonly Cosmetic[] = [
  // ── Ink (hull line + own-shot tint) ── pens 50–100
  { id: 'ink_navy', slot: CosmeticSlot.Ink, name: 'Ballpoint Navy', price: 0, blurb: 'the standard-issue line.', kind: 'default' },
  { id: 'ink_crimson', slot: CosmeticSlot.Ink, name: 'Red Pen', price: 60, blurb: "the teacher's pen — your shots run red." },
  { id: 'ink_forest', slot: CosmeticSlot.Ink, name: 'Green Felt-Tip', price: 70, blurb: 'army-doodle green, all the way through.' },
  { id: 'ink_scorch', slot: CosmeticSlot.Ink, name: 'Orange Highlighter', price: 90, blurb: 'a hot orange line you can spot a mile off.' },
  { id: 'ink_coal', slot: CosmeticSlot.Ink, name: 'Charcoal', price: 100, blurb: 'pressed-hard near-black graphite.' },

  // ── Coat (body fill) ── patterns 200–400 (and one cheap one to start)
  { id: 'coat_blank', slot: CosmeticSlot.Coat, name: 'Bare Paper', price: 0, blurb: 'clean off the page.', kind: 'default' },
  { id: 'coat_hatch', slot: CosmeticSlot.Coat, name: 'Crosshatch', price: 120, blurb: 'shaded in by a patient hand.' },
  { id: 'coat_homework', slot: CosmeticSlot.Coat, name: 'Math Homework', price: 220, blurb: 'covered in half-done long division.' },
  { id: 'coat_graphcamo', slot: CosmeticSlot.Coat, name: 'Graph-Paper Camo', price: 300, blurb: 'hide in plain sight on the page.' },
  { id: 'coat_plaid', slot: CosmeticSlot.Coat, name: 'Plaid', price: 340, blurb: 'a cosy criss-cross flannel.' },
  { id: 'coat_coffee', slot: CosmeticSlot.Coat, name: 'Coffee Stain', price: 400, blurb: 'someone set a mug down on you. battle-worn.' },

  // ── Muzzle (attachment at the end of the gun barrel, boil-animated) ── 150–300 + one prestige
  // NOTE: slot id stays `Hat` and the item ids stay `hat_*` — both are STABLE (serialized in saved
  // loadouts). Only the theme/render changed: these are barrel attachments, not headgear.
  { id: 'hat_none', slot: CosmeticSlot.Hat, name: 'Bare Muzzle', price: 0, blurb: 'just the barrel.', kind: 'default' },
  { id: 'hat_party', slot: CosmeticSlot.Hat, name: 'Bayonet', price: 150, blurb: 'a little blade fixed to the muzzle.' },
  { id: 'hat_boat', slot: CosmeticSlot.Hat, name: 'Pennant', price: 200, blurb: 'a tiny paper flag that flutters off the barrel.' },
  { id: 'hat_googly', slot: CosmeticSlot.Hat, name: 'Googly Muzzle', price: 260, blurb: 'one big wandering eye on the barrel end. it watches.' },
  { id: 'hat_propeller', slot: CosmeticSlot.Hat, name: 'Spinning Brake', price: 800, blurb: 'a muzzle brake with whirling vanes. prestige.' },

  // ── Emblem (insignia decal) ──
  { id: 'emblem_none', slot: CosmeticSlot.Emblem, name: 'No Insignia', price: 0, blurb: 'a blank hull.', kind: 'default' },
  // the player's own drawn emblem (Phase 5). Free — you EARN it by drawing; equipping it shows your
  // doodle from ink:emblem:{username}. Handled specially in the shop (a "draw it" pad, not a buy).
  { id: 'emblem_custom', slot: CosmeticSlot.Emblem, name: 'Your Doodle', price: 0, blurb: 'draw your own insignia.', kind: 'custom' },
  { id: 'emblem_star', slot: CosmeticSlot.Emblem, name: 'Gold Star', price: 80, blurb: 'top of the class.' },
  { id: 'emblem_skull', slot: CosmeticSlot.Emblem, name: 'Doodle Skull', price: 180, blurb: 'a scribbled jolly roger.' },
  { id: 'emblem_heart', slot: CosmeticSlot.Emblem, name: 'Margin Heart', price: 120, blurb: 'a little inked heart.' },
  { id: 'emblem_check', slot: CosmeticSlot.Emblem, name: 'Big Red Check', price: 140, blurb: 'marked correct.' },

  // ── Defeat (death animation / card) ── one prestige + the chase item
  { id: 'defeat_crumple', slot: CosmeticSlot.Defeat, name: 'Crumple', price: 0, blurb: 'wadded up and tossed.', kind: 'default' },
  { id: 'defeat_smudge', slot: CosmeticSlot.Defeat, name: 'Eraser Smudge', price: 100, blurb: 'rubbed out of existence.' },
  { id: 'defeat_ignite', slot: CosmeticSlot.Defeat, name: 'Burn Up', price: 280, blurb: 'go out in a little doodle of flame.' },
  { id: 'defeat_inkblot', slot: CosmeticSlot.Defeat, name: 'Ink Spill', price: 500, blurb: 'dissolve into a spreading blot.' },
  { id: 'defeat_goldcrumple', slot: CosmeticSlot.Defeat, name: 'Foil Star Send-Off', price: 2500, blurb: 'the chase item: crumple in a shower of foil stars.' },
];

const BY_ID: Record<string, Cosmetic> = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));

export const cosmeticById = (id: string): Cosmetic | undefined => BY_ID[id];

/** The default cosmetic id for a slot — the base look used when nothing is equipped/owned there. */
export const defaultForSlot = (slot: CosmeticSlotId): string => {
  const d = COSMETICS.find((c) => c.slot === slot && c.kind === 'default');
  if (!d) throw new Error(`no default for slot ${slot}`);
  return d.id;
};

/** A full default loadout (every slot → its free default). */
export const defaultLoadout = (): Record<CosmeticSlotId, string> => {
  const out = {} as Record<CosmeticSlotId, string>;
  for (const slot of COSMETIC_SLOTS) out[slot] = defaultForSlot(slot);
  return out;
};

/** Is this id free — implicitly owned and never charged (a slot default OR the player's drawn emblem)? */
export const isFreeDefault = (id: string): boolean => {
  const c = BY_ID[id];
  return !!c && c.price === 0;
};

/** Is this the player's custom drawn-emblem slot id (shown with a draw pad, not a buy button)? */
export const isCustomEmblem = (id: string): boolean => BY_ID[id]?.kind === 'custom';
