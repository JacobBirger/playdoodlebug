/**
 * The in-post graph-paper room editor (design §10B). Players paint a fixed canonical grid with the
 * core terrain vocabulary + enemy markers, then submit. Top-voted rooms get injected into everyone's
 * runs, credited by username — authorship is the strongest retention hook there is.
 *
 * Pure React/DOM here; the room model + validation live in /shared so the sim agrees with the editor.
 */
import { useMemo, useState } from 'react';
import { trpc } from './trpc';
import {
  AREAS,
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  areaDifficultyBudget,
  areaDifficultyFloor,
  deserializeRoom,
  emptyRoom,
  isEnemyTile,
  paintableTilesForFloor,
  roomDifficulty,
  serializeRoom,
  validateRoom,
  SINGLETON_ENEMY_TILES,
  type AuthoredRoom,
  type TileId,
} from '../shared/room';

/** A blank room that already has a player spawn at its centre (the spawn is required — seed a sane one). */
const freshRoom = (floor?: number): AuthoredRoom => {
  const r = emptyRoom(floor);
  r.tiles[Math.floor(ROOM_ROWS / 2)]![Math.floor(ROOM_COLS / 2)] = Tile.Spawn;
  return r;
};

/** Enemies capped at one per room (the black tank) — checked live so a 2nd placement is a no-op. */
const SINGLETONS = new Set<TileId>(SINGLETON_ENEMY_TILES);

const TILE_LABEL: Record<number, string> = {
  [Tile.Empty]: 'erase',
  [Tile.Cardboard]: 'cardboard',
  [Tile.Tape]: 'tape-steel',
  [Tile.Smudge]: 'smudge',
  [Tile.Glue]: 'glue',
  [Tile.Staples]: 'staples',
  [Tile.Tear]: 'tear (exit)',
  [Tile.Spawn]: 'player spawn',
  [Tile.EnemyScribble]: 'scribble-tank',
  [Tile.EnemySpiral]: 'spiral turret',
  [Tile.EnemyPlane]: 'paper plane',
  [Tile.EnemySpitwad]: 'spitwad',
  [Tile.EnemyRedTank]: 'red tank',
  [Tile.EnemyCrumple]: 'crumple',
  [Tile.EnemyInkling]: 'inkling',
  [Tile.EnemyPaperClip]: 'paper clip',
  [Tile.EnemyDoodleSprout]: 'doodle sprout',
  [Tile.EnemyStapleGun]: 'staple gun',
  [Tile.EnemySmudgeWraith]: 'smudge wraith',
  [Tile.EnemyGlobMother]: 'glob mother',
  [Tile.EnemyGlueGunner]: 'glue gunner',
  [Tile.EnemyPushpin]: 'pushpin',
  [Tile.EnemyEraser]: 'eraser drone',
  [Tile.EnemyDoodlebug]: 'doodlebug',
  [Tile.EnemyBlackTank]: 'black tank (max 1)',
};
const TILE_FILL: Record<number, string> = {
  [Tile.Empty]: 'transparent',
  [Tile.Cardboard]: '#c99a5b',
  [Tile.Tape]: '#d8d2b6',
  [Tile.Smudge]: 'rgba(90,90,90,0.35)',
  [Tile.Glue]: 'rgba(210,170,70,0.5)',
  [Tile.Staples]: '#5a5a5a',
  [Tile.Tear]: 'rgba(31,42,82,0.15)',
  [Tile.Spawn]: 'rgba(31,42,82,0.28)', // player ink navy, translucent
  [Tile.EnemyScribble]: '#46603a',
  [Tile.EnemySpiral]: '#46603a',
  [Tile.EnemyPlane]: '#46603a',
  [Tile.EnemySpitwad]: '#46603a',
  [Tile.EnemyRedTank]: '#8c1d2c',
  [Tile.EnemyCrumple]: '#e9e4d2', // crumpled paper
  [Tile.EnemyInkling]: '#1f2a52', // ink navy
  [Tile.EnemyPaperClip]: '#5a5a5a', // graphite wire
  [Tile.EnemyDoodleSprout]: '#46603a', // green blob
  [Tile.EnemyStapleGun]: '#5a5a5a', // grey machine
  [Tile.EnemySmudgeWraith]: 'rgba(90,90,90,0.6)', // smudge grey
  [Tile.EnemyGlobMother]: '#1f2a52', // big ink glob
  [Tile.EnemyGlueGunner]: '#c99a5b', // glue amber
  [Tile.EnemyPushpin]: '#8c1d2c', // red pin head
  [Tile.EnemyEraser]: '#e0a0b0', // pink eraser
  [Tile.EnemyDoodlebug]: '#46603a', // buzzing green
  [Tile.EnemyBlackTank]: '#1a1a1a', // coal black
};
/** A short glyph drawn on enemy/tear tiles so they read apart in the grid. */
const TILE_GLYPH: Record<number, string> = {
  [Tile.Tear]: '↯',
  [Tile.Spawn]: '⌖', // a target reticle — "the tank starts here"
  [Tile.EnemyScribble]: '✷',
  [Tile.EnemySpiral]: '✺',
  [Tile.EnemyPlane]: '➤',
  [Tile.EnemySpitwad]: '•',
  [Tile.EnemyRedTank]: '▮',
  [Tile.EnemyCrumple]: '◎',
  [Tile.EnemyInkling]: '◔',
  [Tile.EnemyPaperClip]: '⌇',
  [Tile.EnemyDoodleSprout]: '❀',
  [Tile.EnemyStapleGun]: '⊟',
  [Tile.EnemySmudgeWraith]: '☁',
  [Tile.EnemyGlobMother]: '●',
  [Tile.EnemyGlueGunner]: '◍',
  [Tile.EnemyPushpin]: '📌',
  [Tile.EnemyEraser]: '▭',
  [Tile.EnemyDoodlebug]: '✈',
  [Tile.EnemyBlackTank]: '◼',
};

export const RoomEditor = ({
  onClose,
  onTest,
  initialData,
  testedData,
  onChange,
}: {
  onClose: () => void;
  onTest: (data: string) => void;
  /** the room being authored, serialized — lifted to App so it survives the test round-trip */
  initialData: string;
  /** the serialized room the player has already playtested (submit is gated on testing) */
  testedData: string | null;
  /** report edits up so App keeps the authoritative copy + knows when it diverges from tested */
  onChange: (data: string) => void;
}) => {
  const [room, setRoom] = useState<AuthoredRoom>(() =>
    initialData ? deserializeRoom(initialData) : freshRoom()
  );
  const [tool, setTool] = useState<TileId>(Tile.Cardboard);
  const [painting, setPainting] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const validity = useMemo(() => validateRoom(room), [room]);
  // live difficulty meter: the placed enemies' value must land in the area's band [min..budget]
  const difficulty = useMemo(() => roomDifficulty(room), [room]);
  const budget = useMemo(() => areaDifficultyBudget(room.floor), [room.floor]);
  const floorMin = useMemo(() => areaDifficultyFloor(room.floor), [room.floor]);
  const offBudget = difficulty < floorMin || difficulty > budget;
  const data = useMemo(() => serializeRoom(room), [room]);
  const tested = testedData === data; // must playtest THIS exact room before submitting
  // the paint palette is gated by the chosen area (terrain + that area's allowed enemies)
  const palette = useMemo(() => paintableTilesForFloor(room.floor), [room.floor]);

  const update = (next: AuthoredRoom): void => {
    setRoom(next);
    onChange(serializeRoom(next));
  };

  // switch the area this room is built for; clear any now-disallowed enemies & reset the tool if needed
  const setArea = (floor: number): void => {
    if (floor === room.floor) return;
    const allowed = new Set(paintableTilesForFloor(floor));
    const tiles = room.tiles.map((r) => r.map((t) => (isEnemyTile(t) && !allowed.has(t) ? Tile.Empty : t)));
    if (isEnemyTile(tool) && !allowed.has(tool)) setTool(Tile.Cardboard);
    update({ tiles, floor });
  };

  const paint = (x: number, y: number): void => {
    if (room.tiles[y]![x] === tool) return;
    // singleton enemies (the black tank) are capped at one per room — placing a 2nd is a no-op with a
    // hint. (Painting OVER the existing one, or replacing it, is fine: we only block a net increase.)
    if (SINGLETONS.has(tool) && room.tiles[y]![x] !== tool) {
      const already = room.tiles.some((r) => r.some((t) => t === tool));
      if (already) {
        setStatus(`only one ${TILE_LABEL[tool] ?? 'of that enemy'} per room`);
        return;
      }
    }
    const tiles = room.tiles.map((r) => r.slice());
    // the player spawn is unique — placing a new one MOVES it (clear any existing spawn first).
    if (tool === Tile.Spawn) {
      for (const r of tiles) for (let i = 0; i < r.length; i++) if (r[i] === Tile.Spawn) r[i] = Tile.Empty;
    }
    tiles[y]![x] = tool;
    update({ ...room, tiles });
  };

  const submit = async (): Promise<void> => {
    if (!validity.ok || !tested || submitting) return;
    setSubmitting(true);
    setStatus('');
    try {
      const res = await trpc.rooms.submit.mutate({ data: serializeRoom(room) });
      if (res.ok) {
        setStatus('submitted! the class will vote on it.');
        update(freshRoom());
      } else {
        setStatus(res.reason);
      }
    } catch {
      setStatus('could not submit (are you signed in?)');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-label="room editor">
      <div className="editor-card">
        <h2 className="overlay-title">draw a room</h2>
        <p className="editor-hint">
          pick the page you're drawing for, paint it, then place a player spawn (⌖ — where your tank
          starts), at least one enemy, and one tear (the exit — both must be reachable from the spawn).
          playtest &amp; submit; top-voted rooms enter the dungeon on that page, credited to you.
        </p>

        <div className="editor-areas" role="group" aria-label="area">
          <span className="editor-areas-label">page:</span>
          {AREAS.map((a) => (
            <button
              key={a.floor}
              className={`tool ${room.floor === a.floor ? 'active' : ''}`}
              onClick={() => setArea(a.floor)}
            >
              {a.name}
            </button>
          ))}
          <span
            className={`editor-difficulty ${offBudget ? 'over' : ''}`}
            title="this room's threat must land within the page's range"
          >
            difficulty {difficulty} ({floorMin}–{budget})
          </span>
        </div>

        <div className="editor-tools">
          {palette.map((t) => (
            <button
              key={t}
              className={`tool ${tool === t ? 'active' : ''}`}
              onClick={() => setTool(t)}
            >
              <span className="swatch" style={{ background: TILE_FILL[t] }} />
              {TILE_LABEL[t]}
            </button>
          ))}
        </div>

        {/* A fixed tape-steel WALL RING surrounds the authored grid — the same border the live room
            wraps every room in, so the editor matches the real playfield. The ring is non-paintable;
            the inner ROOM_COLS×ROOM_ROWS is the drawable area. */}
        <div
          className="editor-grid"
          style={{
            gridTemplateColumns: `repeat(${ROOM_COLS + 2}, 1fr)`,
            aspectRatio: `${ROOM_COLS + 2} / ${ROOM_ROWS + 2}`,
          }}
          onPointerDown={() => setPainting(true)}
          onPointerUp={() => setPainting(false)}
          onPointerLeave={() => setPainting(false)}
        >
          {Array.from({ length: ROOM_ROWS + 2 }, (_, gy) =>
            Array.from({ length: ROOM_COLS + 2 }, (_, gx) => {
              const wall = gx === 0 || gy === 0 || gx === ROOM_COLS + 1 || gy === ROOM_ROWS + 1;
              if (wall) {
                return (
                  <div
                    key={`w${gx},${gy}`}
                    className="editor-cell wall"
                    aria-hidden="true"
                    style={{ background: TILE_FILL[Tile.Tape] }}
                  />
                );
              }
              const x = gx - 1;
              const y = gy - 1;
              const t = room.tiles[y]![x]!;
              return (
                <button
                  key={`${x},${y}`}
                  className="editor-cell"
                  aria-label={`cell ${x},${y}: ${TILE_LABEL[t]}`}
                  style={{ background: TILE_FILL[t] }}
                  onPointerDown={() => paint(x, y)}
                  onPointerEnter={() => painting && paint(x, y)}
                >
                  {TILE_GLYPH[t] ?? ''}
                </button>
              );
            })
          )}
        </div>

        <div className="editor-footer">
          <span className={`editor-valid ${validity.ok ? 'ok' : 'bad'}`}>
            {status ||
              (!validity.ok
                ? validity.reason
                : !tested
                  ? 'playtest it before you can submit'
                  : 'tested — ready to submit')}
          </span>
          <div className="editor-actions">
            <button className="btn ghost" onClick={() => update(freshRoom(room.floor))}>
              clear
            </button>
            <button className="btn ghost" onClick={onClose}>
              close
            </button>
            <button className="btn ghost" disabled={!validity.ok} onClick={() => onTest(data)}>
              ▶ test it
            </button>
            <button
              className="btn primary"
              disabled={!validity.ok || !tested || submitting}
              title={!tested ? 'playtest the room first' : ''}
              onClick={() => void submit()}
            >
              {submitting ? 'submitting…' : tested ? 'submit' : 'test first'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
