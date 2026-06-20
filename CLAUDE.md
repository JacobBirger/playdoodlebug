# CLAUDE.md — DOODLEBUG

Guidance for Claude Code working in this repo. Read `AGENTS.md` too — it has the Devvit Web
platform rules (tech stack, entrypoints, tRPC, "no blocks/public-api", no `window.location`/`alert`).
This file covers the **game** and the conventions specific to it.

## What this is

DOODLEBUG: a top-down tank roguelike that runs inside a Reddit post (Devvit Web). Hand-drawn
ballpoint-on-graph-paper aesthetic. Drive (WASD/twin-stick), aim (mouse/touch), clear rooms of
one-hit enemies → a tear opens → next room. 4 floors (5/7/9/11 enemy rooms) + a Barracks + a boss
each. Daily shared seed + Redis leaderboards; players author & vote on community rooms.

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
- Stable enum-like ids (`Cell`, `PenId`, `Stat`, `FoeKind`, `BossKind`, room `Tile`) are
  **append-only** — they're serialized into Redis (saved rooms, builds) and seeds. Never renumber.
- All gameplay numbers live in `shared/sim/constants.ts` — tune balance there, keep magic numbers
  out of logic.
- `eslint` is run via npm with a single-quoted glob that needs a real shell to expand. From Git Bash
  use: `npx eslint "src/**/*.ts" "src/**/*.tsx"` (the bare `npm run lint` glob won't match there).

## Commands (run before every commit)

```
npm run type-check    # tsc --build — the real gate (vitest has typecheck disabled)
npx eslint "src/**/*.ts" "src/**/*.tsx"
npm test              # vitest run — 60+ headless sim tests
npm run build         # vite build (client + server)
npm run dev           # devvit playtest — live on the test sub (HUMAN: needs Reddit auth)
```

`npm run dev` / `launch` / Redis / scheduler / flair only work on the real test subreddit, not in a
local build — those are human verification steps.

## Where things live

- Floors/rooms/Barracks/boss generation: `sim/gen.ts`; run flow + room loading: `sim/state.ts`.
- The master step + all combat/terrain/fire/pen/stat logic: `sim/update.ts`.
- Enemies: `sim/foes.ts` (7 kinds). Bosses: `sim/boss.ts` (4, HP = base × floor).
- Pens fire from a magazine model for PENCIL only (ammo/reload on the player; `constants.ts`).
- Community rooms: model+validation (incl. reachability/softlock + author-placed tear) in
  `shared/room.ts`; injection in `sim/ugc.ts`; storage/voting in `server/core/rooms.ts`; UI in
  `client/RoomEditor.tsx` + `RoomGallery.tsx`.
- Render primitives ("boil" hand-drawn jitter): `client/render/doodle.ts`; everything else in
  `client/render/`. Palette: `shared/palette.ts` (the only colours allowed).

## Working agreements

- Verify after each change with the gate above; don't commit a red build.
- Keep `shared/sim` pure and the determinism tests green — add a test when you add sim behaviour.
- Match the hand-drawn aesthetic; don't introduce a "default template" look or on-the-nose Reddit
  theming (no Snoo/karma). Update `../NOTES.md` with non-obvious decisions.
