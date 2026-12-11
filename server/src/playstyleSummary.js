/**
 * Helpers for the fingerprint profile endpoints that keep them off the hot
 * path: a cache that stays valid until the player's fingerprints change, and
 * the first-hero tally the profile preview shows.
 */

/**
 * A size-capped cache whose entries carry a stamp. `get` returns the value
 * only while the caller's current stamp matches the stored one, so new
 * imports invalidate an entry without the writers knowing the cache exists.
 */
export function createStampedCache(max = 500) {
  const map = new Map();
  return {
    get(key, stamp) {
      const hit = map.get(key);
      if (!hit || hit.stamp !== stamp) return undefined;
      // Refresh recency: a Map iterates in insertion order
      map.delete(key);
      map.set(key, hit);
      return hit.value;
    },
    set(key, stamp, value) {
      map.delete(key);
      map.set(key, { stamp, value });
      while (map.size > max) map.delete(map.keys().next().value);
    },
    get size() {
      return map.size;
    },
  };
}

export const stampKey = ({ n, maxId }) => `${n}:${maxId}`;

function parseHeroes(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// When a hero first did something: its first ability or item pick. A hero
// with no timed entries counts as last.
function heroStart(hero) {
  const times = (hero.abilityOrder || []).map((a) => a?.time).filter((t) => typeof t === 'number');
  return times.length ? Math.min(...times) : Infinity;
}

/**
 * Which hero the player takes first, and in how many of the replays that
 * name one. Rows are `{ heroes }` as stored on replay_player_actions.
 * `top` is up to sixteen of the most common openers and `distinct` how many different
 * heroes opened at all, for players (random, mostly) with no single favourite.
 * @returns {{ id: string, games: number, of: number, top: Array<{id: string, games: number}>, distinct: number } | null}
 */
export function firstHeroOf(rows) {
  const counts = {};
  let of = 0;
  for (const r of rows) {
    const heroes = parseHeroes(r.heroes);
    if (!heroes || heroes.length === 0) continue;
    const first = heroes
      .filter((h) => h?.id)
      .map((h, i) => ({ id: h.id, start: heroStart(h), i }))
      .sort((a, b) => a.start - b.start || a.i - b.i)[0];
    if (!first) continue;
    of += 1;
    counts[first.id] = (counts[first.id] || 0) + 1;
  }
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) return null;
  return {
    id: ranked[0][0],
    games: ranked[0][1],
    of,
    top: ranked.slice(0, 16).map(([id, games]) => ({ id, games })),
    distinct: ranked.length,
  };
}

// Workers are in every game and say nothing about a build
const WORKERS = new Set(['hpea', 'opeo', 'uaco', 'ewsp']);
// A base hall the player built: the starting one is never in the summary, so
// any of these means an expansion
const BASE_HALLS = new Set(['htow', 'ogre', 'etol', 'unpl']);

function parseObj(raw) {
  if (raw && typeof raw === 'object') return raw;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/**
 * What a player builds, from the per-replay summaries: the hero pairs they
 * run (first two heroes, in pick order), the units that show up in the most
 * of their games, and how often they expand. Rows are
 * `{ heroes, units_summary, buildings_summary }`.
 * @returns {{ of: number, heroPairs: Array<{ids: string[], games: number}>,
 *   units: Array<{id: string, games: number}>, expands: number } | null}
 */
export function buildsOf(rows) {
  const pairs = {};
  const thirds = {}; // pair key -> { third hero id: games }
  const units = {};
  let of = 0;
  let expands = 0;
  for (const r of rows) {
    const unitCounts = parseObj(r.units_summary);
    const buildings = parseObj(r.buildings_summary);
    if (!unitCounts && !buildings) continue;
    of += 1;
    const heroes = (parseHeroes(r.heroes) || [])
      .filter((h) => h?.id)
      .map((h, i) => ({ id: h.id, start: heroStart(h), i }))
      .sort((a, b) => a.start - b.start || a.i - b.i)
      .slice(0, 3)
      .map((h) => h.id);
    if (heroes.length) {
      const key = heroes.slice(0, 2).join('+');
      pairs[key] = (pairs[key] || 0) + 1;
      if (heroes[2]) {
        thirds[key] = thirds[key] || {};
        thirds[key][heroes[2]] = (thirds[key][heroes[2]] || 0) + 1;
      }
    }
    for (const [id, n] of Object.entries(unitCounts || {})) {
      if (n > 0 && !WORKERS.has(id)) units[id] = (units[id] || 0) + 1;
    }
    if (Object.entries(buildings || {}).some(([id, n]) => n > 0 && BASE_HALLS.has(id))) expands += 1;
  }
  if (of === 0) return null;
  const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n);
  return {
    of,
    // `third`: the hero most often taken third after this pair, and in how many games
    heroPairs: top(pairs, 3).map(([k, games]) => {
      const [third] = top(thirds[k] || {}, 1);
      return { ids: k.split('+'), games, third: third ? { id: third[0], games: third[1] } : null };
    }),
    units: top(units, 6).map(([id, games]) => ({ id, games })),
    expands,
  };
}
