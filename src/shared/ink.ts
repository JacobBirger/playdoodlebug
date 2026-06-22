/**
 * Shared Ink-Ammo wire types used by both client and server. Keeps the bank/wallet contract in one
 * place so the tRPC input schema and the client caller agree. (Catalog/shop types arrive in Phase 2.)
 */

/** A community-room pool entry the client played with, replayed verbatim on the server (Daily only). */
export type ReplayPoolRoom = { author: string; data: string };

/** The payload the client sends to bank a finished run's ink. The server trusts NONE of the amounts —
 * it re-simulates `replay` (with `pool`) and recomputes the ink itself. */
export type BankRunRequest = {
  /** the encoded input replay from shared/sim/replay.ts (seed+mode+dims+inputs) */
  replay: string;
  /** the Daily community-room pool the run was played against (empty for Infinite / no injection) */
  pool: ReplayPoolRoom[];
};

/** The server's authoritative response after banking a run. */
export type BankRunResult =
  | { ok: true; earned: number; balance: number; alreadyBanked: boolean }
  | { ok: false; reason: string };

/** A player's wallet read. */
export type WalletView = { balance: number };
