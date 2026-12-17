import React from "react";
import { getUnitImage } from "../replay-lab/PlaystyleReport";
import PlaystyleTriangle, { triangleCompare, triangleParts, RACE_ICON } from "./PlaystyleTriangle";

// Fewer main-race games than this and the map is too thin to read
export const SHEET_MIN_GAMES = 4;
// The top cell holds at least this share of games before it names the style
export const HEADLINE_SHARE = 0.4;

const NOUN = { expand: "expand", tech: "tech", "1 base": "one-base" };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Aggressive tech" when one path and stance holds enough games, else "Mixed". */
export function sheetHeadline(sheet) {
  if (!sheet?.cells?.length) return null;
  const top = [...sheet.cells].sort((a, b) => b.games - a.games)[0];
  if (top.games / sheet.games < HEADLINE_SHARE) return { text: "Mixed", games: null };
  return { text: `${cap(top.stance)} ${NOUN[top.path]}`, games: top.games };
}

const PATH_WORDS = { expand: "expand", tech: "tech", "1 base": "one base" };
// A path takes at least this share of a side's games to be named in its clause
const SIDE_PATH_SHARE = 0.3;

/**
 * How the player changes with their spawn: "One base or tech when outside",
 * when a side with enough games mostly plays a different path from their
 * overall habit. Null when spawns are unknown or nothing changes.
 */
export function sideClause(sheet) {
  if (!sheet?.sides || !sheet.cells?.length) return null;
  const overall = {};
  for (const c of sheet.cells) overall[c.path] = (overall[c.path] || 0) + c.games;
  const habit = Object.entries(overall).sort((a, b) => b[1] - a[1])[0][0];
  for (const side of ["outside", "inside"]) {
    const s = sheet.sides[side];
    if (!s || s.games < SHEET_MIN_GAMES) continue;
    const ranked = Object.entries(s.paths).sort((a, b) => b[1] - a[1]);
    if (ranked[0][0] === habit) continue;
    const named = ranked.filter(([path, n]) => path !== habit && n / s.games >= SIDE_PATH_SHARE);
    if (named.length === 0) continue;
    const words = named.map(([path]) => PATH_WORDS[path]).join(" or ");
    return { side, text: `${cap(words)} when ${side}`, games: named.reduce((t, [, n]) => t + n, 0), of: s.games };
  }
  return null;
}

/** A map name from the replay's file name: "w3c_260615_Arathor_v1.2.w3x" -> "Arathor". */
export function cleanMapName(raw) {
  if (!raw) return "";
  const base = raw.split(/[\\/]/).pop().replace(/\.w3[xm]$/i, "").replace(/^\(\d\)/, "");
  const parts = base.split(/[_ ]/).filter((p) => p && !/^\d+$/.test(p) && !["w3c", "4v4"].includes(p.toLowerCase()) && !/^v\d/i.test(p));
  // "MountHyjal" -> "Mount Hyjal"
  return (parts[0] || base).replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * The preview card's playstyle: the map, a one-line caption, and the rare
 * surprise. `lead` (the control-group fingerprint) sits beside the map, with
 * the caption below both. Spans only: the card is a button.
 */
export default function PlaystyleSheet({ sheet, lead = null, name = null }) {
  if (!sheet || sheet.games < SHEET_MIN_GAMES) return null;
  const parts = triangleParts(sheet);
  const multi = parts.length > 1;
  const tri = triangleCompare(sheet, parts[0]);
  const side = sideClause(sheet);
  const s = sheet.surprise;
  return (
    <span className={`pss${lead ? " pss--stack" : ""}`}>
      <span className="pss-maps">
        {lead}
        <PlaystyleTriangle sheet={sheet} name={name} />
      </span>
      <span className="pss-side">
        {multi ? (
          <span className="pst-rows">
            {parts.map((p) => {
              const t = triangleCompare(sheet, p);
              if (!t) return null;
              return (
                <span className="pst-row" key={p.race} title={`${p.games} games as ${p.race}`}>
                  {RACE_ICON[p.race] && <img src={RACE_ICON[p.race]} alt={p.race} className="pst-row-race" />}
                  <span className="pst-row-hl" style={{ color: t.style?.color || "#fff" }}>{t.style?.adj || "Balanced"}</span>
                  <span className="pss-cap">
                    {t.text}
                    {t.base && <span className="pss-of">, {p.race} avg {t.base}</span>}
                  </span>
                </span>
              );
            })}
          </span>
        ) : tri && (
          <span className="pst-head">
            <span className="pst-hl" style={{ color: tri.style?.color || "#fff" }}>{tri.style?.adj || "Balanced"}</span>
            <span className="pss-cap">
              {tri.text}
              {tri.race && <span className="pss-of">, {tri.race}</span>}
            </span>
          </span>
        )}
        {side && (
          <span className="pss-side-clause" title={`${side.games} of ${side.of} games on the ${side.side} spawn`}>
            {side.text}
            <span className="pss-of"> {side.games} of {side.of}</span>
          </span>
        )}
        {s?.kind === "ap-rush" && (
          <span className="pss-surprise" title={`Hunter's Hall and Ancient Protectors early in ${s.games} of ${sheet.games} games`}>
            <span className="ps-label ps-label--row">Surprise</span>
            <span className="pss-surprise-row">
              {getUnitImage("etrp") && <img src={getUnitImage("etrp")} alt="Ancient Protector rush" />}
              <span>AP rush{s.maps.length ? ` on ${s.maps.map(cleanMapName).join(", ")}` : ""}</span>
            </span>
          </span>
        )}
      </span>
    </span>
  );
}
