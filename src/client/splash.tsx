import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

/**
 * The inline feed view — the first thing a scroller sees. Kept light (no game code) and on-brand:
 * the DOODLEBUG title on graph paper with a single tap-to-play call to action. Heavy deps stay in
 * game.html (see AGENTS.md).
 */
export const Splash = () => {
  return (
    <div className="splash">
      <div className="splash-card">
        <h1 className="splash-title">DOODLEBUG</h1>
        <p className="splash-sub">a war doodled in the margins</p>
        <button
          className="splash-play"
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
        >
          play today&rsquo;s daily doodle
        </button>
        <p className="splash-hint">
          {context.username ? `drawn for you, u/${context.username}` : 'a fresh page every day'}
        </p>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
