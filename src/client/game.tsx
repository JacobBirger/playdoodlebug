import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { boot, type GameHandle } from './boot';
import { trpc } from './trpc';
import { RoomEditor } from './RoomEditor';
import { RoomGallery } from './RoomGallery';
import type { RunScore } from '../shared/sim/score';
import { shareLine } from '../shared/sim/score';
import type { LeaderboardView } from '../shared/daily';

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
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [muted, setMuted] = useState(false);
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

    const onRunEnd = (score: RunScore): void => {
      setResult(score);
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
      } catch {
        /* fall back to the local seed inside boot */
      }
      if (cancelled || !canvasRef.current) return;
      handle = boot(canvasRef.current, {
        seed,
        pool,
        onRunEnd,
        onRunStart: () => {
          setResult(null);
          setBoard(null);
          setMyRank(null);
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
  }, [testRoomData]);

  // apply mute changes to the running game without re-booting
  useEffect(() => {
    handleRef.current?.setMuted(muted);
  }, [muted]);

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
      {result && (
        <RunOverlay result={result} board={board} myRank={myRank} onDismiss={dismiss} />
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
    </div>
  );
};

const RunOverlay = ({
  result,
  board,
  myRank,
  onDismiss,
}: {
  result: RunScore;
  board: LeaderboardView | null;
  myRank: number | null;
  onDismiss: () => void;
}) => {
  return (
    <div className="overlay" role="dialog" aria-label="run results">
      <div className="overlay-card">
        <h2 className="overlay-title">{result.won ? 'the bell rang.' : 'crumpled.'}</h2>
        <p className="overlay-share">{shareLine(result)}</p>
        <div className="overlay-stats">
          <span>depth {result.depth}</span>
          <span>{result.seconds}s</span>
          <span>style {result.style}</span>
          {myRank !== null && <span className="overlay-rank">rank #{myRank}</span>}
        </div>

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
                  <span className="lb-name">{e.username}</span>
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
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
