import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { trpc } from './trpc';

/**
 * The inline feed view — the first thing a scroller sees. Kept light (no game code) and on-brand:
 * the DOODLEBUG title on graph paper with a single tap-to-play call to action, plus ONE light query
 * of live daily data (today's top 3, the player count, the viewer's streak) so the card reads
 * differently every day — the retention hook, visible in the feed before a single tap.
 * Heavy deps stay in game.html (see AGENTS.md).
 */

type SplashData = {
  date: string;
  username: string | null;
  top: { username: string; depth: number; total: number }[];
  players: number;
  streak: number;
};

/** Compact score form, matching the in-game HUD's readout (2.2M etc.). */
const fmt = (n: number): string => {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return `${n}`;
};

const MEDALS = ['🥇', '🥈', '🥉'];

export const Splash = () => {
  const [data, setData] = useState<SplashData | null>(null);
  useEffect(() => {
    let live = true;
    trpc.splash.get
      .query()
      .then((d) => {
        if (live) setData(d);
      })
      .catch(() => {}); // the static card is a complete fallback — never block on the fetch
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="splash">
      <div className="splash-card">
        <h1 className="splash-title">DOODLEBUG</h1>
        <p className="splash-sub">a war doodled in the margins</p>

        {data && (
          <div className="splash-live">
            <p className="splash-date">today&rsquo;s page · {data.date}</p>
            {data.top.length > 0 ? (
              <>
                <ul className="splash-top">
                  {data.top.map((e, i) => (
                    <li key={e.username}>
                      <span aria-hidden>{MEDALS[i]}</span> u/{e.username} — {fmt(e.total)}
                    </li>
                  ))}
                </ul>
                <p className="splash-count">
                  {data.players} doodler{data.players === 1 ? '' : 's'} ran today&rsquo;s page
                </p>
              </>
            ) : (
              <p className="splash-count">a fresh page — nobody&rsquo;s drawn on it yet. be first.</p>
            )}
          </div>
        )}

        <button
          className="splash-play"
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
        >
          play today&rsquo;s daily doodle
        </button>

        {data && data.streak > 0 ? (
          <p className="splash-hint">
            ✏ {data.streak}-day streak, u/{data.username} — keep it alive
          </p>
        ) : (
          <p className="splash-hint">
            {context.username ? `drawn for you, u/${context.username}` : 'a fresh page every day'}
          </p>
        )}
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
