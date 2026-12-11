/**
 * Hotkey editor model: CustomKeys.txt parsing, command card layout, hotkey
 * conflicts and tooltip rewriting.
 *
 * Ported from J.C. Fields' Warcraft III Hotkey Editor
 * (https://github.com/jcfieldsdev/warcraft3-hotkey-editor).
 *
 * Copyright (C) 2018 J.C. Fields (jcfields@jcfields.dev).
 *
 * Permission is hereby granted, free of charge, to any person obtaining a
 * copy of this software and associated documentation files (the "Software"),
 * to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense,
 * and/or sell copies of the Software, and to permit persons to whom the
 * Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
 * THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 * FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
 * DEALINGS IN THE SOFTWARE.
 */
import data from "./data.json";

export { data };

export const CARDS = 3;
export const ROWS = 3;
export const COLS = 4;
export const STANDARD = 0;
export const RESEARCH = 1;
export const BUILD = 2;

// unit types, as numbered in data.json
export const OTHER = 0;
export const UNIT = 1;
export const HERO = 2;
export const NO_ATTACK = 3;
export const SUMMON = 4;
export const BUILDING = 5;
export const TOWER = 6;
export const ITEM = 7;

const CANCEL = "cmdcancel";
const RALLY = "cmdrally";
const DELIMITER = ",";
// splits on commas outside quotes
const LINE_SPLIT = /,(?=(?:[^"]|"[^"]*")*$)/;
const KEY = "(ESC|[A-Z0-9]|F\\d{1,2}|N \\d)";
const START_PATTERN = new RegExp(`^\\(\\|cffffcc00${KEY}\\|r\\) `, "g");
const END_PATTERN = new RegExp(` \\(\\|cffffcc00${KEY}\\|r\\)$`, "g");

export const OPTIONS_SECTION = "hotkeyeditorpreferences";
export const DEFAULT_OPTIONS = {
  // one key press sets Hotkey, Unhotkey and Researchhotkey together
  spiritLink: true,
  // rewrite the "(Q)" in tooltips to match the new key
  tooltips: true,
  // where that "(Q)" goes: "end" is Blizzard's convention
  position: "end",
};

export const ICON_BASE = "/hotkeys/icons/";

/* ------------------------------------------------------------------ */
/* Commands: defaults (default.txt) plus the user's overrides          */
/* ------------------------------------------------------------------ */

export function parseKeys(text) {
  const list = {};
  let block = {};
  let id = "";
  const lines = text.replace(/\r/g, "").split("\n");
  const pattern = /^(\w+)=(.+)$/;
  lines.push("");
  for (const [i, line] of lines.entries()) {
    if (lines.length === i + 1 || /^\[(\w+)\]$/.test(line)) {
      if (id !== "") {
        id = id.toLowerCase();
        // first block wins, as in game
        if (list[id] === undefined) list[id] = block;
        block = {};
      }
      id = line.slice(1, -1);
    }
    const m = line.match(pattern);
    if (m) block[m[1]] = m[2];
  }
  return list;
}

export function serializeKeys(list) {
  let text = "";
  for (const [id, block] of Object.entries(list)) {
    if (id === OPTIONS_SECTION) continue;
    text += "\n[" + id + "]\n";
    for (const [type, value] of Object.entries(block)) {
      text += type + "=" + value + "\n";
    }
  }
  return text.trim() + "\n";
}

export class Commands {
  constructor(defaults, list = {}) {
    this.defaults = defaults;
    this.list = list;
  }

  exists(id, type) {
    if (!this.defaults || this.defaults[id] === undefined) return false;
    if (type !== undefined && this.defaults[id][type] === undefined) return false;
    return true;
  }

  userHas(id, type) {
    return this.list[id] !== undefined && this.list[id][type] !== undefined;
  }

  unitHas(id, type, unit) {
    return Boolean(unit?.overrides?.[id]?.[type] !== undefined);
  }

  get(id, type, unit) {
    if (this.userHas(id, type)) return this.list[id][type];
    if (this.unitHas(id, type, unit)) return unit.overrides[id][type];
    if (this.exists(id, type)) return this.defaults[id][type];
    return "";
  }

  set(id, type, unit, value) {
    const sameAsDefault = this.defaults[id]?.[type] === value;
    const sameAsUnit = !this.unitHas(id, type, unit) || unit.overrides[id][type] === value;
    if (this.exists(id, type) && sameAsDefault && sameAsUnit) {
      // drop overrides equal to the default so the export stays small
      if (this.userHas(id, type)) {
        delete this.list[id][type];
        if (Object.keys(this.list[id]).length === 0) delete this.list[id];
      }
    } else {
      if (this.list[id] === undefined && /^\w+$/.test(id)) this.list[id] = {};
      this.list[id][type] = value;
    }
  }

  clear(id) {
    delete this.list[id];
  }

  isChanged(id) {
    return this.list[id] !== undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Units and icons                                                     */
/* ------------------------------------------------------------------ */

export function unitLabel(id) {
  const u = data.units[id];
  if (!u) return id;
  return u.suffix ? `${u.name} (${u.suffix})` : u.name;
}

export function getCommands(unit) {
  let buttons = [];
  switch (unit.type) {
    case UNIT:
    case SUMMON:
      buttons = buttons.concat(data.common.basic);
      break;
    case HERO:
    case ITEM:
      buttons = buttons.concat(data.common.hero);
      break;
    case NO_ATTACK:
      buttons = buttons.concat(data.common.noAttack);
      break;
    case TOWER:
      buttons = buttons.concat(data.common.tower);
      break;
    default:
  }
  if (unit.commands) buttons = buttons.concat(unit.commands);
  return new Map(buttons);
}

export function iconUrl(id, card = STANDARD, unitId) {
  let icon;
  if (id === RALLY && data.units[unitId]) {
    const race = data.units[unitId].race;
    icon = { orc: "btnorcrallypoint", undead: "btnrallypointundead", nightelf: "btnrallypointnightelf" }[race]
      || "btnrallypoint";
  } else {
    icon = data.icons[id] || "btnsheep";
  }
  if (card === RESEARCH) {
    if (icon.startsWith("pas")) icon = icon.slice(3);
    else if (icon.endsWith("off")) icon = icon.slice(0, -3);
  }
  return ICON_BASE + icon + ".webp";
}

export function keyInfo(hotkey) {
  return Object.values(data.keyInfo).find((v) => v.hotkey === hotkey);
}

export function keySymbol(hotkey) {
  return keyInfo(hotkey)?.symbol ?? "";
}

/* ------------------------------------------------------------------ */
/* Command card layout                                                 */
/* ------------------------------------------------------------------ */

function emptyCards() {
  return Array.from({ length: CARDS }, () =>
    Array.from({ length: ROWS }, () => Array(COLS).fill("")),
  );
}

// next free slot from (y, x), forwards then backwards, as the game does
function findPosition(card, y, x) {
  let fy = y;
  let fx = x;
  for (;;) {
    if (card[fy]?.[fx] === "") return [fy, fx];
    fx++;
    if (fx >= COLS) { fy++; fx = 0; }
    if (fy >= ROWS) break;
  }
  fy = y; fx = x;
  for (;;) {
    if (card[fy]?.[fx] === "") return [fy, fx];
    fx--;
    if (fx < 0) { fy--; fx = COLS - 1; }
    if (fy < 0) break;
  }
  return [-1, -1];
}

/**
 * Lays out a unit's command cards.
 * Returns { grid, cells, showResearch, showBuild } where grid[n][y][x] is the
 * command id in that slot ("id_" for an unbutton) and cells[n] lists
 * { id, state, name, x, y, displaced }.
 */
/**
 * Two-state abilities that a unit only ever shows one side of. Peasants and
 * Militia share Call to Arms / Back to Work: the Peasant has the first, the
 * Militia the second. (The Town Hall's own version really shows both.)
 */
const ONE_STATE = { hpea: { amil: true }, hmil: { amil: false } };

export function layout(cmds, unitId) {
  const unit = data.units[unitId] && { ...data.units[unitId], id: unitId };
  const grid = emptyCards();
  const cells = [[], [], []];
  if (!unit) return { grid, cells, showResearch: false, showBuild: false };

  const place = (id, name, n, buttonpos, state, owner) => {
    const pos = buttonpos.split(DELIMITER).map(Number);
    if (pos.length < 2 || pos.some(Number.isNaN)) return;
    const [y, x] = findPosition(grid[n], pos[1], pos[0]);
    if (x < 0 || y < 0) return;
    const key = state ? id : id + "_";
    grid[n][y][x] = key;
    cells[n].push({
      id, key, name, state, x, y, owner,
      displaced: pos[0] !== x || pos[1] !== y,
    });
  };

  const fill = (n, owner) => {
    for (const [id, name] of getCommands(owner)) {
      // build buttons keep hotkey/tip under cmdbuild* but position under a?bu
      const idpos = data.buildCommands[id] || id;
      if (!cmds.exists(idpos)) continue;
      const buttonpos = cmds.get(idpos, "Buttonpos", owner);
      if (buttonpos === "") continue;
      const only = ONE_STATE[owner.id]?.[id];
      if (only === false) {
        // shown as its off state only, in the off-state slot
        place(id, name, n, cmds.get(idpos, "Unbuttonpos", owner) || buttonpos, false, owner);
        continue;
      }
      if (owner.type === HERO && id === CANCEL) {
        place(id, name, RESEARCH, buttonpos, true, owner);
      } else {
        place(id, name, n, buttonpos, true, owner);
      }
      const unbuttonpos = cmds.get(idpos, "Unbuttonpos", owner);
      if (unbuttonpos !== "" && unbuttonpos !== buttonpos && only !== true) {
        place(id, name, STANDARD, unbuttonpos, false, owner);
      }
      const researchpos = cmds.get(idpos, "Researchbuttonpos", owner);
      if (researchpos !== "") place(id, name, RESEARCH, researchpos, true, owner);
    }
  };

  fill(STANDARD, unit);
  const builder = unit.build && data.units[unit.build];
  if (builder) fill(BUILD, builder);

  return { grid, cells, showResearch: unit.type === HERO, showBuild: Boolean(builder) };
}

/** Key shown on a button: Hotkey on the standard card, Researchhotkey otherwise. */
export function buttonKey(cmds, cell, card) {
  const { id, state, owner } = cell;
  const hotkey = cmds.get(id, state ? "Hotkey" : "Unhotkey", owner);
  const research = cmds.get(id, "Researchhotkey", owner);
  if (hotkey !== "" && (card !== RESEARCH || id === CANCEL)) {
    return { key: keySymbol(hotkey.split(DELIMITER)[0]), passive: false };
  }
  if (research !== "") {
    return { key: keySymbol(research.split(DELIMITER)[0]), passive: card !== RESEARCH && hotkey === "" };
  }
  return { key: "", passive: false };
}

/* ------------------------------------------------------------------ */
/* Conflicts                                                           */
/* ------------------------------------------------------------------ */

function hotkeyBuckets(cmds, unit) {
  const hotkeys = {};
  const researchhotkeys = {};
  const record = (id, hotkey, keys) => {
    for (const key of hotkey.split(DELIMITER)) {
      if (key === "") continue;
      (keys[key] ||= new Set()).add(id);
    }
  };
  for (const id of getCommands(unit).keys()) {
    if (!cmds.exists(id)) continue;
    const hotkey = cmds.get(id, "Hotkey", unit);
    const unhotkey = cmds.get(id, "Unhotkey", unit);
    const research = cmds.get(id, "Researchhotkey", unit);
    if (unit.type === HERO && id === CANCEL) {
      record(id, hotkey, researchhotkeys);
    } else {
      record(id, hotkey, hotkeys);
      record(id, research, researchhotkeys);
    }
    if (unhotkey !== "") {
      if (hotkey !== unhotkey) {
        record(id, unhotkey, hotkeys);
      } else {
        const bp = cmds.get(id, "Buttonpos", unit);
        const ubp = cmds.get(id, "Unbuttonpos", unit);
        // Call to Arms / Back to Work can clash with itself
        if (ubp !== "" && bp !== ubp) record(id + "_", unhotkey, hotkeys);
      }
    }
  }
  return { hotkeys, researchhotkeys };
}

function clashing(buckets) {
  const ids = new Set();
  for (const set of Object.values(buckets)) {
    if (set.size > 1) for (const id of set) ids.add(id);
  }
  return ids;
}

/** Per card, the set of command keys ("id" or "id_") whose hotkey clashes. */
export function conflictsFor(cmds, unitId) {
  const unit = data.units[unitId];
  const out = [new Set(), new Set(), new Set()];
  if (!unit) return out;
  const b = hotkeyBuckets(cmds, unit);
  out[STANDARD] = clashing(b.hotkeys);
  if (unit.type === HERO) out[RESEARCH] = clashing(b.researchhotkeys);
  if (unit.build && data.units[unit.build]) {
    out[BUILD] = clashing(hotkeyBuckets(cmds, data.units[unit.build]).hotkeys);
  }
  return out;
}

export function hasConflict(cmds, unitId) {
  const unit = data.units[unitId];
  if (!unit) return false;
  const b = hotkeyBuckets(cmds, unit);
  for (const buckets of [b.hotkeys, b.researchhotkeys]) {
    for (const set of Object.values(buckets)) if (set.size > 1) return true;
  }
  if (unit.build) return hasConflict(cmds, unit.build);
  return false;
}

/* ------------------------------------------------------------------ */
/* Editing                                                             */
/* ------------------------------------------------------------------ */

/** Hotkey fields shown for a command, each a list of key codes. */
export function hotkeyFields(cmds, id, unit) {
  const out = [];
  for (const type of ["Hotkey", "Unhotkey", "Researchhotkey"]) {
    const v = cmds.get(id, type, unit);
    if (v !== "") out.push({ type, keys: v.split(DELIMITER) });
  }
  return out;
}

export const TIP_TYPES = ["Tip", "Untip", "Researchtip", "Revivetip", "Awakentip"];

function retip(cmds, id, unit, type, fields, options) {
  const tipType = { Hotkey: "Tip", Unhotkey: "Untip", Researchhotkey: "Researchtip" }[type] || type;
  if (!cmds.exists(id, tipType)) return;
  const start = options.position === "start";
  const pattern = start ? START_PATTERN : END_PATTERN;
  const other = start ? END_PATTERN : START_PATTERN;
  const tips = cmds.get(id, tipType, unit).split(LINE_SPLIT);
  const tip = tips.map((line, i) => {
    let t = line.replace(/"/g, "");
    if (t.startsWith("|cffc3dbff")) return t; // hint lines
    // several fields = one key per line (upgrade tiers), else same key on all
    const k = fields.length > 1 ? i : 0;
    const info = keyInfo(fields[k]);
    if (!info) return t;
    let mark = "(|cffffcc00" + info.symbol.toUpperCase() + "|r)";
    mark = start ? mark + " " : " " + mark;
    if (t.match(pattern)) {
      t = t.replace(pattern, mark);
    } else {
      if (t.match(other)) t = t.replace(other, "");
      t = t.replace(/\|cffffcc00(\w+)\|r/gi, "$1");
      t = start ? mark + t : t + mark;
    }
    if (t.includes(DELIMITER)) t = '"' + t + '"';
    return t;
  }).join(DELIMITER);
  cmds.set(id, tipType, unit, tip);
}

function setHotkey(cmds, id, unit, type, keyCodeHotkey, index, options) {
  if (!cmds.exists(id, type)) return;
  const keys = cmds.get(id, type, unit).split(DELIMITER);
  const fields = keys.map((k, i) => (index < 0 || i === index ? keyCodeHotkey : k));
  cmds.set(id, type, unit, fields.join(DELIMITER).toUpperCase());
  if (options.tooltips) {
    retip(cmds, id, unit, type, fields, options);
    retip(cmds, id, unit, "Awakentip", fields, options);
    retip(cmds, id, unit, "Revivetip", fields, options);
  }
}

/** Applies a key press to one hotkey field. Returns false if the key is unusable. */
export function editHotkey(cmds, id, unit, type, index, keyCode, options) {
  const info = data.keyInfo[keyCode];
  if (!info) return false;
  const bp = cmds.get(id, "Buttonpos", unit);
  const ubp = cmds.get(id, "Unbuttonpos", unit);
  const samePositions = ubp === "" || bp === ubp;
  if (samePositions && options.spiritLink) {
    for (const t of ["Hotkey", "Unhotkey", "Researchhotkey"]) {
      setHotkey(cmds, id, unit, t, info.hotkey, -1, options);
    }
  } else {
    setHotkey(cmds, id, unit, type, info.hotkey, index, options);
  }
  return true;
}

/** Keys per command card row, for grid mode. */
export const GRID_LAYOUTS = {
  qwerty: { label: "QWERTY", rows: ["QWER", "ASDF", "ZXCV"] },
  azerty: { label: "AZERTY", rows: ["AZER", "QSDF", "WXCV"] },
};

/**
 * Grid mode: every button's key becomes the key under its slot, for every
 * command at once. Upgrade tiers ("A,A,A") get the slot key on each tier.
 * Per-unit position overrides (a handful of shop variants) keep their keys.
 */
export function applyGrid(cmds, rows, options) {
  const keyAt = (pos) => {
    const [x, y] = pos.split(DELIMITER).map(Number);
    return rows[y]?.[x];
  };
  const pairs = [
    ["Hotkey", "Buttonpos"],
    ["Unhotkey", "Unbuttonpos"],
    ["Researchhotkey", "Researchbuttonpos"],
  ];
  let changed = 0;
  for (const id of Object.keys(cmds.defaults)) {
    for (const [hkType, posType] of pairs) {
      const current = cmds.get(id, hkType);
      if (current === "") continue;
      // an unbutton in the same slot as its button shares that key
      const pos = cmds.get(id, posType) || (hkType === "Unhotkey" ? cmds.get(id, "Buttonpos") : "");
      if (!pos) continue;
      const key = keyAt(pos);
      if (!key) continue;
      const tiers = current.split(DELIMITER).length;
      const fields = Array(tiers).fill(key);
      const value = fields.join(DELIMITER);
      if (value === current) continue;
      cmds.set(id, hkType, undefined, value);
      if (options.tooltips) retip(cmds, id, undefined, hkType, fields, options);
      changed++;
    }
  }
  return changed;
}

export function resetCommand(cmds, id) {
  cmds.clear(id);
  const build = data.buildCommands[id];
  if (build) cmds.clear(build);
}

/**
 * Moves a button to (toX, toY) on card n, swapping with whatever is there.
 * `from` and `to` are grid keys ("id" or "id_" for an unbutton); `to` is
 * null for an empty slot.
 */
export function moveButton(cmds, unitId, n, grid, from, to, toX, toY) {
  if (from === to) return;
  let unit = data.units[unitId];
  if (n === BUILD && unit.build) unit = data.units[unit.build];
  const posType = (key) => (n !== RESEARCH || key === CANCEL ? "Buttonpos" : "Researchbuttonpos");
  const base = (key) => {
    const raw = key.endsWith("_") ? key.slice(0, -1) : key;
    return data.buildCommands[raw] || raw;
  };
  const where = (key) => {
    for (const [y, row] of grid[n].entries()) {
      const x = row.indexOf(key);
      if (x >= 0) return x + DELIMITER + y;
    }
    return "";
  };
  const write = (key, pos) => {
    const id = base(key);
    if (key.endsWith("_")) {
      cmds.set(id, "Unbuttonpos", unit, pos);
      return;
    }
    const type = posType(id);
    const before = cmds.get(id, type, unit);
    cmds.set(id, type, unit, pos);
    // two-state buttons sharing a slot move together
    if (type === "Buttonpos") {
      const un = cmds.get(id, "Unbuttonpos", unit);
      if (un !== "" && un === before) cmds.set(id, "Unbuttonpos", unit, pos);
    }
  };
  const fromPos = where(from);
  const newPos = toX + DELIMITER + toY;
  // compare against the stored value so the unbutton follows correctly
  if (to) write(to, fromPos);
  write(from, newPos);
}

/* ------------------------------------------------------------------ */
/* Tooltips                                                            */
/* ------------------------------------------------------------------ */

/** Splits a tooltip into lines of { text, color } runs for rendering. */
export function tipLines(tip) {
  if (!tip) return [];
  return tip.split(LINE_SPLIT).map((line) => {
    const t = line.replace(/"/g, "");
    const runs = [];
    const re = /\|c[0-9a-f]{2}([0-9a-f]{6})(.*?)\|r/gi;
    let last = 0;
    let m;
    while ((m = re.exec(t))) {
      if (m.index > last) runs.push({ text: t.slice(last, m.index) });
      runs.push({ text: m[2], color: "#" + m[1].toLowerCase() });
      last = re.lastIndex;
    }
    if (last < t.length) runs.push({ text: t.slice(last) });
    return runs;
  });
}

/** Tooltip to editable text: one line per tier, *K* = gold key, ^x^ = hint. */
export function tipToText(tip) {
  return tip.split(LINE_SPLIT).map((line) =>
    line
      .replace(/"/g, "")
      .replace(/\|cffffcc00([^|]+)\|r/gi, "*$1*")
      .replace(/\|cffc3dbff([^|]+)\|r/gi, "^$1^"),
  ).join("\n");
}

export function textToTip(text) {
  return text.split("\n").map((line) => {
    let t = line.replace(/"/g, "").trim();
    t = t.replace(/\*([^*]+)\*/g, "|cffffcc00$1|r");
    t = t.replace(/\^([^^]+)\^/g, "|cffc3dbff$1|r");
    if (t.includes(DELIMITER)) t = '"' + t + '"';
    return t;
  }).filter((t) => t !== "").join(DELIMITER);
}

/* ------------------------------------------------------------------ */
/* Lookups                                                             */
/* ------------------------------------------------------------------ */

export function searchUnits(query) {
  const q = query.toLowerCase().trim();
  if (q.length < 2) return [];
  const out = [];
  for (const [id, u] of Object.entries(data.units)) {
    if (u.type === OTHER || !u.name) continue;
    const name = unitLabel(id).toLowerCase().replace(/[‘’]/g, "'");
    if (name.includes(q) || id === q) out.push(id);
  }
  return out.sort((a, b) => {
    const an = data.units[a].name.toLowerCase().startsWith(q) ? 0 : 1;
    const bn = data.units[b].name.toLowerCase().startsWith(q) ? 0 : 1;
    return an - bn;
  });
}

export function unitsWithCommand(command) {
  return Object.entries(data.units)
    .filter(([, u]) => u.commands?.some(([c]) => c === command))
    .map(([id]) => id);
}

export function raceOf(unitId) {
  const race = data.units[unitId]?.race;
  return data.campaignRaces[race] || race;
}
