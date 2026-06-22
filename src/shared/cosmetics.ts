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
  /** ink price; 0 = the free default for its slot (implicitly owned, can't be bought) */
  price: number;
  /** one-line shop blurb in the game's voice */
  blurb: string;
};

/**
 * The catalog. Phase 2 seeds the FREE default for every slot plus ONE cheap buyable item per slot to
 * prove the whole earn → buy → equip → persist pipeline. Phases 4–5 fill in the rest (pens, coats,
 * animated hats, defeat anims, drawn emblems) — appended here, never renumbered.
 */
export const COSMETICS: readonly Cosmetic[] = [
  // ── Ink (hull line + own-shot tint) ──
  { id: 'ink_navy', slot: CosmeticSlot.Ink, name: 'Ballpoint Navy', price: 0, blurb: 'the standard-issue line.' },
  { id: 'ink_crimson', slot: CosmeticSlot.Ink, name: 'Red Pen', price: 60, blurb: "the teacher's pen — your shots run red." },

  // ── Coat (body fill) ──
  { id: 'coat_blank', slot: CosmeticSlot.Coat, name: 'Bare Paper', price: 0, blurb: 'clean off the page.' },
  { id: 'coat_hatch', slot: CosmeticSlot.Coat, name: 'Crosshatch', price: 120, blurb: 'shaded in by a patient hand.' },

  // ── Hat (headgear) ──
  { id: 'hat_none', slot: CosmeticSlot.Hat, name: 'Bare-Headed', price: 0, blurb: 'no frills.' },
  { id: 'hat_party', slot: CosmeticSlot.Hat, name: 'Party Cone', price: 150, blurb: 'a doodled party hat. it bobs.' },

  // ── Emblem (insignia decal) ──
  { id: 'emblem_none', slot: CosmeticSlot.Emblem, name: 'No Insignia', price: 0, blurb: 'a blank hull.' },
  { id: 'emblem_star', slot: CosmeticSlot.Emblem, name: 'Gold Star', price: 80, blurb: 'top of the class.' },

  // ── Defeat (death animation / card) ──
  { id: 'defeat_crumple', slot: CosmeticSlot.Defeat, name: 'Crumple', price: 0, blurb: 'wadded up and tossed.' },
  { id: 'defeat_smudge', slot: CosmeticSlot.Defeat, name: 'Eraser Smudge', price: 100, blurb: 'rubbed out of existence.' },
];

const BY_ID: Record<string, Cosmetic> = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));

export const cosmeticById = (id: string): Cosmetic | undefined => BY_ID[id];

/** The free default cosmetic id for a slot — the look used when nothing is equipped/owned there. */
export const defaultForSlot = (slot: CosmeticSlotId): string => {
  const d = COSMETICS.find((c) => c.slot === slot && c.price === 0);
  if (!d) throw new Error(`no free default for slot ${slot}`);
  return d.id;
};

/** A full default loadout (every slot → its free default). */
export const defaultLoadout = (): Record<CosmeticSlotId, string> => {
  const out = {} as Record<CosmeticSlotId, string>;
  for (const slot of COSMETIC_SLOTS) out[slot] = defaultForSlot(slot);
  return out;
};

/** Is this id a free default (implicitly owned, never charged)? */
export const isFreeDefault = (id: string): boolean => {
  const c = BY_ID[id];
  return !!c && c.price === 0;
};
