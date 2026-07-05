/**
 * PAUSE overlay — doubles as the in-run how-to-play reference (controls + the terrain legend), so a
 * player who dismissed the tutorial can always re-read the rules. While it's up, boot.ts holds the sim
 * clock (time bonus + replay frozen), so pausing is free and never affects the run or the leaderboard.
 */

const CONTROLS: [string, string][] = [
  ['WASD / arrows', 'drive'],
  ['mouse', 'aim the turret'],
  ['click / Space', 'fire'],
  ['Q', 'swap pen'],
  ['R', 'reload · retry after crumpling'],
  ['touch', 'left pad drives · right pad aims & auto-fires'],
];

/** The terrain legend — the core "drawn-on = does" vocabulary, with a colour swatch each. */
const LEGEND: [string, string, string][] = [
  ['#d8d2b6', 'masking tape', 'ricochets your shots'],
  ['#c99a5b', 'cardboard', 'burns · blocks until broken'],
  ['rgba(210,170,70,0.6)', 'glue', 'sticks you to a crawl'],
  ['rgba(90,90,90,0.4)', 'pencil smudge', 'cover — foes hide in it'],
  ['#5a5a5a', 'staples', 'a hard wall'],
  ['rgba(31,42,82,0.2)', 'a tear', 'the exit — appears when the room clears'],
];

export const PauseMenu = ({ onResume, onMenu }: { onResume: () => void; onMenu: () => void }) => (
  <div className="overlay" role="dialog" aria-label="paused">
    <div className="overlay-card pause-card">
      <h2 className="overlay-title">paused</h2>

      <h3 className="pause-section">controls</h3>
      <ul className="pause-controls">
        {CONTROLS.map(([k, v]) => (
          <li key={k}>
            <span className="pause-key">{k}</span>
            <span className="pause-desc">{v}</span>
          </li>
        ))}
      </ul>

      <h3 className="pause-section">the page is the weapon</h3>
      <ul className="pause-legend">
        {LEGEND.map(([col, name, desc]) => (
          <li key={name}>
            <span className="pause-swatch" style={{ background: col }} />
            <span className="pause-legend-name">{name}</span>
            <span className="pause-legend-desc">{desc}</span>
          </li>
        ))}
      </ul>

      <div className="tut-buttons">
        <button className="tut-skip" onClick={onMenu}>
          ← quit to menu
        </button>
        <button className="overlay-again tut-next" onClick={onResume}>
          resume →
        </button>
      </div>
    </div>
  </div>
);
