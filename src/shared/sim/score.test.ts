import { describe, expect, it } from 'vitest';
import { computeScore, styleScore, shareLine } from './score';
import { createGame } from './state';
import { emptyStyle } from './types';
import { dateKey, seedForDate } from '../daily';

const mk = () => createGame(1, 18, 13, 44);

describe('run scoring', () => {
  it('depth dominates: a deeper run always outscores a shallower one regardless of time/style', () => {
    const g = mk();
    g.state.depth = 5;
    g.state.tick = 99999; // slow + no style
    const deepSlow = computeScore(g.state, false).total;

    const g2 = mk();
    g2.state.depth = 4;
    g2.state.tick = 1; // fast
    g2.state.style = { pensUsed: 0b1111, ricochetKills: 50, terrainIgnited: 50, flashyKills: 50 };
    const shallowFast = computeScore(g2.state, false).total;

    expect(deepSlow).toBeGreaterThan(shallowFast);
  });

  it('faster runs at the same depth score higher', () => {
    const fast = mk();
    fast.state.depth = 3;
    fast.state.tick = 600;
    const slow = mk();
    slow.state.depth = 3;
    slow.state.tick = 6000;
    expect(computeScore(fast.state, false).total).toBeGreaterThan(
      computeScore(slow.state, false).total
    );
  });

  it('winning adds a full depth band', () => {
    const g = mk();
    g.state.depth = 10;
    g.state.tick = 1000;
    const lost = computeScore(g.state, false).total;
    const won = computeScore(g.state, true).total;
    expect(won).toBeGreaterThan(lost);
  });

  it('style score rewards pen variety + ricochet/fire/flashy kills, capped', () => {
    expect(styleScore(emptyStyle())).toBe(0);
    const some = styleScore({
      pensUsed: 0b11,
      ricochetKills: 3,
      terrainIgnited: 2,
      flashyKills: 1,
    });
    expect(some).toBeGreaterThan(0);
    const huge = styleScore({
      pensUsed: 0b1111,
      ricochetKills: 999,
      terrainIgnited: 999,
      flashyKills: 999,
    });
    expect(huge).toBeLessThanOrEqual(50_000);
  });

  it('share line reflects outcome', () => {
    const g = mk();
    g.state.depth = 7;
    expect(shareLine(computeScore(g.state, false))).toContain('7 rooms');
    expect(shareLine(computeScore(g.state, true))).toContain('cleared the notebook');
  });
});

describe('daily seed', () => {
  it('dateKey is a UTC YYYY-MM-DD string', () => {
    expect(dateKey(new Date('2026-06-20T23:59:00Z'))).toBe('2026-06-20');
    expect(dateKey(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
  });

  it('the same date yields the same seed; different dates differ', () => {
    expect(seedForDate('2026-06-20')).toBe(seedForDate('2026-06-20'));
    expect(seedForDate('2026-06-20')).not.toBe(seedForDate('2026-06-21'));
  });
});
