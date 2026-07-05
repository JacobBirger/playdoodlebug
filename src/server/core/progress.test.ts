import { expect } from 'vitest';
import { test } from '../test';
import {
  hasSeenTutorial,
  markTutorialSeen,
  getStreak,
  touchStreak,
} from './progress';

test('tutorial-seen flag is false until marked, then sticks', async () => {
  const user = 'tut-user';
  expect(await hasSeenTutorial(user)).toBe(false);
  await markTutorialSeen(user);
  expect(await hasSeenTutorial(user)).toBe(true);
  await markTutorialSeen(user); // idempotent
  expect(await hasSeenTutorial(user)).toBe(true);
});

test('a first play starts a 1-day streak; same-day replays do not extend it', async () => {
  const user = 'streak-user';
  expect(await getStreak(user)).toEqual({ current: 0, best: 0 });
  const first = await touchStreak(user);
  expect(first).toEqual({ current: 1, best: 1 });
  // banking again the SAME day must not bump the streak (it counts calendar days, not runs)
  const again = await touchStreak(user);
  expect(again).toEqual({ current: 1, best: 1 });
  // reading it back reflects the same live streak
  expect(await getStreak(user)).toEqual({ current: 1, best: 1 });
});

test("separate users keep separate streaks", async () => {
  await touchStreak('alice');
  const bob = await getStreak('bob');
  expect(bob.current).toBe(0); // bob never played
});
