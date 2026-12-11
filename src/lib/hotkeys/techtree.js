/**
 * Tech trees built from the command data: the worker's build card gives the
 * buildings, each building's commands give what it trains and what it
 * upgrades into (Town Hall > Keep > Castle). Anything in the race's unit
 * list the tree does not reach (summons, Militia, morphs) goes in `others`,
 * so every unit stays one click away.
 */
import { data, BUILDING, TOWER } from "./model";
import { tree } from "./pool";
import mapNeutrals from "./mapNeutrals.json";

const isBuilding = (id) => [BUILDING, TOWER].includes(data.units[id]?.type);
const own = (id) => {
  const u = data.units[id];
  return Boolean(u && (u.commands?.length || u.build));
};

function ids(items, out = []) {
  for (const i of items) {
    if (i.id) out.push(i.id);
    if (i.children) ids(i.children, out);
  }
  return out;
}

/** Upgrade chain from a building: [htow, hkee, hcas]. */
function tiers(id, seen = new Set()) {
  const chain = [id];
  seen.add(id);
  const ups = (data.units[id]?.commands || [])
    .map(([c]) => c)
    .filter((c) => isBuilding(c) && !seen.has(c) && data.units[c].race === data.units[id].race);
  // one upgrade = a tier (Town Hall > Keep); several = branches (Scout Tower's three
  // towers), which stay in the row as things it turns into
  if (ups.length === 1) chain.push(...tiers(ups[0], seen));
  return chain;
}

function trainsOf(chain) {
  const out = [];
  for (const b of chain) {
    for (const [c] of data.units[b]?.commands || []) {
      if (data.units[c] && !chain.includes(c) && !out.includes(c)) out.push(c);
    }
  }
  return out;
}

export function techTree(race) {
  const melee = tree[race]?.filter((g) => g.heading !== "Campaign") || [];
  const listed = ids(melee.flatMap((g) => g.items));
  const worker = listed.find((id) => data.units[id]?.build);
  if (!worker) return null;
  const builds = (data.units[data.units[worker].build]?.commands || [])
    .map(([c]) => c)
    .filter(isBuilding);

  const rows = [];
  const support = [];
  const covered = new Set([worker]);
  for (const b of builds) {
    const chain = tiers(b);
    const trains = trainsOf(chain);
    chain.forEach((c) => covered.add(c));
    trains.forEach((c) => covered.add(c));
    if (trains.length) rows.push({ building: b, chain, trains });
    else support.push(...chain);
  }
  const folded = [];
  // "Barracks (with Berserkers)" is the Barracks after an upgrade: fold what
  // it trains into the Barracks row instead of listing it as its own building
  for (const id of listed) {
    const base = id.includes("_") && id.split("_")[0];
    const row = base && rows.find((r) => r.chain.includes(base));
    if (!row || !isBuilding(id)) continue;
    covered.add(id);
    folded.push(id);
    for (const c of trainsOf([id])) {
      if (!row.trains.includes(c) && !row.chain.includes(c)) row.trains.push(c);
      covered.add(c);
    }
  }
  // A form or level of a unit already shown (Gargoyle (Stone Form), Carrion
  // Beetle (Level 3)) goes with it. Forms keep their own ability entries in
  // CustomKeys (Bear Form's Roar is ara2, not aroa), so they become an extra
  // card on the base unit's stop; one with nothing new folds away entirely.
  const shown = [worker, ...rows.flatMap((r) => [...r.chain, ...r.trains]), ...support];
  const cmdsOf = (id) => (data.units[id].commands || []).map(([c]) => c);
  const others = [];
  const forms = {};
  for (const id of new Set(listed)) {
    if (covered.has(id) || !own(id)) continue;
    const same = [...shown, ...others].filter((o) => o !== id && data.units[o]?.name === data.units[id].name);
    if (!same.length) { others.push(id); continue; }
    folded.push(id);
    const theirs = new Set(same.flatMap(cmdsOf));
    if (!cmdsOf(id).every((c) => theirs.has(c))) (forms[same[0]] ||= []).push(id);
  }
  return { worker, rows, support, others, folded, forms };
}

/* ---------- neutrals: a tree per map ---------- */

export const poolMaps = mapNeutrals.maps;

const SHOPS = new Set(["ngme", "nmrk"]);

/**
 * Neutral buildings on one pool map (or all of them), each with what it
 * hires. Shops sell items, not units, so they sit in `support`.
 */
export function neutralTree(mapId) {
  const maps = mapId ? poolMaps.filter((m) => m.id === mapId) : poolMaps;
  const buildings = [...new Set(maps.flatMap((m) => m.buildings))];
  const order = (b) => (b === "ntav" ? 0 : b === "ngad" ? 1 : b.startsWith("ndr") ? 3 : 2);
  buildings.sort((a, b) => order(a) - order(b) || (data.units[a].suffix || "").localeCompare(data.units[b].suffix || ""));
  const rows = [];
  const support = [];
  for (const b of buildings) {
    if (SHOPS.has(b)) { support.push(b); continue; }
    const trains = (data.units[b].commands || []).map(([c]) => c).filter(own);
    if (trains.length) rows.push({ building: b, chain: [b], trains });
    else support.push(b);
  }
  const listed = ids(tree.neutral.find((g) => g.heading === "Neutral Passive").items);
  const covered = new Set([...rows.flatMap((r) => [r.building, ...r.trains]), ...support]);
  // tavern heroes' summons (Bear, Hawk...) stay reachable
  const others = [...new Set(listed)].filter((id) => !covered.has(id) && own(id) && !isBuilding(id) && data.units[id].type !== 7);
  return { worker: null, rows, support, others };
}

/** Units sharing a building with this one: the console's "same building" strip. */
export function siblingsOf(t, unitId) {
  const row = t?.rows.find((r) => r.trains.includes(unitId) || r.chain.includes(unitId));
  return row ? row.trains : [];
}
