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
  PAINTABLE_TILES,
  ROOM_COLS,
  ROOM_ROWS,
  Tile,
  emptyRoom,
  serializeRoom,
  validateRoom,
  type AuthoredRoom,
  type TileId,
} from '../shared/room';

const TILE_LABEL: Record<number, string> = {
  [Tile.Empty]: 'erase',
  [Tile.Cardboard]: 'cardboard',
  [Tile.Tape]: 'tape-steel',
  [Tile.Smudge]: 'smudge',
  [Tile.Glue]: 'glue',
  [Tile.Staples]: 'staples',
  [Tile.EnemyScribble]: 'scribble-tank',
  [Tile.EnemySpiral]: 'spiral turret',
  [Tile.EnemyPlane]: 'paper plane',
  [Tile.EnemySpitwad]: 'spitwad',
};
const TILE_FILL: Record<number, string> = {
  [Tile.Empty]: 'transparent',
  [Tile.Cardboard]: '#c99a5b',
  [Tile.Tape]: '#d8d2b6',
  [Tile.Smudge]: 'rgba(90,90,90,0.35)',
  [Tile.Glue]: 'rgba(210,170,70,0.5)',
  [Tile.Staples]: '#5a5a5a',
  [Tile.EnemyScribble]: '#46603a',
  [Tile.EnemySpiral]: '#46603a',
  [Tile.EnemyPlane]: '#46603a',
  [Tile.EnemySpitwad]: '#46603a',
};
/** A short glyph drawn on each enemy tile so the kinds read apart in the grid. */
const TILE_GLYPH: Record<number, string> = {
  [Tile.EnemyScribble]: '✷',
  [Tile.EnemySpiral]: '✺',
  [Tile.EnemyPlane]: '➤',
  [Tile.EnemySpitwad]: '•',
};

export const RoomEditor = ({
  onClose,
  onTest,
}: {
  onClose: () => void;
  onTest: (data: string) => void;
}) => {
  const [room, setRoom] = useState<AuthoredRoom>(() => emptyRoom());
  const [tool, setTool] = useState<TileId>(Tile.Cardboard);
  const [painting, setPainting] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const validity = useMemo(() => validateRoom(room), [room]);

  const paint = (x: number, y: number): void => {
    setRoom((prev) => {
      if (prev.tiles[y]![x] === tool) return prev;
      const tiles = prev.tiles.map((r) => r.slice());
      tiles[y]![x] = tool;
      return { tiles };
    });
  };

  const submit = async (): Promise<void> => {
    if (!validity.ok || submitting) return;
    setSubmitting(true);
    setStatus('');
    try {
      const res = await trpc.rooms.submit.mutate({ data: serializeRoom(room) });
      if (res.ok) {
        setStatus('submitted! the class will vote on it.');
        setRoom(emptyRoom());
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
          paint the page, place at least one enemy, then submit. top-voted rooms enter the dungeon —
          credited to you.
        </p>

        <div className="editor-tools">
          {PAINTABLE_TILES.map((t) => (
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

        <div
          className="editor-grid"
          style={{
            gridTemplateColumns: `repeat(${ROOM_COLS}, 1fr)`,
            aspectRatio: `${ROOM_COLS} / ${ROOM_ROWS}`,
          }}
          onPointerDown={() => setPainting(true)}
          onPointerUp={() => setPainting(false)}
          onPointerLeave={() => setPainting(false)}
        >
          {room.tiles.flatMap((row, y) =>
            row.map((t, x) => (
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
            ))
          )}
        </div>

        <div className="editor-footer">
          <span className={`editor-valid ${validity.ok ? 'ok' : 'bad'}`}>
            {status || (validity.ok ? 'ready to submit' : validity.reason)}
          </span>
          <div className="editor-actions">
            <button className="btn ghost" onClick={() => setRoom(emptyRoom())}>
              clear
            </button>
            <button className="btn ghost" onClick={onClose}>
              close
            </button>
            <button
              className="btn ghost"
              disabled={!validity.ok}
              onClick={() => onTest(serializeRoom(room))}
            >
              ▶ test it
            </button>
            <button
              className="btn primary"
              disabled={!validity.ok || submitting}
              onClick={() => void submit()}
            >
              {submitting ? 'submitting…' : 'submit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
