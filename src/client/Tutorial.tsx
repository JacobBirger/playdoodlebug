/**
 * FIRST-RUN TUTORIAL — a short, skippable walkthrough shown automatically the very first time a player
 * opens the game (gated by a per-user Redis flag via `progress`). It teaches the two things a new
 * player can't discover fast enough on their own: the controls, and the game's core rule — *what a
 * thing is drawn on is what it does* (the terrain vocabulary). Pure presentation; on finish/skip it
 * flags the server so it never auto-shows again.
 *
 * It's a card sequence rather than a scripted in-sim room on purpose: the sim/replay determinism
 * contract stays untouched, and the player is dropped into the REAL daily run the instant they dismiss.
 */
import { useState } from 'react';

type Page = { title: string; lines: string[]; art: string };

const PAGES: Page[] = [
  {
    title: 'you are a doodle at war',
    art: '✒',
    lines: [
      'A bored kid drew you in the margins — fight back until you reach the hand holding the pen.',
      'Desktop: WASD drives · mouse aims · click / Space fires · Q swaps pens · R reloads.',
      'Touch: LEFT pad drives · RIGHT pad aims and auto-fires while held.',
    ],
  },
  {
    title: 'the page is the weapon',
    art: '▦',
    lines: [
      'What a thing is drawn on is what it does: tape RICOCHETS your shots, cardboard BURNS, glue STICKS you.',
      'Clear the room and a TEAR opens — step through. Your health IS the tank: it creases, tears, then crumples.',
      'That’s it. Go make a mess. ✷ (Esc / P mid-run for the full legend.)',
    ],
  },
];

export const Tutorial = ({ onDone }: { onDone: () => void }) => {
  const [i, setI] = useState(0);
  const page = PAGES[i]!;
  const last = i === PAGES.length - 1;

  return (
    <div className="overlay" role="dialog" aria-label="how to play">
      <div className="overlay-card tut-card">
        <div className="tut-art" aria-hidden>
          {page.art}
        </div>
        <h2 className="overlay-title tut-title">{page.title}</h2>
        <ul className="tut-lines">
          {page.lines.map((l, k) => (
            <li key={k}>{l}</li>
          ))}
        </ul>

        <div className="tut-dots" aria-hidden>
          {PAGES.map((_, k) => (
            <span key={k} className={`tut-dot ${k === i ? 'on' : ''}`} />
          ))}
        </div>

        <div className="tut-buttons">
          <button className="tut-skip" onClick={onDone}>
            skip
          </button>
          {last ? (
            <button className="overlay-again tut-next" onClick={onDone}>
              play →
            </button>
          ) : (
            <button className="overlay-again tut-next" onClick={() => setI(i + 1)}>
              next →
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
