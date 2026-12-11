import fs from "node:fs";
import path from "node:path";
import {
  data, Commands, parseKeys, serializeKeys, layout, conflictsFor, hasConflict,
  editHotkey, moveButton, resetCommand, tipLines, tipToText, textToTip,
  searchUnits, applyGrid, GRID_LAYOUTS, STANDARD, RESEARCH, BUILD, DEFAULT_OPTIONS,
} from "../lib/hotkeys/model";
import { mapsFor, tree } from "../lib/hotkeys/pool";
import { techTree, neutralTree, poolMaps } from "../lib/hotkeys/techtree";
import { walkSteps, COMMON_STEP } from "../lib/hotkeys/walk";

const defaultsText = fs.readFileSync(
  path.join(__dirname, "../../public/hotkeys/presets/default.txt"),
  "utf8",
);
const fresh = (list = {}) => new Commands(parseKeys(defaultsText), list);
const at = (lay, n, id) => lay.cells[n].find((c) => c.key === id);

describe("CustomKeys.txt", () => {
  it("parses blocks and keeps the first of duplicates", () => {
    const list = parseKeys("[AHbz]\nHotkey=B\nTip=Blizzard\n\n[ahbz]\nHotkey=Q\n// comment\n[cmdmove]\nHotkey=M\r\n");
    expect(list.ahbz).toEqual({ Hotkey: "B", Tip: "Blizzard" });
    expect(list.cmdmove).toEqual({ Hotkey: "M" });
  });

  it("round-trips", () => {
    const list = { ahbz: { Hotkey: "Q", Buttonpos: "0,2" }, cmdmove: { Hotkey: "M" } };
    expect(parseKeys(serializeKeys(list))).toEqual(list);
  });
});

describe("layout", () => {
  it("puts the peasant's build button on the standard card and opens a build card", () => {
    const lay = layout(fresh(), "hpea");
    expect(lay.showBuild).toBe(true);
    expect(at(lay, STANDARD, "cmdbuildhuman")).toBeTruthy();
    expect(lay.cells[BUILD].length).toBeGreaterThan(5);
  });

  it("shows Peasants Call to Arms and Militia Back to Work, the Town Hall both", () => {
    const states = (id, cmd) => layout(fresh(), id).cells[STANDARD].filter((c) => c.id === cmd).map((c) => c.state);
    expect(states("hpea", "amil")).toEqual([true]);
    expect(states("hmil", "amil")).toEqual([false]);
    expect(states("htow", "amic").sort()).toEqual([false, true]);
  });

  it("gives heroes a research card", () => {
    const lay = layout(fresh(), "hamg");
    expect(lay.showResearch).toBe(true);
    expect(at(lay, RESEARCH, "ahbz")).toBeTruthy();
  });

  it("has no clashes on default keys for the main melee units", () => {
    const cmds = fresh();
    for (const id of ["hpea", "hamg", "ogru", "uaco", "ewsp", "ntav"]) {
      expect(hasConflict(cmds, id)).toBe(false);
    }
  });
});

describe("editing", () => {
  it("sets a hotkey, rewrites the tooltip, and flags the clash", () => {
    const cmds = fresh();
    const unit = data.units.hamg;
    // Blizzard to W, same as Water Elemental
    expect(editHotkey(cmds, "ahbz", unit, "Hotkey", 0, 87, DEFAULT_OPTIONS)).toBe(true);
    expect(cmds.get("ahbz", "Hotkey", unit)).toBe("W");
    expect(cmds.get("ahbz", "Researchhotkey", unit)).toBe("W"); // linked
    expect(cmds.get("ahbz", "Tip", unit)).toMatch(/\(\|cffffcc00W\|r\)/);
    expect(hasConflict(cmds, "hamg")).toBe(true);
    expect(conflictsFor(cmds, "hamg")[STANDARD].has("ahbz")).toBe(true);
  });

  it("drops overrides equal to the default and resets", () => {
    const cmds = fresh();
    const unit = data.units.hfoo;
    const orig = cmds.get("cmdattack", "Hotkey", unit);
    editHotkey(cmds, "cmdattack", unit, "Hotkey", 0, 81, { ...DEFAULT_OPTIONS, tooltips: false });
    expect(cmds.list.cmdattack).toBeTruthy();
    editHotkey(cmds, "cmdattack", unit, "Hotkey", 0, orig.charCodeAt(0), { ...DEFAULT_OPTIONS, tooltips: false });
    expect(cmds.list.cmdattack).toBeUndefined();
    editHotkey(cmds, "cmdattack", unit, "Hotkey", 0, 81, DEFAULT_OPTIONS);
    resetCommand(cmds, "cmdattack");
    expect(cmds.list.cmdattack).toBeUndefined();
  });

  it("swaps two buttons by drag", () => {
    const cmds = fresh();
    const before = layout(cmds, "hfoo");
    const move = at(before, STANDARD, "cmdmove");
    const stop = at(before, STANDARD, "cmdstop");
    moveButton(cmds, "hfoo", STANDARD, before.grid, "cmdmove", "cmdstop", stop.x, stop.y);
    const after = layout(cmds, "hfoo");
    expect([at(after, STANDARD, "cmdmove").x, at(after, STANDARD, "cmdmove").y]).toEqual([stop.x, stop.y]);
    expect([at(after, STANDARD, "cmdstop").x, at(after, STANDARD, "cmdstop").y]).toEqual([move.x, move.y]);
  });
});

describe("grid mode", () => {
  it("gives every button the key under its slot", () => {
    const cmds = fresh();
    const n = applyGrid(cmds, GRID_LAYOUTS.qwerty.rows, DEFAULT_OPTIONS);
    expect(n).toBeGreaterThan(100);
    const lay = layout(cmds, "hamg");
    const blizzard = at(lay, STANDARD, "ahbz");
    expect(cmds.get("ahbz", "Hotkey", data.units.hamg)).toBe("QWER"[blizzard.x] && "ZXCV"[blizzard.x]);
    expect(cmds.get("ahbz", "Researchhotkey", data.units.hamg)).toBe("Q");
    expect(cmds.get("cmdmove", "Hotkey")).toBe("Q");
    // upgrade tiers keep their count
    expect(cmds.get("rhme", "Hotkey").split(",").length).toBe(3);
  });

  it("leaves the main melee cards free of clashes", () => {
    const cmds = fresh();
    applyGrid(cmds, GRID_LAYOUTS.qwerty.rows, DEFAULT_OPTIONS);
    for (const id of ["hpea", "hfoo", "hamg", "ogru", "opeo", "uaco", "ugho", "ewsp", "earc", "htow"]) {
      expect([id, hasConflict(cmds, id)]).toEqual([id, false]);
    }
  });
});

describe("tooltips", () => {
  it("splits colour runs and lines", () => {
    const lines = tipLines('"Blizzard - [|cffffcc00Level 1|r]",Next');
    expect(lines).toHaveLength(2);
    expect(lines[0][1]).toEqual({ text: "Level 1", color: "#ffcc00" });
  });

  it("round-trips the edit format", () => {
    const tip = '"Upgrade |cffffcc00A|r, level 1",|cffc3dbffhint|r';
    expect(textToTip(tipToText(tip))).toBe(tip);
  });
});

describe("unit list", () => {
  const ids = (items) => items.flatMap((i) => [i.id, ...(i.children ? ids(i.children) : [])]).filter(Boolean);
  const labels = (items) => items.flatMap((i) => [i.label, ...(i.children ? labels(i.children) : [])]);

  it("hides units that only have the shared commands", () => {
    const human = tree.human.flatMap((g) => g.items);
    expect(ids(human)).not.toContain("hhou"); // Farm
    expect(ids(human)).not.toContain("hwat"); // Water Elemental
    expect(ids(human)).toContain("hpea");
    expect(labels(human)).toContain("Summons");
  });

  it("folds identical levels into one entry", () => {
    const orc = tree.orc.flatMap((g) => g.items);
    const feral = labels(orc).filter((l) => l === "Feral Spirit");
    expect(feral).toHaveLength(1);
    expect(ids(orc)).not.toContain("osw3");
  });
});

describe("tech tree", () => {
  const row = (t, b) => t.rows.find((r) => r.building === b);

  it("builds each race from the worker's build card", () => {
    const human = techTree("human");
    expect(human.worker).toBe("hpea");
    expect(row(human, "hbar").trains).toEqual(["hfoo", "hrif", "hkni"]);
    expect(row(human, "htow").chain).toEqual(["htow", "hkee", "hcas"]);
    expect(row(human, "halt").trains).toHaveLength(4);
    expect(human.support).toContain("hbla");
    for (const r of ["orc", "undead", "nightelf"]) expect(techTree(r).rows.length).toBeGreaterThan(4);
  });

  it("keeps tower upgrades as branches, not tiers", () => {
    expect(row(techTree("human"), "hwtw").chain).toEqual(["hwtw"]);
    expect(row(techTree("human"), "hwtw").trains).toEqual(["hgtw", "hctw", "hatw"]);
  });

  it("leaves no listed melee unit unreachable", () => {
    for (const race of ["human", "orc", "undead", "nightelf"]) {
      const t = techTree(race);
      const placed = new Set([t.worker, ...t.rows.flatMap((r) => [...r.chain, ...r.trains]), ...t.support, ...t.others, ...t.folded]);
      const listed = tree[race].filter((g) => g.heading !== "Campaign").flatMap((g) => g.items);
      const ids = (items) => items.flatMap((i) => [i.id, ...(i.children ? ids(i.children) : [])]).filter(Boolean);
      expect(ids(listed).filter((id) => !placed.has(id))).toEqual([]);
    }
  });
});

describe("4v4 pool", () => {
  it("cuts the neutral tree to one map's buildings", () => {
    const all = neutralTree(null);
    const camps = all.rows.map((r) => r.building).filter((b) => b.startsWith("nmr") || b === "nmer");
    expect(camps).toContain("nmrc"); // Sunken Ruins
    expect(camps).not.toContain("nmr6"); // Felwood is in no pool map
    const wellspring = poolMaps.find((m) => m.name === "Wellspring Temple");
    const one = neutralTree(wellspring.id);
    expect(one.rows.map((r) => r.building)).toEqual(expect.arrayContaining(["ntav", "nmrc"]));
    expect(one.rows.map((r) => r.building)).not.toContain("nmer");
    expect(one.support).toContain("ngme");
  });

  it("knows which maps hire a mercenary", () => {
    expect(mapsFor("nmsn")).toEqual(expect.arrayContaining(["Wellspring Temple"]));
  });

  it("searches every unit, pool or not", () => {
    expect(searchUnits("felwood").length).toBeGreaterThan(0);
  });
});

describe("walk", () => {
  it("keeps the shared commands in General, then goes building by building", () => {
    expect(walkSteps("general").map((s) => s.id)).toEqual([COMMON_STEP]);
    const steps = walkSteps("human").map((s) => s.id);
    expect(steps).not.toContain(COMMON_STEP);
    expect(steps.indexOf("hbar")).toBeLessThan(steps.indexOf("hfoo"));
    expect(new Set(steps).size).toBe(steps.length);
  });

  it("sees a clash between two shared commands on a hero", () => {
    const cmds = fresh();
    editHotkey(cmds, "cmdmove", data.units.hfoo, "Hotkey", 0, 90, DEFAULT_OPTIONS);
    editHotkey(cmds, "cmdselectskill", data.units.hamg, "Hotkey", 0, 90, DEFAULT_OPTIONS);
    const c = conflictsFor(cmds, "hamg");
    expect(c.some((set) => set.has("cmdmove"))).toBe(true);
    expect(c.some((set) => set.has("cmdselectskill"))).toBe(true);
  });

  it("folds levels into one stop and forms into extra cards", () => {
    const neutral = walkSteps("neutral");
    const ids = neutral.map((s) => s.id);
    expect(neutral.find((s) => s.id === "ntin").levels).toEqual(["ntin1", "ntin2", "ntin3"]);
    expect(ids).not.toContain("ntin2");
    expect(ids.filter((id) => data.units[id].name === "Clockwerk Goblin")).toHaveLength(1);
    expect(walkSteps("nightelf").find((s) => s.id === "edoc").forms).toEqual(["edcm"]);
  });

  it("walks neutrals through the pool: tavern, mercenaries, then creeps by map count", () => {
    const steps = walkSteps("neutral");
    const chapters = [...new Set(steps.map((s) => s.chapter))];
    expect(chapters.slice(0, 2)).toEqual(["Tavern", "Mercenaries"]);
    const creeps = steps.filter((s) => s.chapter === "Creeps to charm");
    expect(creeps.length).toBeGreaterThan(20);
    for (let i = 1; i < creeps.length; i++) expect(creeps[i - 1].maps).toBeGreaterThanOrEqual(creeps[i].maps);
  });
});
