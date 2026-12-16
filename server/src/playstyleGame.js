/**
 * Playstyle per game: a path (expand / tech / 1 base) and a stance
 * (aggressive / neutral / defensive), read from the first eight minutes of a
 * player's click log. Sequence entries are { ms, oid }; only entries with an
 * order id (buildings, units, heroes, items, numeric orders) matter here.
 */

const HALLS = ['htow', 'ogre', 'etol', 'unpl'];
const TIER2 = ['hkee', 'ostr', 'etoa', 'unp1'];
const BARRACKS = ['hbar', 'obar', 'eaom', 'usep'];
const SHOPS = ['hvlt', 'ovln', 'eden', 'utom'];
const TOWERS = new Set(['hgtw', 'hctw', 'hatw', 'owtw', 'etrp', 'uzg1', 'uzg2']);
const UPROOT = 'd00c5';

export const RULES = {
  window: 480, // only the first eight minutes count
  // Tier 2 this early is fast for the race (about the fastest fifth of recent games)
  t2Fast: { Orc: 138, Undead: 180, Human: 198, 'Night Elf': 203 },
  t2FastOther: 150,
  expandBy: 300, // a hall by 5:00 is an expand
  // An early race shop is aggression. Undead build the Tomb early every game, so it says nothing.
  shopBy: { Orc: 75, Human: 150, 'Night Elf': 105 },
  huntBy: 180, // Night Elf Hunter's Hall for a hunt build or AP rush
  apBy: 300,
  ghoulsBy: 240,
  // One tower by 2:30 and towers around the expansion are part of the build;
  // two or more other towers make the game defensive
  earlyTowerBy: 150,
  expoCoverBefore: 60,
  expoCoverAfter: 150,
  defensiveTowers: 2,
  aowHomeBy: 240, // an AoW that never uproots by 4:00 stays home
  creepExpandBy: 180, // AoW creep straight into a hall by 3:00
  t3ExpandWithin: 180, // Orc Fortress, then the pocket hall within three minutes (a later hall is just a late expansion)
  proxyRange: 3000, // a tower this close to an enemy start, and closer to it than home, is a tower rush
};

/**
 * Whether a building order went up in an enemy base. ctx is { home: [x, y],
 * enemies: [[x, y], ...] } from the start positions; entries carry x, y only
 * in games parsed since positions were stored.
 */
function inEnemyBase(e, ctx) {
  if (e.x == null || !ctx?.home || !ctx.enemies?.length) return false;
  const d = ([x, y]) => Math.hypot(e.x - x, e.y - y);
  const enemy = Math.min(...ctx.enemies.map(d));
  return enemy <= RULES.proxyRange && enemy < d(ctx.home);
}

/** @returns {{path: string, stance: string, why: string[], ap: boolean} | null} */
export function classifyGame(race, seq, ctx = null) {
  const R = RULES;
  const first = {};
  const count = {};
  const late = {};
  const towerTimes = [];
  const uproots = [];
  let proxyTowers = 0;
  let proxyProtectors = 0;
  let any = false;
  for (const e of seq || []) {
    if (!e?.oid) continue;
    any = true;
    const s = Math.floor(e.ms / 1000);
    if (s > R.window) {
      if (!(e.oid in late)) late[e.oid] = s;
      continue;
    }
    if (!(e.oid in first)) first[e.oid] = s;
    count[e.oid] = (count[e.oid] || 0) + 1;
    if (TOWERS.has(e.oid)) {
      if (inEnemyBase(e, ctx)) {
        proxyTowers += 1;
        if (e.oid === 'etrp') proxyProtectors += 1;
      } else towerTimes.push(s);
    }
    if (e.oid === UPROOT) uproots.push(s);
  }
  if (!any) return null;
  const minOf = (ids) => {
    const t = ids.filter((i) => i in first).map((i) => first[i]);
    return t.length ? Math.min(...t) : null;
  };
  const has = (id) => id in first;
  const at = (id) => (id in first ? first[id] : Infinity);
  const undead = race === 'Undead';
  const elf = race === 'Night Elf';

  // An Elf's etol under 0:30 is an uproot-and-rebuild of the start tree, not an expansion
  const halls = HALLS.filter((i) => i in first && first[i] >= 30).map((i) => first[i]);
  const exp = halls.length ? Math.min(...halls) : null;
  const t2 = minOf(TIER2);
  const rax = minOf(BARRACKS);
  const shop = minOf(SHOPS);

  // Tier 2 very early for the race, or before barracks (Undead always open Crypt, so only the clock counts)
  const fastTech = t2 != null && (t2 <= (R.t2Fast[race] ?? R.t2FastOther) || (!undead && (rax == null || t2 < rax)));
  const fort = first.ofrt;
  const hallAfter = [first.ogre, late.ogre].filter((v) => v != null && fort != null && v > fort);
  const t3Expand = race === 'Orc' && fort != null && hallAfter.length > 0 && Math.min(...hallAfter) - fort <= R.t3ExpandWithin;

  let path = '1 base';
  if (t3Expand || (exp != null && (exp <= R.expandBy || t2 == null || exp < t2))) path = 'expand';
  else if (fastTech) path = 'tech';

  const hunt = elf && at('edob') <= R.huntBy && has('esen');
  // Protectors in an enemy base are an AP rush whenever they go up; without positions, fall back to an early Hunter's Hall and two Protectors
  const ap = elf && (proxyProtectors > 0 || (at('edob') <= R.huntBy && (count.etrp || 0) >= 2 && at('etrp') <= R.apBy));
  const towerRush = proxyTowers > 0;
  // Ghouls by 4:00 with no skull and no expansion: a ghoul push, whichever hero leads it
  const ghoulRush = undead && at('ugho') <= R.ghoulsBy && !has('skul') && exp == null;
  const earlyShop = shop != null && race in R.shopBy && shop <= R.shopBy[race];

  towerTimes.sort((a, b) => a - b);
  let excused = 0;
  let towers = 0;
  for (const s of towerTimes) {
    if (excused === 0 && s <= R.earlyTowerBy) excused += 1;
    else if (exp != null && s >= exp - R.expoCoverBefore && s <= exp + R.expoCoverAfter) excused += 1;
    else towers += 1;
  }
  // An AoW that never uproots to creep stays home as defence, also while the Keeper takes the expansion
  const aowHome = elf && at('eaom') <= 60 && !uproots.some((s) => s <= R.aowHomeBy);
  // Fast tech behind a tower, or walled in on one base: teching safely, not pressure
  const towerFirst = fastTech && towerTimes.some((s) => s < t2);
  const walled = exp == null && towerTimes.length >= 2;
  const defensiveTech = fastTech && (towerFirst || walled);
  // Night Elf aggressive expand: Tree of Life before any other building, or AoW creep straight into a hall
  const elfFirst = minOf(['eaom', 'emow', 'eate', 'edob', 'eden']);
  const treeFirst = elf && exp != null && exp < (elfFirst ?? Infinity);
  const creepExpand = elf && exp != null && exp <= R.creepExpandBy && uproots.some((s) => s < exp);

  let stance = 'neutral';
  // Teching on top of an early expansion is greed, not pressure
  const pressureTech = fastTech && !(exp != null && exp < t2);
  if (defensiveTech) stance = 'defensive';
  else if (pressureTech || treeFirst || creepExpand || earlyShop || hunt || ap || towerRush || ghoulRush) stance = 'aggressive';
  else if (towers >= R.defensiveTowers || aowHome) stance = 'defensive';

  const why = [
    ['tree-first', treeFirst], ['creep-expand', creepExpand], ['tower-before-tech', towerFirst],
    ['walled', walled], ['fast-tech', fastTech], ['early-shop', earlyShop], ['hunt', hunt],
    ['ap-rush', ap], ['tower-rush', towerRush], ['ghoul-rush', ghoulRush], ['towers', towers >= R.defensiveTowers], ['aow-home', aowHome],
    ['t3-expand', t3Expand],
  ].filter(([, on]) => on).map(([k]) => k);
  return { path, stance, why, ap };
}

const PATHS = ['expand', 'tech', '1 base'];
const STANCES = ['aggressive', 'neutral', 'defensive'];
const PX = { expand: -1, '1 base': 0, tech: 1 };
const SY = { aggressive: 1, neutral: 0, defensive: -1 };
// Below this many games on the main race the sheet is too thin to read
export const SHEET_MIN_GAMES = 4;
// A player whose most played race is under this share of their games plays Random: count every race
const RANDOM_SHARE = 0.5;

/**
 * Which side of the team a player started on, from the start gold mines:
 * the half of each team nearest an enemy start is outside. starts are
 * [{ id, team, xy }]; returns { id: 'inside' | 'outside' }.
 */
export function spawnSides(starts) {
  const out = {};
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const team of new Set(starts.map((s) => s.team))) {
    const mates = starts.filter((s) => s.team === team);
    const enemies = starts.filter((s) => s.team !== team);
    if (mates.length < 2 || enemies.length === 0) continue;
    const near = (s) => Math.min(...enemies.map((e) => d(s.xy, e.xy)));
    [...mates].sort((a, b) => near(a) - near(b)).forEach((s, i) => { out[s.id] = i < mates.length / 2 ? 'outside' : 'inside'; });
  }
  return out;
}

function topCell(games) {
  const c = {};
  for (const g of games) {
    const k = `${g.playstyle.stance}|${g.playstyle.path}`;
    c[k] = (c[k] || 0) + 1;
  }
  const [k, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0] || [];
  if (!k) return null;
  const [stance, path] = k.split('|');
  return { stance, path, games: n };
}

function pathCounts(games) {
  const c = Object.fromEntries(PATHS.map((p) => [p, 0]));
  for (const g of games) c[g.playstyle.path] += 1;
  return c;
}

/**
 * A player's sheet from their recent games, newest first: only games on their
 * most played race, counted by path and stance, with the average position
 * (x: expand -1 to tech 1, y: defensive -1 to aggressive 1) and the rare AP
 * rushes as a surprise. Rows are { race, playstyle: {path, stance, ap}, replayId, map }.
 */
export function playstyleSheet(rows, limit = 30) {
  const games = rows.filter((r) => r.playstyle && r.race);
  if (games.length === 0) return null;
  const byRace = {};
  for (const g of games) byRace[g.race] = (byRace[g.race] || 0) + 1;
  const [topRace, raceGames] = Object.entries(byRace).sort((a, b) => b[1] - a[1])[0];
  const random = raceGames / games.length < RANDOM_SHARE;
  const race = random ? 'Random' : topRace;
  const main = (random ? games : games.filter((g) => g.race === race)).slice(0, limit);
  const cells = {};
  let x = 0;
  let y = 0;
  for (const g of main) {
    const { path, stance } = g.playstyle;
    const k = `${stance}|${path}`;
    cells[k] = (cells[k] || 0) + 1;
    x += PX[path];
    y += SY[stance];
  }
  const n = main.length;
  const ap = main.filter((g) => g.playstyle.ap);
  return {
    race,
    raceShare: raceGames / games.length,
    games: n,
    cells: STANCES.flatMap((stance) => PATHS.map((path) => ({ stance, path, games: cells[`${stance}|${path}`] || 0 }))),
    avg: { x: x / n, y: y / n },
    // Games by spawn side, where the start positions are known
    sides: Object.fromEntries(['inside', 'outside'].map((side) => {
      const g = main.filter((x) => x.playstyle.side === side);
      return [side, { games: g.length, paths: pathCounts(g), top: topCell(g) }];
    })),
    // Every race with enough recent games, apart: a player who plays Orc and
    // Human, or a Random player, gets one point per race actually played
    races: Object.entries(byRace)
      .filter(([, n]) => n >= SHEET_MIN_GAMES)
      .sort((a, b) => b[1] - a[1])
      .map(([r]) => {
        const rg = games.filter((g) => g.race === r).slice(0, limit);
        const c = {};
        for (const g of rg) {
          const k = `${g.playstyle.stance}|${g.playstyle.path}`;
          c[k] = (c[k] || 0) + 1;
        }
        return { race: r, games: rg.length, cells: STANCES.flatMap((stance) => PATHS.map((path) => ({ stance, path, games: c[`${stance}|${path}`] || 0 }))) };
      }),
    surprise: ap.length > 0 && ap.length / n <= 0.25 ? { kind: 'ap-rush', games: ap.length, maps: [...new Set(ap.map((g) => g.map).filter(Boolean))] } : null,
  };
}
