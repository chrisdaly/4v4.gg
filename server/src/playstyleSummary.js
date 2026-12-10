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
