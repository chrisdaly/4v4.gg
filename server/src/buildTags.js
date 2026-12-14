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
  fastExpandSec: 240, // new hall before 4:00 (at 5:00, 24 of 60 regulars qualified)
  fastExpandShare: 0.5,
  fastTechUndeadSec: 240, // Undead build the Crypt first, so: Tier 2 before 4:00
  fastTechShare: 0.5,
  raidShare: 0.25, // Raiders (Base raider) or Batriders (Batmaster) a quarter of the army
  raidGames: 0.4, // in 40%+ of games
  fastAirGames: 0.5, // fast tech becomes "Fast air" when air units are in half the games
  expandBySec: 480,
  fastExpandSeen: 0.6, // or: expands in 60%+ of games with a median hall before 4:00
  shredderGames: 0.4, // a Goblin Shredder in 40%+ of games (11% of regulars)
  unpredictableOpeners: 10, // 10+ different openers
  unpredictableTopShare: 0.25, // and none in more than a quarter of games
  chimaeraShare: 0.6,
  chimaeraGames: 0.15,
  rareUnitRaceGames: 0.1, // in under 10% of that race's games
  rareUnitArmyShare: 0.15, // but 15%+ of this player's army
  fastTier3Sec: 360, // Tier 3 before 6:00 (regulars' median is about 7:30)
  fastTier3Share: 0.5,
  minHeroGames: 10,
  tavernGames: 0.2, // a tavern hero first in 20%+ of games
  offMetaRaceShare: 0.1, // a race hero under 10% of that race's openers
  offMetaGames: 0.3, // and this player opens with it in 30%+ of games
  airShare: 0.5, // flyers half the army or more
  airGames: 0.4,
  casterShare: 0.25, // casters a quarter of all units trained
};

// Batriders have their own tag (Batmaster) and count only toward Fast air
const AIR = new Set(['hgry', 'hdhw', 'hgyr', 'ehip', 'ehpr', 'efdr', 'owyv', 'ufro', 'ugar', 'echm']);
const CASTERS = new Set(['hmpr', 'hsor', 'osha', 'odoc', 'ospm', 'edoc', 'edot', 'unec', 'uban']);

const heroStart = (h) => {
  const t = (h.abilityOrder || []).map((a) => a?.time).filter((x) => typeof x === 'number');
  return t.length ? Math.min(...t) : Infinity;
};

/** The hero a player took first in one game, from the stored heroes list. */
export function firstHeroId(heroes) {
  const first = (Array.isArray(heroes) ? heroes : [])
    .filter((h) => h?.id)
    .map((h, i) => ({ id: h.id, start: heroStart(h), i }))
    .sort((a, b) => a.start - b.start || a.i - b.i)[0];
  return first ? first.id : null;
}

/** A game's race, h/o/e/u, from the units trained (workers count), else the hero's prefix. */
export function raceOf(units, hero) {
  const n = { h: 0, o: 0, e: 0, u: 0 };
  for (const [id, c] of Object.entries(units || {})) if (c > 0 && id[0] in n) n[id[0]] += c;
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  if (best[1] > 0) return best[0];
  const p = hero?.[0]?.toLowerCase();
  return p && p in n ? p : null;
}

/** Share of each race's games that open with each hero. Rows are { hero, race }. */
export function heroBaseline(rows) {
  const games = {};
  const by = {};
  for (const { hero, race } of rows) {
    if (!hero || !race) continue;
    games[race] = (games[race] || 0) + 1;
    by[race] = by[race] || {};
    by[race][hero] = (by[race][hero] || 0) + 1;
  }
  const share = {};
  for (const [race, heroes] of Object.entries(by)) {
    share[race] = {};
    for (const [hero, n] of Object.entries(heroes)) share[race][hero] = n / games[race];
  }
  return share;
}

const RAIDERS = { orai: { key: 'base-raider', label: 'Base raider' }, otbr: { key: 'batmaster', label: 'Batmaster' } };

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
 * @param openers  per-game { hero, race }: the hero taken first
 * @param heroShare heroBaseline() over everyone, for "off meta"
 */
export function buildTags({ timed = [], units = [], baseline = {}, openers = [], heroShare = {} }) {
  const tags = [];
  const games = timed.map(milestones);

  const medians = {
    barracks: median(games.map((g) => g.barracks).filter((s) => s != null)),
    tier2: median(games.map((g) => g.tier2).filter((s) => s != null)),
    tier3: median(games.map((g) => g.tier3).filter((s) => s != null)),
    // An expansion is a hall in the opening, the same eight minutes the path and stance read: a hall at
    // 20:00 is a rebuilt main or a late base, not a way of playing (Tunafish: halls in 6 of 25, 1 before 8:00)
    expand: median(games.map((g) => g.expand).filter((s) => s != null && s <= RULES.expandBySec)),
    expandShare: games.length ? games.filter((g) => g.expand != null && g.expand <= RULES.expandBySec).length / games.length : null,
    games: games.length,
  };

  if (games.length >= RULES.minTimedGames) {
    const fastExp = games.filter((g) => g.expand != null && g.expand < RULES.fastExpandSec);
    const expanders = games.filter((g) => g.expand != null);
    const usualFast = expanders.length / games.length >= RULES.fastExpandSeen && median(expanders.map((g) => g.expand)) < RULES.fastExpandSec;
    if (fastExp.length / games.length >= RULES.fastExpandShare || usualFast) {
      tags.push({ key: 'fast-expand', kind: 'fast', label: 'Fast expand', value: median(expanders.map((g) => g.expand)), games: fastExp.length, of: games.length });
    }
    const fastTech = games.filter((g) =>
      g.tier2 != null && (g.undead ? g.tier2 < RULES.fastTechUndeadSec : g.barracks == null || g.tier2 < g.barracks));
    if (fastTech.length / games.length >= RULES.fastTechShare) {
      tags.push({ key: 'fast-tech', kind: 'fast', label: 'Fast tech', value: median(fastTech.map((g) => g.tier2)), games: fastTech.length, of: games.length });
    }
    const fastT3 = games.filter((g) => g.tier3 != null && g.tier3 < RULES.fastTier3Sec);
    if (fastT3.length / games.length >= RULES.fastTier3Share) {
      tags.push({ key: 'fast-t3', kind: 'fast', label: 'Fast Tier 3', value: median(fastT3.map((g) => g.tier3)), games: fastT3.length, of: games.length });
    }
  }

  const opened = openers.filter((o) => o?.hero);
  if (opened.length >= RULES.minHeroGames) {
    const count = (list) => Object.entries(list.reduce((c, o) => ({ ...c, [o.hero]: (c[o.hero] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
    const tavern = opened.filter((o) => o.hero[0] === 'N');
    if (tavern.length / opened.length >= RULES.tavernGames) {
      tags.push({ key: 'tavern', kind: 'rare', label: 'Tavern hero first', heroes: count(tavern).slice(0, 3).map(([id]) => id), games: tavern.length, of: opened.length });
    }
    const ranked = count(opened);
    if (ranked.length >= RULES.unpredictableOpeners && ranked[0][1] / opened.length <= RULES.unpredictableTopShare) {
      tags.push({ key: 'unpredictable', kind: 'rare', label: 'Unpredictable', distinct: ranked.length, topShare: Math.round((ranked[0][1] / opened.length) * 100), of: opened.length });
    }
    const off = opened.filter((o) => o.hero[0] !== 'N' && o.race && heroShare[o.race]?.[o.hero] != null && heroShare[o.race][o.hero] < RULES.offMetaRaceShare);
    const [top] = count(off);
    if (top && top[1] / opened.length >= RULES.offMetaGames) {
      const race = off.find((o) => o.hero === top[0]).race;
      tags.push({ key: `offmeta-${top[0]}`, kind: 'rare', label: 'Off-meta opener', hero: top[0], games: top[1], of: opened.length, raceShare: Math.round(heroShare[race][top[0]] * 100) });
    }
  }

  const armies = units.map(armyOf).filter((a) => a.total > 0);
  if (armies.length >= RULES.minUnitGames) {
    for (const [id, { key, label }] of Object.entries(RAIDERS)) {
      const n = armies.filter((a) => (a.army[id] || 0) / a.total >= RULES.raidShare).length;
      if (n / armies.length >= RULES.raidGames) tags.push({ key, kind: 'lame', label, unit: id, games: n, of: armies.length });
    }
    // Fast tech into flyers reads as Fast air
    const fastTechTag = tags.find((t) => t.key === 'fast-tech');
    const airGames = armies.filter((a) => Object.keys(a.army).some((id) => AIR.has(id) || id === 'otbr')).length;
    if (fastTechTag && airGames / armies.length >= RULES.fastAirGames) {
      Object.assign(fastTechTag, { key: 'fast-air', label: 'Fast air' });
    }
    const shredders = units.filter((u) => u?.ngir > 0 && armyOf(u).total > 0).length;
    if (shredders / armies.length >= RULES.shredderGames) {
      tags.push({ key: 'shredder', kind: 'strat', label: 'Shredder', unit: 'ngir', games: shredders, of: armies.length });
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
    const has = (k) => tags.some((t) => t.key === k);
    const air = armies.filter((a) => Object.entries(a.army).reduce((n, [id, c]) => n + (AIR.has(id) ? c : 0), 0) / a.total >= RULES.airShare).length;
    if (air / armies.length >= RULES.airGames && !has('chimaera')) {
      tags.push({ key: 'air', kind: 'strat', label: 'Air army', games: air, of: armies.length });
    }
    const casters = Object.entries(totals).reduce((n, [id, c]) => n + (CASTERS.has(id) ? c : 0), 0);
    if (all > 0 && casters / all >= RULES.casterShare) {
      tags.push({ key: 'casters', kind: 'strat', label: 'Caster heavy', armyShare: Math.round((casters / all) * 100) });
    }
    if (rare) tags.push({ key: `rare-${rare.id}`, kind: 'rare', label: 'Unusual unit', unit: rare.id, armyShare: Math.round(rare.share * 100), raceShare: Math.round(baseline[rare.id] * 100) });
  }

  return { tags, medians };
}
