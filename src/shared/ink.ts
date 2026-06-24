/**
 * Shared Ink-Ammo wire types used by both client and server. Keeps the bank/wallet/shop contract in
 * one place so the tRPC input schema and the client caller agree. (Catalog lives in cosmetics.ts.)
 */
import type { CosmeticSlotId } from './cosmetics';

/** A community-room pool entry the client played with, replayed verbatim on the server (Daily only). */
export type ReplayPoolRoom = { author: string; data: string };

/**
 * A player's public cosmetic look — their equipped loadout + drawn emblem. This is what surfaces on
 * the community views (leaderboard avatar, gallery pin, room-author signature, defeat card). Kept as a
 * small denormalized snapshot keyed by username so a board/gallery can render every entry's tank.
 */
export type CosmeticProfile = {
  loadout: Record<CosmeticSlotId, string>;
  emblem: string | null;
};

/** The payload the client sends to bank a finished run's ink. The server trusts NONE of the amounts —
 * it re-simulates `replay` (with `pool`) and recomputes the ink itself. */
export type BankRunRequest = {
  /** the encoded input replay from shared/sim/replay.ts (seed+mode+dims+inputs) */
  replay: string;
  /** the Daily community-room pool the run was played against (empty for Infinite / no injection) */
  pool: ReplayPoolRoom[];
};

/** The server's authoritative response after banking a run. `reachedCover` is read from the REPLAYED
 *  state (never the client) — it doubles as the trust anchor for the "reached The Cover" badge. */
export type BankRunResult =
  | { ok: true; earned: number; balance: number; alreadyBanked: boolean; reachedCover: boolean }
  | { ok: false; reason: string };

/** A player's wallet read. */
export type WalletView = { balance: number };

// ───────────────────────────── shop (Phase 2) ─────────────────────────────

/** The shop snapshot the client renders: balance + what the player owns + what's equipped. (The
 * catalog itself is shared code, so it isn't sent over the wire.) */
export type ShopView = {
  balance: number;
  /** cosmetic ids the player has bought (free defaults are implicitly owned, not listed here) */
  owned: string[];
  /** equipped item id per slot */
  loadout: Record<CosmeticSlotId, string>;
  /** the player's drawn emblem (serialized N×N grid), or null if they haven't drawn one */
  emblem: string | null;
};

export type SaveEmblemResult =
  | { ok: true; emblem: string }
  | { ok: false; reason: string };

export type BuyResult =
  | { ok: true; balance: number; owned: string[]; alreadyOwned: boolean }
  | { ok: false; reason: string };

export type EquipResult =
  | { ok: true; loadout: Record<CosmeticSlotId, string> }
  | { ok: false; reason: string };
