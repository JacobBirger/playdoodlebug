/**
 * Cosmetic ownership + loadout persistence (server-authoritative). Buying debits the Ink wallet and
 * grants the item; equipping validates the item is owned (or a free default) and fits the slot. The
 * client never writes any of this — every mutation validates against the wallet/ownership here.
 *
 * Keyed by Reddit username (matching the wallet + the rest of the codebase).
 *   ink:owned:{username}    → hash  cosmeticId → "1"     (purchased items; free defaults aren't stored)
 *   ink:loadout:{username}  → hash  slot       → itemId  (equipped per slot; absent ⇒ slot default)
 */
import { redis } from '@devvit/web/server';
import {
  COSMETIC_SLOTS,
  cosmeticById,
  defaultLoadout,
  isFreeDefault,
  type CosmeticSlotId,
} from '../../shared/cosmetics';
import type { BuyResult, EquipResult, ShopView } from '../../shared/ink';
import { getWallet } from './ink';

const ownedKey = (u: string): string => `ink:owned:${u}`;
const loadoutKey = (u: string): string => `ink:loadout:${u}`;

/** The cosmetic ids a player has purchased (free defaults are implicitly owned, not stored). */
export const getOwned = async (username: string): Promise<string[]> => {
  const h = await redis.hGetAll(ownedKey(username));
  return Object.keys(h ?? {});
};

/** The player's equipped loadout, filling any unset slot with that slot's free default. */
export const getLoadout = async (
  username: string
): Promise<Record<CosmeticSlotId, string>> => {
  const stored = (await redis.hGetAll(loadoutKey(username))) ?? {};
  const out = defaultLoadout();
  for (const slot of COSMETIC_SLOTS) {
    const id = stored[slot];
    // only honour a stored equip if the item still exists and matches the slot (catalog is append-only,
    // but guard anyway); otherwise fall back to the default already in `out`.
    if (id && cosmeticById(id)?.slot === slot) out[slot] = id;
  }
  return out;
};

/** The full shop snapshot for the client: balance + owned + loadout. */
export const getShop = async (username: string): Promise<ShopView> => {
  const [balance, owned, loadout] = await Promise.all([
    getWallet(username),
    getOwned(username),
    getLoadout(username),
  ]);
  return { balance, owned, loadout };
};

/**
 * Buy a cosmetic. Validates the item exists and isn't a free default, that the player doesn't already
 * own it, then debits the wallet ATOMICALLY (optimistic `incrBy(-price)`, refund if it would overdraw)
 * before granting it. Race-safe against concurrent buys.
 */
export const buyCosmetic = async (username: string, id: string): Promise<BuyResult> => {
  const item = cosmeticById(id);
  if (!item) return { ok: false, reason: 'no such item' };
  if (isFreeDefault(id)) return { ok: false, reason: 'that one is free' };

  // Claim ownership ATOMICALLY first (hSetNX = set-if-absent). Only the winner of a race proceeds to
  // charge, so concurrent buys of the same item can never double-charge. hSetNX returns 0 if already set.
  const claimed = await redis.hSetNX(ownedKey(username), id, '1');
  if (claimed === 0) {
    return { ok: true, balance: await getWallet(username), owned: await getOwned(username), alreadyOwned: true };
  }

  // atomic debit: take the ink; if it overdraws, refund AND release the claim, then reject.
  const after = await redis.incrBy(`ink:wallet:${username}`, -item.price);
  if (after < 0) {
    await redis.incrBy(`ink:wallet:${username}`, item.price); // refund the failed debit
    await redis.hDel(ownedKey(username), [id]); // release the claim — the buy didn't happen
    return { ok: false, reason: 'not enough ink' };
  }

  return { ok: true, balance: after, owned: await getOwned(username), alreadyOwned: false };
};

/**
 * Equip a cosmetic into its slot. Validates the item exists, that the target `slot` matches the item's
 * slot, and that the player OWNS it (or it's a free default). Writes the loadout hash.
 */
export const equipCosmetic = async (
  username: string,
  slot: CosmeticSlotId,
  id: string
): Promise<EquipResult> => {
  const item = cosmeticById(id);
  if (!item) return { ok: false, reason: 'no such item' };
  if (item.slot !== slot) return { ok: false, reason: 'wrong slot for that item' };
  if (!isFreeDefault(id)) {
    const owns = await redis.hGet(ownedKey(username), id);
    if (!owns) return { ok: false, reason: "you don't own that" };
  }
  await redis.hSet(loadoutKey(username), { [slot]: id });
  return { ok: true, loadout: await getLoadout(username) };
};
