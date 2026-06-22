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
  CosmeticSlot,
  cosmeticById,
  defaultForSlot,
  defaultLoadout,
  isFreeDefault,
  type CosmeticSlotId,
} from '../../shared/cosmetics';
import { isValidEmblemData } from '../../shared/emblem';
import type {
  BuyResult,
  CosmeticProfile,
  EquipResult,
  SaveEmblemResult,
  ShopView,
} from '../../shared/ink';
import { getWallet } from './ink';

const ownedKey = (u: string): string => `ink:owned:${u}`;
const loadoutKey = (u: string): string => `ink:loadout:${u}`;
const emblemKey = (u: string): string => `ink:emblem:${u}`;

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

/**
 * A player's public cosmetic look (loadout + drawn emblem). Derived directly from the per-user keys,
 * so it's always the player's CURRENT look with no denormalization to keep in sync. Used to render
 * other players' tanks on the community surfaces (leaderboard/gallery/credit/defeat card).
 */
export const getProfile = async (username: string): Promise<CosmeticProfile> => {
  const [loadout, emblem] = await Promise.all([getLoadout(username), getEmblem(username)]);
  return { loadout, emblem };
};

/** Batch profiles for a set of usernames (deduped). Returns a username → profile map. */
export const getProfiles = async (
  usernames: string[]
): Promise<Record<string, CosmeticProfile>> => {
  const unique = [...new Set(usernames)];
  const profiles = await Promise.all(unique.map((u) => getProfile(u)));
  const out: Record<string, CosmeticProfile> = {};
  unique.forEach((u, i) => (out[u] = profiles[i]!));
  return out;
};

/** The player's drawn emblem (serialized N×N), or null if none/invalid. */
export const getEmblem = async (username: string): Promise<string | null> => {
  const raw = await redis.get(emblemKey(username));
  return raw && isValidEmblemData(raw) ? raw : null;
};

/** The full shop snapshot for the client: balance + owned + loadout + drawn emblem. */
export const getShop = async (username: string): Promise<ShopView> => {
  const [balance, owned, loadout, emblem] = await Promise.all([
    getWallet(username),
    getOwned(username),
    getLoadout(username),
    getEmblem(username),
  ]);
  return { balance, owned, loadout, emblem };
};

/**
 * Save the player's drawn emblem (validated: canonical size, valid colours, non-empty — the low-res
 * pad is itself the first moderation gate). Stored at ink:emblem:{username}. Returns the saved data.
 */
export const saveEmblem = async (username: string, data: string): Promise<SaveEmblemResult> => {
  if (!isValidEmblemData(data)) return { ok: false, reason: 'invalid emblem' };
  await redis.set(emblemKey(username), data);
  return { ok: true, emblem: data };
};

/**
 * Report another player's drawn emblem (light moderation, mirroring the room report path). For v1 a
 * report immediately clears the reported user's emblem and unequips it (resets their Emblem slot to
 * the default), erring toward removing potentially-bad UGC. A future pass can add a review queue.
 */
export const reportEmblem = async (reportedUser: string): Promise<{ ok: boolean }> => {
  await redis.del(emblemKey(reportedUser));
  // if they had it equipped, drop the slot back to the default so nothing dangling renders
  const equipped = await redis.hGet(loadoutKey(reportedUser), CosmeticSlot.Emblem);
  if (equipped === 'emblem_custom') {
    await redis.hSet(loadoutKey(reportedUser), {
      [CosmeticSlot.Emblem]: defaultForSlot(CosmeticSlot.Emblem),
    });
  }
  return { ok: true };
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
  // the drawn-emblem slot can only be equipped once the player has actually saved an emblem
  if (item.kind === 'custom' && !(await getEmblem(username))) {
    return { ok: false, reason: 'draw an emblem first' };
  }
  if (!isFreeDefault(id)) {
    const owns = await redis.hGet(ownedKey(username), id);
    if (!owns) return { ok: false, reason: "you don't own that" };
  }
  await redis.hSet(loadoutKey(username), { [slot]: id });
  return { ok: true, loadout: await getLoadout(username) };
};
