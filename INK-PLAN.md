# INK-PLAN.md — Ink Ammo currency + tank customization

Phase 0 output: the **real** integration map (names/paths verified against the current code),
how the run-results flow works today, where each phase hooks in, and the open questions that need
an owner decision before Phase 1 writes feature code.

> Source of truth is the code, not the original prompt. Everything below was read from the repo on
> 2026-06-22. Paths are under `playdoodlebug/src/`.

---

## 1. Integration map — real modules & functions

### Earning / run flow
| Concern | Where it lives | Notes |
|---|---|---|
| Style-points system | `shared/sim/score.ts` → `styleScore(StyleTally)` and `computeScore(s, won)` | Style is **capped at `STYLE_CAP = 50_000`**. `RunScore` already carries `depth`, `style`, `won`, `stats`, `pens`. This is what we normalize into the multiplier. |
| Style tally accumulation | `shared/sim/types.ts` → `StyleTally` (`pensUsed` bitmask, `ricochetKills`, `terrainIgnited`, `flashyKills`); incremented in `shared/sim/update.ts` | No per-floor or total **kill count** exists yet. ⚠️ see §3. |
| Run-end fired | `client/boot.ts` ~L130 — when `phase === Dead \|\| Won`, calls `opts.onRunEnd(computeScore(...))` exactly once | Single, clean hook. |
| Run-end consumed / submitted | `client/game.tsx` `onRunEnd` ~L59 → `trpc.leaderboard.submit.mutate({...})` | This is where the ink bank call gets added. |
| Depth (rooms cleared) | `GameState.depth`, incremented in `shared/sim/state.ts` `advanceRoom` | Currently the only "progress" number; **floor reached** is `GameState.floor`. |

### Server / persistence
| Concern | Where it lives | Notes |
|---|---|---|
| tRPC router | `server/trpc.ts` `appRouter` | Add an `ink` sub-router here (`bank`, `wallet`, `catalog`/`buy`/`equip`). |
| Redis access | `@devvit/web/server` `redis`; pattern in `server/core/leaderboard.ts`, `rooms.ts`, `gallery.ts` | Helpers: `zAdd/zScore/zRange/zRank/zCard`, `hSet/hGet/hMGet`, `get/set`, `expire`. Keys are plain strings. |
| Identity | `reddit.getCurrentUsername()` (used everywhere) | ⚠️ Prompt keys ink by **userId**; the codebase keys everything (leaderboard, rooms, gallery) by **username**. See open question Q3. |
| Leaderboard write | `server/core/leaderboard.ts` `submitScore` | **Currently trusts the client `total`/`depth`/`seconds`/`style` verbatim — no server recompute.** This is the existing anti-cheat gap; our ink design must not inherit it. |
| Gallery (community surface) | `server/core/gallery.ts` `recordTank` / `getRecentTanks`; type `TankBuild` in `shared/daily.ts` | Phase 6 adds cosmetics to `TankBuild`. |
| Wire types | `shared/daily.ts` (`ScoreSubmission`, `TankBuild`, `LeaderboardEntry`) | Cosmetic ids/loadout types will live in new shared code so client+server agree. |

### Render / cosmetics
| Concern | Where it lives | Notes |
|---|---|---|
| Tank render | `client/render/tank.ts` `drawTank(ctx,b,x,y,bodyAng,turAng,col,crumple,stats)` | Called from `scene.ts` L164 with `col = PALETTE.ink`. Current internal order: treads → **hull fill (col)** → `drawStatDoodles` → crumple → turret → turret base. |
| Functional stat-mods | `client/render/tank.ts` `drawStatDoodles` | These are the "this makes me faster" doodles. Locked render order keeps them **above** cosmetics with their look intact. |
| Player projectile color | `client/render/scene.ts` L99-118 — player branch `strokeStyle = PALETTE.graphite`; enemy branch `PALETTE.foe` | **Ink slot tints the player branch only.** Enemy color is a separate literal — provably untouched. |
| HUD | `client/render/hud.ts` `drawHUD` | Inkwell/reservoir counter goes here (diegetic, top corner near "armour:"). |
| Boil/wobble + palette + fonts | `client/render/doodle.ts` (`wline/wcircle/wrect/wob/makeBoil/tickBoil`); `shared/palette.ts` (`PALETTE`); fonts `"Patrick Hand"`, `"Gloria Hallelujah"` in canvas `ctx.font` | Ink drops + cosmetics must use these. |
| Particles | `GameState.parts` + `splat()` in `update.ts`; rendered `scene.ts` L153 | Model for ink-drop entities (but drops need magnet/collect behavior, so a dedicated sim array). |

### Death / kill paths (where drops spawn)
| Concern | Where it lives | Notes |
|---|---|---|
| **Single foe-death path** | `shared/sim/update.ts` `killFoe(s,rng,f,flashy)` ~L86 | ✅ ALL foe deaths funnel here (bullets, fire, ink pool, eraser self-destruct). Wiring drops here covers **every** enemy incl. owner's future ones. |
| Boss death | `shared/sim/boss.ts` `damageBoss`/`damageWormHead` set `boss.dead = true`; room gate `roomCleared` in `update.ts` L674 | Boss "geyser" of 10 drops spawns on the `dead` transition (detect in `update.ts` boss step or in `stepBoss`). |
| Room clear | `update.ts` `roomCleared(s)` L674, `updateExit` L678 | The "sweep all remaining drops to player" trigger. |

### Shop / editor reuse
| Concern | Where it lives | Notes |
|---|---|---|
| Hub/menu | `client/game.tsx` `ModeMenu` | The stationery-stall shop is a new overlay reachable from here (NOT the in-run Barracks). |
| In-run Barracks (DO NOT TOUCH) | `client/render/hud.ts` `drawBarracks`; offers in `sim/gen.ts`/`state.ts` | Stays free/functional/in-run. |
| Emblem canvas (Phase 5) | `client/RoomEditor.tsx` | ⚠️ The editor is a **grid-of-cells** painter (Tile enum), not a freeform pixel canvas. Reusing it for a low-res emblem means either a small N×N cell pad (fits the aesthetic) or a separate tiny `<canvas>`. See Q4. |

---

## 2. How the run-results flow works today (so we hook it correctly)

1. `boot.ts` RAF loop steps the deterministic sim. When `phase` becomes `Dead`/`Won`, it calls
   `onRunEnd(computeScore(state, won))` **once**.
2. `computeScore` (pure, in `score.ts`) reads the finished `GameState` → `RunScore`
   (`depth, ticks, seconds, style, won, total, stats, pens`).
3. `game.tsx` `onRunEnd` sends `RunScore` fields to `trpc.leaderboard.submit` (Daily only; Infinite
   is local). Server `submitScore` stores best-of-day, updates flair, records the tank.

**Where ink slots in:** at step 3, after computing the run, we also bank ink. Per the locked design
the **server** must compute the banked total, so the client cannot send a finished ink number — it
sends the **recomputable run record** and the server runs `computeRunInk`. The live inkwell HUD during
play is just the running kill-tally (cosmetic), reconciled to the server's authoritative value on bank.

---

## 3. The one real architectural decision: kills-per-floor data (anti-cheat)

`computeRunInk` needs `Σ enemy_value` and `Σ boss_value` where value scales by **floor number**. Today
the sim tracks **neither total kills nor kills-per-floor** — only `depth` (rooms cleared) and `style`.

To keep ink **server-authoritative and recomputable** (the locked anti-cheat boundary), the server must
be able to derive ink from data it trusts. Two viable routes:

- **(A) Track kills-per-floor in the deterministic sim** (`GameState.killsByFloor: number[]`,
  incremented in `killFoe`/boss-death, keyed by `s.floor`). `computeRunInk` is then a pure function of
  `{killsByFloor, bossesByFloor, styleScore}`. The client submits these counts; **the server can
  re-simulate the seed+inputs to verify them** because the sim is deterministic (same trust model the
  leaderboard *should* use). This is the prompt's intent ("derive ink from the validated/recomputable
  run record… the sim is deterministic and seeded").
  - Cost: a new `GameState` field (determinism tests still pass — it evolves identically per the
    contract), and a decision on whether the server actually re-sims now or trusts-but-bounds for v1.
- **(B) Server bounds-checks** counts against `depth`/`floor` caps (max possible enemies per floor from
  `gen.ts`/`foes.ts`) without full re-sim. Cheaper, weaker — a cheater could claim max-legal kills.

**Recommendation:** (A) for the data shape (it's the honest model and cheap to add), and for v1 have the
server **bound** the submitted counts by what's reachable for the claimed `floor`/`depth` (B as the
enforcement), with full re-sim as a documented Phase-6 hardening step. This avoids running the whole sim
on the server in the hot path now, while keeping the door open. **Needs owner sign-off (Q1).**

`computeRunInk(runResult)` stays a **pure, unit-tested** function regardless (added to the sim test
suite next to `score.test.ts`), taking the counts + style and returning the integer bank.

---

## 4. Per-phase hook points

- **Phase 1 (earning):**
  - New sim entity: `GameState.inkDrops` + magnet/vacuum in `update.ts`; spawn in `killFoe` + boss-death.
  - New `GameState.killsByFloor` (per §3) incremented in `killFoe`/boss-death.
  - `computeRunInk` in new `shared/sim/ink.ts` (pure) + `ink.test.ts`.
  - HUD inkwell in `hud.ts`; drop render in `scene.ts` (boil primitives).
  - Server: `ink.bank` tRPC mutation → `computeRunInk` → `redis` `ink:wallet:{id}` (server-written).
  - `game.tsx` `onRunEnd` also calls `ink.bank` with the run record.
- **Phase 2 (shop):** `shared/ink/catalog.ts` (ids+prices+slots, shared); `ink.buy`/`ink.equip`
  mutations validating wallet/ownership; `ink:owned` / `ink:loadout` keys; stationery-stall overlay off
  `game.tsx`.
- **Phase 3 (render):** thread loadout into `drawTank` using the **locked order**; tint player bullets
  in `scene.ts`; assert enemy bullet color literal unchanged.
- **Phase 4 (content):** preset coats/hats(boil-animated)/defeat anims; reduced-motion respected
  (`boil.reduced` already exists).
- **Phase 5 (emblem):** small low-res pad (see Q4) → `ink:emblem:{id}` → Emblem slot; report path like
  rooms.
- **Phase 6 (surfacing):** cosmetics into `TankBuild`, leaderboard avatar, gallery pins, room-author
  signature, defeat card; economy + anti-cheat audit; README.

## 5. Locked render order (to implement in Phase 3)
```
base coat (fill)  →  emblem decal  →  FUNCTIONAL STAT MODS (drawStatDoodles, shimmer, on top)
                  →  hull outline (ink color)  →  hat
```
`drawStatDoodles` stays exactly where it is in z-order relative to cosmetics: **above** coat+emblem,
**below** the hat. Lock before drawing any cosmetic.

---

## 6. OPEN QUESTIONS — need owner answers before Phase 1

- **Q1 — Anti-cheat depth for v1.** Approve approach (A)+bounds from §3 (add `killsByFloor` to sim,
  server bounds-checks submitted counts now, full re-sim deferred to Phase 6)? Or do you want full
  server re-simulation of the run from seed+inputs immediately (heavier; also implies capturing the
  input stream, which isn't recorded today)?
- **Q2 — Death banking (prompt asked to confirm).** Default = **bank at run end including deaths**
  (a run dying on floor 3 pays for floors 1–3). Confirm, or switch to **win-only**.
- **Q3 — Key by username vs userId.** Prompt says `ink:*:{userId}`; the whole existing codebase keys by
  **username** (`reddit.getCurrentUsername()`) and never fetches userId. Recommend keying ink by
  **username** for consistency (one identity model) unless you specifically want userId (rename-proof,
  but requires plumbing `reddit.getCurrentUser().id` everywhere). Pick one.
- **Q4 — Emblem input model.** The room editor is a grid-of-cells painter, not freeform pixels. For
  player-drawn emblems, prefer a small **N×N doodle-cell pad** (matches the hand-drawn identity, trivial
  to store compactly, reuses editor patterns) or a tiny freeform `<canvas>` stored as a low-res blob?
  Recommend the cell pad.
- **Q5 — Style normalization range.** `styleScore` is `raw` capped at `STYLE_CAP = 50_000`. Proposed
  mapping: `style_multiplier = 1.0 + 1.5 * clamp(styleScore / STYLE_CAP, 0, 1)` → range **1.0–2.5**.
  This makes a maxed-style run exactly 2.5×. OK, or do you want the knee tuned (e.g. most runs land at
  1.0–1.6 so 2.5 is rare)? Recorded here once decided.

---

## Phase 1 — DONE (earning loop, end to end) ✅
Shipped, gate green (type-check / eslint / 132 tests / build):
- **Sim:** `GameState.killsByFloor` + `bossKillsByFloor` (tallied in the shared `killFoe` path + the
  boss-death transition watcher in `update`), `inkDrops` entities + `inkCollected` tally. `dropInk`
  spills 1 drop per grunt / a 10-drop geyser per boss; `updateInkDrops` does magnet → room-clear sweep
  → absorb. All deterministic (rng-threaded), reset on room change / restart.
- **Pure formula:** `shared/sim/ink.ts` `computeRunInk` (+ `runInkFromState`) — `(Σ enemy_value +
  Σ boss_value) × styleMultiplier`, floored. `ink.test.ts` (8) covers floor scaling, death-pays-floors,
  no-rational-grind, style mult range.
- **Replay/anti-cheat:** `shared/sim/replay.ts` encode/decode (RLE button-mask + integer aim);
  `input.sample()` quantises aim so the stream is byte-reproducible. `replay.test.ts` (5) proves
  decoded inputs reproduce **byte-identical** sim state + identical ink (the re-sim guarantee).
- **Client:** `boot.ts` captures the per-run input stream, invalidates it on mid-run resize, and hands
  `onRunEnd(score, replay)`. `game.tsx` calls `trpc.ink.bank` (Daily + Infinite, win + death) with the
  replay + played pool; shows `+N ink / inkwell: balance`. Diegetic inkwell HUD + boil-drawn drops.
- **Server:** `server/core/ink.ts` `bankRun` re-simulates the run (`createGame`+`update×N`, Daily with
  the played pool), recomputes ink from the replayed state, banks via `incrBy`; `hSetNX` idempotency so
  one run banks once. `ink.bank`/`ink.wallet` tRPC procedures. **The client never sends an ink amount.**
- **Done-criteria met:** death banks floors reached (test); a hacked client total is impossible to send
  (server recomputes; only the replay is trusted, and it must reproduce the kills).
- ⚠️ **Live-only verification still owed** (needs the test subreddit / `npm run dev`): wallet persists
  across sessions; the real Redis path; the re-sim runs within Devvit's server time budget for a long
  run. These can't be exercised in a local build.

## Phase 2 — DONE (wallet, shop, purchase pipeline) ✅
Gate green (type-check / eslint / 137 tests / build):
- **Shared catalog** `shared/cosmetics.ts` — 5 slots (Ink/Coat/Hat/Emblem/Defeat), STABLE append-only
  ids, each slot a free default (price 0, implicitly owned) + one cheap buyable to prove the pipeline.
  `cosmetics.test.ts` (5) guards the contract (unique ids, one default + one buyable per slot).
- **Shop wire types** in `shared/ink.ts` (`ShopView`, `BuyResult`, `EquipResult`).
- **Server** `server/core/cosmetics.ts` — `ink:owned:{username}` + `ink:loadout:{username}` hashes.
  `buyCosmetic` claims ownership atomically (`hSetNX`) THEN debits (`incrBy(-price)`, refund + release
  on overdraw) — race-safe, no double-charge. `equipCosmetic` validates slot + ownership. `getShop`
  returns balance+owned+loadout, filling unset slots with defaults.
- **tRPC** `ink.shop` / `ink.buy` / `ink.equip` (all re-validate server-side; client sends only ids).
- **Client** `Shop.tsx` — the "stationery stall" overlay (doodle voice, taped-paper card, per-slot
  rows) off the hub menu + a corner button. Optimistic buy/equip reconciled to server responses.
- **Done-criteria met:** earn ink → buy an item → equip it → persists (server-authoritative). Cosmetics
  don't render on the tank yet — that's Phase 3.
- ⚠️ Live-only: actual Redis persistence across sessions needs the test subreddit.

## Phase 3 — DONE (cosmetic render pipeline) ✅
Gate green (type-check / eslint / 140 tests / build):
- **`client/render/cosmetics.ts`** — resolves a loadout to draw fns: `inkColor` (hull/turret line),
  `inkShotColor` (player tracer, defaults to the original graphite), `drawCoat` (fill, e.g. crosshatch),
  `drawEmblem` (decal), `drawHat` (boil-animated, e.g. the bobbing party cone).
- **`drawTank` rewritten to the LOCKED order:** treads → coat fill → emblem → STAT-MODS (on top) →
  crumple → ink hull outline → turret(ink) → hat. The `col` param became `loadout`. Stat-doodles sit
  above cosmetics, below the hat — a bought look can never be mistaken for a stat mod.
- **Projectile safety:** player bullets use `inkShotColor(loadout)`; enemy bullets remain the fixed
  `PALETTE.foe` literal. `cosmetics.test.ts` asserts the Ink slot never resolves to the enemy colour.
- **Loadout stays OUT of the sim:** fetched via `ink.shop` in `game.tsx`, threaded boot → `SceneFlags`
  → `drawTank` as presentation-only; `GameHandle.setLoadout` pushes live equips without rebooting the
  run. Determinism tests unaffected (no GameState change).
- ⚠️ **Phase-6 legibility note:** the `coat_hatch` crosshatch and a few stat-doodles both use graphite;
  on a hatched coat they can blend. Stat-mods draw on top so they still show, but the verify pass should
  eyeball contrast (and maybe give stat-doodles a halo/reserved-zone clear). Flagged, not yet tuned.

## Phase 4 — DONE (content) ✅
Gate green (type-check / eslint / 141 tests / build):
- **Catalog filled** (append-only) across the price ladder: Ink pens (navy/red/green/orange/charcoal),
  Coats (bare/crosshatch/math-homework/graph-camo/plaid/coffee-stain), Hats (bare/party/paper-boat/
  googly-eye/propeller-cap), Emblems (none/star/skull/heart/check), Defeat (crumple/smudge/burn/ink-
  spill/foil-star chase @2500).
- **Renderers** in `cosmetics.ts`: every coat pattern, every emblem, and the hats are **boil-idle-
  animated** (boat rocks, googly pupil wanders, propeller spins) — all gated on `b.reduced` for
  reduced-motion. New ink colours wired through `inkColor`/`inkShotColor`.
- **Defeat animations** are real: `drawDefeat(ctx,b,loadout,x,y,t)` plays at the death spot (smudge/
  burn/ink-spill/crumple/foil-star), driven by a presentation-only death timer tracked in `boot.ts`
  (`deathT` via `SceneFlags`). This same renderer is the **defeat card** Phase 6 will surface.
- **Shop previews:** each catalog item shows a live mini-tank (or looping defeat) preview, so content
  is verifiable right in the stall.
- **Projectile safety held across the bigger catalog:** the green felt-tip colours the hull green but
  its tracer stays a safe non-green; a test sweeps EVERY ink to prove no tracer is enemy-green.

## Phase 5 — DONE (draw-your-own emblem UGC) ✅
Gate green (type-check / eslint / 146 tests / build):
- **`shared/emblem.ts`** — an 8×8 low-res grid model (the low-res constraint IS the first moderation
  gate), compact fixed-length serialization, `isValidEmblemData` (canonical size, valid palette colours,
  non-empty). `emblem.test.ts` (5) covers round-trip, validation, bad-input clamping.
- **Catalog**: added `emblem_custom` ("Your Doodle", `kind:'custom'`, free). Split the catalog's free/
  default semantics: `kind:'default'` marks each slot's base look (exactly one), `kind:'custom'` the
  drawn emblem — both price 0/implicitly-owned. `defaultForSlot` now keys off `kind`.
- **Server** (`core/cosmetics.ts`): `ink:emblem:{username}` store. `saveEmblem` (validated), `getEmblem`,
  and `reportEmblem` (light moderation, mirrors the room report path — clears + unequips a reported
  emblem). `equipCosmetic` requires a saved emblem before the custom slot can be equipped. `getShop`
  now returns the drawn emblem. tRPC `ink.saveEmblem` / `ink.reportEmblem`.
- **Client**: `EmblemPad` in `Shop.tsx` — a tiny cell-paint pad reusing the room-editor idea (colour
  picker + pointer-drag paint + save). The custom-emblem shop row shows draw/redraw + equip. Previews
  show the saved emblem.
- **Render**: `drawCustomEmblem` paints the player's grid as a ~12px hull decal in the Emblem slot,
  threaded presentation-only (boot → SceneFlags → drawTank); never in the sim.
- ⚠️ The report UI itself wires in Phase 6 (emblems aren't shown to OTHERS until the leaderboard/gallery
  surfacing lands); the server report path exists now.

## Phase 6 — DONE (surfacing + polish + audit) ✅ — FEATURE COMPLETE
Gate green (type-check / eslint / 148 tests / build):
- **Cosmetic profiles** (`CosmeticProfile` = loadout + emblem) are derived live from the existing
  per-user Redis keys (`getProfile`/`getProfiles`) — no denormalization to drift. Players without
  cosmetics resolve to defaults, so every entry always renders.
- **Surfaced everywhere the community looks** via a reusable `client/TankAvatar.tsx` (renders any
  profile with the real `drawTank`; a `defeat` variant loops their Defeat anim):
  - **Leaderboard rows** — each row shows that player's tank avatar (`LeaderboardView.profiles`).
  - **Gallery pins** — fallen-doodler cards render the author's customized tank (`TankBuild.profile`).
  - **Room-author signature** — the gallery's room list shows each author's avatar (`rooms.top.profiles`).
  - **Defeat card** — the run-over overlay shows YOUR equipped Defeat animation (or your tank if you won).
- **Emblem report UI** wired on the gallery tank cards (others' emblems only) → `ink.reportEmblem`.
- **Economy + anti-cheat audit (passed):**
  - Wallet is written in exactly TWO places — `bankRun` (server re-sim) and `buyCosmetic` (catalog-price
    debit). No client-sent ink anywhere; `bank` accepts only `{replay,pool}`, `buy` only `{id}`.
  - Economy test grounded in the real ramp: a full floor-1 clear caps at 22 ink; a full run out-earns
    floor-1 farming >10×; deeper floors pay more per kill — no rational grind. Anti-cheat test: ink is a
    pure function of the REPLAYED state; no field a client can set inflates it.
  - README updated with the Ink Ammo section + architecture note.
- ⚠️ Live-only verification still owed (Redis persistence, Devvit time budget for re-sim) — needs the
  test subreddit; everything else is gate-covered.
- Perf note: leaderboard/gallery now do N profile reads (loadout hash + emblem per shown user) — fine
  at board sizes (≤~11 rows / 24 pins); revisit if those grow large.

## 7. Decisions log (owner-answered 2026-06-22)
- **Q1 → Full server re-sim now.** Ink is banked by replaying the run on the server. ⚠️ Prerequisite
  (see §8): the run's **input stream must be captured client-side and transmitted**, because the server
  recomputes kill counts/style by re-running `createGame(seed,…)` + `update(game, input)×N`. The sim is
  already designed to be replayable (`types.ts` L303 "runs replayable & testable"; `update.test.ts`
  replays input scripts) but **nothing records the live input stream today** — that layer is new work in
  Phase 1.
- **Q2 → Bank at run end including deaths.** A run that dies on floor 3 pays for floors 1–3; unlimited
  replay keeps earning. Never zero.
- **Q3 → Key ink by Reddit username** (consistent with leaderboard/rooms/gallery). Redis keys become
  `ink:wallet:{username}`, `ink:owned:{username}`, `ink:loadout:{username}`, `ink:emblem:{username}`.
- **Q4 → N×N doodle-cell emblem pad**, reusing room-editor cell-paint patterns; stored as a compact
  string; light report-based moderation like rooms.
- **Q5 → Style multiplier mapping (proposed, owner to confirm the knee):**
  `style_multiplier = 1.0 + 1.5 * clamp(styleScore / STYLE_CAP, 0, 1)`, range **1.0–2.5**. Will record
  the final curve here once playtest income is known (Phase 6 balance pass).

## 8. Consequence of Q1 (full re-sim) — input-stream capture (new Phase-1 work)
Re-simulation needs deterministic inputs. Plan:
- **Capture:** in `boot.ts`, record each `input.sample()` per sim step into a run-scoped log (only while
  `input.started()`), reset on restart. Inputs are small plain structs (`Input` in `types.ts`).
- **Compress:** runs are 60Hz and can be thousands of frames. Encode with **delta/RLE** (most frames
  repeat the previous input) into a compact string; cap length defensively.
- **Transport:** send `{ seed, mode, encodedInputs }` to a new server `ink.bank` mutation.
- **Server replay:** server runs the *same* `createGame` + decoded `update` loop, reaching `Dead/Won`,
  then computes counts → `computeRunInk` → writes `ink:wallet`. The client's live inkwell is cosmetic and
  is reconciled to the server's returned authoritative balance.
- **Guard rails:** bound `encodedInputs` size and tick count (`z` schema), reject mismatched
  seed/over-long runs. This *also* gives the existing leaderboard a real verification path (noted, but
  changing the leaderboard is out of scope without owner OK).
- ⚠️ **Determinism dependency:** the server must run byte-identical sim code. It already can (shared
  `sim/` is pure, DOM-free, compiled for both sides). Anything that makes the run non-deterministic
  (e.g. `refitRoom` on a client resize mid-run changing `cols/rows`) would break replay — **the captured
  log must include any such dimension changes, or banking must key off a fixed sim size.** Flagged for
  Phase 1 design.

## 8b. Phase-1 determinism findings (resolved during build)
- **Aim quantisation:** `input.sample()` rounds `aimX/aimY` to integers so the recorded stream is exactly
  what the sim consumed. Aim only feeds `atan2` (turret angle) — imperceptible.
- **Mid-run resize:** `refitRoom` re-lays the room non-deterministically vs a fresh build at the new size.
  A resize after inputs start **invalidates** the run's replay (`replayValid=false`) → that run doesn't
  bank ink (it still plays). Rare on desktop.
- **Daily community-room pool:** room injection consumes the run rng. The pool can change between play
  and submit, so the server can't reconstruct it. **Resolution:** client sends the pool snapshot it
  played with in the bank payload; server replays with that exact pool and cross-checks each entry
  against approved rooms in Redis. A doctored pool can't manufacture kills (inputs must still clear the
  rooms). Infinite injects no pool.
- **Replay encoding:** `shared/sim/replay.ts` — RLE over button-mask + integer aim; header
  `version;seed;mode;cols;rows;cell;frames`; `MAX_REPLAY_FRAMES` caps server work.

## 9. Repo note (resolved)
Canonical git repo is **`playdoodlebug/`** (has its own `.git` + history). Docs (`NOTES.md`, design,
`PLAN.md`) live one level up, untracked, by the owner's existing convention. `INK-PLAN.md` is copied
INTO the repo so it's versioned with the feature. Baseline of the prior uncommitted working tree was
committed first (owner-approved), then `ink-0 plan`; phases commit on top.
