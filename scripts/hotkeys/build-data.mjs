#!/usr/bin/env node
/**
 * Builds the /hotkeys data from J.C. Fields' Warcraft III Hotkey Editor
 * (MIT, https://github.com/jcfieldsdev/warcraft3-hotkey-editor).
 *
 *   git clone --depth 1 https://github.com/jcfieldsdev/warcraft3-hotkey-editor /tmp/hk
 *   node scripts/hotkeys/build-data.mjs /tmp/hk/www
 *
 * Writes:
 *   src/lib/hotkeys/data.json        units, common commands, key table, icon map
 *   src/lib/hotkeys/tree.json        the curated unit list per race
 *   public/hotkeys/presets/*.txt     default.txt (the baseline) + presets
 *   public/hotkeys/icons/*.jpg       classic icons, 64px (macOS sips; jpg because
 *                                    Amplify rewrites .webp to index.html)
 *
 * Which neutral buildings each 4v4 map has comes from map_neutrals.py, run
 * separately, because it needs the map files themselves.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { Window } from "happy-dom";

const src = process.argv[2];
if (!src) {
  console.error("usage: build-data.mjs <path to warcraft3-hotkey-editor/www>");
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const out = (...p) => path.join(root, ...p);

/* ---- data.js -> data.json ---- */
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(path.join(src, "scripts/data.js"), "utf8") + ";this.data = data;",
  ctx,
);
const d = ctx.data;

// Classic icons ship; Reforged art only fills the few with no classic version.
const iconNames = { ...d.icons.reforged.commands, ...d.icons.classic.commands };
const classicDir = path.join(src, "icons/classic");
const reforgedDir = path.join(src, "icons/reforged");
const usedIcons = new Set(["btnsheep", "btnorcrallypoint", "btnrallypointundead", "btnrallypointnightelf", "btnrallypoint"]);
for (const name of Object.values(iconNames)) {
  usedIcons.add(name);
  // research-card variants: passives drop "pas", autocast drops "off"
  if (name.startsWith("pas")) usedIcons.add(name.slice(3));
  if (name.endsWith("off")) usedIcons.add(name.slice(0, -3));
}

const data = {
  keyInfo: d.keyInfo,
  buildCommands: d.buildCommands,
  campaignRaces: d.campaignRaces,
  common: d.common,
  units: d.units,
  icons: iconNames,
};
fs.mkdirSync(out("src/lib/hotkeys"), { recursive: true });
fs.writeFileSync(out("src/lib/hotkeys/data.json"), JSON.stringify(data));

/* ---- index.html unit lists -> tree.json ---- */
const win = new Window();
win.document.write(fs.readFileSync(path.join(src, "index.html"), "utf8"));
const doc = win.document;

function readList(ul) {
  const items = [];
  for (const li of ul.children) {
    if (li.tagName !== "LI") continue;
    const a = li.querySelector(":scope > a");
    const sub = li.querySelector(":scope > ul");
    const label = a ? a.textContent.trim() : li.firstChild.textContent.trim();
    const node = { label };
    if (a) {
      node.id = a.getAttribute("href").replace("#", "");
      if (a.classList.contains("nocmds")) node.nocmds = true;
    }
    if (sub) node.children = readList(sub);
    items.push(node);
  }
  return items;
}

const tree = {};
for (const section of doc.querySelectorAll("main > section")) {
  const race = section.id.replace("units_", "");
  const groups = [];
  let heading = null;
  let subheading = null;
  for (const el of section.children) {
    if (el.tagName === "H3") { heading = el.textContent.trim(); subheading = null; }
    if (el.tagName === "H4") subheading = el.textContent.trim();
    if (el.tagName === "UL") {
      groups.push({ heading, subheading, items: readList(el) });
    }
  }
  tree[race] = groups;
}
fs.writeFileSync(out("src/lib/hotkeys/tree.json"), JSON.stringify(tree, null, 1));
await win.happyDOM.close();

/* ---- presets ---- */
const presetDir = out("public/hotkeys/presets");
fs.mkdirSync(presetDir, { recursive: true });
for (const f of ["default.txt", "grid-en.txt", "qweas.txt", "qweaz-en.txt", "heroes.txt"]) {
  fs.copyFileSync(path.join(src, "hotkeys", f), path.join(presetDir, f));
}

/* ---- icons ---- */
const iconOut = out("public/hotkeys/icons");
fs.rmSync(iconOut, { recursive: true, force: true });
fs.mkdirSync(iconOut, { recursive: true });
let made = 0;
for (const name of usedIcons) {
  const classic = path.join(classicDir, name + ".png");
  const reforged = path.join(reforgedDir, name + ".jpg");
  const to = path.join(iconOut, name + ".jpg");
  if (fs.existsSync(classic)) {
    // classic art is 64px already
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "88", classic, "--out", to], { stdio: "ignore" });
  } else if (fs.existsSync(reforged)) {
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", "-z", "64", "64", reforged, "--out", to], { stdio: "ignore" });
  } else {
    continue;
  }
  made++;
}
console.log(`units ${Object.keys(d.units).length}, icons converted ${made}`);
