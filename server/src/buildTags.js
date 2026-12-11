/**
 * Build timings and build tags.
 *
 * Timings come from the click log's build orders (an action whose order id is
 * a building), first time each building was ordered. Since the November 2026
 * parser fix every stored game has them, so old games are read without a
 * re-download. Tags describe only what stands out: a standard build gets none.
 */

const HALLS = ['htow', 'ogre', 'etol', 'unpl']; // a new one is an expansion
const TIER2 = ['hkee', 'ostr', 'etoa', 'unp1'];
const TIER3 = ['hcas', 'ofrt', 'etoe', 'unp2'];
const BARRACKS = ['hbar', 'obar', 'eaom', 'usep'];
const WORKERS = new Set(['hpea', 'opeo', 'uaco', 'ewsp']);

// Every building and hall upgrade of the four races. Only these are kept from
// the click log: units, items and research share the order-id field.
export const BUILDINGS = new Set([
  ...HALLS, ...TIER2, ...TIER3, ...BARRACKS,
  // Human
  'halt', 'hhou', 'hlum', 'hbla', 'hwtw', 'hgtw', 'hctw', 'hatw', 'hars', 'harm', 'hgra', 'hvlt',
  // Orc
  'oalt', 'otrb', 'ofor', 'ovln', 'osld', 'obea', 'otto', 'owtw',
  // Night Elf
  'eate', 'emow', 'eaoe', 'eaow', 'edob', 'edos', 'etrp', 'eden',
  // Undead
  'uaod', 'uzig', 'uzg1', 'uzg2', 'ugrv', 'utom', 'uslh', 'utod', 'ubon', 'usap', 'ugol',
]);

/** First time, in whole seconds, each building was ordered. Sequence entries are { ms, oid }. */
export function buildTimings(seq) {
  const first = {};
  for (const e of seq || []) {
    if (e?.oid && BUILDINGS.has(e.oid) && !(e.oid in first)) first[e.oid] = Math.round(e.ms / 1000);
  }
  return first;
}

const firstOf = (t, ids) => {
  const times = ids.map((id) => t[id]).filter((s) => typeof s === 'number');
  return times.length ? Math.min(...times) : null;
};

/** The milestones one game's timings describe. Undead are told apart by their Crypt-first opening. */
export function milestones(t) {
  return {
    undead: 'usep' in t || 'unpl' in t || 'uaod' in t,
    barracks: firstOf(t, BARRACKS),
    tier2: firstOf(t, TIER2),
    tier3: firstOf(t, TIER3),
    expand: firstOf(t, HALLS),
  };
}

const median = (xs) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// Thresholds. A tag needs this many games behind it, and a share of them.
export const RULES = {
  minTimedGames: 5,
  minUnitGames: 10,
  fastExpandSec: 300, // new hall before 5:00
  fastExpandShare: 0.5,
  fastTechUndeadSec: 240, // Undead build the Crypt first, so: Tier 2 before 4:00
  fastTechShare: 0.5,
  massShare: 0.5, // Raiders or Batriders half the army or more
  massGames: 0.4,
  chimaeraShare: 0.6,
  chimaeraGames: 0.15,
  rareUnitRaceGames: 0.1, // in under 10% of that race's games
  rareUnitArmyShare: 0.15, // but 15%+ of this player's army
};

const MASS_UNITS = { orai: 'Raiders', otbr: 'Batriders' };

function armyOf(units) {
  const army = {};
  let total = 0;
  for (const [id, n] of Object.entries(units || {})) {
    if (n > 0 && !WORKERS.has(id) && /^[hoeu]/.test(id)) {
      army[id] = n;
      total += n;
    }
  }
  return { army, total };
}

/**
 * How common each unit is in its race's games: share of games with any unit
 * of that race (h/o/e/u prefix) that include it. `unitRows` are units objects.
 */
export function unitBaseline(unitRows) {
  const raceGames = { h: 0, o: 0, e: 0, u: 0 };
  const has = {};
  for (const units of unitRows) {
    const { army } = armyOf(units);
    const races = new Set(Object.keys(army).map((id) => id[0]));
    for (const r of races) raceGames[r] += 1;
    for (const id of Object.keys(army)) has[id] = (has[id] || 0) + 1;
  }
  const share = {};
  for (const [id, n] of Object.entries(has)) share[id] = raceGames[id[0]] ? n / raceGames[id[0]] : 0;
  return share;
}

/**
 * Tags and median timings for one player.
 * @param timed   per-game building timings, newest first
 * @param units   per-game units-trained summaries, newest first
 * @param baseline unitBaseline() over everyone, for "unusual"
 */
export function buildTags({ timed = [], units = [], baseline = {} }) {
  const tags = [];
  const games = timed.map(milestones);

  const medians = {
    barracks: median(games.map((g) => g.barracks).filter((s) => s != null)),
    tier2: median(games.map((g) => g.tier2).filter((s) => s != null)),
    tier3: median(games.map((g) => g.tier3).filter((s) => s != null)),
    expand: median(games.map((g) => g.expand).filter((s) => s != null)),
    expandShare: games.length ? games.filter((g) => g.expand != null).length / games.length : null,
    games: games.length,
  };

  if (games.length >= RULES.minTimedGames) {
    const fastExp = games.filter((g) => g.expand != null && g.expand < RULES.fastExpandSec);
    if (fastExp.length / games.length >= RULES.fastExpandShare) {
      tags.push({ key: 'fast-expand', kind: 'fast', label: 'Fast expand', value: median(fastExp.map((g) => g.expand)), games: fastExp.length, of: games.length });
    }
    const fastTech = games.filter((g) =>
      g.tier2 != null && (g.undead ? g.tier2 < RULES.fastTechUndeadSec : g.barracks == null || g.tier2 < g.barracks));
    if (fastTech.length / games.length >= RULES.fastTechShare) {
      tags.push({ key: 'fast-tech', kind: 'fast', label: 'Fast tech', value: median(fastTech.map((g) => g.tier2)), games: fastTech.length, of: games.length });
    }
  }

  const armies = units.map(armyOf).filter((a) => a.total > 0);
  if (armies.length >= RULES.minUnitGames) {
    for (const [id, name] of Object.entries(MASS_UNITS)) {
      const n = armies.filter((a) => (a.army[id] || 0) / a.total >= RULES.massShare).length;
      if (n / armies.length >= RULES.massGames) tags.push({ key: `mass-${id}`, kind: 'lame', label: `Mass ${name}`, unit: id, games: n, of: armies.length });
    }
    const chim = armies.filter((a) => (a.army.echm || 0) / a.total >= RULES.chimaeraShare).length;
    if (chim / armies.length >= RULES.chimaeraGames) {
      tags.push({ key: 'chimaera', kind: 'strat', label: 'Chimaera rush', unit: 'echm', games: chim, of: armies.length });
    }
    const totals = {};
    let all = 0;
    for (const a of armies) for (const [id, n] of Object.entries(a.army)) { totals[id] = (totals[id] || 0) + n; all += n; }
    const rare = Object.entries(totals)
      .map(([id, n]) => ({ id, share: n / all }))
      .filter((u) => baseline[u.id] != null && baseline[u.id] < RULES.rareUnitRaceGames && u.share >= RULES.rareUnitArmyShare)
      .sort((a, b) => b.share - a.share)[0];
    if (rare) tags.push({ key: `rare-${rare.id}`, kind: 'rare', label: 'Unusual unit', unit: rare.id, armyShare: Math.round(rare.share * 100), raceShare: Math.round(baseline[rare.id] * 100) });
  }

  return { tags, medians };
}
