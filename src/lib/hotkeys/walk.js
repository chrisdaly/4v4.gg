/**
 * The order the /hotkeys walk goes through a race: the shared commands
 * first, then each building followed by what it trains, then the rest.
 * Neutrals walk through what the 4v4 pool actually has: tavern, mercenaries
 * and the creeps you could Charm or Dominate, most common first.
 */
import { data } from "./model";
import { techTree, neutralTree, families } from "./techtree";
import mapNeutrals from "./mapNeutrals.json";

/** Commands with one entry in CustomKeys for every unit that has them. */
export const COMMON = [
  "cmdmove", "cmdstop", "cmdholdpos", "cmdattack", "cmdpatrol",
  "cmdselectskill", "cmdcancel", "cmdrally", "cmdattackground", "cmdcancelbuild",
  // Hide: Shadowmeld on Archers, Huntresses, Wardens, Rogues..., and the
  // Cloak of Shadows' own copy. One key each, wherever it shows up.
  "ashm", "aihm",
];
export const COMMON_SET = new Set(COMMON);
export const COMMON_STEP = "common";
/** A unit that has each common command, for reading and editing it. */
export const COMMON_OWNER = {
  cmdselectskill: "hamg", cmdcancel: "hamg", cmdrally: "htow", cmdattackground: "hmtm", cmdcancelbuild: "htow",
  ashm: "earc", aihm: "clsd",
};
export const COMMON_NAMES = {
  cmdmove: "Move", cmdstop: "Stop", cmdholdpos: "Hold Position", cmdattack: "Attack", cmdpatrol: "Patrol",
  cmdselectskill: "Hero Abilities", cmdcancel: "Cancel (menus)", cmdrally: "Set Rally Point",
  cmdattackground: "Attack Ground", cmdcancelbuild: "Cancel (buildings)",
  ashm: "Hide (Shadowmeld)", aihm: "Hide (Cloak of Shadows)",
};
export const commonOwner = (id) => COMMON_OWNER[id] || "hfoo";

const own = (id) => {
  const u = data.units[id];
  return Boolean(u && (u.commands?.length || u.build));
};

const maps = mapNeutrals.maps;
export const poolSize = maps.length;

function push(out, seen, chapter, icon, ids, extra = () => ({})) {
  const fresh = ids.filter((id) => data.units[id] && !seen.has(id));
  fresh.forEach((id, i) => {
    seen.add(id);
    out.push({ id, chapter, icon, index: i + 1, of: fresh.length, ...extra(id) });
  });
}

function raceSteps(race) {
  const t = techTree(race);
  if (!t) return [];
  const out = [];
  const seen = new Set();
  const forms = (id) => ({ forms: t.forms[id] || [], levels: t.levels[id] || [] });
  for (const r of t.rows) {
    const name = data.units[r.chain[0]].name;
    const tiers = r.chain.length > 1 ? new Set(r.chain) : new Set();
    push(out, seen, name, r.chain[0], [...r.chain, ...r.trains], (id) => ({ ...forms(id), tier: tiers.has(id) }));
  }
  if (t.support.length) push(out, seen, "Also builds", t.support[0], t.support, forms);
  if (t.others.length) push(out, seen, "Summons and more", t.others[0], t.others, forms);
  return out;
}

const mapCount = (test) => maps.filter(test).length;

function neutralSteps() {
  const out = [];
  const seen = new Set();
  const buildings = [...new Set(maps.flatMap((m) => m.buildings))];
  const sells = (b) => (data.units[b]?.commands || []).map(([c]) => c).filter(own);
  const isCamp = (b) => data.units[b]?.name === "Mercenary Camp";
  const onMaps = (id) => ({ maps: mapCount((m) => m.buildings.some((b) => sells(b).includes(id)) || m.buildings.includes(id)) });

  if (buildings.includes("ntav")) push(out, seen, "Tavern", "ntav", ["ntav", ...sells("ntav")], onMaps);

  const mercs = [...new Set(buildings.filter(isCamp).flatMap(sells))];
  const mercMaps = (id) => mapCount((m) => m.buildings.some((b) => isCamp(b) && sells(b).includes(id)));
  mercs.sort((a, b) => mercMaps(b) - mercMaps(a) || data.units[a].name.localeCompare(data.units[b].name));
  // the camps first: their cards are the hire keys, most common camp first
  const camps = buildings.filter(isCamp)
    .sort((a, b) => mapCount((m) => m.buildings.includes(b)) - mapCount((m) => m.buildings.includes(a)));
  push(out, seen, "Mercenaries", camps[0] || mercs[0], [...camps, ...mercs], (id) => ({ maps: isCamp(id) ? onMaps(id).maps : mercMaps(id) }));

  for (const b of buildings.filter((x) => !isCamp(x) && x !== "ntav" && sells(x).length)) {
    push(out, seen, data.units[b].name, b, [b, ...sells(b)], onMaps);
  }
  // shops sell items, not units: their cards are the buy keys
  // (the Marketplace's only button is its item-cycle, so it is left out)
  const shops = buildings.filter((x) => !isCamp(x) && x !== "ntav" && x !== "nmrk" && !sells(x).length && data.units[x].commands?.length);
  if (shops.length) push(out, seen, "Shops", shops[0], shops, onMaps);

  const creepMaps = (id) => mapCount((m) => m.creeps?.includes(id));
  const creeps = [...new Set(maps.flatMap((m) => m.creeps || []))]
    .filter((id) => own(id) && data.units[id].type !== 2);
  creeps.sort((a, b) => creepMaps(b) - creepMaps(a) || data.units[a].name.localeCompare(data.units[b].name));
  push(out, seen, "Creeps to charm", creeps[0], creeps, (id) => ({ maps: creepMaps(id) }));

  // tavern heroes' summons and upgrades fold by name like a race's do
  const fam = families(neutralTree(null).others.filter((id) => !seen.has(id)), [...seen]);
  const extra = (id) => ({ forms: fam.forms[id] || [], levels: fam.levels[id] || [] });
  for (const st of out) Object.assign(st, extra(st.id));
  if (fam.others.length) push(out, seen, "Summons", fam.others[0], fam.others, extra);
  return out;
}

const cache = {};
/** Every stop for a race. "general" is the one stop for the shared commands. */
export function walkSteps(race) {
  if (!cache[race]) {
    if (race === "general") cache[race] = [{ id: COMMON_STEP, chapter: "Every unit", icon: "cmdmove", index: 1, of: 1 }];
    else cache[race] = race === "neutral" ? neutralSteps() : raceSteps(race);
  }
  return cache[race];
}
