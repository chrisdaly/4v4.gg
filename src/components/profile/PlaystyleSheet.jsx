import React from "react";
import { getUnitImage } from "../replay-lab/PlaystyleReport";

// Fewer main-race games than this and the map is too thin to read
export const SHEET_MIN_GAMES = 4;
// The top cell holds at least this share of games before it names the style
export const HEADLINE_SHARE = 0.4;

const NOUN = { expand: "expand", tech: "tech", "1 base": "one-base" };
const PX = { expand: -1, "1 base": 0, tech: 1 };
const SY = { aggressive: 1, neutral: 0, defensive: -1 };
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
 * The player's games on a small map: Expand left, Tech right, Aggressive up,
 * Defensive down. A bubble per path and stance sized by games; the gold dot
 * is their average.
 */
function Quad({ sheet, size = 132 }) {
  const m = 16;
  const w = size - 2 * m;
  const X = (v) => m + w / 2 + v * w * 0.36;
  const Y = (v) => m + w / 2 - v * w * 0.36;
  const n = sheet.games;
  const label = sheet.cells.filter((c) => c.games).map((c) => `${cap(c.stance)} ${NOUN[c.path]} ${c.games}`).join(", ");
  return (
    <svg className="pss-quad" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Games by path and stance: ${label}`}>
      <rect x={m} y={m} width={w} height={w} className="pss-frame" />
      <line x1={size / 2} y1={m} x2={size / 2} y2={m + w} className="pss-axis" />
      <line x1={m} y1={size / 2} x2={m + w} y2={size / 2} className="pss-axis" />
      <text x={size / 2} y={m - 5} textAnchor="middle" className="pss-al">Aggressive</text>
      <text x={size / 2} y={m + w + 11} textAnchor="middle" className="pss-al">Defensive</text>
      <text x={m - 5} y={size / 2} textAnchor="middle" className="pss-al" transform={`rotate(-90 ${m - 5} ${size / 2})`}>Expand</text>
      <text x={m + w + 5} y={size / 2} textAnchor="middle" className="pss-al" transform={`rotate(90 ${m + w + 5} ${size / 2})`}>Tech</text>
      {sheet.cells.filter((c) => c.games).map((c) => (
        <circle key={`${c.stance}-${c.path}`} cx={X(PX[c.path])} cy={Y(SY[c.stance])} r={3 + 10 * Math.sqrt(c.games / n)} className="pss-bub">
          <title>{`${cap(c.stance)} ${NOUN[c.path]}: ${c.games} of ${n} games`}</title>
        </circle>
      ))}
      <circle cx={X(sheet.avg.x)} cy={Y(sheet.avg.y)} r={5} className="pss-dot">
        <title>{`Average of ${n} games`}</title>
      </circle>
    </svg>
  );
}

/**
 * The preview card's playstyle: the map, a one-line caption, and the rare
 * surprise. `lead` (the control-group fingerprint) sits beside the map, with
 * the caption below both. Spans only: the card is a button.
 */
export default function PlaystyleSheet({ sheet, lead = null }) {
  if (!sheet || sheet.games < SHEET_MIN_GAMES) return null;
  const head = sheetHeadline(sheet);
  const side = sideClause(sheet);
  const s = sheet.surprise;
  return (
    <span className={`pss${lead ? " pss--stack" : ""}`}>
      <span className="pss-maps">
        {lead}
        <Quad sheet={sheet} />
      </span>
      <span className="pss-side">
        <span className="pss-cap">
          {head.text}
          {head.games != null && <span className="pss-of"> {head.games} of {sheet.games}</span>}
        </span>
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
