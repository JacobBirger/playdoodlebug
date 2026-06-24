# ENDGAME-PLAN.md — The Altar, the Pencil, and The Cover

Phase 0 output: the real integration map for DOODLEBUG's endgame, grounded in the current code
(not assumptions). All paths are relative to `playdoodlebug/`.

> Build order locked: `Boss 1 → Altar → Boss 3 → Altar → (both Monuments) full pencil → Boss 4 →
> tear to The Cover (full pencil only) → The Student (bullet-hell)`.
> In this codebase floors are **0-indexed**: "Boss 1" = floor 0's boss, "Boss 3" = floor 2's boss,
> "Boss 4" = floor 3's boss (THE HAND, the constant final reveal).

---

## How the relevant systems actually work today

### Run / floor flow (`src/shared/sim/state.ts`, `gen.ts`)
- A `Game` = `{ state, rng, pool, testRoom? }`. `createGame(seed, …)` builds the dungeon then calls
  `loadCurrentRoom`.
- **Daily dungeon** is fully pre-generated up front from the seed: `generateDungeon(seed)` →
  4 `FloorPlan`s, each `[…enemy rooms, Barracks, Boss]`. Enemy-room ramp `[5,7,9,11]`
  (`ENEMY_ROOMS_PER_FLOOR`).
- A `RoomPlan` has `{ kind, seed, offers?, surface?, difficulty?, bossFloor? }`. The cursor is
  `(s.floor, s.roomIndex)`.
- `loadCurrentRoom(game)` re-seeds `game.rng = makeRng(plan.seed)`, clears per-room arrays, builds
  the grid (`buildRoom`), and branches on `plan.kind` (Enemy / Barracks / Boss / Item). Boss rooms
  call `spawnBoss` and stand the player down in the lower arena.
- `advanceRoom(game)` steps `roomIndex`, else `floor`, else (Daily) sets `Phase.Won`. **Increments
  `s.depth` only when leaving an `Enemy` room** — important: new room kinds must NOT bump depth.
- `restart(game)` resets all run-scoped state for the same seed. **This is the canonical list of
  run-scoped fields to reset** — every new endgame field MUST be reset here too.

### Boss framework (`src/shared/sim/boss.ts`, `update.ts`, `render/boss.ts`)
- `s.boss: Boss | null`. `Boss` (types.ts) is a flexible bag: `hp/maxHp/stage/phase/fire/hitFlash`,
  plus reusable arrays `turrets[]` / `facets[]` / `worms[]` and scalars `field`/`dir`. **No new Boss
  fields are required for spread-shot or bullet-hell** — `stage`/`phase`/`fire`/`field`/`dir` cover
  pattern state, exactly as DiceTower/ThreeRs already do.
- `spawnBoss(s, floor, rng, extraScale)` picks kind via `bossKindForFloor` and sets HP =
  `bossHp(floor) = BOSS_BASE_HP(12) × (floor+1)` (+ infinite scaling).
- `stepBoss(s, rng)` switches on `boss.kind` to the per-kind step fn; generic boss-body contact
  damage is applied at the end (worm opts out).
- Bullets: `fireBullet(s, x, y, ang, speed)` pushes a `foe:true` bullet. A 3-shot spread is just a
  `for (i=-1..1) fireBullet(…, a + i*spread, …)` (Blot/Hand already do this).
- **Boss death is detected in `update.ts`** (lines ~871–887): `bossAliveBefore && s.boss.dead` →
  tally `bossKillsByFloor`, `inkCollected += BOSS_INK_VALUE`, and push **one** `healthDrop` at the
  death point. **This is the post-boss heal** (see below). Room clear gate: `roomCleared(s) =
  foes.length===0 && (!boss || boss.dead)`; then `updateExit` places the tear.

### Boss damage path (the "Press Harder" hook) — CONFIRM ITEM 2
- All core boss damage flows through **`damageBoss(boss, amount)`** (boss.ts:219). Current callers
  always pass `1`:
  - bullets → `hitBoss` (update.ts:467) → `damageBoss(boss,1)` for Blot/Hand/exposed-Fortress/
    Cootie; turret/eye hits do `t.hp--` directly; **CrayonWorm uses `damageWorm` which hardcodes
    `w.hp -= 1`**.
  - SCORCH flame → `damageBoss(s.boss, 1)` (update.ts:576).
- **Cleanest insertion for Press Harder:** make boss damage read a multiplier off the player's
  stats. Two equivalent options; recommend **(A)**:
  - (A) Add a `Stat.PressHarder` level on the player and a helper
    `bossDamage(player) = baseHits × (1 + level)` (or a flat multiplier from constants). Thread the
    computed amount into `damageBoss(boss, dmg)` at the two call sites, and into the turret/eye/worm
    chip (`t.hp -= dmg`, `w.hp -= dmg`). Because it lives on `player.stats`, it is sim-state,
    deterministic, and survives the server re-sim for free.
  - (B) Keep callers passing `1` and have `damageBoss` look at a sim flag. Worse — `damageWorm`/turret
    chips bypass `damageBoss`, so the multiplier would be inconsistent.
- `Stat` ids are **append-only** (serialized into builds). `PressHarder` must be a NEW id (7), added
  to the `Stat` map but **deliberately kept OUT of `STAT_IDS`** so normal Barracks/Item rolls never
  offer it — it's Altar-exclusive. (Verify nothing iterates `Stat` values expecting them all in
  `STAT_IDS`; the stat-render does — see below.)

### Stat system + functional render order (`constants.ts`, `update.ts`, `render/tank.ts`)
- Stats are integer levels on `player.stats[StatId]`; effects in `STAT_STEP` + derived helpers
  (`playerSpeed`, `firedCooldown`, `clipSize`, `reloadFrames`, bounce/range read inline in shoot).
- `takeOffer` (state.ts:282) applies `stat`/`pen`/`heal`. The Altar Pact will apply a stat the same
  way (`p.stats[stat] += N`).
- **Magnitude (CONFIRM ITEM 4):** base scale is small (`MoveSpeed` +0.45/lvl on a 3.0 base ≈ +15%;
  `FireRate` −16%/lvl). A "build-defining ~+50–100%" Pact boost = roughly **+3 levels** of an
  existing stat (e.g. MoveSpeed +3 ≈ +45% of base; FireRate +3 ≈ −48% cd). Implement Pact boosts as
  a **multi-level grant** (e.g. `PACT_BOOST_LEVELS = 3`) rather than a new effect curve, so they ride
  the existing, tested stat math. Final numbers go in `constants.ts` and get tuned in Phase 5.
- **Render order (locked, do not reorder)** in `drawTank` (tank.ts:80): treads → COAT fill → EMBLEM →
  **FUNCTIONAL STAT MODS (shimmer, on top)** → crumple → hull outline → turret. Stat-doodles sit
  above cosmetics so a bought look can't masquerade as an upgrade. Press-Harder's tell = a red-pen
  scrawl in this functional layer (the Pact is the red correction pen). The Pact's heart-cost mark =
  a **red strikethrough**, also drawn in/with the functional/crumple layer.

### Health / crumple / over-cap (`constants.ts`, `update.ts`, `render/hud.ts`, `render/tank.ts`)
- `player.hp` starts at `PLAYER.startHp = 5`; cap is hardcoded as `PLAYER.startHp` at every heal site
  (`takeOffer` heal, `updateHealthDrops`). i-frames `PLAYER.invFrames` on any damage.
- **HUD draws exactly `PLAYER.startHp` pips** (hud.ts:44 `for i < PLAYER.startHp`). Crumple on the
  tank = `crumple = PLAYER.startHp - hp` scribbles (tank.ts ~118). **Neither can show hp > 5 today**
  — so over-cap is genuinely unrepresented; The Cover's lamination is where we build it.
- **Pact heart-cost** = `p.hp -= 1` with the hard floor "never below 1": gate the whole Pact on
  `p.hp > 1`. The cost is "recoverable like normal damage" → it's just normal hp loss; the existing
  post-boss heart drop heals it back. **No new heal anywhere.**
- **Lamination (+3 over-cap)** must NOT reuse the 5-pip array. Plan: add a run-scoped
  `player.lamination` (0..3) set on Cover entry; render 3 glossy taped pips that **pop before** the
  crumple states begin. Damage on the Cover decrements `lamination` first, then `hp`. HUD draws the
  lamination pips appended after the armour row (distinct glossy/taped style).

### Tear / exit render (`render/scene.ts`, `update.ts` `updateExit`)
- The clear-gate tear is a pulsing ink circle (`s.exit`, scene.ts:68) marked `Cell.Tear` in the grid;
  walking into it calls `advanceRoom`. Community rooms can author their own tear (`s.authoredTear`).
- **The Cover tear** (after Boss 4): reuse the `s.exit` mechanism but render a distinct "cover tear"
  and gate passage on `pencilPieces === 2`. Without the pencil, draw it **sealed/locked** (taped-over,
  no pulse, a "you're missing something" tell) and do NOT advance on contact. With the pencil, it
  advances into the Cover room.

### Score / leaderboard / flair (`sim/score.ts`, `server/core/*`, `server/trpc.ts`, `client/game.tsx`, `boot.ts`)
- `computeScore(state, won)` (score.ts) → `RunScore { depth, seconds, style, won, total, stats, pens }`.
  `total = depth×1e6 + timeBonus + style + (won?1e6:0)`. **This is where the Cover multiplier lands**
  (a large bonus/multiplier when the Student is cleared).
- Flow: `boot.ts` onRunEnd → `game.tsx`:
  - `trpc.ink.bank.mutate({ replay, pool })` — server **re-sims the replay** (`bankRun`, ink.ts) and
    reads sim-derived ink. ✅ This is the trustworthy re-sim we piggyback for the badge.
  - `trpc.leaderboard.submit.mutate({ depth, seconds, style, won, total, build })` — currently
    **trusts the client's numbers** (no re-sim). `submitScore` writes the sorted set; `updateFlairForDepth`
    sets rank flair.
- **Server-authoritative `reachedCover` (NON-NEGOTIABLE #2):** the client must NOT be trusted for
  "I beat the Student." Recommended design: have `bankRun` (which already re-sims) also return
  whether the re-simulated state reached/cleared the Cover (a new sim flag `state.reachedCover` /
  `coverCleared`), and persist the badge there (a new `server/core` write, keyed by username/date),
  OR fold the re-sim into the leaderboard submit. Either way, the badge is set from **replayed sim
  state**, never from the `submit` payload. Flair: add a "reached The Cover" badge alongside the
  rank flair (flair.ts) / leaderboard view.

### Determinism + render/boil/palette primitives
- All generation already flows from the seed via `Rng` (rng.ts). Altar placement, the 3 Pact offers,
  and the Press-Harder guarantee will be rolled in `gen.ts`/`state.ts` from existing sub-seeds — no
  client RNG (NON-NEGOTIABLE #1).
- Render uses boil/jitter helpers in `render/doodle.ts` (`wcircle/wrect/wline`), palette in
  `shared/palette.ts` (only allowed colours), fonts "Patrick Hand"/"Gloria Hallelujah". Lamination =
  glossy taped layers; Pact = red-pen; Monument = graphite; The Cover = the front cover, Student huge.

---

## Per-phase hooks (where each phase touches the code)

**Phase 1 — Altar + Red-Pen Pact**
- `types.ts`: add `RoomKind.Altar` (append id 4); add `Stat.PressHarder` (id 7, kept out of
  `STAT_IDS`); add run-scoped `GameState` fields `pactsTaken`, `pressHarderOffered`, `pencilPieces`,
  and Pact-offer storage on the `RoomPlan`/state. Add an `Offer`-like Pact-offer type or reuse `stat`
  offers with a Pact wrapper.
- `gen.ts`: insert an Altar room into floors 0 and 2, **after the Boss room**. Roll the 3 Pact offers
  deterministically; enforce the Press-Harder guarantee (force into Altar-2 pool if not offered at
  Altar-1 — needs cross-altar state, so resolve at load using `pressHarderOffered`).
- `state.ts`: `loadCurrentRoom` branch for `RoomKind.Altar` (build page-corner room, set offers, no
  foes, a new `Phase.Altar` or reuse a playing+overlay); apply-Pact fn (stat grant +
  `p.hp--` with the `>1` gate); add fields to `restart` reset list and `freshPlayer`.
- `update.ts`: handle the Altar phase pick; ensure depth isn't bumped.
- `render/hud.ts` + `tank.ts`: Pact UI (3 red-pen choices) + the red-strikethrough hull mark + the
  functional Press-Harder scrawl.
- Tests: offer determinism (two seeds identical) + Press-Harder ≥1/run guarantee (unit test the roll).

**Phase 2 — Monument**
- New boss kind `BossKind.Monument` (append id 7) OR a Monument flag on the Altar that spawns a boss.
  Reuse `spawnBoss`/`stepBoss`/`drawBoss`. Wake mechanic: 5 hits before it activates (a pre-activation
  counter on the boss, e.g. `boss.stage` as the wake counter). Spread-shot = 3× `fireBullet`.
- On Monument death (in the `update.ts` boss-death block, branch on kind): drop a **pencil piece**
  (`s.player`/run-scoped `pencilPieces++`), **no heal** for the Monument (the Monument is not the
  floor boss, so it must not push a `healthDrop`).
- CONFIRM ITEM 1: does the Monument count as "a boss" for Press Harder? Lean **yes** — it uses the
  boss HP/`damageBoss` path, so the multiplier applies automatically.
- CONFIRM ITEM 3: only the Cover's lamination exceeds the HP cap; Monument/post-boss heal still cap
  at 5.

**Phase 3 — Cover gate + entry**
- After Boss 4 (floor 3 boss room cleared), spawn the **Cover tear**. Gate on `pencilPieces === 2`;
  render sealed otherwise (`render/scene.ts`). On entry: grant `player.lamination = 3` (over cap) and
  a new HUD over-cap representation (`render/hud.ts`); damage decrements lamination first
  (`update.ts` damage sites).
- Add a Cover floor/room to the dungeon (a 5th `FloorPlan` appended only when eligible, OR a special
  room after floor 3's boss). Keep `advanceRoom`/`Phase.Won` semantics intact.

**Phase 4 — The Student (bullet-hell)**
- New `BossKind.Student` (append id 8), multi-phase by `boss.stage` keyed to HP fraction: pencil
  streams → pen spray → compass arcs → eraser shotgun, ruler sweeps between. **No adds** (do not call
  `addFoe`). Reuse `fireBullet`/`stepBoss`/`drawBoss`. Respect reduced-motion on densest patterns
  (presentation flag in client juice/scene, not sim).

**Phase 5 — Scoring, badge, server-auth, polish**
- `score.ts`: large Cover-clear multiplier/bonus; prove it's the top score path.
- Sim flag `state.reachedCover` (set on Cover clear). Server: read it from the **re-simulated**
  replay (extend `bankRun` or add a re-sim to the submit path) → persist badge → surface on
  leaderboard view + flair (`flair.ts`, `daily.ts` `LeaderboardEntry`). Never trust the client.
- README + NOTES update; balance pass against +3 lamination + Press-Harder.

---

## Confirm with the owner (Phase 0)

1. **Monument = "a boss" for Press Harder's damage-up?** Lean **yes** (it rides the `damageBoss`/boss
   HP path, so the multiplier applies for free). Confirm.
2. **Boss-damage hook:** all core boss damage = `damageBoss(boss, amount)` (currently `amount=1` at
   2 call sites) + direct `t.hp--`/`w.hp--` for turrets/eyes/worm. Plan: a `Stat.PressHarder` level →
   `bossDamage(player)` multiplier threaded into those sites. OK to add stat id 7 (kept out of the
   normal `STAT_IDS` roll pool so only the Altar offers it)?
3. **Over-cap interaction:** confirm ONLY the Cover's lamination exceeds the 5-HP cap; the normal
   post-boss heart drop and any Item heal still cap at `PLAYER.startHp`.
4. **Pact boost magnitude:** real base scale is small (per-level steps in `STAT_STEP`). Proposal:
   a Pact boost = **+3 levels** of the chosen stat (≈ +45% MoveSpeed / −48% FireRate cd), tuned in
   Phase 5. Confirm ~+50–100% target against that, and confirm Press-Harder's damage multiplier value.

## Ambiguities to resolve while building
- **Where the Altar lives in the dungeon:** simplest deterministic placement = a dedicated
  `RoomKind.Altar` room appended right after the boss room on floors 0 and 2 (so it loads on clearing
  that boss). Confirm this vs. injecting into the existing boss room.
- **Pencil-piece ownership:** run-scoped on `GameState` (reset in `restart`), NOT Redis. Two pieces →
  "holds the pencil." It grants no combat power.
- **Cover as a 5th page vs. a post-Hand special room:** leaning a special room reached through the
  Cover tear after floor 3's boss, so `[5,7,9,11]` depth math and `Phase.Won` stay unchanged.
