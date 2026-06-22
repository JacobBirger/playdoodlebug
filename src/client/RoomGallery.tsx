/**
 * The Gallery: browse community-submitted rooms and vote (design §7.11/§10B). Voting is the
 * curation mechanic — top-voted rooms cross the approval threshold and enter everyone's dungeon,
 * credited to the author. Renders a tiny preview of each room from its serialized tiles.
 */
import { useEffect, useState } from 'react';
import { trpc } from './trpc';
import { AREAS, ROOM_COLS, ROOM_ROWS, Tile, deserializeRoom, roomFloor } from '../shared/room';
import type { CommunityRoom } from '../shared/room';
import type { TankBuild } from '../shared/daily';
import type { CosmeticProfile } from '../shared/ink';
import { TankAvatar } from './TankAvatar';

const STAT_DOT = ['spd', 'fire', 'shot', 'rng', 'bnc'];
const PEN_NAME = ['PENCIL', 'SCORCH', 'INK BLOT', 'ERASER'];

const TILE_FILL: Record<number, string> = {
  [Tile.Empty]: 'transparent',
  [Tile.Cardboard]: '#c99a5b',
  [Tile.Tape]: '#d8d2b6',
  [Tile.Smudge]: 'rgba(90,90,90,0.35)',
  [Tile.Glue]: 'rgba(210,170,70,0.5)',
  [Tile.Staples]: '#5a5a5a',
  [Tile.Tear]: 'rgba(31,42,82,0.4)',
  [Tile.EnemyScribble]: '#46603a',
  [Tile.EnemySpiral]: '#46603a',
  [Tile.EnemyPlane]: '#46603a',
  [Tile.EnemySpitwad]: '#46603a',
  [Tile.EnemyRedTank]: '#8c1d2c',
};

const areaName = (data: string): string =>
  AREAS.find((a) => a.floor === roomFloor(data))?.name ?? '';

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
  const [me, setMe] = useState<string | null>(null);
  const [tanks, setTanks] = useState<TankBuild[]>([]);
  const [authorProfiles, setAuthorProfiles] = useState<Record<string, CosmeticProfile>>({});

  useEffect(() => {
    void (async () => {
      try {
        const res = await trpc.rooms.top.query();
        setRooms(res.rooms);
        setMe(res.me);
        setAuthorProfiles(res.profiles);
      } catch {
        setRooms([]);
      }
      try {
        setTanks(await trpc.gallery.tanks.query());
      } catch {
        /* leave the wall empty */
      }
    })();
  }, []);

  // report another player's drawn emblem (light moderation). Optimistically blanks it locally.
  const reportEmblem = (user: string): void => {
    setAuthorProfiles((p) => ({ ...p, [user]: { ...p[user]!, emblem: null } }));
    setTanks((ts) =>
      ts.map((t) => (t.username === user && t.profile ? { ...t, profile: { ...t.profile, emblem: null } } : t))
    );
    void trpc.ink.reportEmblem.mutate({ user });
  };

  const remove = (id: string): void => {
    setRooms((rs) => (rs ? rs.filter((r) => r.id !== id) : rs)); // optimistic
    void trpc.rooms.delete.mutate({ id });
  };

  // The server is the source of truth for votes (one standing vote per user, survives reopen).
  // We optimistically reflect the returned tally, then reconcile with the server response.
  const vote = (id: string, dir: 1 | -1): void => {
    const room = rooms?.find((r) => r.id === id);
    if (!room || room.myVote === dir) return; // already voted this way
    void (async () => {
      try {
        const res = await trpc.rooms.vote.mutate({ id, delta: dir });
        setRooms((rs) =>
          rs ? rs.map((r) => (r.id === id ? { ...r, votes: res.votes, myVote: res.myVote } : r)) : rs
        );
      } catch {
        /* ignore — vote not recorded */
      }
    })();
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
                <span className="gallery-author">
                  <TankAvatar profile={authorProfiles[r.author]} size={22} />
                  u/{r.author}
                </span>
                <span className="gallery-area">{areaName(r.data)}</span>
                <span className="gallery-votes">{r.votes} ▲</span>
                {r.approved && <span className="gallery-live">in rotation</span>}
                <div className="gallery-vote">
                  {me && r.author === me ? (
                    <button className="btn ghost danger" onClick={() => remove(r.id)}>
                      delete
                    </button>
                  ) : (
                    <>
                      <button
                        className={`btn ghost ${r.myVote === 1 ? 'voted' : ''}`}
                        aria-pressed={r.myVote === 1}
                        disabled={r.myVote === 1}
                        onClick={() => vote(r.id, 1)}
                      >
                        ▲
                      </button>
                      <button
                        className={`btn ghost ${r.myVote === -1 ? 'voted' : ''}`}
                        aria-pressed={r.myVote === -1}
                        disabled={r.myVote === -1}
                        onClick={() => vote(r.id, -1)}
                      >
                        ▼
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {tanks.length > 0 && (
          <>
            <h2 className="overlay-title" style={{ marginTop: 18 }}>
              fallen doodlers
            </h2>
            <p className="editor-hint">tanks pinned from recent runs — admire the shapes.</p>
            <div className="tank-wall">
              {tanks.map((t, i) => (
                <div key={t.username + i} className="tank-card">
                  {t.profile ? (
                    <TankAvatar profile={t.profile} size={48} />
                  ) : (
                    <div className="tank-glyph">{t.won ? '★' : '✎'}</div>
                  )}
                  <div className="tank-name">u/{t.username}</div>
                  <div className="tank-depth">
                    {t.won ? 'cleared the notebook' : `depth ${t.depth}`}
                  </div>
                  <div className="tank-pens">{t.pens.map((p) => PEN_NAME[p] ?? '?').join(' · ')}</div>
                  <div className="tank-stats">
                    {t.stats
                      .map((lvl, si) => (lvl > 0 ? `${STAT_DOT[si]}+${lvl}` : null))
                      .filter(Boolean)
                      .join('  ') || 'no upgrades'}
                  </div>
                  {/* report another player's drawn emblem (light moderation), not your own */}
                  {t.profile?.emblem && t.username !== me && (
                    <button className="tank-report" onClick={() => reportEmblem(t.username)}>
                      report emblem
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="editor-actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            close
          </button>
        </div>
      </div>
    </div>
  );
};
