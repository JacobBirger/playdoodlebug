/**
 * The Stationery Stall — the hub cosmetic shop (Ink Ammo currency). A corner-of-the-desk stall drawn
 * in the game's doodle voice, NOT a generic store. Separate from the in-run Barracks (which stays
 * free/functional). Buy with ink, equip into the 5-slot loadout; both are server-validated and persist.
 *
 * All ink/ownership is server-authoritative: this UI optimistically reflects a buy/equip then reconciles
 * with the server's returned snapshot. It never decides a price or grants an item itself.
 */
import { useEffect, useRef, useState } from 'react';
import { trpc } from './trpc';
import {
  COSMETICS,
  COSMETIC_SLOTS,
  CosmeticSlot,
  cosmeticById,
  defaultForSlot,
  defaultLoadout,
  isCustomEmblem,
  type Cosmetic,
  type CosmeticSlotId,
} from '../shared/cosmetics';
import type { ShopView } from '../shared/ink';
import {
  EMBLEM_COLORS,
  EMBLEM_SIZE,
  deserializeEmblem,
  emblemCellColorKey,
  emptyEmblem,
  isValidEmblemData,
  serializeEmblem,
  type Emblem,
} from '../shared/emblem';
import { PALETTE, type PaletteKey } from '../shared/palette';
import { makeBoil, tickBoil } from './render/doodle';
import { drawTank } from './render/tank';
import { drawDefeat, DEFEAT_FRAMES, type Loadout } from './render/cosmetics';

const cellHex = (idx: number): string => {
  const key = emblemCellColorKey(idx);
  return key ? PALETTE[key as PaletteKey] ?? 'transparent' : 'transparent';
};

/**
 * The draw-your-own emblem pad — a tiny low-res grid (the low-res constraint IS the first moderation
 * gate). Reuses the room-editor's cell-paint idea: pick a colour, paint cells, save. Persists to
 * ink:emblem:{username} via the server, then the player can equip "Your Doodle" in the Emblem slot.
 */
const EmblemPad = ({
  initial,
  onClose,
  onSaved,
}: {
  initial: string | null;
  onClose: () => void;
  onSaved: (data: string) => void;
}) => {
  const [emblem, setEmblem] = useState<Emblem>(() =>
    initial && isValidEmblemData(initial) ? deserializeEmblem(initial) : emptyEmblem()
  );
  const [color, setColor] = useState(1); // default to ink
  const [painting, setPainting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const paint = (x: number, y: number): void => {
    setEmblem((e) => {
      if (e.cells[y]![x] === color) return e;
      const cells = e.cells.map((r) => r.slice());
      cells[y]![x] = color;
      return { cells };
    });
  };

  const data = serializeEmblem(emblem);
  const valid = isValidEmblemData(data);

  const save = (): void => {
    if (!valid || saving) return;
    setSaving(true);
    void (async () => {
      try {
        const res = await trpc.ink.saveEmblem.mutate({ data });
        if (res.ok) onSaved(res.emblem);
        else setMsg(res.reason);
      } catch {
        setMsg('could not save (signed in?)');
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <div className="overlay" role="dialog" aria-label="draw your emblem">
      <div className="editor-card emblem-card">
        <h2 className="overlay-title">draw your insignia</h2>
        <p className="editor-hint">a tiny {EMBLEM_SIZE}×{EMBLEM_SIZE} doodle — paint it, save it, equip “Your Doodle”.</p>
        <div className="emblem-colors" role="group" aria-label="colour">
          {EMBLEM_COLORS.map((_, i) => (
            <button
              key={i}
              className={`emblem-swatch ${color === i ? 'active' : ''}`}
              aria-label={i === 0 ? 'erase' : EMBLEM_COLORS[i]}
              style={{
                background: i === 0 ? 'transparent' : cellHex(i),
                backgroundImage:
                  i === 0
                    ? 'linear-gradient(45deg,#ccc 25%,transparent 25%,transparent 75%,#ccc 75%)'
                    : 'none',
              }}
              onClick={() => setColor(i)}
            />
          ))}
        </div>
        <div
          className="emblem-grid"
          style={{ gridTemplateColumns: `repeat(${EMBLEM_SIZE}, 1fr)` }}
          onPointerDown={() => setPainting(true)}
          onPointerUp={() => setPainting(false)}
          onPointerLeave={() => setPainting(false)}
        >
          {emblem.cells.flatMap((row, y) =>
            row.map((c, x) => (
              <button
                key={`${x},${y}`}
                className="emblem-cell"
                aria-label={`cell ${x},${y}`}
                style={{ background: c === 0 ? '#fffdf6' : cellHex(c) }}
                onPointerDown={() => paint(x, y)}
                onPointerEnter={() => painting && paint(x, y)}
              />
            ))
          )}
        </div>
        <div className="editor-footer">
          <span className={`editor-valid ${valid ? 'ok' : 'bad'}`}>
            {msg || (valid ? 'looking sharp' : 'paint at least one cell')}
          </span>
          <div className="editor-actions">
            <button className="btn ghost" onClick={() => setEmblem(emptyEmblem())}>
              clear
            </button>
            <button className="btn ghost" onClick={onClose}>
              close
            </button>
            <button className="btn primary" disabled={!valid || saving} onClick={save}>
              {saving ? 'saving…' : 'save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * A tiny animated preview of one cosmetic: a mini tank with just that item equipped over the defaults.
 * Defeat items loop their death animation so the shopper sees what they're buying. Reuses the real
 * render fns so the preview matches in-game exactly.
 */
const CosmeticPreview = ({ item, emblem }: { item: Cosmetic; emblem?: string | null }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const boil = makeBoil(reduced);
    const lo: Loadout = { ...defaultLoadout(), [item.slot]: item.id };
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    let raf = 0;
    let t = 0;
    const frame = (): void => {
      tickBoil(boil);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (item.slot === CosmeticSlot.Defeat) {
        // loop the defeat animation so it's legible in the shop
        t = (t + 1) % (DEFEAT_FRAMES + 30);
        drawDefeat(ctx, boil, lo, cx, cy, t);
      } else {
        drawTank(ctx, boil, cx, cy, 0, -Math.PI / 2, lo, 0, [0, 0, 0, 0, 0, 0, 0], emblem);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [item.id, item.slot, emblem]);
  return <canvas ref={ref} width={56} height={56} className="shop-preview" aria-hidden />;
};

const SLOT_LABEL: Record<CosmeticSlotId, string> = {
  ink: 'Ink',
  coat: 'Coat',
  hat: 'Muzzle',
  emblem: 'Emblem',
  defeat: 'Defeat',
};

const SLOT_HINT: Record<CosmeticSlotId, string> = {
  ink: 'hull line, body fill + your shot colour',
  coat: 'body fill', // legacy slot — no longer shown (COSMETIC_SLOTS omits it); kept for the type

  hat: 'barrel-end attachment',
  emblem: 'hull insignia',
  defeat: 'how you crumple',
};

export const Shop = ({ onClose }: { onClose: () => void }) => {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // id mid-request
  const [flash, setFlash] = useState<string | null>(null); // transient message
  const [padOpen, setPadOpen] = useState(false); // the draw-your-emblem pad

  useEffect(() => {
    void (async () => {
      try {
        const res = await trpc.ink.shop.query();
        if (res === null) setSignedOut(true);
        else setShop(res);
      } catch {
        setSignedOut(true);
      }
    })();
  }, []);

  const owns = (id: string): boolean =>
    !!shop && (shop.owned.includes(id) || (cosmeticById(id)?.price ?? 1) === 0);
  const equipped = (slot: CosmeticSlotId, id: string): boolean => shop?.loadout[slot] === id;

  const buy = (item: Cosmetic): void => {
    if (!shop || busy) return;
    setBusy(item.id);
    void (async () => {
      try {
        const res = await trpc.ink.buy.mutate({ id: item.id });
        if (res.ok) {
          setShop((s) => (s ? { ...s, balance: res.balance, owned: res.owned } : s));
          setFlash(res.alreadyOwned ? `already owned ${item.name}` : `bought ${item.name}`);
        } else {
          setFlash(res.reason);
        }
      } catch {
        setFlash('could not reach the stall');
      } finally {
        setBusy(null);
      }
    })();
  };

  const equip = (slot: CosmeticSlotId, id: string): void => {
    if (!shop || busy) return;
    setBusy(id);
    void (async () => {
      try {
        const res = await trpc.ink.equip.mutate({ slot, id });
        if (res.ok) setShop((s) => (s ? { ...s, loadout: res.loadout } : s));
        else setFlash(res.reason);
      } catch {
        setFlash('could not reach the stall');
      } finally {
        setBusy(null);
      }
    })();
  };

  return (
    <div className="overlay" role="dialog" aria-label="stationery stall">
      <div className="editor-card shop-card">
        <h2 className="overlay-title">the stationery stall</h2>
        {signedOut ? (
          <p className="editor-hint">sign in on Reddit to spend your ink on doodle drip.</p>
        ) : shop === null ? (
          <p className="editor-hint">unpacking the stall…</p>
        ) : (
          <>
            <div className="shop-wallet">
              <span className="shop-ink">{shop.balance} ink</span>
              <span className="editor-hint">earned by playing — win or crumple</span>
            </div>
            {flash && <div className="shop-flash">{flash}</div>}

            {COSMETIC_SLOTS.map((slot) => (
              <div key={slot} className="shop-slot">
                <div className="shop-slot-head">
                  <span className="shop-slot-name">{SLOT_LABEL[slot]}</span>
                  <span className="editor-hint">{SLOT_HINT[slot]}</span>
                </div>
                <div className="shop-items">
                  {COSMETICS.filter((c) => c.slot === slot).map((item) => {
                    const isOwned = owns(item.id);
                    const isOn = equipped(slot, item.id);
                    const isDefault = item.id === defaultForSlot(slot);
                    return (
                      <div key={item.id} className={`shop-item ${isOn ? 'on' : ''}`}>
                        <div className="shop-item-top">
                          <CosmeticPreview
                            item={item}
                            emblem={isCustomEmblem(item.id) ? shop.emblem : null}
                          />
                          <div className="shop-item-name">{item.name}</div>
                        </div>
                        <div className="shop-item-blurb">{item.blurb}</div>
                        <div className="shop-item-foot">
                          {isCustomEmblem(item.id) ? (
                            <>
                              <button className="btn ghost" onClick={() => setPadOpen(true)}>
                                {shop.emblem ? 'redraw' : 'draw'}
                              </button>
                              {shop.emblem && (
                                <button
                                  className={`btn ghost ${isOn ? 'voted' : ''}`}
                                  disabled={isOn || busy === item.id}
                                  onClick={() => equip(slot, item.id)}
                                >
                                  {isOn ? 'equipped' : 'equip'}
                                </button>
                              )}
                            </>
                          ) : isOwned ? (
                            <button
                              className={`btn ghost ${isOn ? 'voted' : ''}`}
                              disabled={isOn || busy === item.id}
                              onClick={() => equip(slot, item.id)}
                            >
                              {isOn ? 'equipped' : 'equip'}
                            </button>
                          ) : (
                            <button
                              className="btn primary"
                              disabled={busy === item.id || shop.balance < item.price}
                              onClick={() => buy(item)}
                            >
                              {item.price} ink
                            </button>
                          )}
                          {isDefault && !isOn && <span className="shop-tag">free</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}

        <div className="editor-actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
          <button className="btn ghost" onClick={onClose}>
            close
          </button>
        </div>
      </div>
      {padOpen && (
        <EmblemPad
          initial={shop?.emblem ?? null}
          onClose={() => setPadOpen(false)}
          onSaved={(saved) => {
            setShop((s) => (s ? { ...s, emblem: saved } : s));
            setPadOpen(false);
            setFlash('emblem saved — equip “Your Doodle”');
          }}
        />
      )}
    </div>
  );
};
