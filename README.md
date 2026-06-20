# DOODLEBUG

### a war doodled in the margins of a school notebook

You're a tank doodled in the margins of a bored kid's notebook during a long class. The kid keeps drawing enemies. You've decided to fight back — page by page — until you reach the hand holding the pen.

DOODLEBUG is a polished top-down roguelike that runs entirely inside a Reddit post (Devvit Web). Everything is hand-drawn ballpoint on graph paper, and **what a thing is drawn on is what it does**: cardboard burns, masking-tape ricochets your shots, spilled glue sticks you, a tear in the page is the exit.

---

## How to play

**Desktop**
- **WASD / arrows** — drive (the hull eases to face travel, like a real tank)
- **Mouse** — aim the turret independently
- **Click / Space** — fire
- **Q** — swap between your two pens
- **1 / 2 / 3** — pick a sticky-note in the Barracks
- **R** — flatten out and try again after you crumple

**Touch (mobile)**
- **Left half** of the screen — a virtual stick to drive
- **Right half** — aim & fire

**The loop:** clear a room of enemies → a *tear* opens in the page → step through to the next room. Each floor is a different sheet of paper with N enemy rooms, one **Barracks** (peel one of three sticky-notes — a new pen or a stat), and a **Boss** that gates the next page. Survive all four pages to reach **The Hand**.

Your health is the tank itself: it creases, tears, then crumples. Every stat you pick up is **drawn onto the tank** (racing stripes = speed, a protractor = ricochets), so your whole build reads at a glance — and makes a good screenshot.

### The pens (a pencil case)
- **PENCIL** — ricochets off tape walls (the bounce stat lives here)
- **SCORCH** — a short flame cone that ignites cardboard; fire spreads across the page
- **INK BLOT** — a slow glob that splatters into a vision-blocking damage pool
- **ERASER** — rubs out cardboard and pierces enemies

### The pages
1. **The Margins** — graph paper; learn the ricochet
2. **Detention** — ruled notebook; the red margin line is electrified
3. **The Box Fort** — corrugated cardboard maze
4. **The Last Page** — scorched foolscap; everything burns

---

## Reddit-native features

- **Daily Doodle** — one shared seed per day means everyone plays the *same* four pages. Compete on a daily leaderboard (depth · time · style), earn a military **rank flair** by how deep you reach, and see your standing the moment you crumple.
- **Community rooms** — draw your own room on an in-post graph-paper editor (cardboard, tape, smudge, glue, staples, and four enemy types), **test it**, then submit. The community upvotes in the **Gallery**; top-voted rooms enter everyone's dungeon — **credited to you by username on the wall.**

---

## Architecture

Three concerns are kept strictly separate so the simulation is deterministic and unit-testable:

```
src/
  shared/sim/   PURE simulation — no DOM, no Devvit. update(game, input) is a fixed-timestep,
                fully deterministic step (same seed + inputs => identical frames). 50+ headless tests.
  shared/       cross-side types: palette, daily seed, community-room model + (de)serialization.
  client/       canvas render (hand-drawn "boil" primitives, sprites, HUD, bosses), input
                (keyboard/mouse + twin-stick touch), juice (shake + WebAudio), React page host.
  server/       Hono + tRPC: Redis leaderboards & community-room storage, rank flair, the daily
                scheduled post.
```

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
