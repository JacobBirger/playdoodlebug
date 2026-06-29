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
- **Left half** of the screen — a virtual stick to drive; the **turret locks to the way you're driving**, so you aim by steering
- **Right half** — a big **FIRE button** (tap & hold to shoot)

**The loop:** clear a room of enemies → a *tear* opens in the page → step through to the next room. In **Daily**, each floor is a different sheet of paper with N enemy rooms, one **Barracks** (peel one of three sticky-notes — a new pen or a stat), and a **Boss** that gates the next page; survive all four pages to reach **The Hand**. In **Infinite**, every section ends in a boss and then a **reward room** (heal · new gun · stat-up) before the next, tougher section begins.

Your health is the tank itself (you start at **5**): it creases, tears, then crumples. Beat a boss and it drops a **health pickup** — walk over it to patch a hole (up to your max). Every stat you pick up is **drawn onto the tank** (racing stripes = speed, a protractor = ricochets), so your whole build reads at a glance — and makes a good screenshot.

Rooms are composed, not random: each one is filled to a **difficulty budget** for its page, and enemies are placed deliberately — turrets and spawners dug into corners behind cover, ambushers lurking in pencil-smudge, roving packs on patrol.

Each page has its **own looping theme**, and every boss shares a driving boss track; the music keeps playing across tears and only switches when the page (or the fight) does.

### The pens (a pencil case — carry up to three, cycle with Q)
- **PENCIL** — ricochets off tape walls (the bounce stat lives here); also bounces once off a fresh box, then it's spent. Fires from a clip you reload.
- **SCORCH** — a flame stream that ignites cardboard; fire spreads across the page. Held fuel meter: ~3s of flame, then a recharge.
- **INK BLOT** — a slow glob that splatters into a vision-blocking damage pool
- **ERASER** — rubs out a box instantly and pierces through enemies it kills; fires from a 5-round clip
- **LASER POINTER** — a no-damage hitscan beam you can hold forever; it *marks* foes, and a bullet that kills a marked foe **detonates** it, clearing boxes and chaining to nearby marked foes. Marking also **softens a foe to a one-hit kill** (even the 2-HP bruisers), and a marked foe can be popped by an **enemy's** bullet too — paint a cluster and let the whole room crack it open

### The enemies
Grunts are mostly one-hit; threat comes from numbers and patterns, and each page has its own bestiary. The core roster: **scribble-tank, spiral turret, paper plane, spitwad, pushpin, eraser drone, doodlebug** (the V-1 dive-bomber), plus two heavier tanks on the later pages — the **red tank** (lobs wall-bouncing, box-busting shots) and the **black tank** (a rare last-page bruiser: 2 HP, a tactical AI that leads its shots, kites, and dodges, with bouncing box-busting fire).

The opening pages have their **own creatures** that vanish later: the **crumple** (a wad of paper that rolls and ricochets like a bullet), the **inkling** (a timid blot that flees and only fires when cornered), the **paper clip** (a harmless skitterer), and the **doodle sprout** (a rooted blob that buds grunts — kill the source). The later pages add the **staple gun** (a burst turret), the **smudge wraith** (a stalker that's untouchable while standing in pencil-shading and smears its own), and the **glob mother** (a heavy ink glob that splits into smaller blobs when it dies).

### The pages
1. **The Margins** — graph paper; learn the ricochet
2. **Detention** — ruled notebook; the red margin line is electrified
3. **The Box Fort** — corrugated cardboard maze
4. **The Last Page** — scorched foolscap; everything burns

### The bosses
Each page is gated by a boss — and the first three pages **flip a coin** between two of them, so a run doesn't always play out the same:
- **The Margins** — *The Blot* (a growing ink-blob; clean ground shrinks) **or** *The Crayon Worm* (a segmented crayon worm — hit it anywhere, it splits into faster pieces, and it caroms off boxes and walls)
- **Detention** — *The Fortress* (shoot out its cardboard turrets to expose the core) **or** *The Three Rs* (a chalkboard with three roaming, firing chalk "eyes" — pop all three)
- **The Box Fort** — *The Cootie-Catcher* (only the open facet is the weak point) **or** *The Dice Tower* (a stack of cubes that telegraphs a slam and sheds a tumbling cube-minion each time you knock off a tier)
- **The Last Page** — **The Hand**, always. The kid holding the pen. The reveal.

### The endgame — the Altar, the pencil, and The Cover
There's a secret true ending hidden in the Daily. After **Boss 1** and **Boss 3**, a page-corner **Altar** opens with two things, side by side:
- **The Red-Pen Pact** (the teacher's correction pen) — take one of three **large** stat boosts; it costs **a heart** (a red strikethrough; heals back like any wound, and it can never drop you below one). The pool includes the game's only damage-up, **Press Harder** — *bosses only* — and it's **guaranteed to show up at least once a run**.
- **The Monument** (a pristine graphite tank statue) — **shoot it five times to wake it**, then beat it like a boss. It drops **half a pencil**. Two Altars → two halves → **the whole pencil**. Both the Pact and the Monument are **optional** — leave the statue asleep and walk out the tear if you'd rather not fight it.

The pencil is a **key, not a weapon**. After **Boss 4**, a tear to the **front cover** appears — it only opens with the whole pencil (without it, it's visibly **taped shut**), and even with it you can take the **"close the book"** tear instead and finish the normal run. Through it is **The Cover**: a pure **bullet-hell** against **The Student** — the kid, drawn huge — escalating through pencil, pen, compass and eraser, with ruler-beam sweeps between. On entry you're **laminated** with three glossy over-cap layers that pop before you ever crease. Clearing it is the **top score in the game** and pins a **"reached The Cover" ✸ badge** to your leaderboard row.

---

## Reddit-native features

- **Daily Doodle** — one shared seed per day means everyone plays the *same* four pages. Compete on a daily leaderboard (depth · time · style), earn a military **rank flair** by how deep you reach, and see your standing the moment you crumple. Reach **The Cover** (the secret ending) and you top the board with a **✸ badge** — all **server-validated** by re-simulating your run, never taken on trust. (Infinite Notebook is a personal endless run — no leaderboard.)
- **Community rooms** — draw your own room on an in-post graph-paper editor. **Pick which page it's for** (The Margins / Detention / The Box Fort / The Last Page) — the area gates which enemies you can place and where the room can appear. Paint terrain (cardboard, tape, smudge, glue, staples) and **any of the page's enemies** — the whole roster is placeable, from scribbles and spiral turrets to the page-specific creatures (crumples, inklings and sprouts on the early pages; staple guns, smudge wraiths and the glob mother later). **Test it**, then submit. The community upvotes in the **Gallery**; top-voted rooms enter everyone's dungeon on that page — **credited to you by username on the wall.**

---

## Ink Ammo — earn it, spend it on doodle drip

A cosmetic economy built so that **playing well, not grinding, is how you get the goods** — and so the goods show up *where the community already looks*.

- **Earn Ink by playing — Ink = difficulty, full stop.** Each enemy is worth a fixed number of Ink equal to how dangerous it is (a paper clip is 1, a scribble-tank 3, a red tank 4, a black tank 8…), and a boss is worth a flat 25. That's the whole formula: `ink = Σ enemy_difficulty + 25·bosses`. **No depth multiplier, no style multiplier — nothing else is factored in.** There are no droplets to chase: the value lands in your **inkwell** the instant a thing dies, so the counter on the side is exactly what you'll bank. Runs bank **on death too** (you keep everything you killed).
- **Server-authoritative, cheat-proof.** The client never sends an ink amount. It transmits the run's **input replay**; the server **re-simulates the run** from the seed and reads back the same Ink the simulation accumulated. The simulation is deterministic, so the wallet can't be faked.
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

Ink Ammo rides the same split: ink is accumulated deterministically in the sim as enemies die (the
earning rule lives in `shared/sim/ink.ts`) and the run replay (`shared/sim/replay.ts`) is pure and
tested; cosmetics are **presentation-only** (`client/render/cosmetics.ts`) and never enter the sim, so
the determinism contract — and the server's ability to recompute ink — stays intact.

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
