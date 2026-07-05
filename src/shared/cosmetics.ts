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

// The slots offered in the shop / loadout, in order. NOTE: `Coat` is intentionally NOT here — the body
// is now filled by the equipped Ink colour (no separate coat). The CosmeticSlot.Coat key + every coat_*
// id stay in the catalog (append-only, serialized in old Redis loadouts), they're just no longer
// surfaced anywhere, so a player who once equipped a coat simply falls back to the ink-filled body.
export const COSMETIC_SLOTS: readonly CosmeticSlotId[] = [
  CosmeticSlot.Ink,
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
  { id: 'ink_pencil', slot: CosmeticSlot.Ink, name: 'No. 2 Pencil', price: 50, blurb: 'soft grey graphite — the classroom standard.' },
  { id: 'ink_sky', slot: CosmeticSlot.Ink, name: 'Blue Crayon', price: 70, blurb: 'waxy printed-graph blue, drawn a little heavy.' },
  { id: 'ink_kraft', slot: CosmeticSlot.Ink, name: 'Cardboard Brown', price: 90, blurb: 'the colour of a flattened box.' },

  // ── Coat (body fill) — RETIRED. The body is now filled by the equipped Ink colour; the Coat slot is
  // no longer offered (omitted from COSMETIC_SLOTS) and its items have been removed from the catalog.
  // The CosmeticSlot.Coat KEY is kept (CosmeticSlotId is append-only); any legacy `coat_*` equip still
  // sitting in a player's Redis loadout is simply ignored — that slot isn't read or rendered anymore.

  // ── Muzzle (attachment at the end of the gun barrel, boil-animated) ── 150–300 + one prestige
  // NOTE: slot id stays `Hat` and the item ids stay `hat_*` — both are STABLE (serialized in saved
  // loadouts). Only the theme/render changed: these are barrel attachments, not headgear.
  { id: 'hat_none', slot: CosmeticSlot.Hat, name: 'Bare Muzzle', price: 0, blurb: 'just the barrel.', kind: 'default' },
  { id: 'hat_party', slot: CosmeticSlot.Hat, name: 'Bayonet', price: 150, blurb: 'a little blade fixed to the muzzle.' },
  { id: 'hat_boat', slot: CosmeticSlot.Hat, name: 'Pennant', price: 200, blurb: 'a tiny paper flag that flutters off the barrel.' },
  { id: 'hat_googly', slot: CosmeticSlot.Hat, name: 'Googly Muzzle', price: 260, blurb: 'one big wandering eye on the barrel end. it watches.' },
  { id: 'hat_propeller', slot: CosmeticSlot.Hat, name: 'Spinning Brake', price: 800, blurb: 'a muzzle brake with whirling vanes. prestige.' },
  { id: 'hat_cork', slot: CosmeticSlot.Hat, name: 'Cork Stopper', price: 150, blurb: 'a cork jammed in the barrel. pops off when you fire.' },
  { id: 'hat_pinwheel', slot: CosmeticSlot.Hat, name: 'Paper Pinwheel', price: 240, blurb: 'a four-vane paper pinwheel that spins as you go.' },
  { id: 'hat_star', slot: CosmeticSlot.Hat, name: 'Sparkler', price: 300, blurb: 'a lit sparkler fizzing little stars off the muzzle.' },

  // ── Emblem (insignia decal) ──
  { id: 'emblem_none', slot: CosmeticSlot.Emblem, name: 'No Insignia', price: 0, blurb: 'a blank hull.', kind: 'default' },
  // the player's own drawn emblem (Phase 5). Free — you EARN it by drawing; equipping it shows your
  // doodle from ink:emblem:{username}. Handled specially in the shop (a "draw it" pad, not a buy).
  { id: 'emblem_custom', slot: CosmeticSlot.Emblem, name: 'Your Doodle', price: 0, blurb: 'draw your own insignia.', kind: 'custom' },
  { id: 'emblem_star', slot: CosmeticSlot.Emblem, name: 'Gold Star', price: 80, blurb: 'top of the class.' },
  { id: 'emblem_skull', slot: CosmeticSlot.Emblem, name: 'Doodle Skull', price: 180, blurb: 'a scribbled jolly roger.' },
  { id: 'emblem_heart', slot: CosmeticSlot.Emblem, name: 'Margin Heart', price: 120, blurb: 'a little inked heart.' },
  { id: 'emblem_check', slot: CosmeticSlot.Emblem, name: 'Big Red Check', price: 140, blurb: 'marked correct.' },
  { id: 'emblem_cross', slot: CosmeticSlot.Emblem, name: 'Big Red X', price: 140, blurb: 'marked wrong. wear it with pride.' },
  { id: 'emblem_smiley', slot: CosmeticSlot.Emblem, name: 'Smiley Face', price: 90, blurb: 'a doodled grin in the margin.' },
  { id: 'emblem_bolt', slot: CosmeticSlot.Emblem, name: 'Lightning Bolt', price: 170, blurb: 'a scribbled jagged bolt.' },

  // ── Defeat (death animation / card) ── one prestige + the chase item
  { id: 'defeat_crumple', slot: CosmeticSlot.Defeat, name: 'Crumple', price: 0, blurb: 'wadded up and tossed.', kind: 'default' },
  { id: 'defeat_smudge', slot: CosmeticSlot.Defeat, name: 'Eraser Smudge', price: 100, blurb: 'rubbed out of existence.' },
  { id: 'defeat_ignite', slot: CosmeticSlot.Defeat, name: 'Burn Up', price: 280, blurb: 'go out in a little doodle of flame.' },
  { id: 'defeat_inkblot', slot: CosmeticSlot.Defeat, name: 'Ink Spill', price: 500, blurb: 'dissolve into a spreading blot.' },
  { id: 'defeat_fold', slot: CosmeticSlot.Defeat, name: 'Paper Airplane', price: 180, blurb: 'fold up and glide off the page.' },
  { id: 'defeat_shred', slot: CosmeticSlot.Defeat, name: 'Shredded', price: 320, blurb: 'torn into a flurry of paper strips.' },
  { id: 'defeat_tornpage', slot: CosmeticSlot.Defeat, name: 'Torn-Out Page', price: 450, blurb: 'the whole page rips away, taking you with it.' },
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
