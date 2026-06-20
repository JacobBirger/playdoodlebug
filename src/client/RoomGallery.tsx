/**
 * The Gallery: browse community-submitted rooms and vote (design §7.11/§10B). Voting is the
 * curation mechanic — top-voted rooms cross the approval threshold and enter everyone's dungeon,
 * credited to the author. Renders a tiny preview of each room from its serialized tiles.
 */
import { useEffect, useState } from 'react';
import { trpc } from './trpc';
import { ROOM_COLS, ROOM_ROWS, Tile, deserializeRoom } from '../shared/room';
import type { CommunityRoom } from '../shared/room';

const TILE_FILL: Record<number, string> = {
  [Tile.Empty]: 'transparent',
  [Tile.Cardboard]: '#c99a5b',
  [Tile.Tape]: '#d8d2b6',
  [Tile.Smudge]: 'rgba(90,90,90,0.35)',
  [Tile.Glue]: 'rgba(210,170,70,0.5)',
  [Tile.Staples]: '#5a5a5a',
  [Tile.Enemy]: '#46603a',
};

const Preview = ({ data }: { data: string }) => {
  const room = deserializeRoom(data);
  return (
    <div
      className="gallery-preview"
      style={{ gridTemplateColumns: `repeat(${ROOM_COLS}, 1fr)`, aspectRatio: `${ROOM_COLS} / ${ROOM_ROWS}` }}
    >
      {room.tiles.flatMap((row, y) =>
        row.map((t, x) => (
          <span key={`${x},${y}`} style={{ background: TILE_FILL[t] }} />
        ))
      )}
    </div>
  );
};

export const RoomGallery = ({ onClose }: { onClose: () => void }) => {
  const [rooms, setRooms] = useState<CommunityRoom[] | null>(null);
  const [voted, setVoted] = useState<Record<string, number>>({});

  useEffect(() => {
    void (async () => {
      try {
        setRooms(await trpc.rooms.top.query());
      } catch {
        setRooms([]);
      }
    })();
  }, []);

  const vote = (id: string, delta: number): void => {
    if (voted[id]) return; // one vote per session per room
    setVoted((v) => ({ ...v, [id]: delta }));
    setRooms((rs) =>
      rs ? rs.map((r) => (r.id === id ? { ...r, votes: r.votes + delta } : r)) : rs
    );
    void trpc.rooms.vote.mutate({ id, delta });
  };

  return (
    <div className="overlay" role="dialog" aria-label="room gallery">
      <div className="editor-card">
        <h2 className="overlay-title">the gallery</h2>
        <p className="editor-hint">
          rooms drawn by the class. upvote your favourites — the top-voted ones enter the dungeon.
        </p>
        {rooms === null && <p className="editor-hint">loading…</p>}
        {rooms && rooms.length === 0 && (
          <p className="editor-hint">no rooms yet — be the first to draw one!</p>
        )}
        <div className="gallery-list">
          {rooms?.map((r) => (
            <div key={r.id} className="gallery-card">
              <Preview data={r.data} />
              <div className="gallery-meta">
                <span className="gallery-author">u/{r.author}</span>
                <span className="gallery-votes">{r.votes} ▲</span>
                {r.approved && <span className="gallery-live">in rotation</span>}
                <div className="gallery-vote">
                  <button
                    className="btn ghost"
                    disabled={!!voted[r.id]}
                    onClick={() => vote(r.id, 1)}
                  >
                    ▲
                  </button>
                  <button
                    className="btn ghost"
                    disabled={!!voted[r.id]}
                    onClick={() => vote(r.id, -1)}
                  >
                    ▼
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="editor-actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            close
          </button>
        </div>
      </div>
    </div>
  );
};
