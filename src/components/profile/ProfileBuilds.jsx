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

// A map's loading-screen thumbnail. Ladder files carry suffixes ("MurgulOasisLV"), so try those before falling back to the name
const MAP_SUFFIXES = ["", "LV", "v2"];
function MapThumb({ name, games, of }) {
  const [i, setI] = React.useState(0);
  const key = name.replace(/[\s']/g, "");
  const label = `${name}: ${games} of ${of} games`;
  return (
    <span className="pbd-strat-map" title={label}>
      {i < MAP_SUFFIXES.length ? (
        <img src={`/maps/${key}${MAP_SUFFIXES[i]}.png`} alt={label} onError={() => setI(i + 1)} />
      ) : (
        <span className="pbd-strat-map-name">{name.split(" ").map((w) => w[0]).join("").slice(0, 3)}</span>
      )}
      <span className="pbd-strat-map-n">{games}</span>
    </span>
  );
}

// Full unit names for strat titles: [one, many]
const UNIT_FULL = {
  hfoo: ["Footman", "Footmen"], hrif: ["Rifleman", "Riflemen"], hkni: ["Knight", "Knights"], hmpr: ["Priest", "Priests"],
  hsor: ["Sorceress", "Sorceresses"], hspt: ["Spell Breaker", "Spell Breakers"], hgry: ["Gryphon", "Gryphons"], hmtm: ["Mortar", "Mortars"],
  hgyr: ["Flying Machine", "Flying Machines"], hdhw: ["Dragonhawk", "Dragonhawks"], hmtt: ["Siege Engine", "Siege Engines"],
  ogru: ["Grunt", "Grunts"], ohun: ["Headhunter", "Headhunters"], orai: ["Raider", "Raiders"], okod: ["Kodo", "Kodos"],
  oshm: ["Shaman", "Shamans"], odoc: ["Witch Doctor", "Witch Doctors"], ospw: ["Spirit Walker", "Spirit Walkers"], otau: ["Tauren", "Tauren"],
  ocat: ["Demolisher", "Demolishers"], owyv: ["Wind Rider", "Wind Riders"], otbr: ["Batrider", "Batriders"],
  ugho: ["Ghoul", "Ghouls"], ucry: ["Fiend", "Fiends"], ugar: ["Gargoyle", "Gargoyles"], uabo: ["Abomination", "Abominations"],
  umtw: ["Meat Wagon", "Meat Wagons"], uban: ["Banshee", "Banshees"], unec: ["Necromancer", "Necromancers"], ufro: ["Frost Wyrm", "Frost Wyrms"],
  uobs: ["Obsidian Statue", "Obsidian Statues"], ubsp: ["Destroyer", "Destroyers"],
  earc: ["Archer", "Archers"], esen: ["Huntress", "Huntresses"], edry: ["Dryad", "Dryads"], edoc: ["Bear", "Bears"],
  edot: ["Talon", "Talons"], emtg: ["Mountain Giant", "Mountain Giants"], ehip: ["Hippogryph", "Hippogryphs"], ehpr: ["Hippo Rider", "Hippo Riders"],
  echm: ["Chimaera", "Chimaeras"], efdr: ["Faerie Dragon", "Faerie Dragons"], ebal: ["Glaive Thrower", "Glaive Throwers"],
};
const unitName = (id, n = 2) => (UNIT_FULL[id] ? UNIT_FULL[id][n === 1 ? 0 : 1] : name(id));
// What players call a unit in a variation chip: "+Gyros", "+Kodo"
const UNIT_SHORT = {
  hgyr: "Gyros", hmtm: "Mortars", hrif: "Rifles", hgry: "Gryphons", hsor: "Sorcs", hspt: "Breakers", hdhw: "Hawks", hmtt: "Tanks", hkni: "Knights", hmpr: "Priests",
  okod: "Kodo", otbr: "Bats", owyv: "Wind Riders", orai: "Raiders", ogru: "Grunts", otau: "Tauren", ospw: "Walkers", ocat: "Demos",
  ufro: "Wyrms", ugar: "Gargs", uabo: "Aboms", umtw: "Wagons", unec: "Necros", uban: "Banshees",
  ehip: "Hippos", echm: "Chims", edry: "Dryads", edoc: "Bears", edot: "Talons", esen: "Huntresses", efdr: "Faerie Dragons", ebal: "Glaives", emtg: "Giants",
};
// Hero names as players shorten them
const HERO_SHORT = {
  Hamg: "AM", Hmkg: "MK", Hpal: "Paladin", Hblm: "Blood Mage", Obla: "BM", Ofar: "FS", Otch: "TC", Oshd: "SH",
  Udea: "DK", Ulic: "Lich", Udre: "DL", Ucrl: "CL", Ekee: "KotG", Edem: "DH", Emoo: "PotM", Ewar: "Warden",
  Nbrn: "DR", Npbm: "Brewmaster", Nplh: "Pit Lord", Ntin: "Tinker", Nalc: "Alchemist", Nngs: "Naga", Nfir: "Firelord", Nbst: "Beastmaster",
};
const heroShort = (id) => HERO_SHORT[id] || heroName(id);

/** A variation from the race's standard, as the relay keys it, in words. */
export function variationText(key) {
  const [kind, id] = key.split(":");
  if (kind === "first") return `${heroShort(id)} first`;
  if (kind === "hero") return `+${heroShort(id)}`;
  if (kind === "unit") return `+${UNIT_SHORT[id] || unitName(id)}`;
  if (kind === "skip") return `No ${UNIT_SHORT[id] || unitName(id)}`;
  return null;
}

/**
 * A strat's name. The race's standard build is "Standard" ("Ghoul rush" or
 * "Fast tech" when played aggressively): its units are in every game and say nothing. A unit outside it names the strat, as a rush on
 * one base (tier 1 units only) or a fast build off a fast tech. `withRace`
 * names the race's standard, for a Random player with several. Strats from an older relay carry
 * no `title` field and are named by their main unit.
 */
// Tier 1 units: only these can be rushed with
const TIER1 = new Set(["hfoo", "hrif", "ogru", "ohun", "ugho", "ucry", "earc", "esen"]);
const RACE_NAMES = { h: "Human", o: "Orc", u: "Undead", e: "Night Elf" };
export const stratName = (st, { withRace = false } = {}) => {
  if (!("title" in st)) {
    if (st.stance !== "aggressive") return `Mass ${unitName(st.main)}`;
    return st.path === "tech" ? `Fast ${unitName(st.main)}` : `${unitName(st.main, 1)} rush`;
  }
  const aggressive = st.stance === "aggressive";
  const rush = (id) => aggressive && st.path === "1 base" && TIER1.has(id);
  if (!st.title) {
    if (aggressive && st.path === "tech") return "Fast tech";
    if (rush(st.main)) return `${unitName(st.main, 1)} rush`;
    return withRace && RACE_NAMES[st.race] ? `${RACE_NAMES[st.race]} standard` : "Standard";
  }
  if (aggressive && st.path === "tech") return `Fast ${unitName(st.title)}`;
  if (rush(st.title)) return `${unitName(st.title, 1)} rush`;
  return unitName(st.title);
};
const TIER = { go: "Go-to", pocket: "Pocket", some: "Sometimes" };

/**
 * One line per strat: its heroes up front, its name and tier, then the
 * units it makes with a bar for the usual count (numbers in the tooltip).
 */
export function StratLines({ strats }) {
  const top = Math.max(1, ...strats.flatMap((st) => st.units.map((u) => u.usual ?? u.avg ?? 0)));
  const withRace = new Set(strats.map((st) => st.race).filter(Boolean)).size > 1;
  return (
    <span className="pbd-strats">
      {strats.map((st) => {
        const pair = st.heroes?.[0];
        return (
          <span key={`${st.race || ""}:${st.main}`} className="pbd-strat" data-tier={st.tier || "go"}>
            <span className="pbd-strat-heroes" title={(st.heroes || []).map((h) => `${h.ids.map(heroName).join(" + ")}: ${h.games} of ${st.games}${h.third ? `, then ${heroName(h.third.id)} in ${h.third.games}` : ""}`).join("\n") || undefined}>
              {pair?.ids.map((id) => <Icon key={id} src={heroImg(id)} label={heroName(id)} />)}
              {/* A third hero the pair takes in at least half its games */}
              {pair?.third && pair.third.games * 2 >= pair.games && (
                <span className="pbd-strat-third" title={`${heroName(pair.third.id)} third in ${pair.third.games} of ${pair.games}`}><Icon src={heroImg(pair.third.id)} label={heroName(pair.third.id)} /></span>
              )}
              {/* The runner-up opener, when it is close: a 2-2 split between Keeper and Priestess shows both */}
              {(st.heroes?.[1]?.ids || []).filter((id) => !pair.ids.includes(id) && st.heroes[1].games * 2 >= pair.games).slice(0, 1).map((id) => (
                <span key={id} className="pbd-strat-alt"><Icon src={heroImg(id)} label={heroName(id)} /></span>
              ))}
            </span>
            <span className="pbd-strat-body">
              <span className="pbd-strat-head">
                <span className="pbd-strat-name">{stratName(st, { withRace })}</span>
                {(st.variations || []).map(variationText).filter(Boolean).map((v) => <span key={v} className="pbd-strat-var">{v}</span>)}
                {st.tier && <span className="pbd-strat-tier">{TIER[st.tier]}</span>}
              </span>
              <span className="pbd-strat-units">
                {st.units.map((u) => {
                  const usual = Math.round(u.usual ?? u.avg ?? 0);
                  const tip = u.usual != null ? `${unitName(u.id)}: usually ${usual}, in ${u.games} of ${st.games} games` : `${unitName(u.id)}: ${usual} a game`;
                  return (
                    <span key={u.id} className="pbd-strat-unit" title={tip} data-rare={u.games != null && u.games * 2 < st.games ? "true" : undefined}>
                      <Icon src={getUnitImage(u.id)} label={unitName(u.id)} />
                      <span className="pbd-strat-bar" style={{ width: `${Math.max(10, (usual / top) * 100)}%` }} />
                    </span>
                  );
                })}
              </span>
            </span>
            {/* Share and maps in a fixed column on the right, so every strat lines up */}
            <span className="pbd-strat-side">
              <span className="pbd-strat-of" title={`${st.games} of ${st.of} games`}>{pct(st.games, st.of)}</span>
              <span className="pbd-strat-maps">
                {(st.maps || []).map((m) => <MapThumb key={m.name} name={m.name} games={m.games} of={st.games} />)}
              </span>
            </span>
          </span>
        );
      })}
    </span>
  );
}

/**
 * What a player builds, from the relay summary's `builds`: the hero pairs
 * they run, the units in most of their games, and how often they expand.
 * `compact` is the preview card (one pair, four units); the tab shows more.
 * Spans throughout: the preview card is a button, which may hold no divs.
 */
// Tags the playstyle map already says: path and stance
const SHEET_TAGS = new Set(["fast-tech", "fast-expand"]);
const EXPAND_MIN_GAMES = 10;
// Tags about the army, which strat lines already show
const ARMY_TAGS = new Set(["base-raider", "batmaster", "casters"]);
const isArmyTag = (t) => ARMY_TAGS.has(t.key) || t.key.startsWith("mass-") || t.kind === "rare";

export default function ProfileBuilds({ builds, compact = false, sheet = false }) {
  if (!builds || builds.of === 0) return null;
  const pairs = builds.heroPairs.slice(0, compact ? 1 : 3);
  // Beside the map the army row is the fighting army: neutral units such as the Shredder are left out
  const units = builds.units.filter((u) => !sheet || !u.id.startsWith("n")).slice(0, compact ? 4 : 6);
  // The ways they play, each with its average army: shown in place of the single unit list
  const strats = builds.strats || [];
  const tags = (builds.tags || []).filter((t) => t.key !== "shredder" && !(sheet && SHEET_TAGS.has(t.key)) && !(strats.length > 0 && isArmyTag(t)));
  const timed = builds.timings?.games >= 3;
  // Expansions in the opening, from games with build timings: stored hall counts include late halls and rebuilt mains
  const expandShare = builds.timings?.games >= EXPAND_MIN_GAMES ? builds.timings.expandShare : null;

  return (
    <span className={`pbd${compact ? " pbd--compact" : ""}${sheet ? " pbd--sheet" : ""}`}>
      <BuildTags tags={tags} />
      {timed && !compact && (
        <span className="pbd-row pbd-row--line">
          <span className="ps-label ps-label--row">Timing</span>
          <Timeline timings={builds.timings} />
        </span>
      )}
      {pairs.length > 0 && !(compact && strats.length > 0) && (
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
      {strats.length > 0 ? (
        <StratLines strats={strats} />
      ) : units.length > 0 && (
        <span className="pbd-row">
          <span className="ps-label ps-label--row">Army</span>
          <span className="pbd-items">
            {units.map((u) => (
              <span key={u.id} className="pbd-unit" title={u.share != null ? `${name(u.id)}: ${Math.round(u.share * 100)}% of units trained, in ${u.games} of ${builds.of} games` : `${name(u.id)} in ${u.games} of ${builds.of} games`}>
                <Icon src={getUnitImage(u.id)} label={name(u.id)} />
                <span className="pbd-pct">{u.share != null ? `${Math.round(u.share * 100)}%` : pct(u.games, builds.of)}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      {!sheet && expandShare != null && <span className="pbd-row">
        <span className="ps-label ps-label--row">Expands</span>
        <span className="pbd-expand" title={`A hall before 8:00, from ${builds.timings.games} games with build timings`}>
          by 8:00 in {Math.round(expandShare * 100)}% of games
          {builds.timings.expand != null && `, median ${mmss(builds.timings.expand)}`}
        </span>
      </span>}
    </span>
  );
}
