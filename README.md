# DOODLEBUG

### a war doodled in the margins of a school notebook

You're a tank doodled in the margins of a bored kid's notebook during a long class. The kid keeps drawing enemies. You've decided to fight back — page by page — until you reach the hand holding the pen.

DOODLEBUG is a polished top-down roguelike that runs entirely inside a Reddit post (Devvit Web). Everything is hand-drawn ballpoint on graph paper, and **what a thing is drawn on is what it does**: cardboard burns, masking-tape ricochets your shots, spilled glue sticks you, a tear in the page is the exit.

---

## How to play

### The game — Daily Doodle
Today's shared four-page dungeon. Everyone gets the same seed, so everyone plays the *exact* same run — race the leaderboard. Survive all four pages to reach **The Hand** (and, if you find it, the secret ending beyond).

**New here?** The first time you open the game a short, skippable **tutorial** walks you through the controls and the one rule that matters — *what a thing is drawn on is what it does*. You can reopen it anytime with **how to play** on the menu, and hit **pause** (Esc / P) mid-run for a controls + terrain legend at any moment.

**Desktop**
- **WASD / arrows** — drive (the hull eases to face travel, like a real tank)
- **Mouse** — aim the turret independently
- **Click / Space** — fire
- **Q** — cycle between your pens (you can carry up to **three**)
- **R** — reload the current magazine pen (PENCIL / ERASER); also flatten out and try again after you crumple
- **1 / 2 / 3** — pick a sticky-note in the Barracks / reward room (and choose which pen to drop if your case is full)
- **Esc / P** — pause (holds the clock; also your in-run controls & terrain reference)

**Touch (mobile)** — the board sits at the **top** of the screen (a Game-Boy layout) with the twin fixed joystick pads and buttons in the control strip below it:
- **Left pad** — drive the tank
- **Right pad** — aim the turret; the gun **fires automatically** while you hold it (push it the way you want to shoot)
- **Swap pen / Reload** — buttons in the strip below the board: **swap** (right of centre, when carrying more than one pen) and **reload** to its left (when the active pen uses a magazine — PENCIL / ERASER)
- **Barracks / Altar** — tap a sticky-note / pact card directly to pick it

The board is a **fixed size on every device** — a phone and a computer play the exact same arena (it just scales to fit the screen), so a room you draw in the editor looks identical for everyone.

**The loop:** clear a room of enemies → a *tear* opens in the page → step through to the next room. Each floor is a different sheet of paper with N enemy rooms, one **Barracks** (peel one of three sticky-notes — a new pen or a stat), and a **Boss** that gates the next page; survive all four pages to reach **The Hand**. Every new room **holds its breath for a beat** as you arrive (a brief *"ready…"* pause where nothing moves) so you can read the layout before the fight starts.

Your **live score** ticks at the top of the screen the whole run (depth-dominant, with a time bonus that bleeds down and a style bonus that pops on flashy kills). Clear a room and it jumps a full band with a chime and a flash — you always know exactly where you stand.

**Watch any run on the leaderboard.** Every score is verified by the server *re-simulating the run from its input replay* (the sim is fully deterministic), and that same replay powers **ghost playback**: tap **▶** on any leaderboard row to watch that player's best run of the day, frame for frame — see exactly how the #1 handled the pages that crumpled you.

Your health is the tank itself (you start at **5**): it creases, tears, then crumples. Every hit **flashes the edges of the screen red** so you always feel a wound land, even mid-scramble. Beat a boss and it drops a **health pickup** — walk over it to patch a hole (up to your max). Every stat you pick up is **drawn onto the tank** (racing stripes = speed, a protractor = ricochets), so your whole build reads at a glance — and makes a good screenshot.

Rooms are composed, not random: each one is filled to a **difficulty budget** for its page, and enemies are placed deliberately — turrets and spawners dug into corners behind cover, ambushers lurking in pencil-smudge, roving packs on patrol.

Each page has its **own looping theme**, and every boss shares a driving boss track — all **procedurally synthesised** in-browser (a WebAudio "school-march" engine, no audio files): a plucky ballpoint lead + an eraser-brush over a marching tank bass, in a minor key that darkens page by page and goes full military on the boss. The music keeps playing across tears, only switches when the page (or the fight) does, and cuts out the instant you crumple.

Not sure what you're up against? A **Bestiary** on the menu is a field guide to every enemy and boss — a live hand-drawn portrait, a blurb, which pages it haunts, and its difficulty (which is also its ink worth). The Cover's final boss is left out — you'll meet it yourself.

### The pens (a pencil case — carry up to three, cycle with Q)
- **PENCIL** — ricochets off tape walls (the bounce stat lives here); also bounces once off a fresh box, then it's spent. Fires from a clip you reload.
- **SCORCH** — a flame stream that ignites cardboard; fire spreads across the page. Held fuel meter: ~3s of flame, then a recharge.
- **INK BLOT** — a slow glob that splatters into a vision-blocking damage pool
- **ERASER** — rubs out a box instantly and pierces through enemies it kills; fires from a 5-round clip
- **LASER POINTER** — a no-damage hitscan beam you can hold forever; it *marks* foes, and a bullet that kills a marked foe **detonates** it, clearing boxes and chaining to nearby marked foes. Marking also **softens a foe to a one-hit kill** (even the 2-HP bruisers), and a marked foe can be popped by an **enemy's** bullet too — paint a cluster and let the whole room crack it open

### The enemies
Grunts are mostly one-hit; threat comes from numbers and patterns, and each page has its own bestiary. The core roster: **scribble-tank, spiral turret, paper plane, spitwad, pushpin, eraser drone, doodlebug** (the V-1 dive-bomber), plus two heavier tanks on the later pages — the **red tank** (lobs wall-bouncing, box-busting shots) and the **black tank** (a rare last-page bruiser: 2 HP, a tactical AI that leads its shots, kites, and dodges, with bouncing box-busting fire). Each tank's shots are **colour-coded to the tank** — red-tank fire runs red, black-tank fire black — so you can read where a heavy shot came from.

The opening pages have their **own creatures** that vanish later: the **crumple** (a wad of paper that rolls and ricochets like a bullet), the **inkling** (a timid blot that flees and only fires when cornered), the **paper clip** (a skitterer with no shot — but it jabs you on contact), and the **doodle sprout** (a rooted blob that buds grunts — kill the source). The later pages add the **staple gun** (a burst turret), the **smudge wraith** (a stalker that's untouchable while standing in pencil-shading and smears its own), and the **glob mother** (a heavy ink glob that splits into smaller blobs when it dies). The Box Fort has its own nuisance, the **glue gunner** — a tank whose slow shots do **no damage** but leave a **glue tile** wherever they land and, on a direct hit, gum you up (glue-speed for a few seconds regardless of the floor).

### The pages
1. **The Margins** — graph paper; learn the ricochet
2. **Detention** — ruled notebook; the red margin line is electrified
3. **The Box Fort** — corrugated cardboard maze
4. **The Last Page** — scorched foolscap; everything burns

### The bosses
Each page is gated by a boss — and the first three pages **flip a coin** between two of them, so a run doesn't always play out the same:
- **The Margins** — *The Blot* (a growing ink-blob; clean ground shrinks) **or** *The Crayon Worm* (a fast segmented crayon worm — hit it anywhere, it splits into more pieces, and it caroms off boxes and walls)
- **Detention** — *The Fortress* (shoot out its cardboard turrets to expose the core) **or** *The Three Rs* (a chalkboard with three roaming, firing chalk "eyes" — pop all three)
- **The Box Fort** — *The Cootie-Catcher* (only the open facet is the weak point) **or** *The Dice Tower* (a stack of cubes that telegraphs a slam and sheds a tumbling cube-minion each time you knock off a tier)
- **The Last Page** — **The Hand**, always. The kid holding the pen. The reveal.

### The endgame — the Altar, the pencil, and The Cover
There's a secret true ending hidden in the Daily. After **Boss 1** and **Boss 3**, a page-corner **Altar** opens with two things, side by side:
- **The Red-Pen Pact** (the teacher's correction pen) — take one of three **large** stat boosts; it costs **a heart** (a red strikethrough; heals back like any wound, and it can never drop you below one). The pool includes the game's only damage-up, **Press Harder** — *bosses only* — and it's **guaranteed to show up at least once a run**.
- **The Monument** (a pristine graphite tank statue) — **shoot it five times to wake it**, then beat it like a boss. On death it **drops half a pencil on the ground** (a big, white-outlined piece) — **walk over it to pick it up**. Two Altars → two halves → **the whole pencil**. Both the Pact and the Monument are **optional** — leave the statue asleep and walk out the tear if you'd rather not fight it (and you can even leave a dropped piece behind).

The pencil is a **key, not a weapon**. After **Boss 4**, a tear to the **front cover** appears — it only opens with the whole pencil (without it, it's visibly **taped shut**), and even with it you can take the **"close the book"** tear instead and finish the normal run. Through it is **The Cover**: a pure **bullet-hell** against **The Student** — the kid, drawn huge — escalating through pencil, pen, compass and eraser, with ruler-beam sweeps between. On entry you're **laminated** with three glossy over-cap layers that pop before you ever crease. Clearing it is the **top score in the game** and pins a **"reached The Cover" ✸ badge** to your leaderboard row.

---

## Reddit-native features

- **Daily Doodle** — one shared seed per day means everyone plays the *same* four pages. Compete on a daily leaderboard (depth · time · style), earn a military **rank flair** by how deep you reach, and see your standing the moment you crumple. Reach **The Cover** (the secret ending) and you top the board with a **✸ badge** — all **server-validated** by re-simulating your run, never taken on trust.
- **Daily streak** — showing up on consecutive days builds a **🔥 streak** (shown on the menu and after every run), so the shared daily has a reason to pull you back tomorrow. Your best streak is remembered.
- **Share your run** — one tap on the results screen posts your run — score, depth, outcome — as a **comment on the post**, in your own name. The comment section *is* the growth loop, and your customized tank / defeat card is the perfect thing to brag with. (One comment per run.)
- **Community rooms** — draw your own room on an in-post graph-paper editor, framed by the same tape-steel wall it'll have in play so what you draw is what ships. **Pick which page it's for** (The Margins / Detention / The Box Fort / The Last Page) — the area gates which enemies you can place, how tough the room may be (it must land inside that page's difficulty band), and where the room can appear. Paint terrain (cardboard, tape, smudge, glue, staples) and **any of the page's enemies** — the whole roster is placeable, from scribbles and spiral turrets to the page-specific creatures (crumples, inklings and sprouts on the early pages; staple guns, smudge wraiths, the glue gunner and the glob mother later). **Test it**, then submit. The community upvotes in the **Gallery**; top-voted rooms enter everyone's dungeon on that page — **credited to you by username on the wall.**

---

## Ink Ammo — earn it, spend it on doodle drip

A cosmetic economy built so that **playing well, not grinding, is how you get the goods** — and so the goods show up *where the community already looks*.

- **Earn Ink by playing — Ink = difficulty, full stop.** Each enemy is worth a fixed number of Ink equal to how dangerous it is (a paper clip is 1, a scribble-tank 3, a red tank 4, a black tank 8…), and a boss is worth a flat 25. That's the whole formula: `ink = Σ enemy_difficulty + 25·bosses`. **No depth multiplier, no style multiplier — nothing else is factored in.** There are no droplets to chase: the value lands in your **inkwell** the instant a thing dies, so the counter on the side is exactly what you'll bank. Runs bank **on death too** (you keep everything you killed).
- **Server-authoritative, cheat-proof.** The client never sends an ink amount. It transmits the run's **input replay**; the server **re-simulates the run** from the seed and reads back the same Ink the simulation accumulated. The simulation is deterministic, so the wallet can't be faked.
- **The Stationery Stall** — a corner-of-the-desk shop (not a generic store) where you spend Ink on a **4-slot loadout**: **Ink** (colours the hull line, **fills the whole body**, and tints your shots — enemy fire is *never* re-tinted; pens run navy, red, green, orange, charcoal, pencil-grey, blue-crayon or cardboard-brown), **Muzzle** (a barrel-end attachment, idle-animated: a fixed bayonet, a fluttering pennant, a wandering googly eye, a spinning muzzle brake, a cork stopper, a paper pinwheel, a fizzing sparkler), **Emblem** (a turret-mount decal: gold star, doodle skull, margin heart, big red check/X, a smiley, a lightning bolt…), and **Defeat** (your death animation — crumple, eraser-smudge, burn-up, ink-spill, fold into a paper airplane, get shredded, tear out the whole page, or the foil-star chase send-off). Functional stat-doodles always render *on top* of cosmetics, so a bought look can never be confused with an upgrade.
- **Draw your own emblem** — a tiny low-res doodle pad; your insignia rides on the turret mount (and is reportable by others, the moderation gate).
- **It shows up where it counts** — your customized tank is the **avatar on the leaderboard**, the **pin in the Gallery**, the **signature on rooms you author**, and your **defeat card** is what the community sees when you crumple. The cosmetic is just the fuel; *visibility* is the point.

---

## Architecture

Three concerns are kept strictly separate so the simulation is deterministic and unit-testable:

```
src/
  shared/sim/   PURE simulation — no DOM, no Devvit. update(game, input) is a fixed-timestep,
                fully deterministic step (same seed + inputs => identical frames). 260+ headless tests.
  shared/       cross-side types: palette, daily seed, community-room model + (de)serialization.
  client/       canvas render (hand-drawn "boil" primitives, sprites, HUD, bosses), input
                (keyboard/mouse + twin-stick touch), juice (shake + synth SFX + procedural music),
                React page host (menu, tutorial, pause, bestiary, shop, editor, gallery).
  server/       Hono + tRPC: Redis leaderboards & community-room storage, rank flair, the daily
                scheduled post, the Ink Ammo wallet/shop (re-simulates runs to bank ink), and
                per-user progress (first-run tutorial flag + daily streak) & run-sharing (comments).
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

*Built for Reddit's "Games with a Hook" hackathon (Devvit Web). "Doodlebug" was WWII slang for the V-1 flying bomb — a weapon **and** a scribble. That double meaning is the whole pitch.*
