/**
 * THE BESTIARY — an in-post field guide to every creature in the notebook. Each entry shows a live,
 * hand-drawn portrait (the REAL in-game sprite via `bestiaryThumb`), the name, a short blurb, which
 * pages it haunts, and its difficulty value (== ink worth). Enemies first, then bosses.
 *
 * The Student (the Cover's secret final boss) is deliberately absent — it stays a mystery. Pure
 * presentation: reads the static catalog + draws sprites; never touches the sim or the server.
 */
import { useEffect, useRef } from 'react';
import {
  BEASTS,
  BOSSES,
  PAGE_NAMES,
  type BeastEntry,
  type BossEntry,
} from '../shared/bestiary';
import { makeBoil, tickBoil } from './render/doodle';
import { drawFoeThumb, drawBossThumb } from './render/bestiaryThumb';
import type { FoeKindId, BossKindId } from '../shared/sim/types';

const THUMB = 72;

/** Which pages an entry appears on, as a short label ("The Margins · Detention" or "all pages"). */
const pagesLabel = (floors: readonly number[]): string => {
  if (floors.length === PAGE_NAMES.length) return 'all pages';
  return floors.map((f) => PAGE_NAMES[f] ?? `page ${f + 1}`).join(' · ');
};

/** A live sprite portrait. Reduced-motion freezes the boil (matches the rest of the game). */
const BeastThumb = ({ foe, boss }: { foe?: FoeKindId; boss?: BossKindId }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!scratch.current && boss !== undefined) scratch.current = document.createElement('canvas');
    const boil = makeBoil(reduced);
    let raf = 0;
    const frame = (): void => {
      tickBoil(boil);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (foe !== undefined) drawFoeThumb(ctx, foe, canvas.width);
      else if (boss !== undefined && scratch.current)
        drawBossThumb(ctx, boss, canvas.width, scratch.current);
      // a frozen boil still wants one paint; a live one re-jitters each frame
      if (!reduced) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [foe, boss]);

  return <canvas ref={ref} width={THUMB} height={THUMB} className="beast-thumb" aria-hidden />;
};

const beastRow = (e: BeastEntry) => (
  <li className="beast" key={`f${e.kind}`}>
    <BeastThumb foe={e.kind} />
    <div className="beast-body">
      <div className="beast-head">
        <span className="beast-name">{e.name}</span>
        <span className="beast-value" title="difficulty (also its ink worth)">
          ◆ {e.value}
        </span>
      </div>
      <p className="beast-blurb">{e.blurb}</p>
      <span className="beast-pages">{pagesLabel(e.floors)}</span>
    </div>
  </li>
);

const bossRow = (e: BossEntry) => (
  <li className="beast beast-boss" key={`b${e.kind}`}>
    <BeastThumb boss={e.kind} />
    <div className="beast-body">
      <div className="beast-head">
        <span className="beast-name">
          {e.name}
          {e.alt && <span className="beast-alt" title="an alternate boss — the page coin-flips to it">alt</span>}
        </span>
        <span className="beast-value" title="difficulty (also its ink worth)">
          ◆ {e.value}
        </span>
      </div>
      <p className="beast-blurb">{e.blurb}</p>
      <span className="beast-pages">{pagesLabel(e.floors)}</span>
    </div>
  </li>
);

export const Bestiary = ({ onClose }: { onClose: () => void }) => (
  <div className="overlay" role="dialog" aria-label="bestiary">
    <div className="overlay-card beast-card">
      <h2 className="overlay-title">The Bestiary</h2>
      <p className="overlay-share">every doodle that wants you crumpled — and what it’s worth in ink</p>

      <h3 className="beast-section">Enemies</h3>
      <ul className="beast-list">{BEASTS.map(beastRow)}</ul>

      <h3 className="beast-section">Bosses</h3>
      <ul className="beast-list">{BOSSES.map(bossRow)}</ul>
      <p className="beast-note">…and something waits on the cover. You’ll know it when you meet it.</p>

      <button className="overlay-again" onClick={onClose}>
        ← back
      </button>
    </div>
  </div>
);
