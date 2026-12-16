import React from "react";
import { raceIcons } from "../../lib/constants";

/*
 * Greed, safe, aggression: where a player's openings sit on a triangle.
 * Greed beats safe, safe beats aggression, aggression beats greed. Each game
 * counts toward the corners by its path and stance (WEIGHTS); the gold dot is
 * the player's average, the race icon their race's.
 */

// [greed, safe, aggression] for each stance and path
export const WEIGHTS = {
  "aggressive|expand": [0.75, 0, 0.25],
  "neutral|expand": [1, 0, 0],
  "defensive|expand": [0.5, 0.5, 0],
  "aggressive|tech": [0, 0, 1],
  "aggressive|1 base": [0, 0, 1],
  "neutral|tech": [1 / 3, 1 / 3, 1 / 3],
  "neutral|1 base": [1 / 3, 1 / 3, 1 / 3],
  "defensive|tech": [0, 1, 0],
  "defensive|1 base": [0, 1, 0],
};

// PLACEHOLDER: averages from a 10-player sample (Dec 2026). The relay should
// compute these over every game of the race and cache them.
export const RACE_AVG = {
  Human: [0.65, 0.239, 0.111],
  Orc: [0.484, 0.248, 0.268],
  Undead: [0.177, 0.413, 0.41],
  Random: [0.35, 0.317, 0.333],
};

export const STYLES = [
  { key: "greed", word: "Greed", adj: "Greedy", color: "var(--green)", icon: "/playstyle/greed.png" },
  { key: "safe", word: "Safe", adj: "Safe", color: "var(--cyan)", icon: "/playstyle/safe.png" },
  { key: "aggression", word: "Aggression", adj: "Aggressive", color: "var(--red)", icon: "/playstyle/aggression.png" },
];

const RACE_ICON = { Human: raceIcons.human, Orc: raceIcons.orc, Undead: raceIcons.undead, "Night Elf": raceIcons.elf, Random: raceIcons.random };

/** The player's average [greed, safe, aggression] from the sheet's cells. */
export function triangleAverage(sheet) {
  const s = [0, 0, 0];
  let n = 0;
  for (const c of sheet?.cells || []) {
    const w = WEIGHTS[`${c.stance}|${c.path}`];
    if (!w || !c.games) continue;
    for (let i = 0; i < 3; i++) s[i] += w[i] * c.games;
    n += c.games;
  }
  return n ? s.map((v) => v / n) : null;
}

/** "Greedy" when one corner holds at least 45%, else "Balanced". */
export function triangleHeadline(avg) {
  if (!avg) return null;
  const i = avg.indexOf(Math.max(...avg));
  return avg[i] >= 0.45 ? { style: STYLES[i], index: i } : { style: null, index: i };
}

const VW = 340;
const VH = 330;
const SIDE = 238;
const TOP = 48;
const G = [VW / 2 - SIDE / 2, TOP + (SIDE * Math.sqrt(3)) / 2];
const S = [VW / 2 + SIDE / 2, G[1]];
const A = [VW / 2, TOP];
const C = [(G[0] + S[0] + A[0]) / 3, (G[1] + S[1] + A[1]) / 3];
const P = (w) => [w[0] * G[0] + w[1] * S[0] + w[2] * A[0], w[0] * G[1] + w[1] * S[1] + w[2] * A[1]];
const ICON = 34;

function Grid() {
  const lines = [];
  for (let i = 1; i < 5; i++) {
    const k = i / 5;
    [
      [[k, 1 - k, 0], [k, 0, 1 - k]],
      [[1 - k, k, 0], [0, k, 1 - k]],
      [[1 - k, 0, k], [0, 1 - k, k]],
    ].forEach(([a, b], j) => {
      const u = P(a);
      const v = P(b);
      lines.push(<line key={`${i}-${j}`} x1={u[0]} y1={u[1]} x2={v[0]} y2={v[1]} className="pst-grid" />);
    });
  }
  return lines;
}

function Corner({ style, at, place }) {
  // place: "left" | "right" bottom corners, "top" for the apex
  const x = place === "top" ? at[0] - ICON / 2 : place === "left" ? at[0] - ICON * 1.05 : at[0] + ICON * 0.05;
  const y = place === "top" ? at[1] - ICON - 8 : at[1] + 8;
  const label = place === "top"
    ? { x: x + ICON + 8, y: y + ICON / 2 + 4, anchor: "start" }
    : { x: x + ICON / 2, y: y + ICON + 15, anchor: "middle" };
  return (
    <g>
      <image href={style.icon} x={x} y={y} width={ICON} height={ICON} />
      <rect x={x} y={y} width={ICON} height={ICON} rx={2} className="pst-corner" style={{ stroke: style.color }} />
      <text x={label.x} y={label.y} textAnchor={label.anchor} className="pst-cl" style={{ fill: style.color }}>{style.word}</text>
    </g>
  );
}

/** One faint dot per game, packed around the point its path and stance maps to. */
function GameDots({ sheet }) {
  const dots = [];
  for (const c of sheet.cells) {
    const w = WEIGHTS[`${c.stance}|${c.path}`];
    if (!w || !c.games) continue;
    const p = P(w);
    const q = [C[0] + (p[0] - C[0]) * 0.72, C[1] + (p[1] - C[1]) * 0.72];
    for (let i = 0; i < c.games; i++) {
      const r = 4.2 * Math.sqrt(i) * 1.3;
      const a = i * 2.39996;
      dots.push(<circle key={`${c.stance}-${c.path}-${i}`} cx={q[0] + r * Math.cos(a)} cy={q[1] + r * Math.sin(a)} r={3.5} className="pst-game" />);
    }
  }
  return dots;
}

const pct = (v) => `${Math.round(v * 100)}%`;

export default function PlaystyleTriangle({ sheet, name }) {
  const avg = triangleAverage(sheet);
  if (!avg) return null;
  const race = RACE_AVG[sheet.race];
  const you = P(avg);
  const rp = race && P(race);
  const rr = 12;
  const label = `${name ? `${name}: ` : ""}${STYLES.map((s, i) => `${s.word} ${pct(avg[i])}`).join(", ")}${race ? `. ${sheet.race} average: ${STYLES.map((s, i) => `${s.word} ${pct(race[i])}`).join(", ")}` : ""}`;
  return (
    <span className="pst-wrap">
    <svg className="pst" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label={label}>
      <polygon points={[A, S, G].map((p) => p.join(",")).join(" ")} className="pst-fill" />
      <Grid />
      <polygon points={[A, S, G].map((p) => p.join(",")).join(" ")} className="pst-edge" />
      <Corner style={STYLES[0]} at={G} place="left" />
      <Corner style={STYLES[1]} at={S} place="right" />
      <Corner style={STYLES[2]} at={A} place="top" />
      <GameDots sheet={sheet} />
      {rp && (
        <g>
          <line x1={rp[0]} y1={rp[1]} x2={you[0]} y2={you[1]} className="pst-link" />
          <circle cx={rp[0]} cy={rp[1]} r={rr} className="pst-race" />
          {RACE_ICON[sheet.race] && <image href={RACE_ICON[sheet.race]} x={rp[0] - rr * 0.68} y={rp[1] - rr * 0.68} width={rr * 1.36} height={rr * 1.36} />}
        </g>
      )}
      <circle cx={you[0]} cy={you[1]} r={8} className="pst-you" />
    </svg>
    <span className="pst-legend">
      <span className="pst-key"><span className="pst-key-you" />{name || "Player"}</span>
      {race && (
        <span className="pst-key">
          <span className="pst-key-race">{RACE_ICON[sheet.race] && <img src={RACE_ICON[sheet.race]} alt="" />}</span>
          {sheet.race} average
        </span>
      )}
      <span className="pst-key"><span className="pst-key-game" />one game</span>
    </span>
    </span>
  );
}

/** "72% greed, Human average 65%": the headline corner against the race. */
export function triangleCompare(sheet) {
  const avg = triangleAverage(sheet);
  const head = triangleHeadline(avg);
  if (!head) return null;
  const race = RACE_AVG[sheet.race];
  const i = head.index;
  return {
    style: head.style,
    text: `${pct(avg[i])} ${STYLES[i].word.toLowerCase()}`,
    race: race ? `${sheet.race} average ${pct(race[i])}` : null,
  };
}
