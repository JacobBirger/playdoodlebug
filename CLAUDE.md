# CLAUDE.md — DOODLEBUG

Guidance for Claude Code working in this repo. Read `AGENTS.md` too — it has the Devvit Web
platform rules (tech stack, entrypoints, tRPC, "no blocks/public-api", no `window.location`/`alert`).
This file covers the **game** and the conventions specific to it.

## What this is

DOODLEBUG: a top-down tank roguelike that runs inside a Reddit post (Devvit Web). Hand-drawn
ballpoint-on-graph-paper aesthetic. Drive (WASD/twin-stick), aim (mouse/touch), clear rooms of
(mostly) one-hit enemies → a tear opens → next room.

Two game modes (chosen from a menu, `state.ts` `Mode`):
- **Daily** — the fixed 4 floors (5/7/9/11 enemy rooms) + a Barracks + a boss each. Daily shared
  seed + Redis leaderboards; players author & vote on community rooms injected into the run.
- **Infinite Notebook** — endless: a section = 9 random stages → boss → an Item reward room
  (heal/new-gun/stat-up), repeating & escalating forever. Sections are generated on demand
  (`gen.ts` `buildInfiniteSection`); the run only ends on death and reveals max depth. No leaderboard.

The design source of truth is `../DOODLEBUG-design.md`; the running decision log is `../NOTES.md`.

## The three-layer architecture (do not blur these)

```
src/shared/sim/   PURE simulation. NO DOM, NO Devvit imports, NO Math.random, NO storage.
                  Compiled with a DOM-free lib (tools/tsconfig.shared.json) so violations fail to
                  build. This is the whole game's logic and it must stay deterministic.
src/shared/       cross-side pure types/helpers: palette, daily seed, community-room model.
src/client/       canvas RENDER (reads sim state, never writes it) + input + juice + React host.
src/server/       Hono + tRPC: Redis (leaderboards, rooms, gallery), rank flair, daily post.
```

- **Render reads, never mutates sim.** `client/render/*` and `client/juice.ts` only read `GameState`.
- **`client/net` / tRPC is the only path to the server.**
- The React layer (`game.tsx`, `splash.tsx`, editor/gallery) is just a page host + the network glue
  + UGC UI. The game itself draws to a raw `<canvas>` via `boot.ts`'s RAF loop (see NOTES D-001 for
  why not Phaser/React for the game).

## THE DETERMINISM CONTRACT (most important rule)

`update(game, input)` in `shared/sim/update.ts` is a fixed-60Hz step that MUST be deterministic:
the same seed + same input sequence ⇒ byte-identical state, on every machine. This powers the Daily
Doodle (everyone gets the same dungeon) and the leaderboard's trust.

Consequences — when editing `shared/sim/`:
- **Never call `Math.random()`** in the sim. All randomness goes through the seeded `Rng` (`rng.ts`),
  threaded in as a parameter. The game owns its `Rng`; rooms re-seed from a stable sub-seed.
- Particles, enemy AI, spawns, dungeon gen, boss patterns — all rng-driven, all deterministic.
- Shake / hit-stop / audio are PRESENTATION (client `juice.ts`) and may use `Math.random` freely —
  they read sim deltas and never feed back into it.
- If you add a field to `GameState`, the determinism tests (`*.test.ts` doing `JSON.stringify(a) ===
  JSON.stringify(b)`) still pass as long as both runs evolve it identically — keep it in the sim,
  not on a client object.

## Conventions (enforced; the gate fails otherwise)

- TS is strict with `noUncheckedIndexedAccess`, `noUnused*`, `exactOptionalPropertyTypes`. Index
  access needs `!`/guards; optional fields that may receive `undefined` must be typed `x?: T | undefined`.
- **Never cast types.** Prefer type aliases over interfaces. Named exports over default.
- Stable enum-like ids (`Cell`, `PenId`, `Stat`, `FoeKind`, `BossKind`, `Mode`, `RoomKind`, room
  `Tile`) are **append-only** — they're serialized into Redis (saved rooms, builds) and seeds and
  into the community-room data string. Never renumber. (Community room data is `"<floor>|<rows>"`;
  legacy strings without the `<floor>|` prefix parse as the default area — see `shared/room.ts`.)
- All gameplay numbers live in `shared/sim/constants.ts` — tune balance there, keep magic numbers
  out of logic.
- `eslint` is run via npm with a single-quoted glob that needs a real shell to expand. From Git Bash
  use: `npx eslint "src/**/*.ts" "src/**/*.tsx"` (the bare `npm run lint` glob won't match there).

## Commands (run before every commit)

```
npm run type-check    # tsc --build — the real gate (vitest has typecheck disabled)
npx eslint "src/**/*.ts" "src/**/*.tsx"
npm test              # vitest run — 100+ headless sim tests
npm run build         # vite build (client + server)
npm run dev           # devvit playtest — live on the test sub (HUMAN: needs Reddit auth)
```

`npm run dev` / `launch` / Redis / scheduler / flair only work on the real test subreddit, not in a
local build — those are human verification steps.

## Where things live

- Daily dungeon + Infinite section generation, Barracks/Item offers, boss plans: `sim/gen.ts`; run
  flow + room loading + offer/heal application + on-demand infinite sections: `sim/state.ts`.
- The master step + all combat/terrain/fire/pen/stat logic + the laser hitscan/mark/detonate:
  `sim/update.ts`.
- Enemies: `sim/foes.ts` (9 `FoeKind`s; most 1 HP, the black tank is 2 and has a tactical lead/
  kite/dodge AI — all rng-driven & deterministic). Bosses: `sim/boss.ts` (5 `BossKind`s, HP = base ×
  floor, +per-section scaling in Infinite). Floor/section 0 deterministically rolls (from the boss
  room's seed) between THE BLOT and the alternative THE CRAYON WORM — a segmented worm of crayons that
  does contact damage and splits Larry-Jr.-style on head death (one `Boss` owns a `worms[]` array, so
  `s.boss` stays singular and the clear-gate is unchanged).
- Pens (`PenId`, 5): PENCIL & ERASER fire from a magazine (clip/reload on the player); SCORCH is a
  held fuel meter; LASER is a no-damage hitscan beam that marks foes for bullet-triggered detonation.
  All numbers in `constants.ts`.
- Community rooms: model + (de)serialization (area-tagged `"<floor>|<rows>"`) + validation (incl.
  reachability/softlock, author-placed tear, per-area enemy allow-list) in `shared/room.ts`;
  injection (area-matched to the floor) in `sim/ugc.ts` + `sim/state.ts`; storage/voting in
  `server/core/rooms.ts`; UI (area picker + gated palette) in `client/RoomEditor.tsx` +
  `RoomGallery.tsx`.
- Render primitives ("boil" hand-drawn jitter): `client/render/doodle.ts`; everything else in
  `client/render/`. Palette: `shared/palette.ts` (the only colours allowed).
- **Ink Ammo** (the cosmetic currency — see the dedicated section below): earning formula `sim/ink.ts`
  (pure), run replay encode/decode `sim/replay.ts`; ink drops + `killsByFloor` live in the sim
  (`update.ts` `killFoe`/boss-death + `GameState`). Catalog `shared/cosmetics.ts`; wire types
  `shared/ink.ts`; drawn-emblem model `shared/emblem.ts`. Server: wallet + run re-sim `server/core/ink.ts`,
  ownership/loadout/emblem/profiles `server/core/cosmetics.ts`, `ink` tRPC router in `server/trpc.ts`.
  Client: shop + emblem pad `client/Shop.tsx`, cosmetic rendering `client/render/cosmetics.ts`, reusable
  tank avatar `client/TankAvatar.tsx`.

## Ink Ammo — the cosmetic economy (rules to protect)

A currency ("Ink") earned by playing, spent in a hub shop on a **5-slot cosmetic loadout**. Four
invariants hold it together — don't break them:

1. **Server-authoritative ink.** The client NEVER sends an ink amount. On run end it sends the run's
   encoded **input replay** (`sim/replay.ts`); the server **re-simulates** the run (`createGame` +
   `update`×N) and recomputes ink from the replayed `killsByFloor`/style via `computeRunInk` (`sim/ink.ts`,
   pure + tested). The wallet is written in exactly two places — `bankRun` (earned) and `buyCosmetic`
   (catalog-price debit). Any new ink path must keep this boundary.
   - Replay determinism depends on the sim: aim is quantised to integers at the input boundary
     (`input.ts`) so the stream is byte-reproducible; a mid-run canvas resize invalidates the replay
     (`boot.ts`); Daily replays with the community pool the client played (sent in the bank payload).
2. **Cosmetics are PRESENTATION-ONLY.** The equipped loadout + drawn emblem NEVER enter `GameState`
   or the sim (would break the determinism contract + let the server recompute ink). They're fetched
   from the server and threaded `game.tsx` → `boot.ts` → `SceneFlags` → `drawTank` as render data.
   Zero gameplay effect (competitive-leaderboard integrity).
3. **Locked render order** in `drawTank` (do not reorder): coat fill → **functional stat-doodles (on
   top of the coat)** → hull outline (ink colour) → turret + muzzle attachment → turret base → emblem.
   The emblem is painted LAST, centred on the turret-mount cap (so the centre gun mount can't hide it);
   the muzzle attachment rides the barrel tip (turret-rotated). Stat-mods always sit above the coat so a
   bought look can't be mistaken for an upgrade.
4. **Projectile safety:** the Ink slot tints only the PLAYER's shots (`inkShotColor`); enemy bullets
   keep the fixed `PALETTE.foe` literal and are never tinted. `inkShotColor` can never resolve to
   `PALETTE.foe` (a test enforces it across the whole catalog).

Other notes: cosmetic ids + `CosmeticSlot` values are **append-only** (serialized into Redis owned/
loadout) — note the slot id `Hat` now renders as a *muzzle attachment*; the id stayed for back-compat.
Player-drawn emblems are a low-res N×N grid (`shared/emblem.ts`) — the low-res constraint is the first
moderation gate; a server `reportEmblem` (clears + unequips) is the second. The customized tank +
emblem surface on the leaderboard avatar, gallery pins, room-author signature, and the defeat card
(`client/TankAvatar.tsx`). Full design + per-phase record: `INK-PLAN.md`.

## Working agreements

- Verify after each change with the gate above; don't commit a red build.
- Keep `shared/sim` pure and the determinism tests green — add a test when you add sim behaviour.
- Match the hand-drawn aesthetic; don't introduce a "default template" look or on-the-nose Reddit
  theming (no Snoo/karma). Update `../NOTES.md` with non-obvious decisions.
