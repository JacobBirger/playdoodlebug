import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { boot, type GameHandle, type GhostStatus } from './boot';
import { trpc } from './trpc';
import { RoomEditor } from './RoomEditor';
import { RoomGallery } from './RoomGallery';
import { Shop } from './Shop';
import { Bestiary } from './Bestiary';
import { Tutorial } from './Tutorial';
import { PauseMenu } from './PauseMenu';
import { TankAvatar } from './TankAvatar';
import type { CosmeticProfile } from '../shared/ink';
import type { RunScore } from '../shared/sim/score';
import { shareLine } from '../shared/sim/score';
import { decodeReplay, type Replay } from '../shared/sim/replay';
import { Mode, type ModeId } from '../shared/sim/types';
import type { LeaderboardView } from '../shared/daily';
import type { CosmeticSlotId } from '../shared/cosmetics';

/** Presentation-only equipped loadout (slot → cosmetic id), mirrored from the server shop snapshot. */
type Loadout = Record<CosmeticSlotId, string>;

/** A short stable token for a run's replay — the share-idempotency key (one comment per distinct run). */
const hashToken = (replay: string): string => {
  let h = 2166136261 >>> 0; // FNV-1a
  for (let i = 0; i < replay.length; i++) {
    h ^= replay.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36) + replay.length.toString(36);
};

/**
 * Page host for the expanded game view. React mounts the canvas (the game draws itself via the RAF
 * loop in boot.ts) and owns the Daily Doodle network glue: fetch today's seed, submit the run on
 * end, and show the leaderboard overlay. The game itself stays framework-free (NOTES D-001).
 */
export const App = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<GameHandle | null>(null);
  // the just-finished run's replay (for the "share" action's idempotency token)
  const lastReplayRef = useRef<string>('');
  const [result, setResult] = useState<RunScore | null>(null);
  const [board, setBoard] = useState<LeaderboardView | null>(null);
  const [myRank, setMyRank] = useState<number | null>(null);
  // ink banked for the just-finished run (earned this run + new wallet balance), server-authoritative
  const [inkEarned, setInkEarned] = useState<{ earned: number; balance: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [bestiaryOpen, setBestiaryOpen] = useState(false);
  // the player's equipped cosmetic loadout + drawn emblem (presentation-only); drawn on the tank,
  // refreshed when the shop closes (equipping/drawing changes them). undefined ⇒ render with defaults.
  const [loadout, setLoadout] = useState<Loadout | undefined>(undefined);
  const [emblemData, setEmblemData] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  // pause overlay (in-run how-to-play + terrain legend); holds the sim clock while up
  const [paused, setPaused] = useState(false);
  // per-user progress: the daily streak + whether the first-run tutorial has been seen
  const [streak, setStreak] = useState<{ current: number; best: number }>({ current: 0, best: 0 });
  const [tutorialOpen, setTutorialOpen] = useState(false);
  // share-run state: the idempotency token for the finished run + whether we've shared/are sharing it
  const [shareState, setShareState] = useState<'idle' | 'sharing' | 'shared' | 'error'>('idle');
  // null = the mode menu is up (no game booted yet); otherwise the chosen game mode is running
  const [mode, setMode] = useState<ModeId | null>(null);
  // GHOST playback: when set, the canvas replays this player's best verified run of the day.
  // The replay is DECODED at fetch time (watchRun) so the boot effect below can't fail mid-mount.
  const [ghost, setGhost] = useState<{ author: string; run: Replay; pool: { author: string; data: string }[] } | null>(null);
  const [ghostOver, setGhostOver] = useState(false); // the watched run has finished playing
  const [watchMsg, setWatchMsg] = useState<string | null>(null); // "no ghost yet" notice on the board
  const [ghostStatus, setGhostStatus] = useState<GhostStatus | null>(null); // live transport (scrub bar)
  // when set, the canvas runs a single-room sandbox testing this authored room (editor preview)
  const [testRoomData, setTestRoomData] = useState<string | null>(null);
  // the room being authored (lifted here so it survives editor -> test -> editor), and the exact
  // serialized room the player has already playtested (submit is gated on having tested THIS room)
  const [roomData, setRoomData] = useState<string>('');
  const [testedData, setTestedData] = useState<string | null>(null);

  // (re)boot the game whenever the mode flips between daily play and a room test
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: GameHandle | null = null;
    let cancelled = false;

    if (testRoomData) {
      // sandbox: no daily fetch, no score submission — just play the authored room
      handle = boot(canvas, { testRoom: testRoomData });
      handle.setMuted(muted);
      handleRef.current = handle;
      return () => {
        cancelled = true;
        handle?.stop();
        handleRef.current = null;
      };
    }

    if (ghost) {
      // GHOST playback: replay a verified run from its (already decoded) input stream. Everything
      // the sim needs (seed/mode/dims) is in the replay header; the pool it was played against
      // came with it from the server.
      const run = ghost.run;
      handle = boot(canvas, {
        seed: run.seed,
        mode: run.mode,
        pool: run.mode === Mode.Infinite ? [] : ghost.pool,
        ghost: { inputs: run.inputs, cols: run.cols, rows: run.rows, cell: run.cell },
        onGhostEnd: () => setGhostOver(true),
        onGhostStatus: (s) => setGhostStatus(s),
      });
      handle.setMuted(muted);
      handleRef.current = handle;
      return () => {
        cancelled = true;
        handle?.stop();
        handleRef.current = null;
      };
    }

    if (mode === null) return; // mode menu showing — don't boot a game yet
    const infinite = mode === Mode.Infinite;
    const daily = mode === Mode.Daily; // only the real Daily run submits to the leaderboard
    // the community pool the run was played against — needed verbatim for the server's ink re-sim
    let playedPool: { author: string; data: string }[] = [];

    const onRunEnd = (score: RunScore, replay: string): void => {
      setResult(score);
      lastReplayRef.current = replay; // kept so the player can share THIS run (token = its hash)
      setShareState('idle');
      // Bank ink for EVERY run (Daily and Infinite), win or death — server re-sims to compute it.
      void (async () => {
        try {
          const banked = await trpc.ink.bank.mutate({
            replay,
            pool: infinite ? [] : playedPool,
          });
          if (banked.ok) setInkEarned({ earned: banked.earned, balance: banked.balance });
        } catch {
          /* offline / not in a post — ink simply isn't banked this run */
        }
      })();
      // Only the real Daily run goes to the leaderboard (Infinite is personal; CoverTest is a temp
      // tuning mode). Both still bank ink above — harmless, and CoverTest can't earn the badge
      // (bankRun only marks it for Mode.Daily).
      if (!daily) return;
      void (async () => {
        try {
          const res = await trpc.leaderboard.submit.mutate({
            depth: score.depth,
            seconds: score.seconds,
            style: score.style,
            won: score.won,
            total: score.total,
            build: { stats: score.stats, pens: score.pens },
          });
          if (res.ok) {
            setMyRank(res.rank);
            if (res.streak) setStreak(res.streak); // the daily streak advanced by this run
          }
          setBoard(await trpc.leaderboard.get.query(undefined));
        } catch {
          /* offline / not in a post — leave the board empty */
        }
      })();
    };

    void (async () => {
      let seed: number | undefined;
      let pool: { author: string; data: string }[] = [];
      try {
        const daily = await trpc.daily.get.query();
        seed = daily.seed;
        pool = daily.pool;
        playedPool = daily.pool; // capture for the ink re-sim (must match what the run played)
      } catch {
        /* fall back to the local seed inside boot */
      }
      if (cancelled || !canvasRef.current) return;
      handle = boot(canvasRef.current, {
        seed: infinite ? (seed ?? 0) ^ 0x1f1f1f : seed, // a distinct seed so Infinite ≠ today's Daily
        mode,
        pool: infinite ? [] : pool, // Infinite doesn't inject community rooms
        loadout,
        emblemData,
        onRunEnd,
        onRunStart: () => {
          setResult(null);
          setBoard(null);
          setMyRank(null);
          setInkEarned(null);
        },
      });
      handle.setMuted(muted);
      handleRef.current = handle;
    })();

    return () => {
      cancelled = true;
      handle?.stop();
      handle = null;
      handleRef.current = null;
    };
    // muted is applied imperatively below; re-booting on mute would restart the run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testRoomData, mode, ghost]);

  // apply mute changes to the running game without re-booting
  useEffect(() => {
    handleRef.current?.setMuted(muted);
  }, [muted]);

  // fetch the equipped loadout on mount + whenever the shop closes (equipping there changes it), so
  // the tank shows what the player owns. Presentation-only; failures just leave the defaults.
  useEffect(() => {
    if (shopOpen) return; // refresh on close, not while open
    void (async () => {
      try {
        const shop = await trpc.ink.shop.query();
        if (shop) {
          setLoadout(shop.loadout);
          setEmblemData(shop.emblem);
        }
      } catch {
        /* signed out / offline — keep defaults */
      }
    })();
  }, [shopOpen]);

  // push loadout + emblem changes to the running game without re-booting (no run restart)
  useEffect(() => {
    handleRef.current?.setLoadout(loadout, emblemData);
  }, [loadout, emblemData]);

  // fetch per-user progress once on mount: the daily streak (shown on the menu) and whether to auto-show
  // the first-run tutorial. Signed-out users get seenTutorial=true, so it never nags them.
  useEffect(() => {
    void (async () => {
      try {
        const prog = await trpc.progress.get.query();
        setStreak(prog.streak);
        if (!prog.seenTutorial) setTutorialOpen(true);
      } catch {
        /* offline / signed out — skip the tutorial, no streak */
      }
    })();
  }, []);

  // apply pause to the running game (holds the sim clock). Any open menu overlay also implicitly pauses.
  const overlayUp = paused || tutorialOpen || shopOpen || bestiaryOpen || gallery || editing;
  useEffect(() => {
    handleRef.current?.setPaused(overlayUp);
  }, [overlayUp]);

  // Esc / P toggles pause while a run is live (not on the menu, not during a room test, not with another
  // overlay already up). Enter/Space would collide with fire, so pause is its own key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' && e.key !== 'p' && e.key !== 'P') return;
      if (mode === null || testRoomData || tutorialOpen || shopOpen || bestiaryOpen || gallery || editing)
        return;
      if (ghost) return; // ghost playback owns the keyboard — see the transport handler below
      if (result) return; // results overlay up — Esc shouldn't pause a finished run
      e.preventDefault();
      setPaused((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, testRoomData, tutorialOpen, shopOpen, bestiaryOpen, gallery, editing, result, ghost]);

  // GHOST keyboard transport: Space/P/K pause, ← / → seek ±10s, Esc stops watching (no live input to
  // collide with — the ghost drives itself). Guarded on `ghost` so it's inert during normal play.
  useEffect(() => {
    if (!ghost) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === ' ' || e.key === 'k' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        handleRef.current?.ghostTogglePause();
      } else if (e.key === 'ArrowLeft' || e.key === 'j') {
        e.preventDefault();
        handleRef.current?.ghostSeek(-10);
        setGhostOver(false);
      } else if (e.key === 'ArrowRight' || e.key === 'l') {
        e.preventDefault();
        handleRef.current?.ghostSeek(10);
        setGhostOver(false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setGhost(null);
        setGhostOver(false);
        setGhostStatus(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ghost]);

  // dismiss the first-run tutorial: flag the server so it never auto-shows again, then play.
  const finishTutorial = (): void => {
    setTutorialOpen(false);
    void trpc.progress.seenTutorial.mutate().catch(() => {});
  };

  // share the just-finished run as a Reddit comment on the post (once per run).
  const shareRun = (): void => {
    if (!result || shareState === 'sharing' || shareState === 'shared') return;
    setShareState('sharing');
    void (async () => {
      try {
        const res = await trpc.share.run.mutate({
          depth: result.depth,
          seconds: result.seconds,
          won: result.won,
          reachedCover: result.reachedCover,
          total: result.total,
          line: shareLine(result),
          token: hashToken(lastReplayRef.current),
        });
        setShareState(res.ok ? 'shared' : 'error');
      } catch {
        setShareState('error');
      }
    })();
  };

  const dismiss = (): void => {
    setResult(null);
    setBoard(null);
  };

  // GHOST: fetch a player's stored best verified run of the day and start watching it (the ▶ on a
  // leaderboard row). Ghosts exist only for runs banked since the feature shipped — say so nicely.
  const watchRun = (username: string): void => {
    setWatchMsg(null);
    void (async () => {
      try {
        const g = await trpc.replay.get.query({ username });
        if (!g) {
          setWatchMsg(`u/${username} has no watchable run yet today`);
          return;
        }
        const run = decodeReplay(g.replay); // decode HERE so a malformed ghost never reaches boot
        setResult(null);
        setBoard(null);
        setGhostOver(false);
        setGhostStatus(null);
        setGhost({ author: username, run, pool: g.pool });
      } catch {
        setWatchMsg('could not fetch that run — try again');
      }
    })();
  };

  // GHOST transport: forwarded to the boot handle (which owns the deterministic re-sim on seek).
  const stopWatching = (): void => {
    setGhost(null);
    setGhostOver(false);
    setGhostStatus(null);
  };
  const ghostTogglePause = (): void => handleRef.current?.ghostTogglePause();
  const ghostSetSpeed = (speed: number): void => handleRef.current?.ghostSetSpeed(speed);
  const ghostSeek = (deltaSeconds: number): void => {
    handleRef.current?.ghostSeek(deltaSeconds);
    setGhostOver(false); // seeking (esp. backward) re-opens playback past the end
  };

  const startTest = (data: string): void => {
    setEditing(false);
    setResult(null);
    setBoard(null);
    setRoomData(data);
    setTestedData(data); // playtesting this exact room satisfies the submit gate
    setTestRoomData(data);
  };

  return (
    <div id="stage">
      <canvas id="doodle" ref={canvasRef} aria-label="DOODLEBUG game board" />
      <div className="corner-btns">
        <button
          className="draw-room-btn"
          aria-pressed={muted}
          aria-label={muted ? 'unmute' : 'mute'}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        {mode !== null && !testRoomData && !result && (
          <button
            className="draw-room-btn"
            aria-label={paused ? 'resume' : 'pause'}
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? '▶ resume' : '⏸ pause'}
          </button>
        )}
        <button className="draw-room-btn" onClick={() => setShopOpen(true)}>
          ✒ stall
        </button>
        <button className="draw-room-btn" onClick={() => setGallery(true)}>
          ▦ gallery
        </button>
        <button className="draw-room-btn" onClick={() => setEditing(true)}>
          ✎ draw a room
        </button>
      </div>
      {ghost && (
        <GhostControls
          author={ghost.author}
          status={ghostStatus}
          ended={ghostOver}
          onTogglePause={ghostTogglePause}
          onSetSpeed={ghostSetSpeed}
          onSeek={ghostSeek}
          onStop={stopWatching}
        />
      )}
      {testRoomData && (
        <div className="test-banner">
          <span>testing your room — clear it as many times as you like</span>
          <button
            className="btn primary"
            onClick={() => {
              setTestRoomData(null);
              setEditing(true);
            }}
          >
            ← back to editing
          </button>
        </div>
      )}
      {mode === null && !testRoomData && (
        <ModeMenu
          streak={streak}
          onPick={(m) => {
            setResult(null);
            setBoard(null);
            setMyRank(null);
            setMode(m);
          }}
          onShop={() => setShopOpen(true)}
          onBestiary={() => setBestiaryOpen(true)}
          onHowTo={() => setTutorialOpen(true)}
        />
      )}
      {tutorialOpen && <Tutorial onDone={finishTutorial} />}
      {paused && (
        <PauseMenu
          onResume={() => setPaused(false)}
          onMenu={() => {
            setPaused(false);
            setMode(null);
            setResult(null);
            setBoard(null);
            setMyRank(null);
          }}
        />
      )}
      {result && (
        <RunOverlay
          result={result}
          board={board}
          myRank={myRank}
          inkEarned={inkEarned}
          streak={streak}
          myProfile={loadout ? { loadout, emblem: emblemData } : undefined}
          infinite={mode === Mode.Infinite}
          shareState={shareState}
          onShare={shareRun}
          onWatch={watchRun}
          watchMsg={watchMsg}
          onDismiss={dismiss}
          onMenu={() => {
            setMode(null);
            setResult(null);
            setBoard(null);
            setMyRank(null);
          }}
        />
      )}
      {editing && (
        <RoomEditor
          onClose={() => setEditing(false)}
          onTest={startTest}
          initialData={roomData}
          testedData={testedData}
          onChange={setRoomData}
        />
      )}
      {gallery && <RoomGallery onClose={() => setGallery(false)} />}
      {shopOpen && <Shop onClose={() => setShopOpen(false)} />}
      {bestiaryOpen && <Bestiary onClose={() => setBestiaryOpen(false)} />}
    </div>
  );
};

/** mm:ss from a 60Hz sim-frame count. */
const clock = (frames: number): string => {
  const total = Math.floor(frames / 60);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

/**
 * GHOST playback transport — pinned above the board while watching a run. Pause/resume, skip ±10s,
 * 1×/2×/4× speed, a live scrub bar, and stop. All actions forward to the boot handle, which owns the
 * deterministic re-simulation on seek (the sim can't step backwards, so a rewind replays from zero).
 */
const GhostControls = ({
  author,
  status,
  ended,
  onTogglePause,
  onSetSpeed,
  onSeek,
  onStop,
}: {
  author: string;
  status: GhostStatus | null;
  ended: boolean;
  onTogglePause: () => void;
  onSetSpeed: (speed: number) => void;
  onSeek: (deltaSeconds: number) => void;
  onStop: () => void;
}) => {
  const frame = status?.frame ?? 0;
  const total = status?.total ?? 1;
  const paused = status?.paused ?? false;
  const speed = status?.speed ?? 1;
  const pct = total > 0 ? Math.min(100, (frame / total) * 100) : 0;

  return (
    <div className="ghost-bar">
      <div className="ghost-bar-top">
        <span className="ghost-bar-who">
          👁 u/{author}
          {ended && <span className="ghost-bar-end"> · finished</span>}
        </span>
        <button className="ghost-stop" onClick={onStop} aria-label="stop watching">
          ✕
        </button>
      </div>

      <div className="ghost-scrub" role="progressbar" aria-valuenow={Math.round(pct)}>
        <div className="ghost-scrub-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="ghost-time">
        {clock(frame)} <span className="ghost-time-sep">/</span> {clock(total)}
      </div>

      <div className="ghost-transport">
        <button className="ghost-btn" onClick={() => onSeek(-10)} aria-label="back 10 seconds">
          ⏪ 10s
        </button>
        <button className="ghost-btn ghost-btn-play" onClick={onTogglePause} aria-label={paused ? 'play' : 'pause'}>
          {paused ? '▶' : '⏸'}
        </button>
        <button className="ghost-btn" onClick={() => onSeek(10)} aria-label="forward 10 seconds">
          10s ⏩
        </button>
        <div className="ghost-speeds" role="group" aria-label="playback speed">
          {[1, 2, 4].map((sp) => (
            <button
              key={sp}
              className={`ghost-btn ghost-speed ${speed === sp ? 'on' : ''}`}
              onClick={() => onSetSpeed(sp)}
              aria-pressed={speed === sp}
            >
              {sp}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const StreakBadge = ({ streak }: { streak: { current: number; best: number } }) => {
  if (streak.current <= 0) return null;
  return (
    <div className="streak-badge" title={`best streak: ${streak.best} days`}>
      🔥 {streak.current}-day streak
      {streak.current >= streak.best && streak.best > 1 && <span className="streak-best"> · best!</span>}
    </div>
  );
};

const ModeMenu = ({
  streak,
  onPick,
  onShop,
  onBestiary,
  onHowTo,
}: {
  streak: { current: number; best: number };
  onPick: (m: ModeId) => void;
  onShop: () => void;
  onBestiary: () => void;
  onHowTo: () => void;
}) => (
  <div className="overlay" role="dialog" aria-label="choose a mode">
    <div className="overlay-card menu-card">
      <h2 className="overlay-title">DOODLEBUG</h2>
      <p className="overlay-share">a war doodled in the margins of a school notebook</p>
      <StreakBadge streak={streak} />
      <div className="menu-modes">
        <button className="menu-mode" onClick={() => onPick(Mode.Daily)}>
          <span className="menu-mode-name">Daily Doodle</span>
          <span className="menu-mode-desc">
            today&rsquo;s shared 4-page dungeon — everyone gets the same seed; race the leaderboard
          </span>
        </button>
      </div>
      <button className="menu-stall" onClick={onHowTo}>
        ❓ how to play
      </button>
      <button className="menu-stall" onClick={onShop}>
        ✒ visit the stationery stall — spend your ink
      </button>
      <button className="menu-stall" onClick={onBestiary}>
        📖 open the bestiary — know your enemy
      </button>
    </div>
  </div>
);

const InkLine = ({ ink }: { ink: { earned: number; balance: number } | null }) => {
  if (!ink) return null;
  return (
    <div className="overlay-ink">
      <span className="overlay-ink-earned">+{ink.earned} ink</span>
      <span className="overlay-ink-balance">inkwell: {ink.balance}</span>
    </div>
  );
};

const RunOverlay = ({
  result,
  board,
  myRank,
  inkEarned,
  streak,
  myProfile,
  infinite,
  shareState,
  onShare,
  onWatch,
  watchMsg,
  onDismiss,
  onMenu,
}: {
  result: RunScore;
  board: LeaderboardView | null;
  myRank: number | null;
  inkEarned: { earned: number; balance: number } | null;
  streak: { current: number; best: number };
  myProfile: CosmeticProfile | undefined;
  infinite: boolean;
  shareState: 'idle' | 'sharing' | 'shared' | 'error';
  onShare: () => void;
  onWatch: (username: string) => void;
  watchMsg: string | null;
  onDismiss: () => void;
  onMenu: () => void;
}) => {
  const shareBtn = (
    <button
      className="overlay-again share-btn"
      onClick={onShare}
      disabled={shareState === 'sharing' || shareState === 'shared'}
    >
      {shareState === 'shared'
        ? '✓ shared to the comments'
        : shareState === 'sharing'
          ? 'sharing…'
          : shareState === 'error'
            ? '⚠ retry share'
            : '💬 share my run'}
    </button>
  );
  // the "defeat card": your equipped Defeat animation (or your tank if you won) — what the community sees
  const card = (
    <div className="defeat-card">
      <TankAvatar profile={myProfile} size={72} variant={result.won ? 'tank' : 'defeat'} />
      <span className="defeat-card-label">{result.won ? 'victorious' : 'your defeat card'}</span>
    </div>
  );
  if (infinite) {
    // Infinite Notebook: a personal endless run — reveal the max depth reached, no leaderboard.
    return (
      <div className="overlay" role="dialog" aria-label="run results">
        <div className="overlay-card">
          <h2 className="overlay-title">crumpled.</h2>
          <p className="overlay-share">the infinite notebook closed on you.</p>
          {card}
          <div className="overlay-stats">
            <span className="overlay-rank">max depth {result.depth}</span>
            <span>{result.seconds}s</span>
            <span>style {result.style}</span>
          </div>
          <InkLine ink={inkEarned} />
          <button className="overlay-again" onClick={onDismiss}>
            press R in the game to dive again
          </button>
          <button className="overlay-again" onClick={onMenu}>
            ← back to menu
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="overlay" role="dialog" aria-label="run results">
      <div className="overlay-card">
        <h2 className="overlay-title">
          {result.reachedCover ? '✸ the cover.' : result.won ? 'the bell rang.' : 'crumpled.'}
        </h2>
        <p className="overlay-share">{shareLine(result)}</p>
        {card}
        <div className="overlay-stats">
          <span>depth {result.depth}</span>
          <span>{result.seconds}s</span>
          <span>style {result.style}</span>
          {myRank !== null && <span className="overlay-rank">rank #{myRank}</span>}
        </div>
        <InkLine ink={inkEarned} />
        <StreakBadge streak={streak} />

        {board && board.top.length > 0 && (
          <div className="overlay-board">
            <div className="overlay-board-head">today&rsquo;s daily doodle · {board.players} players</div>
            <ol className="overlay-board-list">
              {board.top.map((e) => (
                <li
                  key={e.username + e.rank}
                  className={board.me && e.username === board.me.username ? 'is-me' : ''}
                >
                  <span className="lb-rank">#{e.rank}</span>
                  <TankAvatar profile={board.profiles[e.username]} size={26} />
                  <span className="lb-name">
                    {e.username}
                    {e.reachedCover && (
                      <span className="lb-cover" title="reached The Cover" aria-label="reached The Cover">
                        {' '}✸
                      </span>
                    )}
                  </span>
                  <span className="lb-depth">depth {e.depth}</span>
                  <span className="lb-time">{e.seconds}s</span>
                  <button
                    className="lb-watch"
                    title={`watch u/${e.username}'s run`}
                    aria-label={`watch u/${e.username}'s run`}
                    onClick={() => onWatch(e.username)}
                  >
                    ▶
                  </button>
                </li>
              ))}
            </ol>
            {board.me && board.me.rank > board.top.length && (
              <div className="overlay-board-me">
                you · #{board.me.rank} · depth {board.me.depth}
              </div>
            )}
            {watchMsg && <div className="lb-watch-msg">{watchMsg}</div>}
          </div>
        )}

        {shareBtn}
        <button className="overlay-again" onClick={onDismiss}>
          press R in the game to try again
        </button>
        <button className="overlay-again" onClick={onMenu}>
          ← back to menu
        </button>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
