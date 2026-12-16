import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { WEIGHTS, RACE_AVG, STYLES } from "../../components/profile/PlaystyleTriangle";
import { raceIcons } from "../../lib/constants";
import "../../styles/pages/Blog.css";
import "../../styles/pages/blog/GreedSafeAggression.css";

/*
 * Blog post (draft): greed, safe, aggression, told as a scrollytelling piece.
 * One sticky triangle; each text step sets what it shows.
 *
 * DRAFT: the race rings are the 10-player placeholder RACE_AVG from the
 * profile, and "greed beats safe" is the genre's claim, not tested on 4v4
 * games yet. Both need real numbers before this ships.
 *
 * The 30-game example is one real Human player's last 30 games (not named,
 * per the copy rule): 18 open expansions, 6 towered expansions, 3 standard,
 * 1 fast tech behind towers, 2 fast-tech pushes.
 */

const EXAMPLE = [
  ["neutral|expand", 18],
  ["defensive|expand", 6],
  ["neutral|1 base", 3],
  ["defensive|tech", 1],
  ["aggressive|tech", 2],
];
const EXAMPLE_RACE = "Human";

const RACE_ICON = { Human: raceIcons.human, Orc: raceIcons.orc, Undead: raceIcons.undead, Random: raceIcons.random };

// Geometry: greed bottom-left, safe bottom-right, aggression top
const VW = 400;
const VH = 380;
const SIDE = 270;
const TOP = 64;
const G = [VW / 2 - SIDE / 2, TOP + (SIDE * Math.sqrt(3)) / 2];
const S = [VW / 2 + SIDE / 2, G[1]];
const A = [VW / 2, TOP];
const C = [(G[0] + S[0] + A[0]) / 3, (G[1] + S[1] + A[1]) / 3];
const P = (w) => [w[0] * G[0] + w[1] * S[0] + w[2] * A[0], w[0] * G[1] + w[1] * S[1] + w[2] * A[1]];
const ICON = 36;
const pct = (v) => `${Math.round(v * 100)}%`;

const average = (cells) => {
  const s = [0, 0, 0];
  let n = 0;
  for (const [k, g] of cells) {
    WEIGHTS[k].forEach((w, i) => (s[i] += w * g));
    n += g;
  }
  return s.map((v) => v / n);
};
const AVG = average(EXAMPLE);

/** Each step: which corner is lit, which single-game dots show, and layers. */
const STEPS = [
  { id: "cycle", lit: null, single: [], layers: ["edges"] },
  { id: "greed", lit: 0, single: [[1, 0, 0]], layers: [] },
  { id: "safe", lit: 1, single: [[0, 1, 0], [0.5, 0.5, 0]], layers: [] },
  { id: "aggression", lit: 2, single: [[0, 0, 1], [0.75, 0, 0.25]], layers: [] },
  { id: "standard", lit: null, single: [[1 / 3, 1 / 3, 1 / 3]], layers: [] },
  { id: "thirty", lit: null, single: [], layers: ["games", "player"] },
  { id: "race", lit: null, single: [], layers: ["games", "player", "race"] },
  { id: "races", lit: null, single: [], layers: ["races"] },
  { id: "profile", lit: null, single: [], layers: ["games", "player", "race"] },
];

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
      lines.push(<line key={`${i}-${j}`} x1={u[0]} y1={u[1]} x2={v[0]} y2={v[1]} className="gsa-grid" />);
    });
  }
  return lines;
}

function Corner({ style, at, place, lit }) {
  const x = place === "top" ? at[0] - ICON / 2 : place === "left" ? at[0] - ICON * 1.05 : at[0] + ICON * 0.05;
  const y = place === "top" ? at[1] - ICON - 8 : at[1] + 8;
  const label = place === "top"
    ? { x: x + ICON + 8, y: y + ICON / 2 + 5, anchor: "start" }
    : { x: x + ICON / 2, y: y + ICON + 16, anchor: "middle" };
  return (
    <g className={`gsa-corner${lit === false ? " is-dim" : ""}${lit === true ? " is-lit" : ""}`}>
      <image href={style.icon} x={x} y={y} width={ICON} height={ICON} />
      <rect x={x} y={y} width={ICON} height={ICON} rx={2} className="gsa-corner-box" style={{ stroke: style.color }} />
      <text x={label.x} y={label.y} textAnchor={label.anchor} className="gsa-cl" style={{ fill: style.color }}>{style.word}</text>
    </g>
  );
}

/** "Greed > Safe" along each edge, outside the triangle. */
function EdgeLabels({ on }) {
  const mid = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
  const b = mid(G, S);
  const l = mid(G, A);
  const r = mid(S, A);
  return (
    <g className={`gsa-layer${on ? " is-on" : ""}`}>
      <text x={b[0]} y={b[1] + 22} textAnchor="middle" className="gsa-edge-l">Greed &gt; Safe</text>
      <text x={l[0] - 14} y={l[1]} textAnchor="middle" transform={`rotate(-60 ${l[0] - 14} ${l[1]})`} className="gsa-edge-l">Aggression &gt; Greed</text>
      <text x={r[0] + 14} y={r[1]} textAnchor="middle" transform={`rotate(60 ${r[0] + 14} ${r[1]})`} className="gsa-edge-l">Safe &gt; Aggression</text>
    </g>
  );
}

/** The example player's 30 games, packed around where each lands. */
function GameDots({ on }) {
  const dots = [];
  let n = 0;
  for (const [k, games] of EXAMPLE) {
    const p = P(WEIGHTS[k]);
    const q = [C[0] + (p[0] - C[0]) * 0.72, C[1] + (p[1] - C[1]) * 0.72];
    for (let i = 0; i < games; i++) {
      const r = 4.6 * Math.sqrt(i) * 1.3;
      const a = i * 2.39996;
      dots.push(
        <circle
          key={`${k}-${i}`}
          cx={q[0] + r * Math.cos(a)}
          cy={q[1] + r * Math.sin(a)}
          r={3.8}
          className="gsa-game"
          style={{ transitionDelay: on ? `${n * 25}ms` : "0ms" }}
        />
      );
      n++;
    }
  }
  return <g className={`gsa-layer${on ? " is-on" : ""}`}>{dots}</g>;
}

function RaceRing({ race, at, r = 13 }) {
  return (
    <g>
      <circle cx={at[0]} cy={at[1]} r={r} className="gsa-race" />
      <image href={RACE_ICON[race]} x={at[0] - r * 0.68} y={at[1] - r * 0.68} width={r * 1.36} height={r * 1.36} />
    </g>
  );
}

function Triangle({ step }) {
  const s = STEPS[step] || STEPS[0];
  const has = (k) => s.layers.includes(k);
  const you = P(AVG);
  const race = P(RACE_AVG[EXAMPLE_RACE]);
  const lit = (i) => (s.lit === null ? null : s.lit === i);
  return (
    <svg className="gsa-svg" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label="Greed, safe, aggression triangle">
      <polygon points={[A, S, G].map((p) => p.join(",")).join(" ")} className="gsa-fill" />
      <Grid />
      <polygon points={[A, S, G].map((p) => p.join(",")).join(" ")} className="gsa-edge" />
      <Corner style={STYLES[0]} at={G} place="left" lit={lit(0)} />
      <Corner style={STYLES[1]} at={S} place="right" lit={lit(1)} />
      <Corner style={STYLES[2]} at={A} place="top" lit={lit(2)} />
      <EdgeLabels on={has("edges")} />

      {/* Single example games for the corner steps */}
      {STEPS.flatMap((st, si) =>
        st.single.map((w, j) => {
          const p = P(w);
          return <circle key={`${si}-${j}`} cx={p[0]} cy={p[1]} r={7} className={`gsa-one${si === step ? " is-on" : ""}`} />;
        })
      )}

      <GameDots on={has("games")} />

      <g className={`gsa-layer${has("race") ? " is-on" : ""}`}>
        <line x1={race[0]} y1={race[1]} x2={you[0]} y2={you[1]} className="gsa-link" />
        <RaceRing race={EXAMPLE_RACE} at={race} />
      </g>

      <g className={`gsa-layer${has("races") ? " is-on" : ""}`}>
        {Object.keys(RACE_AVG).map((r) => {
          const p = P(RACE_AVG[r]);
          return (
            <g key={r}>
              <RaceRing race={r} at={p} r={15} />
              <text x={p[0] + 20} y={p[1] + 4} className="gsa-race-l">{r}</text>
            </g>
          );
        })}
      </g>

      <circle cx={you[0]} cy={you[1]} r={9} className={`gsa-you${has("player") ? " is-on" : ""}`} />
    </svg>
  );
}

/** Text steps; the one crossing the middle of the viewport drives the chart. */
function useActiveStep(ref) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    const els = ref.current ? [...ref.current.querySelectorAll("[data-step]")] : [];
    if (!els.length || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number(e.target.dataset.step));
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ref]);
  return active;
}

/** One text step. Defined at module level so its DOM node survives re-renders (the observer holds it). */
function StepBox({ id, active, children }) {
  const i = STEPS.findIndex((s) => s.id === id);
  return (
    <div className={`gsa-step${i === active ? " is-active" : ""}`} data-step={i}>
      {children}
    </div>
  );
}

const Hl = ({ i, children }) => <strong style={{ color: STYLES[i].color }}>{children}</strong>;

export default function GreedSafeAggression() {
  const ref = useRef(null);
  const step = useActiveStep(ref);
  const ra = RACE_AVG;

  return (
    <article className="bl-section gsa-article">
      <div className="bl-content">
        <Link to="/blog" className="bl-back">&larr; Blog</Link>
        <div className="bl-card-tags gsa-tags">
          <span className="bl-card-tag">playstyle</span>
          <span className="bl-card-tag">replays</span>
          <span className="bl-card-tag bl-card-tag--draft">draft</span>
        </div>
        <h1 className="bl-article-title">Greed, Safe, Aggression</h1>
        <p className="gsa-lede">
          Expand, and an early push kills your hall. Push, and towers grind your
          army down. Tower up, and the player who expanded out-mines you.
        </p>
        <p>
          Most players lean one way most of the time, and a habit is something
          the other team can plan for.
        </p>
      </div>

      <div className="gsa-scrolly" ref={ref}>
        <figure className="gsa-figure">
          <Triangle step={step} />
        </figure>

        <div className="gsa-steps">
          <StepBox active={step} id="cycle">
            <h2>Three styles, each with a counter</h2>
            <p>
              Every real-time strategy game has this triangle. Age of Empires
              calls it boom, turtle and rush.
            </p>
            <p>
              In 4v4 it is softer: allies cover an expansion, and hero levels
              blunt a single push. Read it as a tendency, not a rule.
            </p>
          </StepBox>

          <StepBox active={step} id="greed">
            <p>
              <Hl i={0}>Greed</Hl> puts early gold into economy: a second hall
              by 5:00, or before tier 2. A Night Elf Tree of Life first counts,
              and so does an Orc Fortress followed by a hall.
            </p>
            <p>Nobody punishes it from behind towers, so it out-scales them.</p>
          </StepBox>

          <StepBox active={step} id="safe">
            <p>
              <Hl i={1}>Safe</Hl> puts it into defence: fast tier 2 behind a
              tower, a wall, an Ancient of War kept home. A push hits stone.
            </p>
            <p>
              An expansion with towers around it is both, so it sits halfway
              along the edge.
            </p>
          </StepBox>

          <StepBox active={step} id="aggression">
            <p>
              <Hl i={2}>Aggression</Hl> puts it into hurting the enemy: ghouls by
              4:00, an early shop, a tower in their base, fast tier 2 with no
              expansion.
            </p>
            <p>
              It lands before an expansion pays back. An expansion with a push
              out of it leans greedy, with a quarter towards aggression.
            </p>
          </StepBox>

          <StepBox active={step} id="standard">
            <p>
              None of these is a standard opening. It counts a third to each
              corner and sits in the middle.
            </p>
            <p>Every label comes from the first eight minutes of the replay.</p>
          </StepBox>

          <StepBox active={step} id="thirty">
            <p>
              One Human player's last 30 games: 24 expansions, 6 of them with
              towers, 3 standard, 1 tower-up and 2 fast-tech pushes.
            </p>
            <p>
              Average the corners and the gold dot lands at{" "}
              <Hl i={0}>{pct(AVG[0])} greed</Hl>.
            </p>
          </StepBox>

          <StepBox active={step} id="race">
            <p>
              The Human average is {pct(ra.Human[0])} greed. This player
              expands more than most of their race, and an Orc who has played
              them before can plan the push.
            </p>
          </StepBox>

          <StepBox active={step} id="races">
            <p>
              Races lean differently. Human is the greediest at{" "}
              {pct(ra.Human[0])}, Orc {pct(ra.Orc[0])}. Undead rarely expands:{" "}
              {pct(ra.Undead[0])} greed, the rest split between safe and
              aggression.
            </p>
            <p className="gsa-note">
              Draft: these rings come from 10 players. The live averages will
              use every stored game of each race.
            </p>
          </StepBox>

          <StepBox active={step} id="profile">
            <p>
              Every 4v4.gg profile now shows this triangle under Playstyle,
              from the player's last 30 games, next to their race.
            </p>
            <p>
              Next: whether greed really beats safe in 4v4, and the same
              triangle split by spawn, since the player next to the enemy and
              the one behind them face different games.
            </p>
          </StepBox>
        </div>
      </div>
    </article>
  );
}
