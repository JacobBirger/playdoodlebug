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
  type Cosmetic,
  type CosmeticSlotId,
} from '../shared/cosmetics';
import type { ShopView } from '../shared/ink';
import { makeBoil, tickBoil } from './render/doodle';
import { drawTank } from './render/tank';
import { drawDefeat, DEFEAT_FRAMES, type Loadout } from './render/cosmetics';

/**
 * A tiny animated preview of one cosmetic: a mini tank with just that item equipped over the defaults.
 * Defeat items loop their death animation so the shopper sees what they're buying. Reuses the real
 * render fns so the preview matches in-game exactly.
 */
const CosmeticPreview = ({ item }: { item: Cosmetic }) => {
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
        drawTank(ctx, boil, cx, cy, 0, -Math.PI / 2, lo, 0, [0, 0, 0, 0, 0, 0, 0]);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [item.id, item.slot]);
  return <canvas ref={ref} width={56} height={56} className="shop-preview" aria-hidden />;
};

const SLOT_LABEL: Record<CosmeticSlotId, string> = {
  ink: 'Ink',
  coat: 'Coat',
  hat: 'Hat',
  emblem: 'Emblem',
  defeat: 'Defeat',
};

const SLOT_HINT: Record<CosmeticSlotId, string> = {
  ink: 'hull line + your shot colour',
  coat: 'body fill',
  hat: 'headgear',
  emblem: 'hull insignia',
  defeat: 'how you crumple',
};

export const Shop = ({ onClose }: { onClose: () => void }) => {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // id mid-request
  const [flash, setFlash] = useState<string | null>(null); // transient message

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
                          <CosmeticPreview item={item} />
                          <div className="shop-item-name">{item.name}</div>
                        </div>
                        <div className="shop-item-blurb">{item.blurb}</div>
                        <div className="shop-item-foot">
                          {isOwned ? (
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
    </div>
  );
};
