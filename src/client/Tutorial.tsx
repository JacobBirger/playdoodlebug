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
      'A bored kid drew you in the margins — and keeps drawing enemies.',
      'Fight back, page by page, until you reach the hand holding the pen.',
    ],
  },
  {
    title: 'drive & aim',
    art: '⇦⇧⇨',
    lines: [
      'Desktop: WASD / arrows drive · the mouse aims the turret · click or Space fires.',
      'Touch: the LEFT pad drives, the RIGHT pad aims — and auto-fires while you hold it.',
      'Q swaps between your pens · R reloads (and flattens you out after you crumple).',
    ],
  },
  {
    title: 'the page is the weapon',
    art: '▦',
    lines: [
      'What a thing is drawn on is what it does:',
      '• masking-tape walls RICOCHET your shots (the pencil loves this).',
      '• cardboard boxes BURN — and block until you break them.',
      '• spilled glue STICKS you · a tear in the page is the EXIT.',
    ],
  },
  {
    title: 'clear the room, find the tear',
    art: '↯',
    lines: [
      'Wipe out a room and a TEAR opens — step through to the next page.',
      'Your health IS the tank: it creases, tears, then crumples. Beat a boss for a patch.',
      'That’s it. Go make a mess. ✷',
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
