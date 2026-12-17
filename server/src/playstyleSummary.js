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

// Food per unit, to find a game's main unit by weight rather than head count:
// ten Chimaeras outweigh twelve Archers. Units not listed count as 2.
const FOOD = {
  hfoo: 2, hrif: 3, hkni: 4, hmpr: 2, hsor: 2, hspt: 3, hgry: 4, hmtm: 3, hgyr: 1, hdhw: 3, hmtt: 4,
  ogru: 3, ohun: 2, orai: 3, okod: 4, oshm: 2, odoc: 2, ospw: 2, otau: 5, ocat: 3, owyv: 4, otbr: 2,
  ugho: 2, ucry: 4, ugar: 2, uabo: 4, umtw: 4, uban: 2, unec: 2, ufro: 7, uobs: 3, ubsp: 5, ushd: 1,
  earc: 2, esen: 3, edry: 3, edoc: 4, edot: 2, emtg: 7, ehip: 2, ehpr: 3, echm: 5, efdr: 2, ebal: 4,
};
const food = (id) => FOOD[id] ?? 2;
// A way of playing is a go-to strat from this share of the player's games
export const STRAT_MIN_SHARE = 0.2;
// Fewer games than this is a one-off, not a strat
const STRAT_MIN_GAMES = 3;
const STRAT_MAX = 4;
// Under this much army food the game ended before an army existed
const STRAT_MIN_FOOD = 10;

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ranked = (items, n) => {
  const c = new Map();
  for (const k of items) if (k) c.set(k, (c.get(k) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
};
// A map from its replay file name, across every format W3C has used:
// "5024_w3c_260919_1153_EkrezemsMaze_v1.1", "w3c_s13_Sanctuary_LV", "w3c_WinterTownship", "5692_w3c_260915_0738_Xenisma.w3m"
const mapName = (raw) => {
  if (!raw) return null;
  const parts = String(raw).split(/[\\/]/).pop().replace(/\.w3[mx]$/i, '').split('_')
    .filter((p) => p && !/^\d+$/.test(p) && !/^(w3c|4v4)$/i.test(p) && !/^s\d+(\.\d+)*$/i.test(p) && !/^v\d/i.test(p));
  return parts.length ? parts.join('').replace(/([a-z])([A-Z])/g, '$1 $2') : null;
};

// Each race's standard 4v4 build, from players: what everyone makes is not
// worth a name. A strat is named only by what it adds outside this.
export const RACE_STANDARD = {
  h: { first: 'Hamg', heroes: ['Hamg', 'Hmkg', 'Hpal'], core: ['hfoo', 'hmpr', 'hkni'], skips: ['hmpr', 'hkni'] },
  o: { first: 'Obla', heroes: ['Obla', 'Oshd', 'Otch'], core: ['ohun', 'odoc', 'oshm'], skips: [] },
  // Statues turn into Destroyers, which the unit counts never show
  u: { first: 'Udea', heroes: ['Udea', 'Ulic', 'Ucrl', 'Nbrn', 'Udre'], core: ['ugho', 'ucry', 'uobs', 'ubsp'], skips: [] },
  e: { first: 'Ekee', heroes: null, core: ['earc', 'emtg'], skips: [] },
};
// A unit outside the standard names the strat from this share of the army's food
const TITLE_SHARE = 0.4;
// An added unit counts as a variation from this many: one Kodo is a choice, one Footman is not
const VARIATION_MIN = { okod: 1, hmtm: 2, hmtt: 2, ocat: 2, emtg: 2, echm: 2 };
const VARIATION_MIN_DEFAULT = 3;
// A standard unit is skipped only in games with a real army
const SKIP_MIN_FOOD = 40;
const CHIPS_MAX = 3;

/**
 * How one game departs from its race's standard: a title unit when one outside
 * the standard carries the army, and variations (another first hero, an added
 * hero or unit, a skipped standard unit) as keys: 'first:Ofar', 'hero:Hblm',
 * 'unit:hgyr', 'skip:hmpr'.
 */
export function standardOf(race, army, heroes) {
  const std = RACE_STANDARD[race];
  if (!std) return { title: null, variations: [] };
  const total = Object.entries(army).reduce((t, [id, n]) => t + n * food(id), 0);
  const off = Object.entries(army).filter(([id]) => !std.core.includes(id)).sort((a, b) => b[1] * food(b[0]) - a[1] * food(a[0]));
  const title = off.length && off[0][1] * food(off[0][0]) >= TITLE_SHARE * total ? off[0][0] : null;
  const variations = [];
  if (heroes[0] && heroes[0] !== std.first) variations.push(`first:${heroes[0]}`);
  if (std.heroes) for (const h of heroes.slice(1)) if (!std.heroes.includes(h)) variations.push(`hero:${h}`);
  for (const [id, n] of off) if (id !== title && n >= (VARIATION_MIN[id] ?? VARIATION_MIN_DEFAULT)) variations.push(`unit:${id}`);
  if (total >= SKIP_MIN_FOOD) for (const id of std.skips) if (!army[id]) variations.push(`skip:${id}`);
  return { title, variations };
}

/**
 * A player's strats: their games grouped by race and by what they add to the
 * race's standard build. Games that stay inside it are one strat ("Standard");
 * a unit outside it that carries the army (Chimaeras, Wind Riders) makes its
 * own. Each game is `{ units, heroes? (pick order), stance?, path?, map? }`
 * (a bare units object also works). Per strat: `title` (that unit, or null for
 * the standard), `variations` in at least half its games, the hero pairs it
 * runs, its usual stance, its maps, and per unit the usual count in games
 * that made any plus how many games did. `main` is the title, else the unit
 * with the most food, for keys and older clients.
 * `tier`: 'go' from a fifth of games; 'pocket' below that when it turns the
 * player's usual stance around (a rush from a player who usually turtles);
 * 'some' otherwise.
 * @returns Array<{ main, race, title, variations, games, of, tier, stance, path, heroes: Array<{ids, games}>,
 *   maps: Array<{name, games}>, units: Array<{id, usual, games}> }>
 */
export function stratsOf(gameRows) {
  const games = [];
  for (const row of gameRows) {
    const g = row && row.units && typeof row.units === 'object' ? row : { units: row };
    const all = Object.entries(g.units || {}).filter(([id, n]) => n > 0 && !WORKERS.has(id) && /^[hoeu][a-z]{3}$/.test(id));
    // The player's own race: units of another race came from a shared or captured building
    const byRace = {};
    for (const [id, n] of all) byRace[id[0]] = (byRace[id[0]] || 0) + n * food(id);
    const race = Object.entries(byRace).sort((a, b) => b[1] - a[1])[0]?.[0];
    const army = all.filter(([id]) => id[0] === race);
    const total = army.reduce((t, [id, n]) => t + n * food(id), 0);
    if (total < STRAT_MIN_FOOD) continue;
    const [main] = army.reduce((best, cur) => (cur[1] * food(cur[0]) > best[1] * food(best[0]) ? cur : best));
    const heroes = (g.heroes || []).slice(0, 3);
    const { title, variations } = standardOf(race, Object.fromEntries(army), heroes);
    games.push({ main, race, title, variations, army: Object.fromEntries(army), heroes, stance: g.stance || null, path: g.path || null, map: mapName(g.map) });
  }
  const of = games.length;
  if (of === 0) return [];
  const usualStance = ranked(games.map((g) => g.stance), 1)[0]?.[0] || null;
  const byKey = {};
  for (const g of games) (byKey[`${g.race}:${g.title || ''}`] ||= []).push(g);
  return Object.values(byKey)
    .filter((g) => g.length >= STRAT_MIN_GAMES)
    .sort((a, b) => b.length - a.length)
    .map((g) => {
      const counts = {};
      for (const x of g) for (const [id, n] of Object.entries(x.army)) (counts[id] ||= []).push(n);
      const units = Object.entries(counts)
        .map(([id, ns]) => ({ id, usual: median(ns), games: ns.length, weight: (ns.reduce((t, n) => t + n, 0) / g.length) * food(id) }))
        .filter((u) => u.weight >= food(u.id))
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 4)
        .map(({ weight, ...u }) => u);
      const stance = ranked(g.map((x) => x.stance), 1)[0]?.[0] || null;
      const path = ranked(g.map((x) => x.path), 1)[0]?.[0] || null;
      // A pocket strat turns the player's usual stance around: a rush from a turtle, or the reverse. Neutral to defensive is a variant
      const flips = stance && usualStance && stance !== usualStance && (stance === 'aggressive' || usualStance === 'aggressive');
      const tier = g.length / of >= STRAT_MIN_SHARE ? 'go' : flips ? 'pocket' : 'some';
      const title = g[0].title;
      return {
        main: title || ranked(g.map((x) => x.main), 1)[0][0], race: g[0].race, title, games: g.length, of, tier, stance, path, units,
        variations: ranked(g.flatMap((x) => x.variations), CHIPS_MAX * 2).filter(([, n]) => n * 2 >= g.length).slice(0, CHIPS_MAX).map(([k]) => k),
        heroes: ranked(g.map((x) => x.heroes.slice(0, 2).join('+')), 2).map(([k, n]) => {
          // The hero most often taken third with this pair, and in how many of its games
          const [third] = ranked(g.filter((x) => x.heroes.slice(0, 2).join('+') === k).map((x) => x.heroes[2]), 1);
          return { ids: k.split('+'), games: n, third: third ? { id: third[0], games: third[1] } : null };
        }),
        maps: ranked(g.map((x) => x.map), 2).filter(([, n]) => n > 1).map(([name, n]) => ({ name, games: n })),
      };
    })
    // Pockets outrank a minor variant of the usual plan
    .sort((a, b) => (a.tier === 'some') - (b.tier === 'some') || b.games - a.games)
    .slice(0, STRAT_MAX);
}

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
 * run (first two heroes, in pick order), the units that make up most of
 * their army (one Archer in every game is 100% of games but a sliver of the
 * army), and how often they expand. Rows are
 * `{ heroes, units_summary, buildings_summary, replay_id?, map_name? }`;
 * `stances` maps replay id to that game's `{ stance, path }`, for pocket strats and names.
 * @returns {{ of: number, heroPairs: Array<{ids: string[], games: number}>,
 *   units: Array<{id: string, games: number, share: number}>, expands: number } | null}
 */
export function buildsOf(rows, stances = null) {
  const pairs = {};
  const thirds = {}; // pair key -> { third hero id: games }
  const units = {}; // id -> games with any
  const trained = {}; // id -> units trained across all games
  let armyTotal = 0;
  const unitRows = [];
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
    const ps = stances?.get(r.replay_id);
    unitRows.push({ units: unitCounts || {}, heroes, stance: ps?.stance || null, path: ps?.path || null, map: r.map_name });
    for (const [id, n] of Object.entries(unitCounts || {})) {
      if (n > 0 && !WORKERS.has(id)) {
        units[id] = (units[id] || 0) + 1;
        trained[id] = (trained[id] || 0) + n;
        armyTotal += n;
      }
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
    // Ranked by share of everything trained; `games` is how many games had any
    units: top(trained, 6).map(([id, n]) => ({ id, games: units[id], share: n / armyTotal })),
    strats: stratsOf(unitRows),
    expands,
  };
}
