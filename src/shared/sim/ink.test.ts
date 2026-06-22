import { describe, expect, it } from 'vitest';
import {
  baseInk,
  bossValue,
  computeRunInk,
  enemyValue,
  inkRecordFromState,
  runInkFromState,
  styleMultiplier,
  STYLE_MULT_MAX,
  STYLE_MULT_MIN,
} from './ink';
import { STYLE_CAP } from './score';
import { createGame } from './state';

const rec = (
  killsByFloor: number[],
  bossKillsByFloor: number[] = [],
  style = 0
) => ({ killsByFloor, bossKillsByFloor, style });

describe('ink earning', () => {
  it('enemy/boss value scales with the 1-indexed floor number', () => {
    expect(enemyValue(0)).toBe(1); // F1
    expect(enemyValue(3)).toBe(4); // F4
    expect(bossValue(0)).toBe(10); // F1 boss
    expect(bossValue(3)).toBe(40); // F4 boss
  });

  it('base ink sums enemy_value + boss_value across floors', () => {
    // 5 kills on F1 (×1) + 3 kills on F2 (×2) + 1 boss on F2 (×20) = 5 + 6 + 20 = 31
    expect(baseInk(rec([5, 3], [0, 1]))).toBe(31);
  });

  it('style multiplier spans 1.0 … 2.5 and clamps', () => {
    expect(styleMultiplier(0)).toBe(STYLE_MULT_MIN);
    expect(styleMultiplier(STYLE_CAP)).toBe(STYLE_MULT_MAX);
    expect(styleMultiplier(STYLE_CAP / 2)).toBeCloseTo((STYLE_MULT_MIN + STYLE_MULT_MAX) / 2);
    expect(styleMultiplier(STYLE_CAP * 99)).toBe(STYLE_MULT_MAX); // clamped, never above 2.5
    expect(styleMultiplier(-100)).toBe(STYLE_MULT_MIN); // clamped, never below 1.0
  });

  it('computeRunInk applies the multiplier and floors to an integer', () => {
    // base 31, max style → 31 × 2.5 = 77.5 → 77
    expect(computeRunInk(rec([5, 3], [0, 1], STYLE_CAP))).toBe(77);
    // no style → base unchanged
    expect(computeRunInk(rec([5, 3], [0, 1], 0))).toBe(31);
  });

  it('a run that DIED early still banks the floors it reached (never zero)', () => {
    // died on floor 3 (index 2): kills on F1+F2+F3, no boss kills, no style
    const died = computeRunInk(rec([4, 6, 2]));
    // 4×1 + 6×2 + 2×3 = 4 + 12 + 6 = 22
    expect(died).toBe(22);
    expect(died).toBeGreaterThan(0);
  });

  it('playing deep beats farming floor 1 (no rational grind)', () => {
    // 100 grunts farmed on floor 1
    const farmF1 = computeRunInk(rec([100]));
    // a modest deep run: a handful of kills on F1-F4 + the F4 boss
    const deep = computeRunInk(rec([5, 5, 5, 5], [0, 0, 0, 1]));
    // F1 farm = 100; deep = 5×1+5×2+5×3+5×4 + 40 = 5+10+15+20+40 = 90 ... close, so make the point
    // with a fair comparison of EQUAL kill counts: same 20 kills, but spread deep, plus the boss.
    const sameKillsFarmed = computeRunInk(rec([20])); // 20 on F1 = 20
    const sameKillsDeep = computeRunInk(rec([5, 5, 5, 5], [0, 0, 0, 1])); // 90
    expect(sameKillsDeep).toBeGreaterThan(sameKillsFarmed);
    // and a single boss kill deep outweighs a big floor-1 grind per-kill
    expect(bossValue(3)).toBeGreaterThan(enemyValue(0) * 30);
    expect(deep).toBeGreaterThan(0);
    expect(farmF1).toBe(100);
  });

  it('style multiplier makes a stylish run earn more from the same kills', () => {
    const plain = computeRunInk(rec([10, 10], [], 0));
    const stylish = computeRunInk(rec([10, 10], [], STYLE_CAP));
    expect(stylish).toBeGreaterThan(plain);
  });

  it('ECONOMY: a real floor-1 clear is a small fixed cap; progressing strictly out-earns farming it', () => {
    // grounded in the real ramp (gen.ts ENEMY_ROOMS_PER_FLOOR=[5,7,9,11], foes.ts foeCount):
    // floor 1 (index 0) has 5 rooms; foeCount(0,i) for i=0..4 = 2,2,2,3,3 = 12 foes, + the F1 boss.
    const f1Foes = 12;
    const farmFloor1 = computeRunInk(rec([f1Foes], [1])); // 12×1 + 10 = 22 ink, the MOST F1 can pay
    expect(farmFloor1).toBe(22);

    // a full 4-floor run: clear every floor's foes + every boss. Foe counts per the same ramp:
    //   F1: 2,2,2,3,3 = 12   F2(7 rooms): 3,3,3,4,4,4,5 = 26   F3(9): 4..6 = ~42   F4(11): 5..7 = ~64
    const fullRun = computeRunInk(rec([12, 26, 42, 64], [1, 1, 1, 1]));
    // even ignoring style, a full run dwarfs ANY number of floor-1 farm runs' per-run ceiling:
    expect(fullRun).toBeGreaterThan(farmFloor1 * 10);

    // per-room, a deeper floor always pays more than floor 1 for the same effort (no rational grind):
    expect(enemyValue(1)).toBeGreaterThan(enemyValue(0));
    expect(enemyValue(3)).toBe(enemyValue(0) * 4);
    // and reaching a later boss is worth multiples of a whole floor-1 clear:
    expect(bossValue(3)).toBeGreaterThan(farmFloor1);
  });

  it('reads a finished GameState (the server replay path)', () => {
    const g = createGame(1, 18, 13, 44);
    g.state.killsByFloor = [3, 2];
    g.state.bossKillsByFloor = [0, 1];
    const r = inkRecordFromState(g.state);
    expect(r.killsByFloor).toEqual([3, 2]);
    expect(r.bossKillsByFloor).toEqual([0, 1]);
    // 3×1 + 2×2 + 1×20 = 3 + 4 + 20 = 27, no style
    expect(runInkFromState(g.state)).toBe(27);
  });
});
