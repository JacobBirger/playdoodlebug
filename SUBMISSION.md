# DOODLEBUG — Devpost submission kit

For **Reddit's Games with a Hook Hackathon** (submissions close **July 15, 2026, 6:00 pm PT**).
Everything below is copy-paste-ready; fill in the `[BRACKETED]` links before submitting.

---

## Category

**Community-focused experience** (retention mechanics + user-generated content).
Primary target: **Best App with a Hook**. Sub-category fallbacks: **Best Use of Retention
Mechanics**, **Best Use of User Contributions**. (Not entering the Phaser category — the render
stack is deliberately hand-rolled canvas; see "technical notes" below for why that's a feature.)

## Submission checklist (from the official rules)

- [ ] App listing: https://developers.reddit.com/apps/playdoodlebug
- [ ] Demo post link (public test subreddit): `[DEMO POST URL]`
- [ ] Demo video < 1 min on YouTube/Vimeo: `[VIDEO URL]` (script below)
- [ ] Text description (copy below)
- [ ] README.md in repo root — ✅ already written (gameplay + architecture)
- [ ] (Optional) public code repository: `[REPO URL]`
- [ ] All materials in English — ✅
- [ ] Devvit Rules compliance — ✅ scanned (no localStorage, no window.location/alert, no
      public-api/blocks; persistence is Redis-only; no Snoo/karma theming)
- [ ] ⚠ Read the feedback-survey eligibility clause in the fine print BEFORE completing the survey

### Demo-post warm-up (do this before submitting — judges may only ever see this one post)

Live playtesting is done — the game has been exercised extensively on the test sub. What's left is
warming up the *specific demo post* judges will see:

1. Author 5–10 good community rooms across all four areas; use the mod menu item
   **"DOODLEBUG: approve pending rooms"** to push them into rotation so judges *see* credited
   community rooms in their first run.
2. Put a few real scores on today's leaderboard (so the splash card + results board are alive),
   which also seeds **watchable ghost runs**.
3. Pin a two-sentence "what is this" comment on the demo post.
4. Confirm the scheduled daily post fired at midnight UTC at least once.

---

## Text description (paste into Devpost)

**DOODLEBUG — a war doodled in the margins of a school notebook.**

You're a tank drawn in ballpoint in the margins of a bored kid's notebook. The kid keeps drawing
enemies. You fight back, page by page, until you reach the hand holding the pen.

It's a top-down roguelike that runs entirely inside a Reddit post, with one core rule:
**what a thing is drawn on is what it does.** Masking tape ricochets your shots. Cardboard burns —
and fire spreads across the page. Spilled glue sticks you. A tear in the paper is the exit. Your
health bar is the tank itself: it creases, tears, then crumples.

**The Hook — one page a day, shared by everyone.** Every day at midnight UTC a scheduled post
serves the *same* seeded four-page dungeon to every player. Race the leaderboard on depth, time,
and style; earn military-rank flair by depth; keep a daily streak alive. Every submitted run is
**re-simulated server-side from its input replay** (the sim is fully deterministic), so the
leaderboard can't be cheated — and every score on it has a watchable **ghost replay**: tap ▶ on any
row and watch that player's exact run, frame for frame.

**User contributions are the level design.** An in-post graph-paper editor lets players draw real
rooms (terrain + enemies, validated for reachability and difficulty), the community votes them into
rotation, and they appear in everyone's daily runs *credited on the wall: "a room drawn by
u/name."* Fallen players' tanks hang in a gallery; a cosmetic ink economy (earned by playing,
server-verified) lets you draw your own emblem on your hull.

**Delight is diegetic everywhere.** Every stat you pick up is drawn onto your tank — racing
stripes make it faster because *of course they do*. Bosses are page-filling doodles: an ink blot, a
cootie-catcher, and finally the kid's own hand. The music is a procedurally synthesised
"school-march" WebAudio engine; there isn't a single art or audio asset file in the build. And past
the final boss hides a full Binding-of-Isaac-style secret ending for the players who dig.

100+ headless determinism tests. Pure sim / render / server separation. Built entirely during the
submission window.

---

## Demo video script (< 60 seconds)

| t | Shot | VO / caption |
|---|------|--------------|
| 0–6s | Feed scroll stops on the splash card (title, today's top 3, streak) | "This Reddit post is a war doodled in a school notebook." |
| 6–16s | Gameplay: ricochet a pencil shot off tape into two enemies, torch a cardboard wall, fire spreads | "One rule: what a thing is drawn on is what it does." |
| 16–24s | Pick up stats — stripes/protractor appear on the hull; tank visibly over-doodled by floor 3 | "Every upgrade is drawn onto your tank." |
| 24–34s | Boss montage: the Blot → Cootie-Catcher → THE HAND erasing your cover | "Boss fights against the kid's own hand." |
| 34–44s | Results overlay → leaderboard → tap ▶ → ghost replay of the #1 run plays | "Everyone plays the same daily page. Watch the top run — every score is server-verified." |
| 44–54s | Room editor: paint a room, submit, then it appears in a run credited "drawn by u/you" | "Players draw the dungeon. The community votes it in." |
| 54–59s | Crumple death → defeat card → title | "DOODLEBUG. A fresh page every day, on Reddit." |

Recording notes: capture desktop at 1080p with sound ON (the synth music + doodlebug buzz are
selling points); one phone shot of the twin-stick layout if time allows.

---

## Criteria map (for the write-up / judge Q&A)

- **Delightful UX** — diegetic everything: HUD is the tank, materials are mechanics, builds are
  drawn on, bosses are page-filling doodles; boil-jitter hand-drawn render; hit-stop + shake +
  synthesised SFX; two-card skippable tutorial; Esc legend; fixed board = identical on every device.
- **Polish** — 100+ headless sim tests incl. byte-identical determinism runs; strict TS; mobile
  twin-stick with auto-fire; reduced-motion support; empty/error states in voice; no asset files.
- **Reddity** — rooms credited to their Reddit author in-run; rank flair by depth; run shared as a
  comment by the player; the daily post *is* the game; zero Snoo/karma pandering.
- **Hook** — shared daily seed + leaderboard; streaks; ghost replays of rivals; cosmetic ink
  economy; a secret ending (the Altar → pencil → the Cover) that takes days to even find.

## Technical notes (one paragraph if asked "what's hard here")

The whole game is a pure, seeded, fixed-timestep simulation (no DOM, no Math.random, no storage)
compiled with a DOM-free tsconfig so violations fail the build. That determinism is load-bearing:
it gives everyone the same daily dungeon, lets the server re-simulate every submitted run from its
compressed input replay to compute ink and badges (nothing score-affecting is client-claimed), and
makes leaderboard ghosts free — a ghost is just the same sim fed the same inputs.
