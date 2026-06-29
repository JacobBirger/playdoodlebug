# CLAUDE.md — DOODLEBUG

Guidance for Claude Code working in this repo. Read `AGENTS.md` too — it has the Devvit Web
platform rules (tech stack, entrypoints, tRPC, "no blocks/public-api", no `window.location`/`alert`).
This file covers the **game** and the conventions specific to it.

## What this is

DOODLEBUG: a top-down tank roguelike that runs inside a Reddit post (Devvit Web). Hand-drawn
ballpoint-on-graph-paper aesthetic. Drive (WASD/twin-stick), aim (mouse/touch), clear rooms of
(mostly) one-hit enemies → a tear opens → next room.

The player tank starts with **5 HP** (`PLAYER.startHp`); a slain boss drops a heart pickup that
restores 1 HP (capped at the max). Health is rendered as crumple scribbles on the tank + the HUD
"armour" pips.

Game modes (chosen from a menu, `state.ts` `Mode`):
- **Daily** — the fixed 4 floors (5/6/6/7 enemy rooms, `ENEMY_ROOMS_PER_FLOOR`) + a Barracks + a boss
  each, plus the ENDGAME (see below). Daily shared seed + Redis leaderboards; players author & vote on
  community rooms injected into the run.
- **Infinite Notebook** — endless: a section = 9 random stages → boss → an Item reward room
  (heal/new-gun/stat-up), repeating & escalating forever. Sections are generated on demand
  (`gen.ts` `buildInfiniteSection`); the run only ends on death and reveals max depth. No leaderboard.
- **CoverTest** (`Mode.CoverTest`, id 2) — **TEMPORARY**: a one-room dungeon that drops straight onto
  The Cover vs. the Student, for tuning the bullet-hell. Marked as throwaway; never submits to the
  leaderboard or earns the badge (only `Mode.Daily` does). Expected to be removed after testing.

**Room difficulty is a points BUDGET, not a headcount.** Each foe kind has a `FOE_VALUE`
(`constants.ts`); a room rolls a random target within its floor's `FLOOR_DIFFICULTY` band (Margins
10–18, Detention 15–22, Box Fort 20–25, Last Page 25–28) and `spawnFoes` buys enemies until the
budget is spent (Infinite ramps the band per section). Placement is THEMED by role, not random
scatter: stationary "emplacements" (Spiral/StapleGun/Pushpin/DoodleSprout) anchor to corners/edges
behind a scrap of cover, "hiders" (Spitwad/Inkling/SmudgeWraith) lurk in smudge patches, and
"roamers" cluster into 1–2 patrol groups (`sim/foes.ts`).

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
- Enemies: `sim/foes.ts` (16 `FoeKind`s; most 1 HP, the black tank & glob mother are 2). Beyond the
  core roster there are early-page-only creatures (floors 0–1: **Crumple** wall-bouncing roller,
  **Inkling** timid fleer, **PaperClip** harmless skitterer, **DoodleSprout** stationary spawner —
  it only buds into OPEN floor so it can't trap a child in a wall) and late creatures (floors 2–3:
  **StapleGun** burst turret, **SmudgeWraith** invulnerable-on-smudge stalker that smears its own
  smudge, **GlobMother** splits into children on death). Contact damage splits into KAMIKAZE foes
  (hit + die: Plane/Doodlebug/Crumple) and persistent contact foes (hit + survive:
  PaperClip/SmudgeWraith/GlobMother) — `CONTACT_FOES`/`KAMIKAZE_FOES` in `update.ts`. Foes born
  mid-tick (sprout buds, glob-mother splits) go through `s.spawnQueue`, drained after the foe loop so
  `s.foes` is never mutated mid-iteration.
- Bosses: `sim/boss.ts` (9 `BossKind`s — 7 page bosses + the endgame Monument & Student; base HP =
  base × floor, +per-section scaling in Infinite). Floors 0–2 each deterministically roll (from the
  boss room's seed, `bossKindForFloor`) between a primary boss and an alternative; **floor 3 THE HAND
  is constant** (the final reveal, no alt):
  - Floor 0 — THE BLOT ↔ **THE CRAYON WORM**: a segmented worm of crayons (one `Boss` owns a
    `worms[]` array, so `s.boss` stays singular & the clear-gate is unchanged). It does contact
    damage, takes damage on ANY segment (not just the head), splits Larry-Jr.-style into FASTER
    children (per-body `speed`), and bounces off boxes/tape walls.
  - Floor 1 — THE FORTRESS ↔ **THE THREE Rs**: a chalkboard with 3 roaming, firing chalk "eyes"
    (reuses the `turrets[]` array); core shielded until all eyes pop.
  - Floor 2 — THE COOTIE-CATCHER ↔ **THE DICE TOWER**: a hop/charge cube stack that telegraphs a
    slam (ring of bullets) and sheds a Crumple cube-minion per HP tier (`Boss.dir` locks the hop).
- Pens (`PenId`, 5): PENCIL & ERASER fire from a magazine (clip/reload on the player); SCORCH is a
  held fuel meter; LASER is a no-damage hitscan beam that marks foes for bullet-triggered detonation.
  All numbers in `constants.ts`. Two LASER buffs (`update.ts`): a **marked** foe is a one-hit kill
  (`damageFoe` kills a marked foe regardless of HP — softens the 2-HP foes), and a marked foe can be
  detonated by an **enemy's** bullet too, not just the player's (`updateFoeBullets`).
- The 2-HP foes (Black Tank, Glob Mother) have a per-foe **`flameCd`** (SCORCH flame i-frames,
  `SCORCH.foeDamageEvery`) mirroring the boss's `flameCd`, so the flame STREAM (many flames/tick)
  can't strip both HP in one pass — it must land the intended number of separate hits.
- **Spawn placement is body-radius-aware** (`sim/foes.ts`): `placeAt`/`scatterPoint` validate against
  the foe's full radius via `hitsSolid` (not just the centre point) and relocate if a spawn would clip
  a wall — so a tank can't spawn half-buried and stuck. `foeRadius(kind)` (Inkling is bigger).
- Community rooms: model + (de)serialization (area-tagged `"<floor>|<rows>"`) + validation (incl.
  reachability/softlock, author-placed tear, per-area enemy allow-list) in `shared/room.ts`;
  injection (area-matched to the floor) in `sim/ugc.ts` + `sim/state.ts`; storage/voting in
  `server/core/rooms.ts`; UI (area picker + gated palette) in `client/RoomEditor.tsx` +
  `RoomGallery.tsx`. **Every spawnable enemy is author-placeable** (`Tile.Enemy*`, ids 90–101,
  append-only) gated per area to match `KINDS_BY_FLOOR`; the injector reuses the sim's `makeFoe` so
  authored foes get correct per-kind init.
- **The ENDGAME** (the Altar, the pencil, The Cover — see the dedicated section below): added to the
  Daily run. Lives across `sim/gen.ts` (Altar rooms after bosses 1 & 3, a Cover room after Boss 4),
  `sim/state.ts` (load/gate/`takePact`/`hasFullPencil`/`finishExit`), `sim/boss.ts` (Monument +
  Student), `sim/update.ts` (Press-Harder damage, lamination via `world.ts` `hurtPlayer`), `score.ts`
  (the Cover score band), and `server/core/cover.ts` + `flair.ts` (the server-validated badge). Full
  per-phase record in `ENDGAME-PLAN.md`.
- Input: `client/input.ts` — desktop WASD+mouse, mobile twin-stick. On touch the turret **locks to the
  hull** (`Input.aimLock`, a deterministic replay bit; aim-by-steering) and a fixed on-screen **FIRE
  button** is drawn (`boot.ts`, gated on `touchActive()`).
- Music: `client/juice.ts` `Music` (a single looping `<audio>` from `public/music/`). `trackForState`
  picks the track from the frame snapshot — a live boss → the boss track (overrides), the Altar → SILENCE,
  else the area track by floor. `setTrack` only swaps when the id changes, so a tear within an area keeps
  the song playing (it never restarts). SFX stay synthesised (`Sfx`); music is separate.
- Render primitives ("boil" hand-drawn jitter): `client/render/doodle.ts`; everything else in
  `client/render/`. Palette: `shared/palette.ts` (the only colours allowed).
- **Ink Ammo** (the cosmetic currency — see the dedicated section below): earning formula `sim/ink.ts`
  (pure), run replay encode/decode `sim/replay.ts`. Ink is accumulated directly into
  `GameState.inkCollected` as enemies die (`update.ts` `tallyFoeKill`/boss-death) — there are NO
  physical ink pellets. Catalog `shared/cosmetics.ts`; wire types `shared/ink.ts`; drawn-emblem model
  `shared/emblem.ts`. Server: wallet + run re-sim `server/core/ink.ts`, ownership/loadout/emblem/
  profiles `server/core/cosmetics.ts`, `ink` tRPC router in `server/trpc.ts`. Client: shop + emblem
  pad `client/Shop.tsx`, cosmetic rendering `client/render/cosmetics.ts`, reusable tank avatar
  `client/TankAvatar.tsx`.

## Ink Ammo — the cosmetic economy (rules to protect)

A currency ("Ink") earned by playing, spent in a hub shop on a **5-slot cosmetic loadout**. Four
invariants hold it together — don't break them:

1. **Server-authoritative ink.** The client NEVER sends an ink amount. On run end it sends the run's
   encoded **input replay** (`sim/replay.ts`); the server **re-simulates** the run (`createGame` +
   `update`×N) and reads the replayed `inkCollected` via `runInkFromState` (`sim/ink.ts`, pure +
   tested). **Ink is directly proportionate to enemy difficulty and nothing else:** each kill adds its
   `FOE_VALUE` (`constants.ts`) straight to `inkCollected`, each boss adds a flat `BOSS_INK_VALUE` (25)
   — NO depth/floor multiplier and NO style multiplier. The live HUD inkwell shows `inkCollected`, so
   what you see IS what banks. The wallet is written in exactly two places — `bankRun` (earned) and
   `buyCosmetic` (catalog-price debit). Any new ink path must keep this boundary.
   - Because `inkCollected` is accumulated deterministically in the sim, the server replay reproduces
     it exactly. Replay determinism depends on the sim: aim is quantised to integers at the input
     boundary (`input.ts`) so the stream is byte-reproducible; a mid-run canvas resize invalidates the
     replay (`boot.ts`); Daily replays with the community pool the client played (sent in the bank
     payload). (`killsByFloor`/`bossKillsByFloor` are still tracked for stats but no longer drive ink.)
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

## The Endgame — the Altar, the pencil & The Cover (rules to protect)

A Binding-of-Isaac-style secret ending on the **Daily** run. Full integration map + per-phase record:
`ENDGAME-PLAN.md`. The run map: `Boss 1 → Altar → Boss 3 → Altar → (both Monuments) full pencil →
Boss 4 → tear to The Cover (full pencil only) → the Student`. Rules that hold it together:

1. **The Altar** (`RoomKind.Altar`, after bosses on floors 0 & 2) holds two things: the **Red-Pen Pact**
   (3 seeded stat boosts, take one for a heart — `takePact`, gated `hp > 1` so it's never lethal) and
   the **Monument** (a dormant tank statue; shoot it `MONUMENT.wakeHits`× to wake it into a 3-spread
   tank-boss that drops a pencil piece — NO heal). Both are **skippable**: a dormant Monument doesn't
   gate the room (`roomCleared` treats `monumentDormant` as clear), so the tear is open from entry.
2. **Press Harder** (`Stat.PressHarder`, id 7) is the ONLY damage-up and is **boss-only** — threaded
   into every boss-damage site via `bossHitDamage()`. Kept OUT of the normal `STAT_IDS` roll (Altar-
   exclusive) and **guaranteed ≥1 per run** (`resolvePactOffers` forces it into the 2nd Altar if the
   1st lacked it — deterministic).
3. **The pencil is a KEY, not a weapon** (`pencilPieces` 0–2, run-scoped). Two Monuments = the full
   pencil, which only opens The Cover. After Boss 4 a Cover tear appears: with the pencil it enters
   The Cover, without it the run ends at the normal `Won` (the tear renders sealed). Even WITH the
   pencil there's a second `finishExit` tear to decline and end at `Won`.
4. **Lamination** is the ONLY over-cap HP: `player.lamination` (=`LAMINATION_LAYERS` on Cover entry).
   ALL player damage funnels through `world.ts` `hurtPlayer`, which pops a lamination layer before hp.
5. **The Student** (`BossKind.Student`, on The Cover) is a pure bullet-hell with **NO adds** — multi-
   phase by HP fraction (pencil → pen → compass → eraser) + ruler sweeps. Reduced-motion changes how
   bullets are DRAWN, never the COUNT (determinism / shared daily).
6. **Server-authoritative score + badge.** Clearing the Cover adds `COVER_BAND` (the top score path).
   `reachedCover` is sim-derived; the "reached The Cover" badge is set ONLY from the re-simulated run
   in `bankRun` (Daily only) → `server/core/cover.ts`, never from the client. Surfaced on the
   leaderboard row + a Cover flair that outranks the depth rank.

Run-scoped endgame state (Pacts, the heart cost, pencil pieces, lamination) lives in the sim and
resets per run (`restart`); only the final score + badge persist. Keep it that way.

## Working agreements

- Verify after each change with the gate above; don't commit a red build.
- Keep `shared/sim` pure and the determinism tests green — add a test when you add sim behaviour.
- Match the hand-drawn aesthetic; don't introduce a "default template" look or on-the-nose Reddit
  theming (no Snoo/karma). Update `../NOTES.md` with non-obvious decisions.
