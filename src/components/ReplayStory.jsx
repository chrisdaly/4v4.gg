import Game from "./Game";
import ChatMessage from "./chat/ChatMessage";
import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { getMapImageUrl } from "../lib/formatters";
import { raceIcons } from "../lib/constants";

// Scrollytelling map: a pinned minimap on the left, five story steps on the
// right. Each step draws one still scene (no animated trails: order targets
// are too noisy to read as movement).
//   openings - each hero's first creep camp, level-3 time, harassers
//   expos    - second bases as they land
//   fight    - everyone where they were when it started; missing players ringed,
//              with a dashed line to the fight

const TEAM_HEX = { 1: "#4da6ff", 2: "#ef4444" };
const raceSrc = (r) => raceIcons[r === "nightelf" ? "elf" : r] || raceIcons.random;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function posAt(data, name, t) {
  const tr = data.tracks[name] || [];
  const home = data.spawns.find((s) => s.name === name);
  const q = tr[Math.max(0, Math.min(tr.length - 1, Math.floor(t / 30)))];
  return q ? { x: q[0], y: q[1] } : { x: home.x, y: home.y };
}

const sumLv = (hs) => hs.reduce((a, h) => a + h.lv, 0);
const teamGain = (st, tm) => Object.entries(st.heroes || {})
  .filter(([n]) => st.roster.present[tm].includes(n))
  .reduce((a, [, h]) => a + sumLv(h.after) - sumLv(h.before), 0);
const HOTKEY_ICON = { ubsp: "btndestroyer", uobs: "btnobsidianstatue", ehpr: "btnhippogriffrider", edtm: "btnravenform", edcm: "btnbearform", owyv: "btnwyvernrider", ospm: "btnspiritwalker", hmtt: "btnseigeengine", hrtt: "btnseigeenginewithmissles", esen: "btnhuntress", nfsh: "btnforesttrollshadowpriest" };
const ITEM_ICON = {
  plcl: "btnlesserclaritypotion", hslv: "btnhealingsalve", rnec: "btnrodofnecromancy", sreg: "btnscrollofregenerationgreen",
  shas: "btnscrollofhaste", skul: "btnsacrificialskull", bspd: "btnbootsofspeed", stwp: "btnscrolluber",
  stel: "btnstaffofteleportation", pman: "btnpotionbluesmall", dust: "btndustofappearance", cnob: "btncirclet",
  phea: "btnpotiongreensmall", pnvl: "btnlesserinvulneralbility", spre: "btnstaffofpreservation", mcri: "btnmechanicalcritter",
  shea: "btnscroll", tsct: "btnhumanwatchtower", ssan: "btnstaffofsanctuary", oli2: "btnorboflightning", oslo: "btnorbofslowness",
  ocor: "btnorbofcorruption", oven: "btnorbofvenom", tret: "btntomeofretraining", pams: "btnsnazzypotion", moon: "btnmoonstone",
  wneg: "btnwandofneutralization", pinv: "btnlesserinvisibility", ckng: "btnhelmutpurple", rst1: "btngauntletsofogrepower",
  prvt: "btnperiapt", tgrh: "btngreathall", spro: "btnscrollofprotection",
};
const ULT_ICON = {
  AHmt: "btnmassteleport", AHav: "btnavatar", AHre: "btnresurrection", AHpx: "btnmarkoffire", AOww: "btnwhirlwind", AOeq: "btnearthquake",
  AOvd: "btnbigbadvoodoospell", AUan: "btnanimatedead", AUdd: "btndeathanddecay", AUin: "btninfernal", AUls: "btnlocustswarm",
  AEme: "btnmetamorphosis", AEtq: "btntranquility", AEsf: "btnstarfall", ANdo: "btndoom",
};
const itemSrc = (id) => (ITEM_ICON[id] ? `/hotkeys/icons/${ITEM_ICON[id]}.jpg` : null);
// a sold item: its icon, reddened and crossed out
function SoldIcon({ id, t }) {
  return (
    <span className="soldwrap" title={`sold ${id === "stwp" ? "the free Town Portal" : "an item"} at ${mmss(t)}`}>
      <span className="it soldit">
        <img src={itemSrc(id) || ""} alt="sold Town Portal" />
        <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M4 4L24 24" stroke="#ff4d3d" strokeWidth="2.5" strokeLinecap="round" /></svg>
      </span>
      <span className="soldlbl">sold</span>
    </span>
  );
}
// the scoreboard, pinned where the map was: the lines a step talks about stay lit, the rest dim
const BOARD_ROWS = [
  ["heroKills", "Heroes killed", (v) => v],
  ["xp", "Hero XP", (v) => `${(v / 1000).toFixed(1)}k`],
  ["goldMined", "Gold mined", (v) => `${(v / 1000).toFixed(1)}k`],
  ["woodMined", "Wood mined", (v) => `${(v / 1000).toFixed(1)}k`],
  ["upkeepLost", "Lost to upkeep", (v) => `${(v / 1000).toFixed(1)}k`, true],
  ["netGold", "Gold after upkeep", (v) => `${(v / 1000).toFixed(1)}k`],
  ["kills", "Units killed", (v) => v],
  ["largestArmy", "Largest army", (v) => v],
  ["final", "At final fight", (v) => (v ? "yes" : "no")],
];
// bars for the lines a board step talks about: team totals as one split bar, then every player on one scale
function BoardBars({ board, rows }) {
  const defs = BOARD_ROWS.filter(([k]) => rows.includes(k) && k !== "final");
  if (!defs.length) return null;
  return (
    <BarsBox>
      {defs.map(([key, label, fmt, low]) => {
        const tot = [1, 2].map((t) => (key === "largestArmy" ? Math.max(...board.filter((p) => p.team === t).map((p) => p[key])) : board.filter((p) => p.team === t).reduce((a, p) => a + p[key], 0)));
        const share = tot[0] / ((tot[0] + tot[1]) || 1);
        const better = low ? (tot[0] < tot[1] ? 1 : 2) : (tot[0] > tot[1] ? 1 : 2);
        return (
          <div key={key} className="blk">
            <div className="hd">{label}{key === "largestArmy" ? " (each team's biggest)" : ""}{low ? " (lower is better)" : ""}</div>
            {<div className="split" title={`Blue ${fmt(tot[0])} v Red ${fmt(tot[1])}`}>
              <span style={{ width: `${share * 100}%`, background: TEAM_HEX[1], opacity: better === 1 ? 1 : 0.55 }}>{fmt(tot[0])}</span>
              <span style={{ width: `${(1 - share) * 100}%`, background: TEAM_HEX[2], opacity: better === 2 ? 1 : 0.55 }}>{fmt(tot[1])}</span>
            </div>}

          </div>
        );
      })}
    </BarsBox>
  );
}
const BarsBox = styled.div`
  display: flex; flex-direction: column; gap: var(--space-4); margin-top: var(--space-3);
  .hd { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; color: var(--grey-light); margin-bottom: 6px; }
  .split { position: relative; }
  .split::after { content: ""; position: absolute; left: 50%; top: -3px; bottom: -3px; border-left: 2px dashed rgba(255, 255, 255, 0.7); }
  .split { display: flex; height: 30px; border-radius: 2px; overflow: hidden; margin-bottom: 8px; }
  .split span { display: flex; align-items: center; padding: 0 6px; font: 700 var(--text-xxs) var(--font-mono); color: #0b0a08; white-space: nowrap; overflow: hidden; }
  .split span:last-child { justify-content: flex-end; }
  .pair { display: grid; grid-template-columns: 44px 1fr 52px; align-items: center; gap: 8px; height: 20px; }
  .pair .tm { font: 700 var(--text-xxs) var(--font-mono); text-transform: uppercase; }
  .pair .bar { height: 12px; }
  .row { display: grid; grid-template-columns: 110px 1fr 52px; align-items: center; gap: 8px; height: 18px; }
  .nm { font: var(--text-xs) var(--font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar { height: 8px; background: rgba(255, 255, 255, 0.06); border-radius: 1px; }
  .bar i { display: block; height: 100%; border-radius: 1px; opacity: 0.85; }
  .v { font: var(--text-xxs) var(--font-mono); color: #ddd; text-align: right; }
`;
// what laming cost each side: each bar is the damage a team took (lower is better), towers are spend
function LameBars({ lame }) {
  const rows = [
    ["chase", "Lamer's stops where enemy heroes came", (v) => v],
    ["workers", "Workers re-made after raids", (v) => v],
    ["rebuilt", "Expansions rebuilt", (v) => v],
    ["towers", "Gold spent on towers", (v) => `${(v / 1000).toFixed(1)}k`],
    ["tps", "Gold spent on Town Portals", (v) => `${(v / 1000).toFixed(1)}k`],
    ["repairs", "Repair orders", (v) => v],
  ].filter(([k]) => lame[k] && lame[k][0] + lame[k][1] > 0);
  return (
    <BarsBox>
      {rows.map(([k, label, fmt]) => {
        const [a, b] = lame[k];
        const mx = Math.max(a, b, 1);
        return (
          <div key={k} className="blk">
            <div className="hd">{label}{["chase", "workers", "rebuilt"].includes(k) ? " (suffered by each team)" : ""}</div>
            {[a, b].map((v, i) => (
              <div key={i} className="pair">
                <span className="tm" style={{ color: TEAM_HEX[i + 1] }}>{i === 0 ? "Blue" : "Red"}</span>
                <span className="bar"><i style={{ width: `${(v / mx) * 100}%`, background: TEAM_HEX[i + 1] }} /></span>
                <span className="v">{fmt(v)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </BarsBox>
  );
}
// who was ahead, minute by minute, as two small charts on one time axis: strength (hero levels, exact) on top,
// income (gold + wood spent) below. Blue fills above each zero line, Red below. This step's time is left bright
// and the rest dimmed; fights are ticks on the axis.
function LeadStrip({ data, st }) {
  const W = 600, L = 118, R = 54, rowH = 44, gap = 10, axis = 16;
  const dur = data.durationSec / 60;
  const X = (m) => L + (m / dur) * (W - L - R);
  const rows = [
    { key: "h", label: "Strength", sub: "hero levels", icon: "btnattack", vals: data.heroLead || [], fmt: (v) => `${v > 0 ? "+" : ""}${v} lv` },
    { key: "s", label: "Income", sub: "gold + wood", icon: "btnchestofgold", vals: data.lead || [], fmt: (v) => `${v > 0 ? "+" : ""}${(v / 1000).toFixed(1)}k` },
  ].filter((r) => r.vals.length);
  const H = rows.length * (rowH + gap) + axis;
  const whole = ["board", "spawns", "summary", "lounge"].includes(st.kind);
  const a = (st.span ? st.span[0] : st.t0) / 60, b = Math.max((st.span ? st.span[1] : st.t1) / 60, a + 0.4);
  return (
    <LeadBox>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Hero level lead and spend lead per minute">
        <title>No army chart: replays record orders, not deaths, so the army alive at any minute is unknown.</title>
        {rows.map((r, k) => {
          const top = k * (rowH + gap), zero = top + rowH / 2;
          const mx = Math.max(...r.vals.map(Math.abs), r.key === "h" ? 3 : 1000);
          const Y = (v) => zero - (v / mx) * (rowH / 2 - 2);
          const pts = r.vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
          const line = `M${pts.join(" L")}`;
          const area = `${line} L${X(r.vals.length - 1).toFixed(1)},${zero} L${X(0)},${zero} Z`;
          const last = r.vals[r.vals.length - 1];
          return (
            <g key={r.key}>
              <clipPath id={`ls-${r.key}-up`}><rect x="0" y={top} width={W} height={rowH / 2} /></clipPath>
              <clipPath id={`ls-${r.key}-dn`}><rect x="0" y={zero} width={W} height={rowH / 2} /></clipPath>
              <image href={`/hotkeys/icons/${r.icon}.jpg`} x="0" y={top + 6} width="28" height="28" />
              <text x="34" y={top + 18} fill="#eee" fontSize="13" fontFamily="var(--font-display)">{r.label}</text>
              <text x="34" y={top + 31} fill="#999" fontSize="10" fontFamily="var(--font-mono)">{r.sub}</text>
              <path d={area} fill={TEAM_HEX[1]} fillOpacity="0.55" clipPath={`url(#ls-${r.key}-up)`} />
              <path d={area} fill={TEAM_HEX[2]} fillOpacity="0.55" clipPath={`url(#ls-${r.key}-dn)`} />
              <line x1={L} x2={W - R} y1={zero} y2={zero} stroke="#fff" strokeOpacity="0.25" />
              <path d={line} fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.2" />
              <text x={W - R + 4} y={zero + 4} fill={last >= 0 ? TEAM_HEX[1] : TEAM_HEX[2]} fontSize="11" fontWeight="700" fontFamily="var(--font-mono)">{r.fmt(last)}</text>
            </g>
          );
        })}
        {!whole && (
          <>
            <rect x={L} y="0" width={Math.max(0, X(a) - L)} height={H - axis} fill="#0b0a08" fillOpacity="0.6" />
            <rect x={X(b)} y="0" width={Math.max(0, W - R - X(b))} height={H - axis} fill="#0b0a08" fillOpacity="0.6" />
            <rect x={X(a)} y="0" width={Math.max(3, X(b) - X(a))} height={H - axis} fill="none" stroke="#fff" strokeOpacity="0.7" />
          </>
        )}
        <text x="34" y={H - axis + 5} fill="#fcdb33" fontSize="10" fontFamily="var(--font-mono)">fights</text>
        {data.fights.map((f) => <rect key={f.min} x={X(f.min - 1)} y={H - axis} width={Math.max(2, X(f.min) - X(f.min - 1))} height="5" fill="#fcdb33" />)}
        {Array.from({ length: Math.floor(dur / 5) + 1 }, (_, i) => i * 5).map((m) => (
          <text key={m} x={X(m)} y={H - 1} textAnchor="middle" fill="#888" fontSize="10" fontFamily="var(--font-mono)">{m}:00</text>
        ))}
      </svg>
      <span className="lg">Blue ahead above each line, Red below. Box = this step.</span>
    </LeadBox>
  );
}
const LeadBox = styled.div`
  margin-top: var(--space-2);
  .lg { display: block; font: var(--text-xxxs) var(--font-mono); color: var(--grey-light); margin-top: 2px; }
  @media (max-width: 900px) { .lg { display: none; } svg { max-height: 16vh; } }
`;
// lounge chat around the game, in the site's own transcript rows; consecutive lines from one player grouped
function Lounge({ lines }) {
  const groups = [];
  lines.forEach((l, i) => {
    const g = groups[groups.length - 1];
    if (g && g.author.battleTag === l.tag) g.lines.push({ id: `${i}`, text: l.text, sentAt: l.t });
    else groups.push({ id: `${i}`, author: { battleTag: l.tag, userName: l.name }, lines: [{ id: `${i}`, text: l.text, sentAt: l.t }] });
  });
  return <LoungeBox>{groups.map((g) => <ChatMessage key={g.id} variant="transcript" group={g} />)}</LoungeBox>;
}
const LoungeBox = styled.div`
  display: flex; flex-direction: column; gap: var(--space-2); margin-top: var(--space-3);
`;
const data_won = (board, t) => board.some((p) => p.team === t && p.won);
// the page's own scoreboard, shrunk to fit the pinned column; rows the step isn't about are dimmed
const BOARD_STAT = { heroKills: "heroesKilled", xp: "expGained", goldMined: "goldCollected", upkeepLost: "goldUpkeepLost", kills: "unitsKilled", largestArmy: "largestArmy" };
function FitScale({ children }) {
  const outer = React.useRef(null), inner = React.useRef(null);
  const [k, setK] = React.useState(1), [h, setH] = React.useState(0);
  React.useLayoutEffect(() => {
    const fit = () => {
      if (!outer.current || !inner.current) return;
      const w = inner.current.scrollWidth || 1;
      const sc = Math.min(1, outer.current.clientWidth / w);
      setK(sc); setH(inner.current.scrollHeight * sc);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer.current); ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outer} style={{ width: "100%", height: h || undefined, overflow: "hidden" }}>
      <div ref={inner} style={{ width: 860, transform: `scale(${k})`, transformOrigin: "top left" }}>{children}</div>
    </div>
  );
}
const ScoreDim = styled.div`
  pointer-events: none;
  /* tint each half in its story colour: Team 1 (left) is Blue, Team 2 (right) is Red. On the scoreboard's own
     box, which is wider than this wrapper (its padding sits outside the 860px table) */
  > div { position: relative; }
  > div::before, > div::after { content: ""; position: absolute; top: 0; bottom: 0; width: 44%; z-index: 1; pointer-events: none; }
  > div::before { left: 0; background: linear-gradient(90deg, rgba(77, 166, 255, 0.16), rgba(77, 166, 255, 0.05)); border-top: 4px solid rgba(77, 166, 255, 0.8); }
  > div::after { right: 0; background: linear-gradient(270deg, rgba(239, 68, 68, 0.16), rgba(239, 68, 68, 0.05)); border-top: 4px solid rgba(239, 68, 68, 0.8); }
  tr.game-stat-row { transition: opacity 0.3s; }
  tr.game-stat-row${(p) => p.$lit.map((x) => `:not([data-stat="${x}"])`).join("")} { opacity: 0.15; }
  ${(p) => p.$lit.map((x) => `tr[data-stat="${x}"] td { background: rgba(252, 219, 51, 0.07); }`).join("\n")}
`;
function Board({ board, step }) {
  const cols = [1, 2].map((t) => board.filter((p) => p.team === t));
  const lit = new Set(step.rows || []);
  const focus = new Set(step.focus || []);
  return (
    <BoardBox>
      <table>
        <thead>
          <tr className="teams">
            <th />
            {cols.map((ps, k) => (
              <th key={k} colSpan={ps.length} className="gap" style={{ color: TEAM_HEX[k + 1], borderBottom: `3px solid ${TEAM_HEX[k + 1]}` }}>
                {k === 0 ? "Blue" : "Red"}{data_won(board, k + 1) ? " · won" : ""}
              </th>
            ))}
            <th colSpan={2} className="gap">Totals</th>
          </tr>
          <tr>
            <th />
            {cols.map((ps, k) => ps.map((p, i) => (
              <th key={p.name} className={`${i === 0 ? "gap" : ""} ${focus.has(p.name) ? "fo" : ""}`} style={{ color: TEAM_HEX[k + 1] }}>
                <span className="hs">{(p.heroes || []).filter((h) => h.icon).map((h) => (
                  <span key={h.hero} className="hl" title={`${h.hero} level ${h.lv}`}><img src={`/heroes/${h.icon}.jpeg`} alt={h.hero} /><b>{h.lv}</b></span>
                ))}</span>
                <span className="nm">{p.name}</span>
              </th>
            )))}
            <th className="gap tot" style={{ color: TEAM_HEX[1] }}>Blue</th>
            <th className="tot" style={{ color: TEAM_HEX[2] }}>Red</th>
          </tr>
        </thead>
        <tbody>
          {BOARD_ROWS.map(([key, label, fmt, low]) => {
            const vals = board.map((p) => (typeof p[key] === "boolean" ? (p[key] ? 1 : 0) : p[key]));
            const top = low ? Math.min(...vals) : Math.max(...vals);
            const sum = (t) => board.filter((p) => p.team === t).reduce((a, p) => a + (typeof p[key] === "boolean" ? (p[key] ? 1 : 0) : p[key]), 0);
            const tot = [sum(1), sum(2)];
            const win = key === "largestArmy" ? null : low ? (tot[0] < tot[1] ? 0 : 1) : (tot[0] > tot[1] ? 0 : 1);
            return (
              <tr key={key} className={lit.has(key) ? "lit" : "dim"}>
                <td className="lbl">{label}</td>
                {cols.map((ps) => ps.map((p, i) => {
                  const v = typeof p[key] === "boolean" ? (p[key] ? 1 : 0) : p[key];
                  return (
                    <td key={p.name} className={`${i === 0 ? "gap" : ""} ${v === top && lit.has(key) && key !== "final" ? "fo" : ""} ${v === top && key !== "final" ? "top" : ""} ${key === "final" && !p[key] ? "bad" : ""}`}>
                      {fmt(p[key])}
                    </td>
                  );
                }))}
                {key === "final" || key === "largestArmy" ? <><td className="gap tot" /><td className="tot" /></> : tot.map((v, k) => (
                  <td key={k} className={`${k === 0 ? "gap" : ""} tot ${win === k ? "win" : ""}`}>{fmt(v)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </BoardBox>
  );
}
function ItemIcon({ it }) {
  const src = itemSrc(it.id);
  return (
    <span className="it" title={`${it.name}${it.n > 1 ? ` x${it.n}` : ""}`}>
      {src ? <img src={src} alt={it.name} /> : <span className="txt">{it.name}</span>}
      {it.n > 1 && <b>{it.n}</b>}
    </span>
  );
}
const unitSrc = (id) => (HOTKEY_ICON[id] ? `/hotkeys/icons/${HOTKEY_ICON[id]}.jpg` : `/units/${id}.png`);
function UnitImg({ id, n, x, y, size = 40 }) {
  return (
    <g>
      <image href={unitSrc(id)} x={x} y={y} width={size} height={size} />
      <rect x={x} y={y} width={size} height={size} fill="none" stroke="#777" strokeWidth="2" />
      <text x={x + size - 2} y={y + size - 2} textAnchor="end" fontSize="20" fontWeight="700" fontFamily="var(--font-mono)" fill="#fff" stroke="#000" strokeWidth="5" paintOrder="stroke">{n}</text>
    </g>
  );
}
function HeroImg({ icon, x, y, size = 36, stroke = "#888" }) {
  return (
    <g>
      <image href={`/heroes/${icon}.jpeg`} x={x} y={y} width={size} height={size} />
      <rect x={x} y={y} width={size} height={size} fill="none" stroke={stroke} strokeWidth="3" />
    </g>
  );
}
// hero portrait with the level in the corner, as on the scorecard; a green arrow when it went up during the fight
function HeroBadge({ st, n }) {
  const h = st.heroes?.[n];
  if (!h) return null;
  const list = h.after.length ? h.after : h.before;
  return (
    <Badges>
      {list.filter((x) => x.icon).map((b) => {
        return (
          <Badge key={b.hero} title={`${b.hero} ${b.lv}`}>
            <img src={`/heroes/${b.icon}.jpeg`} alt={b.hero} />
            <b>{b.lv}</b>
          </Badge>
        );
      })}
    </Badges>
  );
}
function Units({ st, n }) {
  const m = st.army_mix?.[n];
  if (!m || !m.length) return null;
  return (
    <UnitRow title="Units ordered in the 8 minutes before (orders, not survivors)">
      {m.map((u) => <span key={u.id}><img src={unitSrc(u.id)} alt={u.unit} title={u.unit} /><b>{u.n}</b></span>)}
    </UnitRow>
  );
}
function Fighter({ st, n, team, away }) {
  return (
    <FighterRow $team={team} $away={away}>
      <span className="nm">{n}</span>
      <div className="kit"><HeroBadge st={st} n={n} /><Units st={st} n={n} /></div>
    </FighterRow>
  );
}

// fast-expansion count: one row per team, a chip per expansion (fast = before 4:00)
// expansions on one shared clock, so the gap between teams reads at a glance
function Race({ race, cut = 240 }) {
  const FAST = cut ?? -1, W = 600, L = 92, R = race.some((e) => e.tag) ? 56 : 16;
  const lo = Math.floor(Math.min(...race.map((e) => e.t)) / 30) * 30;
  const hi = Math.max(Math.ceil(Math.max(...race.map((e) => e.t)) / 30) * 30, FAST);
  const step = hi - lo > 600 ? 120 : hi - lo > 300 ? 60 : 30;
  const wide = (e) => Math.max(78, 9 * Math.max(e.name.length, (e.tag || "").length * 0.8));
  const X = (t) => L + (t - lo) / (hi - lo || 1) * (W - L - R);
  const rows = [1, 2].map((t) => {
    // stagger labels that would overlap into a second line
    const lv = [];
    return race.filter((e) => e.team === t).sort((p, q) => p.t - q.t).map((e) => {
      const x = X(e.t); let k = 0;
      while (lv[k] !== undefined && x - lv[k] < wide(e)) k++;
      lv[k] = x;
      return { ...e, x, k };
    });
  });
  const depth = rows.map((r) => Math.max(0, ...r.map((e) => e.k)) + 1);
  const LH = race.some((e) => e.tag) ? 32 : 18;
  const H = (t) => 22 + depth[t - 1] * LH;
  const pad = race.some((e) => e.tag) ? 28 : 14; // tagged labels stand taller: room so the top row isn't clipped
  const top = { 1: pad, 2: pad + H(1) + 10 };
  const total = top[2] + H(2) + 22;
  const ticks = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);
  const first = [1, 2].map((t) => Math.min(...race.filter((e) => e.team === t).map((e) => e.t)));
  return (
    <RaceBox>
      <svg viewBox={`0 0 ${W} ${total}`} width="100%" role="img" aria-label="Expansion timings by team">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1="0" y2={total - 18} stroke="#fff" strokeOpacity={t === FAST ? 0.45 : 0.1} strokeDasharray={t === FAST ? "4 4" : undefined} />
            <text x={X(t)} y={total - 4} textAnchor="middle" fill="#aaa" fontSize="13" fontFamily="var(--font-mono)">{mmss(t)}</text>
          </g>
        ))}
        {[1, 2].map((t) => {
          const y = top[t] + 22 + (depth[t - 1] - 1) * LH;
          const fast = cut == null ? rows[t - 1].length : rows[t - 1].filter((e) => e.t < FAST).length;
          return (
            <g key={t}>
              <text x="0" y={y} fill={TEAM_HEX[t]} fontSize="12" fontFamily="var(--font-mono)" letterSpacing="1.2">{t === 1 ? "BLUE" : "RED"}</text>
              <text x="46" y={y + 2} fill={TEAM_HEX[t]} fontSize="26" fontWeight="700" fontFamily="var(--font-mono)">{fast}</text>
              <line x1={L} x2={W - R} y1={y} y2={y} stroke={TEAM_HEX[t]} strokeOpacity="0.35" />
              {Number.isFinite(first[t - 1]) && Number.isFinite(first[2 - t]) && first[t - 1] > first[2 - t] && (
                <line x1={X(first[2 - t])} x2={X(first[t - 1])} y1={y} y2={y} stroke={TEAM_HEX[t]} strokeWidth="5" strokeOpacity="0.35" />
              )}
              {rows[t - 1].map((e) => (
                <g key={`${e.name}-${e.t}`} opacity={cut == null || e.t < FAST ? 1 : 0.5}>
                  <title>{`${e.name} ${mmss(e.t)}`}</title>
                  <path d={`M${e.x - 7},${y + 6} L${e.x},${y - 6} L${e.x + 7},${y + 6} Z`} fill={TEAM_HEX[t]} />
                  <line x1={e.x} x2={e.x} y1={y - 8} y2={y - 14 - e.k * LH} stroke={TEAM_HEX[t]} strokeOpacity="0.5" />
                  <text x={e.x} y={y - 16 - e.k * LH - (e.tag ? 13 : 0)} textAnchor="middle" fill="#fcdb33" fontSize="16" fontFamily="var(--font-display)">{e.name}</text>
                  {e.tag && <text x={e.x} y={y - 16 - e.k * LH} textAnchor="middle" fill="#bbb" fontSize="11" fontFamily="var(--font-mono)">{e.tag}</text>}
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      <span className="foot">{cut == null ? "new bases on one clock; nat = an ally's natural, behind the team's bases; shaded bar = how far behind the other team's first" : "town hall orders on one clock; dashed line = 4:00, fast-expansion cutoff; shaded bar = how far behind the other team's first expansion"}</span>
    </RaceBox>
  );
}

export default function ReplayStory({ data, mapId, profilePics = {}, playerCountries = {}, scoreboard = null }) {
  const steps = data.story;
  const [active, setActive] = useState(0);
  const refs = useRef([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) setActive(Number(e.target.dataset.i)); }),
      // on a phone the map is pinned over the top half, so the step that counts is the one in the lower part of the screen
      { rootMargin: typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches ? "-66% 0px -24% 0px" : "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);


  const s = steps[active];
  const V = 1000;
  const [c0, c1] = data.mapCrop || [0, 1];
  const vy = c0 * V, vh = (c1 - c0) * V;
  const P = (q) => [q.x * V, q.y * V];

  // ghost = an earlier step, drawn faintly under the current one
  const scene = (s, ghost = false) => {
    if (s.kind === "spawns") {
      // each lane: midpoint of the two allies, joined to the midpoint of the enemy pair they face
      const mid = (ns) => {
        const ps = ns.map((n) => data.spawns.find((p) => p.name === n)).filter(Boolean);
        return [ps.reduce((t, p) => t + p.x, 0) / ps.length * V, ps.reduce((t, p) => t + p.y, 0) / ps.length * V];
      };
      return Object.entries(s.lanes).map(([ln, ns]) => {
        const h = ns.length / 2;
        const [ax, ay] = mid(ns.slice(0, h)), [bx, by] = mid(ns.slice(h));
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        return (
          <g key={ln}>
            <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#fcdb33" strokeOpacity="0.6" strokeWidth="3" strokeDasharray="10 10" />
            <circle cx={ax} cy={ay} r="6" fill={TEAM_HEX[1]} />
            <circle cx={bx} cy={by} r="6" fill={TEAM_HEX[2]} />
            <text x={mx} y={my - 14} textAnchor="middle" fill="#fcdb33" fontSize="30" fontFamily="var(--font-display)"
              stroke="#0b0a08" strokeWidth="7" paintOrder="stroke">{ln[0].toUpperCase() + ln.slice(1)} lane</text>
            {s.laneMmr?.[ln] && (
              <text x={mx} y={my + 26} textAnchor="middle" fontSize="28" fontFamily="var(--font-mono)" stroke="#0b0a08" strokeWidth="7" paintOrder="stroke">
                <tspan fill={TEAM_HEX[1]}>{s.laneMmr[ln].blue}</tspan><tspan fill="#fff"> v </tspan><tspan fill={TEAM_HEX[2]}>{s.laneMmr[ln].red}</tspan>
              </text>
            )}
          </g>
        );
      });
    }
    if (s.kind === "openings") {
      const seen = [];
      return s.openings.filter((r) => r.first || r.harass).map((r) => {
        const to = r.harass && r.harass.x !== undefined ? r.harass : r.first;
        let cx = to.x * V, cy = to.y * V;
        while (seen.some(([a, b]) => Math.hypot(a - cx, b - cy) < 44)) cy += 44;
        seen.push([cx, cy]);
        const [hx, hy] = P(data.spawns.find((p) => p.name === r.name));
        const len = Math.hypot(cx - hx, cy - hy) || 1;
        const ex = cx - (cx - hx) / len * 30, ey = cy - (cy - hy) / len * 30;
        return (
          <g key={r.name}>
            <title>{`${r.name}: ${r.harass ? `harassed ${r.harass.target} from ${mmss(r.harass.first)}` : `${r.first.short} ${mmss(r.first.t)}`}`}</title>
            <line x1={hx} y1={hy} x2={ex} y2={ey} stroke={TEAM_HEX[r.team]} strokeWidth="4" strokeOpacity="0.8"
              strokeDasharray={r.harass ? "12 8" : undefined} markerEnd={`url(#arrow-${r.team})`} />
            {!ghost && r.icon && <HeroImg icon={r.icon} x={cx - 22} y={cy - 22} size={44} stroke={TEAM_HEX[r.team]} />}
            {!ghost && (r.items || []).filter((it) => itemSrc(it.id)).map((it, k, a) => {
              // under the hero, or above it when the bottom of the visible map would cut them off
              const sz = r.harass ? 28 : 20, gap = sz + 2;
              const iy = cy + 30 + sz > vy + vh ? cy - 28 - sz : cy + 26;
              const ix = Math.min(Math.max(cx - a.length * gap / 2, 4), V - a.length * gap - 4) + k * gap;
              return (
                <g key={it.id}><title>{`${r.name} bought ${it.name}`}</title>
                  <image href={itemSrc(it.id)} x={ix} y={iy} width={sz} height={sz} />
                  <rect x={ix} y={iy} width={sz} height={sz} fill="none" stroke={TEAM_HEX[r.team]} strokeWidth="1.5" /></g>
              );
            })}
          </g>
        );
      });
    }
    if (s.kind === "shopping") {
      return s.shopRows.map((r) => {
        const home = data.spawns.find((p) => p.name === r.name);
        if (!home) return null;
        const right = home.x > 0.5;
        const y = home.y * V + (home.y < 0.2 ? 52 : home.y < 0.5 ? -34 : -4);
        const its = r.items.filter((it) => itemSrc(it.id)).slice(0, 5);
        return (
          <g key={r.name}>
            {its.map((it, k) => {
              const x = home.x * V + (right ? -1 : 1) * (26 + k * 34) - (right ? 30 : 0);
              return (
                <g key={it.id}><title>{`${r.name}: ${it.name} x${it.n}`}</title>
                  <image href={itemSrc(it.id)} x={x} y={y} width="30" height="30" />
                  <rect x={x} y={y} width="30" height="30" fill="none" stroke={TEAM_HEX[r.team]} strokeWidth="1.5" />
                  {it.n > 1 && <text x={x + 28} y={y + 28} textAnchor="end" fill="#fff" fontSize="13" fontWeight="700" fontFamily="var(--font-mono)" stroke="#000" strokeWidth="3" paintOrder="stroke">{it.n}</text>}
                </g>
              );
            })}
          </g>
        );
      });
    }
    if (s.kind === "heroes") {
      return s.heroRows.map((r) => {
        const home = data.spawns.find((p) => p.name === r.name);
        const right = home.x > 0.5;
        const y = home.y * V + (home.y < 0.2 ? 52 : home.y < 0.5 ? -34 : -4);
        const X = (k) => home.x * V + (right ? -1 : 1) * (26 + k * 40) - (right ? 36 : 0);
        return (
          <g key={r.name}>
            {r.heroes.map((h, k) => h.icon && (
              <g key={h.hero}><title>{`${r.name}: ${h.hero} ${mmss(h.t)}${h.tavern ? " (tavern)" : ""}`}</title>
                <HeroImg icon={h.icon} x={X(k)} y={y} size={36} stroke={TEAM_HEX[r.team]} /></g>
            ))}
            {(r.army || []).map((u, k) => <UnitImg key={u.id} id={u.id} n={u.n} x={X(r.heroes.length + k) + (right ? -10 : 10)} y={y} size={36} />)}
          </g>
        );
      });
    }
    if (s.kind === "gang") {
      // each base that got ganged up on: a ring per episode, sized by how many enemies came
      return (s.gang || []).map((g, k) => {
        const b = data.spawns.find((p) => p.name === g.target);
        if (!b) return null;
        const [x, y] = [b.x * V, b.y * V];
        return (
          <g key={k}>
            <circle cx={x} cy={y} r={28 + g.foes.length * 10 + k * 3} fill="none" stroke={TEAM_HEX[3 - g.team]} strokeWidth="3" strokeOpacity="0.8" strokeDasharray="8 6" />
            {!ghost && <text x={x} y={y - 40 - g.foes.length * 10} textAnchor="middle" fontSize="20" fontFamily="var(--font-mono)" fill="#fff" stroke="#0b0a08" strokeWidth="5" paintOrder="stroke">{`${g.foes.length}v · ${mmss(g.t0)}`}</text>}
          </g>
        );
      });
    }
    if (s.kind === "raids" && s.leg !== undefined) {
      // one trip at a time: earlier trips faint, this trip bright and numbered, ending on its teleport
      const home = data.spawns.find((p) => p.name === s.raider);
      const col = TEAM_HEX[home.team];
      const [a, b] = s.legT;
      const marks = (s.marks || []).filter((m) => m.t >= a && m.t <= b);
      const seg = (lo, hi) => s.path.filter((q) => q[0] >= lo && q[0] <= hi);
      const line = (pts, k, op, w) => pts.length > 1 && <polyline key={k} points={pts.map((q) => `${q[1] * V},${q[2] * V}`).join(" ")} fill="none" stroke={col} strokeWidth={w} strokeOpacity={op} strokeLinejoin="round" strokeLinecap="round" />;
      const jump = marks.find((m) => m.kind === "staff");
      const walk = seg(a - 1, jump ? jump.t - 1 : b);
      return (
        <>
          {line(seg(0, a - 1), "past", 0.18, 3)}
          {line(walk, "now", 0.95, 6)}
          {jump && (() => {
            const [x0, y0] = [jump.from[0] * V, jump.from[1] * V], [x1, y1] = [jump.x * V, jump.y * V];
            return <path d={`M${x0},${y0} Q${(x0 + x1) / 2},${Math.min(y0, y1) - 80} ${x1},${y1}`} fill="none" stroke="#fcdb33" strokeWidth="4" strokeDasharray="2 10" strokeLinecap="round" />;
          })()}
          {marks.map((m) => (
            <g key={m.t}>
              <circle cx={m.x * V} cy={m.y * V} r="20" fill={m.kind === "staff" ? "#fcdb33" : col} stroke="#0b0a08" strokeWidth="3" />
              <text x={m.x * V} y={m.y * V + 8} textAnchor="middle" fontSize="22" fontWeight="700" fill="#0b0a08" fontFamily="var(--font-mono)">{m.i}</text>
            </g>
          ))}
        </>
      );
    }
    if (s.kind === "raids") {
      const home = data.spawns.find((p) => p.name === s.raider);
      const [hx, hy] = P(home);
      const byT = {};
      s.visits.forEach((v) => { (byT[v.target] ||= []).push(v.t); });
      return (
        <>
          {Object.entries(byT).map(([tgt, ts]) => {
            const b = data.spawns.find((p) => p.name === tgt);
            const [bx, by] = P(b);
            return (
              <g key={tgt}>
                <line x1={hx} y1={hy} x2={bx} y2={by} stroke={TEAM_HEX[home.team]} strokeWidth={2 + ts.length * 1.5} strokeOpacity="0.7" strokeDasharray="12 8" />
                <circle cx={bx} cy={by} r="40" fill="none" stroke="#fcdb33" strokeWidth="3" />
                {!ghost && <text x={bx + (bx > V / 2 ? -50 : 50)} y={by + 8} textAnchor={bx > V / 2 ? "end" : "start"} fontSize="24" fontFamily="var(--font-mono)" fill="#fff" stroke="#0b0a08" strokeWidth="6" paintOrder="stroke">{ts.length}x</text>}
              </g>
            );
          })}
          {!ghost && s.icon && <HeroImg icon={s.icon} x={hx + 20} y={hy - 60} size={44} stroke={TEAM_HEX[home.team]} />}
          {!ghost && s.unit && <UnitImg id={s.unit.id} n={s.unit.n} x={hx + 70} y={hy - 60} />}
          {!ghost && (s.gear || []).filter((it) => itemSrc(it.id)).map((it, k) => (
            <image key={it.id} href={itemSrc(it.id)} x={hx + 20 + k * 48} y={hy + 8} width="44" height="44" />
          ))}
        </>
      );
    }
    if (s.kind === "reds") {
      const others = (s.otherReds || []).map((r) => {
        const x = r.x * V, y = r.y * V;
        const label = r.beside ? "base" : r.name ? `${mmss(r.t)}` : "none";
        return (
          <g key={`o-${r.x}-${r.y}`}>
            <title>{r.beside ? `beside ${r.beside}'s base` : r.name ? `first creeped later: ${r.name} ${mmss(r.t)}` : "not cleared"}</title>
            <circle cx={x} cy={y} r="28" fill="#0b0a08" fillOpacity="0.5" stroke={r.team ? TEAM_HEX[r.team] : "#999"} strokeOpacity="0.7" strokeWidth="3" strokeDasharray="6 6" />
            {!ghost && <text x={x} y={y + 50} textAnchor="middle" fontSize="18" fontFamily="var(--font-mono)" fill="#bbb" stroke="#0b0a08" strokeWidth="5" paintOrder="stroke">{label}</text>}
          </g>
        );
      });
      return [...others, ...s.reds.map((r) => {
        const x = r.x * V, y = r.y * V;
        return (
          <g key={`${r.x}-${r.y}`}>
            <title>{r.contested ? `contested at ${mmss(r.t)}: ${r.contested.join(", ")}` : `${r.name} ${mmss(r.t)}`}</title>
            <circle cx={x} cy={y} r="34" fill="#0b0a08" fillOpacity="0.6" stroke={r.contested ? "#fcdb33" : TEAM_HEX[r.team]} strokeWidth="5" />
            {!ghost && !r.contested && r.icon && <HeroImg icon={r.icon} x={x - 20} y={y - 20} size={40} />}
            {!ghost && r.contested && <text x={x} y={y + 9} textAnchor="middle" fontSize="26" fill="#fcdb33" fontFamily="var(--font-display)">?</text>}
            <text x={x} y={y > vy + vh - 70 ? y - 44 : y + 58} textAnchor="middle" fontSize="22" fontFamily="var(--font-mono)" fill="#fff" stroke="#0b0a08" strokeWidth="6" paintOrder="stroke">{mmss(r.t)}</text>
          </g>
        );
      })];
    }
    if (s.kind === "expos") {
      const icons = [], labels = [];
      const bottom = vy + vh;
      return (data.expos || []).filter((e) => e.t <= s.t1 && e.t >= (s.from || 0)).map((e) => {
        let x = e.x * V;
        const y = e.y * V;
        while (icons.some((q) => Math.hypot(q[0] - x, q[1] - y) < 44)) x += 46;
        icons.push([x, y]);
        // under the icon, or beside it when that would fall off the bottom; never on another icon or label
        const spots = y + 50 > bottom - 8
          ? [[x - 30, y + 8, "end"], [x + 30, y + 8, "start"], [x, y - 30, "middle"]]
          : [[x, y + 44, "middle"], [x, y - 30, "middle"], [x + 30, y + 8, "start"]];
        const box = ([lx, ly2, an]) => [an === "end" ? lx - 60 : an === "start" ? lx : lx - 30, ly2 - 20, 60, 24];
        const hit = (b1) => labels.some((b2) => b1[0] < b2[0] + b2[2] && b2[0] < b1[0] + b1[2] && b1[1] < b2[1] + b2[3] && b2[1] < b1[1] + b1[3])
          || icons.some((q) => q[0] > b1[0] - 18 && q[0] < b1[0] + b1[2] + 18 && q[1] > b1[1] - 18 && q[1] < b1[1] + b1[3] + 18);
        const [lx, ly, anchor] = spots.find((sp) => !hit(box(sp))) || spots[0];
        labels.push(box([lx, ly, anchor]));
        return (
          <g key={`${e.name}-${e.t}`}>
            {!ghost && <circle cx={x} cy={y - 2} r="30" fill="#fcdb33" fillOpacity="0.18" stroke="#fcdb33" strokeWidth="2" />}
            <path d={`M ${x - 16} ${y + 14} V ${y - 4} L ${x} ${y - 18} L ${x + 16} ${y - 4} V ${y + 14} Z`}
              fill="#0b0a08" stroke={TEAM_HEX[e.team]} strokeWidth="4" strokeLinejoin="round" />
            <title>{`${e.name} ${mmss(e.t)}`}</title>
            <text x={lx} y={ly} textAnchor={anchor} fontSize="22" fontFamily="var(--font-mono)"
              fill="#fff" stroke="#0b0a08" strokeWidth="6" paintOrder="stroke">{mmss(e.t)}</text>
          </g>
        );
      });
    }
    if (s.kind === "fight") {
      const missing = new Set(s.roster.missing.map((m) => m.name));
      const focusSet = s.focusGroup !== undefined ? new Set([...s.groups[s.focusGroup].blue, ...s.groups[s.focusGroup].red])
        : new Set([...s.roster.present[1], ...s.roster.present[2]]);
      const fx = s.fx * V, fy = s.fy * V;
      if (ghost) return <circle cx={fx} cy={fy} r="95" fill="none" stroke="#fcdb33" strokeWidth="3" strokeDasharray="10 10" />;
      return (
        <>
          <circle cx={fx} cy={fy} r="95" fill="#fcdb33" fillOpacity="0.12" stroke="#fcdb33" strokeWidth="3" />
          <g transform={`translate(${Math.min(Math.max(fx, 130), V - 130)}, ${fy > 500 ? fy - 125 : fy + 150})`}>
            <rect x="-110" y="-38" width="220" height="56" rx="8" fill="#0b0a08" fillOpacity="0.85" stroke="#fcdb33" strokeWidth="2" />
            <text x="0" y="6" textAnchor="middle" fontSize="38" fontFamily="var(--font-mono)">
              <tspan fill={TEAM_HEX[1]}>{s.roster.present[1].length}</tspan>
              <tspan fill="#fff"> v </tspan>
              <tspan fill={TEAM_HEX[2]}>{s.roster.present[2].length}</tspan>
            </text>
          </g>
          {(() => {
            const seen = [];
            return data.spawns.map((p) => {
              let [x, y] = P(posAt(data, p.name, s.t0));
              while (seen.some(([a, b]) => Math.hypot(a - x, b - y) < 26)) { x += 22; y += 14; }
              seen.push([x, y]);
              return { p, x, y };
            });
          })().map(({ p, x, y }) => {
            const miss = missing.has(p.name);
            const top = s.army_mix?.[p.name]?.[0];
            return (
              <g key={p.name} opacity={focusSet && !focusSet.has(p.name) ? 0.25 : 1}>
                {top && s.sub && (!focusSet || focusSet.has(p.name)) && <UnitImg id={top.id} n={top.n} x={x + (x > V * 0.7 ? -66 : 22)} y={y - 46} />}
                {miss && <line x1={x} y1={y} x2={fx} y2={fy} stroke="#fff" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="8 8" />}
                {miss && <circle cx={x} cy={y} r="28" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="6 5" />}
                <circle cx={x} cy={y} r="15" fill={TEAM_HEX[p.team]} stroke="#0b0a08" strokeWidth="4" />
                {miss && Math.hypot(x - p.x * V, y - p.y * V) > 80 && (
                  <text x={Math.min(Math.max(x, 110), V - 110)} y={y > 500 ? y - 42 : y + 60} textAnchor="middle" fill="#fff" fontSize="28"
                    fontFamily="var(--font-display)" stroke="#0b0a08" strokeWidth="7" paintOrder="stroke">{p.name}</text>
                )}
              </g>
            );
          })}
        </>
      );
    }
    if (s.kind === "towers") {
      // a tower in the main is the warning sign, so those get a ring; expansion towers are normal
      return s.towers.map((o, i) => {
        const x = o.x * V, y = o.y * V;
        const d = `M ${x} ${y - 10} L ${x + 10} ${y} L ${x} ${y + 10} L ${x - 10} ${y} Z`;
        return (
          <g key={i}>
            <title>{`${o.name} ${o.zig ? "ziggurat" : "tower"} ${mmss(o.t)} (${o.where})`}</title>
            {o.where === "main" && !o.zig && <circle cx={x} cy={y} r="18" fill="none" stroke="#fcdb33" strokeWidth="2" />}
            <path d={d} fill={o.zig ? "#0b0a08" : TEAM_HEX[o.team]} stroke={o.zig ? TEAM_HEX[o.team] : "#0b0a08"} strokeWidth="3" />
          </g>
        );
      });
    }
    if (s.kind === "why") {
      return data.spawns.map((p) => {
        const k = s.heroKills[p.name] || 0;
        const right = p.x > 0.5;
        const x = p.x * V + (right ? -40 : 40), y = p.y * V + (p.y < 0.5 ? 60 : -50);
        return (
          <g key={p.name}>
            {Array.from({ length: k }).map((_, i) => (
              <circle key={i} cx={x + (right ? -1 : 1) * i * 22} cy={y} r="8" fill={TEAM_HEX[p.team]} stroke="#0b0a08" strokeWidth="2" />
            ))}
            {k === 0 && <text x={x} y={y + 8} textAnchor={right ? "end" : "start"} fontSize="22" fill="#888" fontFamily="var(--font-mono)">0</text>}
          </g>
        );
      });
    }
    return null;
  };

  return (
    <Wrap>
      <Pin>
        {s.kind === "board" && scoreboard ? (
          <FitScale>
            <ScoreDim $lit={(s.rows || []).map((r) => BOARD_STAT[r]).filter(Boolean)}>
              <Game playerData={scoreboard.playerData} metaData={scoreboard.metaData} profilePics={profilePics} playerCountries={playerCountries} sessionData={scoreboard.sessionData} showStats mapInCenter />
            </ScoreDim>
          </FitScale>
        ) : s.kind === "board" && data.board ? <Board board={data.board} step={s} /> : <>
        <MapFrame style={{ aspectRatio: `${V} / ${vh}`, "--ar": (V / vh).toFixed(3), alignSelf: "center" }}>
          <svg viewBox={`0 ${vy} ${V} ${vh}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
            <defs>
              {[1, 2].map((t) => (
                <marker key={t} id={`arrow-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill={TEAM_HEX[t]} />
                </marker>
              ))}
            </defs>
            <image href={getMapImageUrl(mapId)} x="0" y="0" width={V} height={V} preserveAspectRatio="none"
              style={{ filter: "grayscale(0.85) brightness(0.42) contrast(1.15)" }} />
            {(() => {
              // shade each team's half from where it actually spawned: maps split left/right or top/bottom, either way round
              const mean = (t, k) => { const s = data.spawns.filter((p) => p.team === t); return s.reduce((a, p) => a + p[k], 0) / (s.length || 1); };
              const dx = mean(2, "x") - mean(1, "x"), dy = mean(2, "y") - mean(1, "y");
              const vertical = Math.abs(dx) >= Math.abs(dy);
              const first = vertical ? (dx >= 0 ? 1 : 2) : (dy >= 0 ? 1 : 2);
              const half = vertical ? { width: V / 2, height: V } : { width: V, height: V / 2 };
              const at = vertical ? { x: V / 2, y: 0 } : { x: 0, y: V / 2 };
              return (
                <>
                  <rect x="0" y="0" {...half} fill={TEAM_HEX[first]} fillOpacity="0.1" />
                  <rect {...at} {...half} fill={TEAM_HEX[3 - first]} fillOpacity="0.1" />
                  {vertical
                    ? <line x1={V / 2} x2={V / 2} y1="0" y2={V} stroke="#fff" strokeOpacity="0.15" strokeDasharray="6 8" />
                    : <line y1={V / 2} y2={V / 2} x1="0" x2={V} stroke="#fff" strokeOpacity="0.15" strokeDasharray="6 8" />}
                </>
              );
            })()}
            {(data.mines || []).map(([mx, my]) => (
              <circle key={`mine-${mx}-${my}`} cx={mx * V} cy={my * V} r="9" fill="#fcdb33" fillOpacity="0.18" stroke="#fcdb33" strokeOpacity="0.55" strokeWidth="2" />
            ))}
            {data.spawns.map((p) => {
              const right = p.x > 0.5;
              return (
                <g key={`h-${p.name}`}>
                  <rect x={p.x * V - 14} y={p.y * V - 14} width="28" height="28" rx="3" fill="#0b0a08" stroke={TEAM_HEX[p.team]} strokeWidth="3" />
                  {s.races?.[p.name] && <image href={raceSrc(s.races[p.name])} x={p.x * V - 11} y={p.y * V - 11} width="22" height="22" />}
                  <text x={p.x * V + (right ? -22 : 22)} y={p.y * V + (p.y < 0.5 ? 40 : -20)} textAnchor={right ? "end" : "start"}
                    fill={TEAM_HEX[p.team]} fontSize="24" fontFamily="var(--font-display)" stroke="#0b0a08" strokeWidth="6" paintOrder="stroke">{p.name}</text>
                </g>
              );
            })}
            {steps.slice(0, active).filter((st) => st.kind === "expos").map((st, i) => (
              <g key={`ghost-${i}`} className="ri-ghost" opacity="0.3">{scene(st, true)}</g>
            ))}
            {s.kind !== "spawns" && s.kind !== "openings" && <rect x="0" y="0" width={V} height={V} fill="#0b0a08" fillOpacity="0.35" />}
            <g key={active} style={{ animation: "riFade 0.35s ease-out" }}>{scene(s)}</g>
          </svg>
        </MapFrame>
        <Legend>
          <Clock>{s.span ? `${mmss(s.span[0])} - ${mmss(s.span[1])}` : s.kind === "openings" ? "0:00 - 7:00" : s.kind === "shopping" ? "whole game" : s.kind === "spawns" ? "0:00" : s.kind === "why" ? `end ${mmss(s.t0)}` : s.kind === "fight" ? mmss(s.t0) : `${mmss(s.t0)} - ${mmss(s.t1)}`}</Clock>
          <span><Square /> base</span>
          {s.kind === "openings" && <span><Ring /> first creep camp (dashed line = went to harass a base)</span>}
          {s.kind === "expos" && <span><Hall /> expansion (town hall order)</span>}
          {s.kind === "reds" && <span><Ring /> red camp, ring = team that creeped it first, gold = both teams; dashed = not before 10:00</span>}
          {s.kind === "fight" && <span><Ring /> not at the fight when it started</span>}
          {s.kind === "why" && <span><Dot2 /> one hero kill</span>}
          {s.kind === "towers" && <span>◆ tower, ◇ Undead ziggurat outside the main, ring = in the main</span>}
        </Legend>
        </>}
        {data.lead && <LeadStrip data={data} st={s} />}
      </Pin>
      <Steps>
        {steps.map((st, i) => (
          <Step key={i} data-i={i} ref={(el) => { refs.current[i] = el; }} $on={i === active} $kind={st.kind}>
            <StepTime>{st.kind === "board" || st.kind === "summary" ? "" : st.kind === "lounge" ? (st.t0 ? "after the game" : "before the game") : st.span ? `${mmss(st.span[0])} - ${mmss(st.span[1])}` : st.kind === "openings" ? "0:00 - 7:00" : st.kind === "shopping" ? "whole game" : st.kind === "spawns" ? "0:00" : st.kind === "why" ? `end ${mmss(st.t0)}` : `${mmss(st.t0)} - ${mmss(st.t1)}`}</StepTime>
            <StepTitle>{st.title}</StepTitle>
            <StepText>{st.text}</StepText>
            {st.kind === "board" && data.board && <BoardBars board={data.board} rows={st.rows || []} />}
            {st.kind === "lounge" && <Lounge lines={st.lines || []} />}
            {st.kind === "board" && st.lame && <LameBars lame={st.lame} />}
            {st.kind === "openings" && st.openings?.some((r) => r.items?.length || r.shop) && (
              <Bought>
                <GroupHead>Bought before the first creep or harass</GroupHead>
                {st.openings.filter((r) => r.items?.length || r.shop || r.sold?.length).map((r) => (
                  <div key={r.name} style={{ borderLeftColor: TEAM_HEX[r.team] }}>
                    <span className="nm">{r.name}</span>
                    <span className="lbl">{r.shop !== undefined ? `shop ${mmss(r.shop)}` : ""}</span>
                    <span className="its">
                      {r.items.map((it) => <ItemIcon key={it.id} it={it} />)}
                      {(r.sold || []).map((x) => <SoldIcon key={x.t} id="stwp" t={x.t} />)}
                    </span>
                  </div>
                ))}
              </Bought>
            )}
            {st.kind === "shopping" && (
              <Bought>
                {st.shopRows.map((r) => (
                  <div key={r.name} style={{ borderLeftColor: TEAM_HEX[r.team] }}>
                    <span className="nm">{r.name}</span><span className="lbl">{r.total}</span>
                    {r.items.map((it) => <ItemIcon key={it.id} it={it} />)}
                  </div>
                ))}
              </Bought>
            )}
            {st.race && <Race race={st.race} cut={st.raceCut === undefined ? 240 : st.raceCut} />}
            {st.kind === "raids" && st.leg !== undefined && (
              <RouteList>
                {st.marks.filter((m) => m.t >= st.legT[0] && m.t <= st.legT[1]).map((m) => (
                  <li key={m.t}>
                    <b style={{ background: m.kind === "staff" ? "#fcdb33" : TEAM_HEX[data.players.find((p) => p.name === st.raider)?.team || 1] }}>{m.i}</b>
                    <span className="t">{mmss(m.t)}</span>
                    <span>{m.label}{m.note ? <em> · {m.note}</em> : null}</span>
                  </li>
                ))}
              </RouteList>
            )}
            {st.kind === "raids" && (st.gear?.length > 0 || st.sales?.length > 0) && (
              <Bought>
                <GroupHead>{st.raider}&apos;s kit</GroupHead>
                <div style={{ borderLeftColor: "transparent", gridTemplateColumns: "1fr" }}>
                  <span className="its">
                    {(st.sales || []).map((x) => <SoldIcon key={x.t} id="stwp" t={x.t} />)}
                    {(st.gear || []).map((it) => <span key={it.id} className="kit"><ItemIcon it={it} /><em>{mmss(it.t)}</em></span>)}
                  </span>
                </div>
              </Bought>
            )}
            {st.list && !st.race && (
              <Chips>
                {[1, 2].map((t) => (
                  <div key={t}>
                    <span className="tm" style={{ color: TEAM_HEX[t] }}>{t === 1 ? "Blue" : "Red"}</span>
                    {st.list.filter((c) => c.team === t).map((c) => (
                      <span key={`${c.name}-${c.t}`} className="chip" style={{ borderColor: TEAM_HEX[t] }}>
                        {c.name} <em>{c.label}{c.tag ? `, ${c.tag}` : ""} {mmss(c.t)}</em>
                      </span>
                    ))}
                  </div>
                ))}
              </Chips>
            )}
            {st.signs?.length > 0 && <Signs>{st.signs.map((x) => <li key={x}>{x}</li>)}</Signs>}
            {st.whyRows && (
              <Stats>
                <span />
                <b style={{ color: TEAM_HEX[1] }}>Blue</b>
                <b style={{ color: TEAM_HEX[2] }}>Red</b>
                {st.whyRows.map((r) => (
                  <React.Fragment key={r.label}>
                    <span>{r.label}</span>
                    {[1, 2].map((tm) => (
                      <b key={tm} style={{ color: r.edge === 0 ? "#bbb" : r.edge === tm ? "var(--green)" : "var(--red)", fontWeight: r.edge === tm ? 700 : 400 }}>{r.v[tm]}</b>
                    ))}
                  </React.Fragment>
                ))}
              </Stats>
            )}
            {st.heroRows && (
              <HeroList>
                {[...st.heroRows].sort((a, b) => a.team - b.team).map((r) => (
                  <div key={r.name} style={{ borderLeftColor: TEAM_HEX[r.team] }}>
                    <span className="nm">{r.name}</span>
                    {r.heroes.map((h) => (
                      <span key={h.hero} className="h" title={h.tavern ? "tavern hero" : ""}>
                        {h.icon && <img src={`/heroes/${h.icon}.jpeg`} alt={h.hero} />}
                      </span>
                    ))}
                    <span className="army" title="Main units ordered in the first 15 minutes, by gold and wood spent">
                      {(r.army || []).map((u) => <span key={u.id} className={r.overlap?.includes(u.id) ? "ov" : ""} title={r.overlap?.includes(u.id) ? `${u.unit}: a teammate built these too` : u.unit}><img src={unitSrc(u.id)} alt={u.unit} /><b>{u.n}</b></span>)}
                    </span>
                  </div>
                ))}
              </HeroList>
            )}
            {st.races && st.lanes && (
              <Lanes>
                {(() => {
                  const all = Object.values(st.mmr || {}).filter(Boolean);
                  const lo = Math.min(...all) - 80, hi = Math.max(...all) + 80;
                  const W = 600, H = 210, T = 26, B = 26;
                  const Y = (m) => T + (1 - (m - lo) / (hi - lo || 1)) * (H - T - B);
                  const tagOf = (n) => data.players.find((p) => p.name === n)?.tag;
                  const at = (n) => st.ats?.find((a) => a.names.includes(n));
                  return Object.entries(st.lanes).map(([ln, ps]) => {
                    const l = st.laneMmr?.[ln];
                    const rows = [ps.slice(0, ps.length / 2), ps.slice(ps.length / 2)];
                    return (
                      <div key={ln} className="lane">
                        <span className="hd">{ln} lane{l && <> · <b style={{ color: TEAM_HEX[1] }}>{l.blue}</b> v <b style={{ color: TEAM_HEX[2] }}>{l.red}</b></>}</span>
                        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${ln} lane MMR`}>
                          {/* Blue on the left, Red on the right, MMR up the page: the site's usual team dot chart, one per lane */}
                          {[0, 1].map((k) => {
                            const t = k + 1, cx0 = k === 0 ? 230 : 370, r = 20, side = k === 0 ? -1 : 1;
                            const ns = rows[k].filter((n) => st.mmr?.[n]);
                            const mean = ns.reduce((a, n) => a + st.mmr[n], 0) / (ns.length || 1);
                            // an AT shares one MMR, so its players sit side by side, outward from the centre
                            const cl = [];
                            ns.sort((a, b) => st.mmr[b] - st.mmr[a]).forEach((n) => {
                              const c = cl.find((g) => Math.abs(Y(st.mmr[g[0]]) - Y(st.mmr[n])) < 2 * r + 2);
                              if (c) c.push(n); else cl.push([n]);
                            });
                            return (
                              <g key={k}>
                                <line x1={cx0 - 40 * side * -1} x2={cx0} y1={Y(mean)} y2={Y(mean)} stroke={TEAM_HEX[t]} strokeWidth="3" strokeOpacity="0.6" />
                                <text x={W / 2 + side * 6} y={Y(mean) + 5} textAnchor={k === 0 ? "end" : "start"} fill={TEAM_HEX[t]} fontSize="14" fontWeight="700" fontFamily="var(--font-mono)">{Math.round(mean)}</text>
                                {cl.map((g) => {
                                  const y = Y(st.mmr[g[0]]);
                                  const ms = [...new Set(g.map((n) => st.mmr[n]))];
                                  const xs = g.map((_, gi) => cx0 + side * gi * (2 * r + 4));
                                  const lx = xs[xs.length - 1] + side * (r + 10);
                                  return (
                                    <g key={g.join()}>
                                      {g.map((n, gi) => {
                                        const x = xs[gi];
                                        const tag = tagOf(n), pic = profilePics?.[tag], cc = playerCountries?.[tag];
                                        const id = `av-${ln}-${k}-${gi}-${Math.round(y)}`;
                                        return (
                                          <g key={n}>
                                            <clipPath id={id}><circle cx={x} cy={y} r={r} /></clipPath>
                                            <image href={pic || raceSrc(st.races[n])} x={x - r} y={y - r} width={2 * r} height={2 * r} clipPath={`url(#${id})`} preserveAspectRatio="xMidYMid slice" />
                                            <circle cx={x} cy={y} r={r} fill="none" stroke={at(n) ? "var(--at-purple)" : TEAM_HEX[t]} strokeWidth="3" />
                                            <image href={raceSrc(st.races[n])} x={x - r - 4} y={y + r - 14} width="16" height="16" />
                                            {cc && <image href={`https://flagcdn.com/32x24/${cc.toLowerCase()}.png`} x={x + r - 12} y={y + r - 12} width="16" height="12" />}
                                          </g>
                                        );
                                      })}
                                      <text x={lx} y={y - 2} textAnchor={k === 0 ? "end" : "start"} fill="#fcdb33" fontSize="16" fontFamily="var(--font-display)">{g.join(" · ")}</text>
                                      <text x={lx} y={y + 15} textAnchor={k === 0 ? "end" : "start"} fill="#ddd" fontSize="13" fontFamily="var(--font-mono)">{g.some(at) ? "AT " : ""}{ms.join(" / ")}</text>
                                    </g>
                                  );
                                })}
                              </g>
                            );
                          })}
                          <line x1={W / 2} x2={W / 2} y1={T - 10} y2={H - B + 10} stroke="#fff" strokeOpacity="0.12" />
                        </svg>
                      </div>
                    );
                  });
                })()}
                {st.ats?.length > 0 && <span className="foot">AT = arranged team: W3C rates the group together, so its players share one team MMR.</span>}
              </Lanes>
            )}
            {st.groups && (
              <Groups>
                {st.groups.filter((g, gi) => (st.focusGroup !== undefined ? gi === st.focusGroup : g.fight)).map((g) => (
                  <Group key={g.place} $fight={g.fight}>
                    <GroupHead>{g.place}{g.fight ? ` · ${g.blue.length} v ${g.red.length}` : ""}</GroupHead>
                    <div className="sides">
                      <div>{g.blue.map((n) => <Fighter key={n} st={st} n={n} team={1} away={!g.fight} />)}</div>
                      <div>{g.red.map((n) => <Fighter key={n} st={st} n={n} team={2} away={!g.fight} />)}</div>
                    </div>
                  </Group>
                ))}
              </Groups>
            )}
            {st.ults?.length > 0 && (
              <Ults>
                <GroupHead>Ultimates</GroupHead>
                {st.ults.map((u) => (
                  <span key={`${u.name}-${u.code}-${u.t}`} style={{ borderLeftColor: TEAM_HEX[u.team] }}>
                    <img src={`/hotkeys/icons/${ULT_ICON[u.code]}.jpg`} alt="" />
                    <b>{u.name}</b> {u.ult} <em>{mmss(u.t)}</em>
                  </span>
                ))}
              </Ults>
            )}
            {st.army && !st.sub && (
              <Stats>
                <span>Hero levels gained (heroes there at the start)</span>
                {[1, 2].map((tm) => <b key={tm} style={{ color: TEAM_HEX[tm] }}>+{teamGain(st, tm)}</b>)}
                <span>Spent on units, 3 min before</span>
                {[1, 2].map((tm) => <b key={tm} style={{ color: TEAM_HEX[tm] }}>{st.army[tm].before.toLocaleString("en-US")}</b>)}
                <span>Spent on units, 2 min after</span>
                {[1, 2].map((tm) => <b key={tm} style={{ color: TEAM_HEX[tm] }}>{st.army[tm].after.toLocaleString("en-US")}</b>)}
              </Stats>
            )}
            {st.standouts && (
              <Standouts>
                {st.standouts.map((o, i) => (
                  <span key={i} className={o.good ? "good" : "bad"}>
                    <i style={{ background: TEAM_HEX[o.team] }} /><span className="nm">{o.name}</span> {o.text}
                  </span>
                ))}
              </Standouts>
            )}
            {st.note && <Note>{st.note}</Note>}
          </Step>
        ))}
        <div style={{ height: "30vh" }} />
      </Steps>
    </Wrap>
  );
}

const Wrap = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: var(--space-8);
  @keyframes riFade { from { opacity: 0; } to { opacity: 1; } }
  .ri-ghost text { display: none; }
  @media (max-width: 900px) { grid-template-columns: minmax(0, 1fr); }
`;
const Pin = styled.div`
  align-self: start;
  position: sticky;
  top: 80px;
  z-index: 2;
  @media (max-width: 900px) {
    top: 56px; background: #0b0a08; padding: 4px 0 6px; margin: 0 -4px;
    box-shadow: 0 8px 12px -6px rgba(0, 0, 0, 0.8);
  }
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
`;
const MapFrame = styled.div`
  position: relative;
  /* shrink on short windows so map, legend and strip all stay in view */
  width: min(100%, calc((100vh - 360px) * var(--ar)));
  @media (max-width: 900px) { width: min(100%, calc(32vh * var(--ar))); }
  border: 1px solid var(--grey-mid);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: #000;
`;
const Legend = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  font: var(--text-xxs) var(--font-mono);
  color: #ddd;
  span { display: inline-flex; align-items: center; gap: 6px; }
`;
const Ring = styled.span`
  width: 10px; height: 10px; border-radius: 50%; border: 1px dashed #fff;
`;
const Square = styled.span`
  width: 9px; height: 9px; border: 2px solid #aaa; border-radius: 2px;
`;
const Hall = styled.span`
  width: 10px; height: 10px; border: 2px solid #aaa; border-top: none; position: relative; margin-top: 4px;
  &::before { content: ""; position: absolute; left: -2px; top: -6px; border-left: 7px solid transparent; border-right: 7px solid transparent; border-bottom: 6px solid #aaa; }
`;
const Steps = styled.div`
  display: flex;
  flex-direction: column;
  padding-top: 15vh;
`;
const Step = styled.div`
  min-height: 70vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-2);
  opacity: ${(p) => (p.$on ? 1 : 0.3)};
  transition: opacity 0.3s;
  border-left: 2px solid ${(p) => (p.$on ? (p.$kind === "fight" ? "var(--gold)" : "#ddd") : "transparent")};
  padding-left: var(--space-4);
`;
const StepTime = styled.span`
  font: var(--text-xs) var(--font-mono);
  color: var(--grey-light);
`;
const StepTitle = styled.h4`
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: #fff;
  margin: 0;
`;
const StepText = styled.p`
  font-family: var(--font-body);
  font-size: var(--text-sm);
  line-height: 1.6;
  color: var(--text-body, #ddd);
  margin: 0;
`;
const Stats = styled.div`
  display: grid;
  grid-template-columns: 1fr 80px 80px;
  gap: 4px 12px;
  margin-top: var(--space-3);
  font: var(--text-xs) var(--font-mono);
  color: var(--grey-light);
  b { font-weight: 400; text-align: right; }
`;
const Badges = styled.span`
  display: inline-flex; gap: 14px; flex: none;
`;
const Badge = styled.span`
  position: relative; display: inline-block; width: 30px; height: 30px; flex: none;
  img { width: 30px; height: 30px; border: 1px solid #888; border-radius: 2px; display: block; }
  b { position: absolute; right: 1px; bottom: -1px; font: 700 12px var(--font-mono); color: #fff; text-shadow: 0 0 3px #000, 0 0 3px #000; }
  i { position: absolute; left: 32px; bottom: -1px; font: 11px var(--font-mono); font-style: normal; color: var(--green); }
`;
const UnitRow = styled.span`
  display: inline-flex; flex-wrap: wrap; gap: 6px; margin-left: auto;
  span { position: relative; display: inline-block; }
  img { width: 24px; height: 24px; border: 1px solid #555; border-radius: 2px; display: block; }
  b { position: absolute; right: 1px; bottom: -2px; font: 700 11px var(--font-mono); color: #fff; text-shadow: 0 0 3px #000, 0 0 3px #000; }
`;
const FighterRow = styled.div`
  display: flex; flex-direction: column; gap: 4px; padding: 4px 0; opacity: ${(p) => (p.$away ? 0.75 : 1)};
  .nm { font-family: var(--font-display); color: var(--gold); font-size: var(--text-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kit { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
`;
const Groups = styled.div`
  display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-2);
`;
const Group = styled.div`
  border-top: 1px solid ${(p) => (p.$fight ? "var(--gold)" : "#333")};
  padding-top: 6px;
  .sides { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); }
  .sides > div:first-child { border-left: 2px solid #4da6ff; padding-left: 8px; }
  .sides > div:last-child { border-left: 2px solid #ef4444; padding-left: 8px; }
`;
const GroupHead = styled.span`
  font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; color: var(--grey-light);
`;
const RaceBox = styled.div`
  display: flex; flex-direction: column; gap: 8px; margin-top: var(--space-3);
  .row { display: grid; grid-template-columns: 44px 34px 1fr; align-items: center; gap: 8px; }
  .tm { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; }
  .n { font: 700 28px var(--font-mono); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid; border-radius: var(--radius-sm); padding: 3px 8px;
    font-family: var(--font-display); color: var(--gold); font-size: var(--text-xs); }
  .chip.slow { opacity: 0.5; border-style: dashed; }
  .chip i { width: 0; height: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-bottom: 7px solid; }
  .chip em { font: var(--text-xxs) var(--font-mono); font-style: normal; color: #ccc; }
  .foot { font: var(--text-xxs) var(--font-mono); color: var(--grey-light); }
`;
const Ults = styled.div`
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: var(--space-3);
  > span:first-child { width: 100%; }
  > span { display: inline-flex; align-items: center; gap: 6px; border-left: 2px solid; padding-left: 6px; font: var(--text-xs) var(--font-body); color: #ddd; }
  img { width: 30px; height: 30px; border: 1px solid var(--gold); border-radius: 2px; }
  b { font-family: var(--font-display); color: var(--gold); font-weight: normal; }
  em { font: var(--text-xxs) var(--font-mono); font-style: normal; color: #aaa; }
`;
const RouteList = styled.ol`
  list-style: none; margin: var(--space-3) 0 0; padding: 0; display: flex; flex-direction: column; gap: 4px;
  li { display: grid; grid-template-columns: 26px 48px 1fr; align-items: baseline; gap: 8px; font-size: var(--text-sm); font-family: var(--font-body); color: #ddd; }
  b { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; color: #0b0a08; font: 700 12px var(--font-mono); }
  .t { font-family: var(--font-mono); color: var(--grey-light); }
  em { font-style: normal; color: var(--grey-light); }
`;
const BoardBox = styled.div`
  overflow-x: auto; max-width: 100%; background: rgba(11, 10, 8, 0.7); border: 1px solid var(--grey-mid); border-radius: var(--radius-md); padding: var(--space-3);
  table { border-collapse: collapse; width: 100%; font-family: var(--font-mono); font-size: var(--text-xs); }
  th { font: var(--text-xxs) var(--font-display); padding: 4px 3px; vertical-align: bottom; max-width: 64px; }
  th .hs { display: flex; justify-content: center; gap: 1px; margin-bottom: 3px; }
  th .hl { position: relative; display: inline-block; }
  th .hl img { width: 20px; height: 20px; border: 1px solid #666; border-radius: 2px; display: block; }
  th .hl b { position: absolute; right: 0; bottom: -2px; font: 700 10px var(--font-mono); color: #fff; text-shadow: 0 0 2px #000, 0 0 2px #000, 0 0 2px #000; }
  th .nm { color: inherit; }
  tr.teams th { font: 700 var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.12em; padding-bottom: 4px; }
  th span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  td { text-align: center; padding: 7px 3px; color: #fff; transition: opacity 0.3s; font-size: var(--text-xxs); }
  td.lbl { text-align: left; color: var(--grey-light); font-size: var(--text-xxxs); text-transform: uppercase; letter-spacing: 0.04em; white-space: normal; width: 74px; line-height: 1.15; }
  table { table-layout: auto; }
  td, th { font-size: var(--text-xxxs); }
  .gap { border-left: 1px solid rgba(255, 255, 255, 0.15); }
  .tot { font-weight: 700; }
  tr.dim td { opacity: 0.18; }
  tr.lit td { background: rgba(255, 255, 255, 0.04); }
  tr.lit td.top { color: var(--green); font-weight: 700; }
  tr.lit td.win { color: var(--green); }
  tr.lit td.bad { color: var(--red); font-weight: 700; }
  td.fo { outline: 2px solid var(--gold); outline-offset: -2px; }
  th.fo span { text-decoration: underline; text-decoration-color: var(--gold); text-underline-offset: 3px; }
`;
const Bought = styled.div`
  display: flex; flex-direction: column; gap: 6px; margin-top: var(--space-3);
  > div { display: grid; grid-template-columns: 120px 84px 1fr; align-items: center; gap: 4px 6px; border-left: 2px solid; padding-left: 8px; }
  .nm { font-family: var(--font-display); color: var(--gold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .its { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
  .soldwrap { display: inline-flex; align-items: center; gap: 6px; margin-left: 6px; }
  .soldit img { opacity: 0.75; border-color: #ff4d3d; }
  .soldit svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .soldlbl { font: var(--text-xxs) var(--font-mono); color: #ff8a7a; }
  .kit { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; }
  .kit em { font: var(--text-xxxs) var(--font-mono); font-style: normal; color: var(--grey-light); }
  @media (max-width: 600px) { > div { grid-template-columns: 96px 70px 1fr; } }
  .lbl { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; color: var(--grey-light); }
  .it { position: relative; display: inline-flex; }
  .it img { width: 28px; height: 28px; border: 1px solid #777; border-radius: 2px; display: block; }
  .it .txt { font: var(--text-xxs) var(--font-mono); color: #ccc; border: 1px solid #555; border-radius: 2px; padding: 4px 6px; }
  .it b { position: absolute; right: 1px; bottom: -1px; font: 700 11px var(--font-mono); color: #fff; text-shadow: 0 0 3px #000, 0 0 3px #000; }
`;
const HeroList = styled.div`
  display: flex; flex-direction: column; gap: 6px; margin-top: var(--space-3);
  > div { display: flex; align-items: center; gap: 10px; border-left: 2px solid; padding-left: 8px; }
  .nm { font-family: var(--font-display); color: var(--gold); width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .h { display: inline-flex; align-items: center; gap: 4px; }
  .h img { width: 26px; height: 26px; border: 1px solid #777; border-radius: 2px; }
  .h em { font: var(--text-xxs) var(--font-mono); font-style: normal; color: #ccc; }
  .army { display: inline-flex; gap: 6px; margin-left: auto; }
  .army span { position: relative; }
  .army img { width: 26px; height: 26px; border: 1px solid #777; border-radius: 2px; display: block; }
  .army b { position: absolute; right: 1px; bottom: -1px; font: 700 11px var(--font-mono); color: #fff; text-shadow: 0 0 3px #000, 0 0 3px #000; }
  .army .ov img { outline: 2px solid var(--gold); outline-offset: 1px; }
`;
const Note = styled.p`
  font: var(--text-xs) var(--font-mono);
  color: var(--grey-light);
  margin: var(--space-2) 0 0;
`;
const Clock = styled.b`
  font: 700 var(--text-base) var(--font-mono);
  color: #fff;
  margin-right: var(--space-2);
`;
const Dot2 = styled.span`
  width: 10px; height: 10px; border-radius: 50%; background: #aaa;
`;
const Chips = styled.div`
  display: flex; flex-direction: column; gap: 8px; margin-top: var(--space-3);
  > div { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .tm { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; width: 40px; }
  .chip { border: 1px solid; border-radius: var(--radius-sm); padding: 2px 8px; font-family: var(--font-display); color: var(--gold); font-size: var(--text-sm); }
  .chip em { font: var(--text-xxs) var(--font-mono); font-style: normal; color: #ccc; margin-left: 4px; }
`;
const Signs = styled.ul`
  margin: var(--space-2) 0 0;
  padding-left: 20px;
  font: var(--text-sm) var(--font-body);
  color: #ddd;
  line-height: 1.5;
  li { margin-bottom: 4px; }
`;
const Lanes = styled.div`
  display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-3);
  .hd { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.1em; color: var(--grey-light); }
  .hd b { font-weight: 700; }
  .vs { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); margin-top: 4px; }
  .vs > div { display: flex; flex-direction: column; gap: 4px; }
  .pl { display: flex; align-items: center; gap: 6px; border-left: 2px solid; padding-left: 8px; font-family: var(--font-display); color: var(--gold); font-size: var(--text-sm); }
  .pl img { width: 20px; height: 20px; }
  .pl em { margin-left: auto; font: var(--text-xs) var(--font-mono); font-style: normal; color: #fff; }
  .foot { font: var(--text-xxs) var(--font-mono); color: var(--grey-light); }
`;
const Standouts = styled.div`
  display: flex; flex-direction: column; gap: 4px; margin-top: var(--space-3);
  font: var(--text-xs) var(--font-mono);
  > span { display: flex; align-items: center; gap: 8px; }
  .good { color: var(--green); }
  .bad { color: var(--red); }
  i { width: 3px; height: 14px; display: inline-block; }
  .nm { font-family: var(--font-display); color: var(--gold); font-size: var(--text-sm); }
`;
