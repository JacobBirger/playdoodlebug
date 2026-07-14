import { describe, expect, it } from 'vitest';
import {
  kickDamageFlash,
  damageFlash,
  applyJuice,
  makeShake,
  Sfx,
  Music,
  type JuiceSnapshot,
} from './juice';

// A neutral snapshot; individual tests override just the fields they care about.
const snap = (over: Partial<JuiceSnapshot> = {}): JuiceSnapshot => ({
  hp: 5,
  foes: 3,
  bossHp: 0,
  bossAlive: false,
  bullets: 0,
  cardCount: 0,
  buzzing: false,
  floor: 0,
  roomKind: 0,
  dead: false,
  depth: 0,
  inv: 0,
  ...over,
});

// drain the flash timer to 0 so each test starts from a known state (the timer is module-global)
const drainFlash = (): void => {
  for (let i = 0; i < 40 && damageFlash() > 0; i++) void 0;
};

describe('damage-flash timer (the "you got hit" vignette pulse)', () => {
  it('kick sets it to full, then it fades to 0 over its window', () => {
    drainFlash();
    expect(damageFlash()).toBe(0); // nothing pending

    kickDamageFlash();
    const first = damageFlash();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(1);

    // strictly decreasing until it bottoms out at 0
    let prev = first;
    let hitZero = false;
    for (let i = 0; i < 40; i++) {
      const v = damageFlash();
      expect(v).toBeLessThan(prev + 1e-9);
      prev = v;
      if (v === 0) {
        hitZero = true;
        break;
      }
    }
    expect(hitZero).toBe(true);
  });
});

describe('applyJuice — damage-flash trigger', () => {
  const run = (prev: JuiceSnapshot, cur: JuiceSnapshot): void => {
    // Sfx/Music no-op without an AudioContext (jsdom has none) — safe to pass real instances.
    applyJuice(prev, cur, makeShake(), new Sfx(), new Music());
  };

  it('fires on the i-frame rising edge (0 → invFrames) — a fresh hit', () => {
    drainFlash();
    run(snap({ inv: 0 }), snap({ inv: 70, hp: 4 }));
    expect(damageFlash()).toBeGreaterThan(0);
  });

  it('fires on a laminated hit even when hp is unchanged (Cover)', () => {
    drainFlash();
    run(snap({ inv: 0, hp: 5 }), snap({ inv: 70, hp: 5 }));
    expect(damageFlash()).toBeGreaterThan(0);
  });

  it('does NOT fire while i-frames merely tick down (no new hit)', () => {
    drainFlash();
    run(snap({ inv: 70 }), snap({ inv: 69 }));
    expect(damageFlash()).toBe(0);
  });

  it('does NOT fire on a voluntary hp loss with no hit (the Red-Pen Pact cost)', () => {
    drainFlash();
    // Pact subtracts hp directly and never sets inv → no flash, even though hp dropped
    run(snap({ inv: 0, hp: 4 }), snap({ inv: 0, hp: 3 }));
    expect(damageFlash()).toBe(0);
  });
});
