/**
 * A small canvas avatar of a player's customized tank — the Ink Ammo surfacing primitive. Renders any
 * player's CosmeticProfile (loadout + drawn emblem) with the real `drawTank`, so the look on the
 * leaderboard / gallery / room signature matches in-game exactly. A `defeat` variant loops that
 * player's equipped Defeat animation (the "defeat card" shown to the community).
 *
 * Read-only presentation: it draws a profile fetched from the server; it never mutates anything.
 */
import { useEffect, useRef } from 'react';
import type { CosmeticProfile } from '../shared/ink';
import type { Loadout } from './render/cosmetics';
import { makeBoil, tickBoil } from './render/doodle';
import { drawTank } from './render/tank';
import { drawDefeat, DEFEAT_FRAMES } from './render/cosmetics';

export const TankAvatar = ({
  profile,
  size = 40,
  variant = 'tank',
  title,
}: {
  profile: CosmeticProfile | undefined;
  size?: number;
  /** 'tank' = the customized tank; 'defeat' = loop their Defeat animation (the defeat card) */
  variant?: 'tank' | 'defeat';
  title?: string;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const loadout = profile?.loadout as Loadout | undefined;
  const emblem = profile?.emblem ?? null;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const boil = makeBoil(reduced);
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    let raf = 0;
    let t = 0;
    const frame = (): void => {
      tickBoil(boil);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (variant === 'defeat') {
        t = (t + 1) % (DEFEAT_FRAMES + 36); // loop with a brief pause
        drawDefeat(ctx, boil, loadout, cx, cy, t);
      } else {
        drawTank(ctx, boil, cx, cy, 0, -Math.PI / 2, loadout, 0, [0, 0, 0, 0, 0, 0, 0], emblem);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // re-init when the look changes
  }, [variant, emblem, loadout]);

  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className="tank-avatar"
      title={title}
      aria-hidden
    />
  );
};
