# DOODLEBUG

### a war doodled in the margins of a school notebook

You're a tank doodled in the margins of a bored kid's notebook during a long class. The kid keeps drawing enemies. You've decided to fight back — page by page — until you reach the hand holding the pen.

DOODLEBUG is a polished top-down roguelike that runs entirely inside a Reddit post (Devvit Web). Everything is hand-drawn ballpoint on graph paper, and **what a thing is drawn on is what it does**: cardboard burns, masking-tape ricochets your shots, spilled glue sticks you, a tear in the page is the exit.

---

## How to play

### Game modes (pick one from the menu)
- **Daily Doodle** — today's shared four-page dungeon. Everyone gets the same seed; race the leaderboard.
- **Infinite Notebook** — 9 random stages → a boss → a reward room, **repeating forever and getting harder**. Stages and bosses are drawn from any page. There's no winning — how deep can you go before you crumple? On death your **max depth** is revealed.

**Desktop**
- **WASD / arrows** — drive (the hull eases to face travel, like a real tank)
- **Mouse** — aim the turret independently
- **Click / Space** — fire
- **Q** — cycle between your pens (you can carry up to **three**)
- **R** — reload the current magazine pen (PENCIL / ERASER); also flatten out and try again after you crumple
- **1 / 2 / 3** — pick a sticky-note in the Barracks / reward room (and choose which pen to drop if your case is full)

**Touch (mobile)**
- **Left half** of the screen — a virtual stick to drive
- **Right half** — aim & fire

**The loop:** clear a room of enemies → a *tear* opens in the page → step through to the next room. In **Daily**, each floor is a different sheet of paper with N enemy rooms, one **Barracks** (peel one of three sticky-notes — a new pen or a stat), and a **Boss** that gates the next page; survive all four pages to reach **The Hand**. In **Infinite**, every section ends in a boss and then a **reward room** (heal · new gun · stat-up) before the next, tougher section begins.

Your health is the tank itself: it creases, tears, then crumples. Every stat you pick up is **drawn onto the tank** (racing stripes = speed, a protractor = ricochets), so your whole build reads at a glance — and makes a good screenshot.

### The pens (a pencil case — carry up to three, cycle with Q)
- **PENCIL** — ricochets off tape walls (the bounce stat lives here); also bounces once off a fresh box, then it's spent. Fires from a clip you reload.
- **SCORCH** — a flame stream that ignites cardboard; fire spreads across the page. Held fuel meter: ~3s of flame, then a recharge.
- **INK BLOT** — a slow glob that splatters into a vision-blocking damage pool
- **ERASER** — rubs out a box instantly and pierces through enemies it kills; fires from a 5-round clip
- **LASER POINTER** — a no-damage hitscan beam you can hold forever; it *marks* foes, and a real bullet that kills a marked foe **detonates** it, clearing boxes and chaining to nearby marked foes

### The enemies
Grunts are one-hit; threat comes from numbers and patterns. The roster ramps in with depth: **scribble-tank, spiral turret, paper plane, spitwad, pushpin, eraser drone, doodlebug** (the V-1 dive-bomber), plus two heavier tanks on the later pages — the **red tank** (lobs wall-bouncing, box-busting shots) and the **black tank** (a rare last-page bruiser: 2 HP, a tactical AI that leads its shots, kites, and dodges, with bouncing box-busting fire).

### The pages
1. **The Margins** — graph paper; learn the ricochet
2. **Detention** — ruled notebook; the red margin line is electrified
3. **The Box Fort** — corrugated cardboard maze
4. **The Last Page** — scorched foolscap; everything burns

---

## Reddit-native features

- **Daily Doodle** — one shared seed per day means everyone plays the *same* four pages. Compete on a daily leaderboard (depth · time · style), earn a military **rank flair** by how deep you reach, and see your standing the moment you crumple. (Infinite Notebook is a personal endless run — no leaderboard.)
- **Community rooms** — draw your own room on an in-post graph-paper editor. **Pick which page it's for** (The Margins / Detention / The Box Fort / The Last Page) — the area gates which enemies you can place and where the room can appear. Paint terrain (cardboard, tape, smudge, glue, staples) and enemies (scribble, spiral, plane, spitwad, and the red tank in later areas), **test it**, then submit. The community upvotes in the **Gallery**; top-voted rooms enter everyone's dungeon on that page — **credited to you by username on the wall.**

---

## Ink Ammo — earn it, spend it on doodle drip

A cosmetic economy built so that **playing well, not grinding, is how you get the goods** — and so the goods show up *where the community already looks*.

- **Earn Ink by playing.** Every enemy spills ink-blot droplets on death (a boss erupts a 10-drop geyser); a small magnet vacuums them as you fight and a room clear sweeps the rest to your **inkwell**. At the results screen the run banks: `ink = (Σ enemy_value + Σ boss_value) × style`, where a kill on floor *N* is worth *N* (a boss `10·N`) and `style` scales **1.0–2.5** from your existing style score. Runs bank **on death too** (you keep the floors you reached), and the daily is replayable forever — but deeper floors pay multiples per kill, so **farming floor 1 is never the optimal earn**.
- **Server-authoritative, cheat-proof.** The client never sends an ink amount. It transmits the run's **input replay**; the server **re-simulates the run** from the seed and recomputes the ink from the replayed kills × style. The simulation is deterministic, so the wallet can't be faked.
- **The Stationery Stall** — a corner-of-the-desk shop (not a generic store) where you spend Ink on a **5-slot loadout**: **Ink** (hull line + your shot colour — enemy fire is *never* re-tinted), **Coat** (crosshatch, plaid, math-homework, graph-paper camo, coffee-stain…), **Muzzle** (a barrel-end attachment, idle-animated: a fixed bayonet, a fluttering pennant, a wandering googly eye, a spinning muzzle brake), **Emblem**, and **Defeat** (your death animation). Functional stat-doodles always render *on top* of cosmetics, so a bought look can never be confused with an upgrade.
- **Draw your own emblem** — a tiny low-res doodle pad; your insignia rides on the turret mount (and is reportable by others, the moderation gate).
- **It shows up where it counts** — your customized tank is the **avatar on the leaderboard**, the **pin in the Gallery**, the **signature on rooms you author**, and your **defeat card** is what the community sees when you crumple. The cosmetic is just the fuel; *visibility* is the point.

---

## Architecture

Three concerns are kept strictly separate so the simulation is deterministic and unit-testable:

```
src/
  shared/sim/   PURE simulation — no DOM, no Devvit. update(game, input) is a fixed-timestep,
                fully deterministic step (same seed + inputs => identical frames). 100+ headless tests.
  shared/       cross-side types: palette, daily seed, community-room model + (de)serialization.
  client/       canvas render (hand-drawn "boil" primitives, sprites, HUD, bosses), input
                (keyboard/mouse + twin-stick touch), juice (shake + WebAudio), React page host.
  server/       Hono + tRPC: Redis leaderboards & community-room storage, rank flair, the daily
                scheduled post, and the Ink Ammo wallet/shop (re-simulates runs to bank ink).
```

Ink Ammo rides the same split: the earning formula (`shared/sim/ink.ts`) and run replay
(`shared/sim/replay.ts`) are pure and tested; cosmetics are **presentation-only** (`client/render/cosmetics.ts`)
and never enter the sim, so the determinism contract — and the server's ability to recompute ink — stays intact.

Determinism is the backbone: it's what lets the Daily Doodle give everyone an identical dungeon and what the leaderboard trusts.

## Dev commands

> Requires Node 22.2+.

- `npm run dev` — playtest live on your Reddit test subreddit (hot reload)
- `npm test` — run the headless simulation tests (determinism + invariants)
- `npm run type-check` — `tsc --build`
- `npm run build` — production client + server bundle
- `npm run launch` — publish for review

---

*Built for Reddit's "Fun & Games with Devvit Web" hackathon. "Doodlebug" was WWII slang for the V-1 flying bomb — a weapon **and** a scribble. That double meaning is the whole pitch.*
