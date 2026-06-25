import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { boot, type GameHandle } from './boot';
import { trpc } from './trpc';
import { RoomEditor } from './RoomEditor';
import { RoomGallery } from './RoomGallery';
import { Shop } from './Shop';
import { TankAvatar } from './TankAvatar';
import type { CosmeticProfile } from '../shared/ink';
import type { RunScore } from '../shared/sim/score';
import { shareLine } from '../shared/sim/score';
import { Mode, type ModeId } from '../shared/sim/types';
import type { LeaderboardView } from '../shared/daily';
import type { CosmeticSlotId } from '../shared/cosmetics';

/** Presentation-only equipped loadout (slot → cosmetic id), mirrored from the server shop snapshot. */
type Loadout = Record<CosmeticSlotId, string>;

/**
 * Page host for the expanded game view. React mounts the canvas (the game draws itself via the RAF
 * loop in boot.ts) and owns the Daily Doodle network glue: fetch today's seed, submit the run on
 * end, and show the leaderboard overlay. The game itself stays framework-free (NOTES D-001).
 */
export const App = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<GameHandle | null>(null);
  const [result, setResult] = useState<RunScore | null>(null);
  const [board, setBoard] = useState<LeaderboardView | null>(null);
  const [myRank, setMyRank] = useState<number | null>(null);
  // ink banked for the just-finished run (earned this run + new wallet balance), server-authoritative
  const [inkEarned, setInkEarned] = useState<{ earned: number; balance: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  // the player's equipped cosmetic loadout + drawn emblem (presentation-only); drawn on the tank,
  // refreshed when the shop closes (equipping/drawing changes them). undefined ⇒ render with defaults.
  const [loadout, setLoadout] = useState<Loadout | undefined>(undefined);
  const [emblemData, setEmblemData] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  // null = the mode menu is up (no game booted yet); otherwise the chosen game mode is running
  const [mode, setMode] = useState<ModeId | null>(null);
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

    if (mode === null) return; // mode menu showing — don't boot a game yet
    const infinite = mode === Mode.Infinite;
    const daily = mode === Mode.Daily; // only the real Daily run submits to the leaderboard
    // the community pool the run was played against — needed verbatim for the server's ink re-sim
    let playedPool: { author: string; data: string }[] = [];

    const onRunEnd = (score: RunScore, replay: string): void => {
      setResult(score);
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
          if (res.ok) setMyRank(res.rank);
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
  }, [testRoomData, mode]);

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

  const dismiss = (): void => {
    setResult(null);
    setBoard(null);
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
          onPick={(m) => {
            setResult(null);
            setBoard(null);
            setMyRank(null);
            setMode(m);
          }}
          onShop={() => setShopOpen(true)}
        />
      )}
      {result && (
        <RunOverlay
          result={result}
          board={board}
          myRank={myRank}
          inkEarned={inkEarned}
          myProfile={loadout ? { loadout, emblem: emblemData } : undefined}
          infinite={mode === Mode.Infinite}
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
    </div>
  );
};

const ModeMenu = ({ onPick, onShop }: { onPick: (m: ModeId) => void; onShop: () => void }) => (
  <div className="overlay" role="dialog" aria-label="choose a mode">
    <div className="overlay-card menu-card">
      <h2 className="overlay-title">DOODLEBUG</h2>
      <p className="overlay-share">a war doodled in the margins — pick a notebook</p>
      <div className="menu-modes">
        <button className="menu-mode" onClick={() => onPick(Mode.Daily)}>
          <span className="menu-mode-name">Daily Doodle</span>
          <span className="menu-mode-desc">
            today&rsquo;s shared 4-page dungeon — everyone gets the same seed; race the leaderboard
          </span>
        </button>
        <button className="menu-mode" onClick={() => onPick(Mode.Infinite)}>
          <span className="menu-mode-name">Infinite Notebook</span>
          <span className="menu-mode-desc">
            9 stages, a boss, then a reward — repeating forever &amp; getting harder. how deep can you go?
          </span>
        </button>
        {/* TEMPORARY test mode — drop straight onto The Cover vs. the Student. Remove after testing. */}
        <button className="menu-mode" onClick={() => onPick(Mode.CoverTest)}>
          <span className="menu-mode-name">⚠ The Cover (test)</span>
          <span className="menu-mode-desc">
            straight to the Student bullet-hell — for tuning only, no leaderboard
          </span>
        </button>
      </div>
      <button className="menu-stall" onClick={onShop}>
        ✒ visit the stationery stall — spend your ink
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
  myProfile,
  infinite,
  onDismiss,
  onMenu,
}: {
  result: RunScore;
  board: LeaderboardView | null;
  myRank: number | null;
  inkEarned: { earned: number; balance: number } | null;
  myProfile: CosmeticProfile | undefined;
  infinite: boolean;
  onDismiss: () => void;
  onMenu: () => void;
}) => {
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
                </li>
              ))}
            </ol>
            {board.me && board.me.rank > board.top.length && (
              <div className="overlay-board-me">
                you · #{board.me.rank} · depth {board.me.depth}
              </div>
            )}
          </div>
        )}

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
