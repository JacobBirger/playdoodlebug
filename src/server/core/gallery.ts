/**
 * The Gallery wall of "fallen doodlers" (design §7.11/§10B): a capped, rolling list of the tank
 * builds players ended their runs with, shown in the gallery so you can admire (and recognise) the
 * shapes other people's runs took. Stored as a JSON list in Redis, newest first, deepest-runs kept.
 */
import { redis } from '@devvit/web/server';
import type { TankBuild } from '../../shared/daily';
import { getProfiles } from './cosmetics';

const KEY = 'gallery:tanks';
const CAP = 24;

/** Record a finished tank build. Keeps the most recent CAP, de-duped to one entry per user (best). */
export const recordTank = async (build: TankBuild): Promise<void> => {
  const raw = await redis.get(KEY);
  let list: TankBuild[] = [];
  if (raw) {
    try {
      list = JSON.parse(raw) as TankBuild[];
    } catch {
      list = [];
    }
  }
  // drop any prior entry from this user, then prepend the new one
  list = list.filter((t) => t.username !== build.username);
  list.unshift(build);
  if (list.length > CAP) list = list.slice(0, CAP);
  await redis.set(KEY, JSON.stringify(list));
};

export const getRecentTanks = async (limit = CAP): Promise<TankBuild[]> => {
  const raw = await redis.get(KEY);
  if (!raw) return [];
  let list: TankBuild[];
  try {
    list = (JSON.parse(raw) as TankBuild[]).slice(0, limit);
  } catch {
    return [];
  }
  // attach each author's CURRENT cosmetic look so the pin shows their customized tank + emblem
  const profiles = await getProfiles(list.map((t) => t.username));
  return list.map((t) => {
    const profile = profiles[t.username];
    return profile ? { ...t, profile } : t;
  });
};
