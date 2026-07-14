# DOODLEBUG — Launch runbook (`npm run launch`)

Everything you need to do, in order, to publish the app to Reddit and submit it to the hackathon.
Run every command from the **`playdoodlebug/`** directory (the one holding `package.json` and
`devvit.json`), not the outer `DOODLEBUG/` folder.

> **What "launch" means for a Devvit app.** There is no separate host to deploy to — the app runs
> inside a Reddit post. Publishing has two stages: (1) `devvit upload` pushes a version to Reddit,
> (2) `devvit publish` submits that version for Reddit's review so it can go public. `npm run launch`
> does both, after re-running the full test gate. This all happens on Reddit's platform and needs an
> authenticated Reddit session, so it can't be done headless.

---

## 0. One-time prerequisites (skip if already done)

- **Node ≥ 22.2** — check with `node -v` (you're on v25.8.1 ✓).
- **A Reddit account set up as a developer.** If you've never used Devvit on this machine, log in:
  ```
  npm run login
  ```
  This runs `devvit login` and opens a browser to connect your Reddit dev account. You only do this
  once per machine (re-run it if you ever get an auth error during upload/publish).
- **The public showcase subreddit** for the demo post judges will open — this is **`r/Doodlebug`**
  (public, you moderate it). It must stay **public** (or have **admin/mod approval enabled**) so judges
  can view it. (This is separate from `playdoodlebug_dev`, which is only the playtest target.)

---

## 1. Confirm the build is green locally

```
npm run type-check
npm run lint
npm test
npm run build
```

All four must pass. (`npm run launch` re-runs the first three for you, but running them yourself first
means a failure shows up in seconds instead of partway through a publish.)

> **Note:** the `lint` script was fixed to use double-quoted globs so it works in PowerShell and Git
> Bash. If `npm run lint` ever prints *"No files matching the pattern"*, the quotes regressed — it must
> read `eslint "src/**/*.{ts,tsx}"` in `package.json`.

---

## 2. Playtest live and warm up (do this BEFORE launch)

Judges may only ever see one demo post, so it needs to look alive. Start the live playtest:

```
npm run dev
```

This runs `devvit playtest`: it uploads a hot-reloading build to your dev sub (`playdoodlebug_dev`)
and gives you a live post. Leave it running and, in that post:

1. **Play a full run** — complete Daily, hit each boss, reach the Cover, confirm no console errors.
2. **Author 5–10 good rooms** across all four pages in the room editor and submit them.
3. **Approve them into rotation:** on the subreddit, open the mod menu (the `...` / mod tools) and
   run **"DOODLEBUG: approve pending rooms"**. Re-enter a run and confirm you see rooms credited
   *"a room drawn by u/you"* — that's the User-Contributions story working.
4. **Put a few scores on the leaderboard** (finish a few runs). This lights up the splash card + the
   results board, and each banked run seeds a **watchable ghost** (the ▶ on a leaderboard row).
5. **Confirm the daily scheduled post** has fired at least once (or trigger it / wait for midnight UTC).

Stop the playtest (Ctrl-C) when you're done.

---

## 3. Launch (upload + publish for review)

```
npm run launch
```

This runs, in order:
1. `npm run type-check`
2. `npm run lint`
3. `npm test`
4. `devvit upload` — pushes this version to Reddit
5. `devvit publish` — submits it for Reddit's review

Follow any prompts `devvit` shows (it may confirm the app name and the version). When it finishes,
the app version is **submitted for review**; it becomes publicly installable once Reddit approves it.

**If it stops partway:**
- Fails at type-check / lint / test → fix the reported issue and re-run `npm run launch`. Nothing was
  uploaded yet.
- Fails at `devvit upload`/`publish` with an auth error → run `npm run login`, then re-run.
- `upload` succeeded but `publish` didn't → you can re-run just the publish step with `devvit publish`
  (no need to re-upload an identical version).

---

## 4. Create the public demo post

The showcase sub is **`r/Doodlebug`** (public — this is what lets anyone with the post link play,
unshared and unsearched-for). The app can stay **unlisted**: an unlisted app on a public sub is the
correct, complete submission state — "listed / in the App Directory" only affects app *discovery*, not
anything a judge does inside the post, so don't chase it (public-listing also re-triggers a heavier
review because the app acts as the user — deadline risk for zero judge-facing benefit).

Once the app is installed on `r/Doodlebug`:

1. Install the app on **`r/Doodlebug`** (from `https://developers.reddit.com/apps/playdoodlebug`, or via
   the subreddit's Devvit app settings). Installing requires you to be a **moderator** of the sub (you are).
2. On `r/Doodlebug`, use the mod menu item **"New DOODLEBUG post"** to create the game post.
3. **Warm it up** — see the checklist below. A cold post hides half the game.
4. Copy the post URL — that's the **demo post link** for your submission.

### 4a. Demo-post warm-up checklist (do NOT skip)

Judges may only ever see this one post, and several of the strongest features (leaderboard comparison,
ghost replays, credited community rooms) **only appear once the post has data**. Warming the post — not
making the app "listed" — is what surfaces them. On the `r/Doodlebug` post:

- [ ] **Seed the leaderboard.** Play **3–5 full runs** yourself so today's board has real scores (this
      lights up the splash card + the results board). Each banked run also **seeds a watchable ghost**
      (the ▶ on a leaderboard row) — no scores means no ghosts to demo.
- [ ] **Get a second name on the board.** Have **1–2 other people** each play a run (or use a second
      account). A one-row leaderboard reads as "just me"; multiple names read as a *live competition* —
      the whole Hook. This is the single highest-value warm-up step.
- [ ] **Confirm a ghost actually plays back.** Tap ▶ on a leaderboard row and watch the ghost replay run.
      Confirm the scrub/transport works. (If it doesn't, that's a real bug to fix before submitting.)
- [ ] **Show the community-rooms story.** Author **5–10 good rooms** across all four pages in the editor,
      then run the mod menu item **"DOODLEBUG: approve pending rooms"** to push them into rotation.
      Re-enter a run and confirm you see a room credited *"a room drawn by u/you."*
- [ ] **Pin a two-sentence "what is this" comment** on the post so a judge understands it in 5 seconds.
- [ ] **Confirm the scheduled daily post** has fired at least once (or trigger it / wait for midnight UTC),
      so "a fresh page every day" is demonstrably true.

### 4b. Verify it's genuinely public-reachable

Open the post URL in an **incognito / logged-out** browser window and confirm the subreddit + post are
viewable (not behind a join/private wall) and the **game loads and plays**. (A logged-out visitor can
*view and play* but can't bank a score or share a run — those write **as the user**, so they need a
login. Judges are logged in, so that's fine; the point of this check is that the post is reachable and
renders.) If it loads incognito, that URL is safe to submit.

---

## 5. Submit to the hackathon (Devpost)

Fill in the Devpost entry using [SUBMISSION.md](./SUBMISSION.md) (it has paste-ready copy):

- [ ] App link: `https://developers.reddit.com/apps/playdoodlebug`
- [ ] Demo post URL (from step 4)
- [ ] Text description (in SUBMISSION.md)
- [ ] README.md — already in the repo root ✓
- [ ] Demo video < 1 min (script is in SUBMISSION.md) — optional but high-value
- [ ] Confirm Devvit Rules compliance (already scanned ✓)
- [ ] ⚠ Read the feedback-survey eligibility clause before completing the survey

**Deadline: July 15, 2026, 6:00 pm PT.** Give Reddit's review (step 3) a buffer — don't run
`npm run launch` for the first time on deadline day.

---

## Quick reference — the whole sequence

```
npm run login            # once, if not already authed
npm run type-check && npm run lint && npm test && npm run build   # green check
npm run dev              # playtest + warm up the dev post, then Ctrl-C
npm run launch           # type-check + lint + test + upload + publish for review
# → wait for Reddit approval
# → install on your public sub, create the demo post, warm it, pin a comment
# → fill in Devpost (see SUBMISSION.md)
```
