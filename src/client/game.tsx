import './index.css';

import { StrictMode, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { boot, type GameHandle } from './boot';

/**
 * Page host for the expanded game view. React's only job here is to mount a single <canvas> and hand
 * it to our framework-free RAF loop (see boot.ts). All game rendering is immediate-mode 2D canvas —
 * see NOTES.md D-001 for why we don't draw the game with React/Phaser.
 */
export const App = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: GameHandle | null = boot(canvas);
    return () => {
      handle?.stop();
      handle = null;
    };
  }, []);

  return (
    <div id="stage">
      <canvas id="doodle" ref={canvasRef} aria-label="DOODLEBUG game board" />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
