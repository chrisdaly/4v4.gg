import React from "react";
import { HERO_IMAGES, SHORT_NAMES, getUnitImage } from "../replay-lab/PlaystyleReport";

const pct = (n, of) => `${Math.round((n / of) * 100)}%`;
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

// Names for the build-order strip. Ids not listed fall back to the id.
const BUILDING_NAMES = {
  htow: "Town Hall", hkee: "Keep", hcas: "Castle", halt: "Altar", hbar: "Barracks", hbla: "Blacksmith",
  hars: "Sanctum", hlum: "Lumber Mill", hwtw: "Scout Tower", hatw: "Arcane Tower", hgtw: "Guard Tower",
  hctw: "Cannon Tower", harm: "Workshop", hgra: "Aviary", hvlt: "Vault", hhou: "Farm",
  ogre: "Great Hall", ostr: "Stronghold", ofrt: "Fortress", oalt: "Altar", obar: "Barracks", ofor: "War Mill",
  osld: "Spirit Lodge", obea: "Beastiary", otrb: "Burrow", otto: "Tauren Totem", owtw: "Watch Tower", ovln: "Voodoo Lounge",
  etol: "Tree of Life", etoa: "Tree of Ages", etoe: "Tree of Eternity", eate: "Altar", eaom: "Ancient of War",
  eaow: "Ancient of Wind", eaoe: "Ancient of Lore", edob: "Hunter's Hall", emow: "Moon Well", etrp: "Protector",
  eden: "Wonders", edos: "Chimaera Roost",
  unpl: "Necropolis", unp1: "Halls of the Dead", unp2: "Black Citadel", uaod: "Altar", usep: "Crypt",
  ugrv: "Graveyard", utod: "Temple", uslh: "Slaughterhouse", ubon: "Boneyard", utom: "Tomb", uzig: "Ziggurat",
  uzg1: "Spirit Tower", uzg2: "Nerubian Tower", ugol: "Haunted Mine", usap: "Sacrificial Pit",
};
// Plural names for tag units; anything else uses the short name
const UNIT_PLURALS = { orai: "Raiders", otbr: "Batriders", unec: "Necromancers", umtw: "Meat Wagons", uban: "Banshees", ugar: "Gargoyles", uabo: "Abominations",
  hmpr: "Priests", hsor: "Sorceresses", hspt: "Spell Breakers", hmtm: "Mortar Teams", hsie: "Siege Engines", hgry: "Gryphon Riders",
  hdhw: "Dragonhawks", odoc: "Witch Doctors", ospm: "Spirit Walkers", ocat: "Demolishers", owyv: "Wind Riders", otau: "Tauren",
  edry: "Dryads", edoc: "Druids of the Claw", edot: "Druids of the Talon", efdr: "Faerie Dragons", emtg: "Mountain Giants", ebal: "Glaive Throwers" };

const HERO_NAMES = {
  Hamg: "Archmage", Hmkg: "Mountain King", Hpal: "Paladin", Hblm: "Blood Mage",
  Obla: "Blademaster", Ofar: "Far Seer", Otch: "Tauren Chieftain", Oshd: "Shadow Hunter",
  Ekee: "Keeper", Edem: "Demon Hunter", Ewar: "Warden", Emoo: "Priestess",
  Udea: "Death Knight", Ulic: "Lich", Udre: "Dreadlord", Ucrl: "Crypt Lord",
  Nalc: "Alchemist", Nbrn: "Dark Ranger", Nbst: "Beastmaster", Nfir: "Firelord", Nngs: "Naga",
  Npbm: "Brewmaster", Nplh: "Pit Lord", Ntin: "Tinker",
};
const heroName = (id) => HERO_NAMES[id] || SHORT_NAMES[id] || id;

// A tag, as the relay sends it, in words
function tagText(t) {
  if (t.key === "tavern") return { heroes: t.heroes, text: "Tavern first", sub: `${t.games} of ${t.of} games`, title: `Opens with ${t.heroes.map(heroName).join(", ")}` };
  if (t.key.startsWith("offmeta-")) return { heroes: [t.hero], text: `${heroName(t.hero)} first`, sub: `${t.games} of ${t.of} games`, title: `Off meta: ${t.raceShare}% of that race's games open with it ladder-wide` };
  if (t.key === "fast-t3") return { text: "Fast Tier 3", sub: mmss(t.value), title: `Tier 3 before 6:00 in ${t.games} of ${t.of} games` };
  if (t.key === "base-raider") return { text: "Base raider", sub: `${t.games} of ${t.of} games`, title: "Raiders a quarter or more of the army" };
  if (t.key === "batmaster") return { text: "Batmaster", sub: `${t.games} of ${t.of} games`, title: "Batriders a quarter or more of the army" };
  if (t.key === "fast-air") return { text: "Fast air", sub: `Tier 2 ${mmss(t.value)}`, title: `Fast tech into flyers: Tier 2 before barracks in ${t.games} of ${t.of} games` };
  if (t.key === "shredder") return { text: "Shredder", sub: `${t.games} of ${t.of} games`, title: "Goblin Shredder for wood: a macro habit that backs an expansion" };
  if (t.key === "unpredictable") return { text: "Unpredictable", sub: `${t.distinct} openers`, title: `No opener in more than ${t.topShare}% of games` };
  if (t.key === "casters") return { text: "Caster heavy", sub: `${t.armyShare}% of army`, title: "Priests, Sorceresses, Shamans, Druids, Necromancers and the like" };
  if (t.key === "fast-expand") return { text: "Fast expand", sub: mmss(t.value), title: `Expands before 4:00 in ${t.games} of ${t.of} games` };
  if (t.key === "fast-tech") return { text: "Fast tech", sub: `Tier 2 ${mmss(t.value)}`, title: `Tier 2 before barracks in ${t.games} of ${t.of} games` };
  if (t.kind === "rare") return { text: UNIT_PLURALS[t.unit] || name(t.unit), sub: `${t.armyShare}% of army`, title: `In ${t.raceShare}% of that race's games ladder-wide` };
  return { text: t.label, sub: `${t.games} of ${t.of} games`, title: null };
}

export function BuildTags({ tags }) {
  if (!tags?.length) return null;
  return (
    <span className="pbd-tags">
      {tags.map((t) => {
        const { text, sub, title, heroes } = tagText(t);
        return (
          <span key={t.key} className="pbd-tag" data-kind={t.kind} title={title || undefined}>
            {heroes?.map((id) => heroImg(id) && <img key={id} src={heroImg(id)} alt="" />)}
            <b>{text}</b> {sub}
          </span>
        );
      })}
    </span>
  );
}

// Median timings on a 0-10 minute line, the first four minutes shaded
const AXIS = 600;
function Timeline({ timings }) {
  const marks = [
    ["Rax", "Barracks", timings.barracks],
    ["T2", "Tier 2", timings.tier2],
    ["Exp", "Expansion", timings.expand],
    ["T3", "Tier 3", timings.tier3],
  ].filter(([, , s]) => s != null && s <= AXIS * 1.5);
  if (marks.length === 0) return null;
  const pos = (s) => Math.max(3, Math.min(97, (s / AXIS) * 100));
  // Markers closer than this share a row badly: the later one drops below
  const MIN_GAP = 16;
  const placed = [...marks].sort((a, b) => a[2] - b[2]).map((m, i, all) => ({ m, lane: 0 }));
  for (let i = 1; i < placed.length; i++) {
    const prev = placed.slice(0, i).reverse().find((p) => p.lane === 0);
    if (prev && pos(placed[i].m[2]) - pos(prev.m[2]) < MIN_GAP) placed[i].lane = 1;
  }
  const twoLanes = placed.some((p) => p.lane === 1);
  return (
    <span className="pbd-line" data-lanes={twoLanes ? "2" : "1"} role="img" aria-label={marks.map(([, n, s]) => `${n} ${mmss(s)}`).join(", ")}>
      <span className="pbd-line-fast" />
      {placed.map(({ m: [short, n, s], lane }) => (
        <span key={short} className="pbd-mark" data-lane={lane} style={{ left: `${pos(s)}%` }} title={`${n}, median ${mmss(s)}`}>
          <span className="pbd-mark-pill">{short} {mmss(s)}</span>
        </span>
      ))}
      <span className="pbd-axis">
        {[0, 120, 240, 360, 480, 600].map((t) => (
          <span key={t} style={{ left: `${(t / AXIS) * 100}%` }} data-fast={t === 240 ? "true" : undefined}>{mmss(t)}</span>
        ))}
      </span>
    </span>
  );
}

/** The newest game's build order, for the Playstyle tab. */
export function BuildOrder({ lastBuild }) {
  if (!lastBuild?.order?.length) return null;
  return (
    <span className="pbd-order">
      {lastBuild.order.map(([id, sec]) => (
        <span key={id} className="pbd-order-item" data-key={["htow", "ogre", "etol", "unpl", "hkee", "ostr", "etoa", "unp1", "hcas", "ofrt", "etoe", "unp2"].includes(id) ? "true" : undefined}>
          <Icon src={getUnitImage(id)} label={BUILDING_NAMES[id] || id} />
          <span className="pbd-order-time">{mmss(sec)}</span>
          <span className="pbd-order-name">{BUILDING_NAMES[id] || id}</span>
        </span>
      ))}
    </span>
  );
}
const name = (id) => SHORT_NAMES[id] || id;
// The usual third hero, when the pair takes one in at least half its games
const third = (p) => (p.third && p.third.games / p.games >= 0.5 ? p.third : null);
const heroImg = (id) => (HERO_IMAGES[id] ? `/heroes/${HERO_IMAGES[id]}.jpeg` : null);

function Icon({ src, label }) {
  return src ? <img src={src} alt={label} /> : <span className="pbd-txt">{label}</span>;
}

/**
 * What a player builds, from the relay summary's `builds`: the hero pairs
 * they run, the units in most of their games, and how often they expand.
 * `compact` is the preview card (one pair, four units); the tab shows more.
 * Spans throughout: the preview card is a button, which may hold no divs.
 */
// Tags the playstyle map already says: path and stance
const SHEET_TAGS = new Set(["fast-tech", "fast-expand"]);

export default function ProfileBuilds({ builds, compact = false, sheet = false }) {
  if (!builds || builds.of === 0) return null;
  const pairs = builds.heroPairs.slice(0, compact ? 1 : 3);
  // Beside the map the army row is the fighting army: neutral units such as the Shredder are left out
  const units = builds.units.filter((u) => !sheet || !u.id.startsWith("n")).slice(0, compact ? 4 : 6);
  const tags = sheet ? (builds.tags || []).filter((t) => !SHEET_TAGS.has(t.key)) : builds.tags;
  const timed = builds.timings?.games >= 3;

  return (
    <span className={`pbd${compact ? " pbd--compact" : ""}${sheet ? " pbd--sheet" : ""}`}>
      <BuildTags tags={tags} />
      {timed && !compact && (
        <span className="pbd-row pbd-row--line">
          <span className="ps-label ps-label--row">Timing</span>
          <Timeline timings={builds.timings} />
        </span>
      )}
      {pairs.length > 0 && (
        <span className="pbd-row">
          <span className="ps-label ps-label--row">{compact ? "Runs" : "Hero pairs"}</span>
          <span className="pbd-items">
            {pairs.map((p) => (
              <span key={p.ids.join("+")} className="pbd-pair" title={`${p.ids.map(name).join(" + ")} in ${p.games} of ${builds.of} games${third(p) ? `, then ${name(p.third.id)} in ${p.third.games}` : ""}`}>
                {[...p.ids, ...(third(p) ? [p.third.id] : [])].map((id) => <Icon key={id} src={heroImg(id)} label={name(id)} />)}
                <span className="pbd-pair-name">{[...p.ids, ...(third(p) ? [p.third.id] : [])].map(name).join(" + ")}</span>
                <span className="pbd-pct">{pct(p.games, builds.of)}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      {units.length > 0 && (
        <span className="pbd-row">
          <span className="ps-label ps-label--row">Army</span>
          <span className="pbd-items">
            {units.map((u) => (
              <span key={u.id} className="pbd-unit" title={`${name(u.id)} in ${u.games} of ${builds.of} games`}>
                <Icon src={getUnitImage(u.id)} label={name(u.id)} />
                <span className="pbd-pct">{pct(u.games, builds.of)}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      {!sheet && <span className="pbd-row">
        <span className="ps-label ps-label--row">Expands</span>
        <span className="pbd-expand">
          in {pct(builds.expands, builds.of)} of games
          {timed && builds.timings.expand != null && `, median ${mmss(builds.timings.expand)}`}
        </span>
      </span>}
    </span>
  );
}
