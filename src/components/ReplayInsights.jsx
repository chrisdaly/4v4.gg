import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import ReplayStory from "./ReplayStory";
import { Button } from "./ui";
import { relayFetch } from "../lib/relay";

// Replay-derived sections under the match scorecard. The relay builds a story on request (the Analyze button)
// and serves it from GET /api/matches/:id/story. Locally built fixtures (scripts/replay-story/run.sh) are a
// fallback for development; they load lazily, so they never land in the main bundle.
const fixtures = import.meta.glob("../lib/data/replayInsights/*.json");
const loadFixture = async (matchId) => {
  const hit = Object.entries(fixtures).find(([path]) => path.endsWith(`/${matchId}.json`));
  if (!hit) return null;
  const m = await hit[1]();
  return m.default || m;
};
// maps the story pipeline has map data for (server/story/mapdata); the button only shows on these
const MAPDATA = import.meta.glob("../../server/story/mapdata/*.json");
const STORY_MAPS = new Set(Object.keys(MAPDATA).map((p) => p.split("/").pop().replace(/\.json$/, "").replace(/^cal-/, "")));
const cleanMap = (mapId) => (mapId || "").replace(/^\(\d\)/, "").replace(/ /g, "").replace(/'/g, "");

// Fetch the story; while one is being built, check back every 5 seconds.
function useReplayStory(matchId) {
  const [state, setState] = useState({ status: "loading", data: null });
  const timer = useRef(null);
  const check = async () => {
    try {
      const r = await relayFetch(`/api/matches/${matchId}/story`);
      const j = await r.json();
      if (j.status === "ready") return setState({ status: "ready", data: j.story });
      if (j.status === "none" || j.status === "failed") {
        const fx = await loadFixture(matchId);
        if (fx) return setState({ status: "ready", data: fx });
      }
      setState({ status: j.status, data: null });
      if (j.status === "queued" || j.status === "running") timer.current = setTimeout(check, 5000);
    } catch {
      const fx = await loadFixture(matchId);
      setState(fx ? { status: "ready", data: fx } : { status: "error", data: null });
    }
  };
  useEffect(() => {
    if (!matchId) return undefined;
    check();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);
  const analyze = async () => {
    setState({ status: "queued", data: null });
    try { await relayFetch(`/api/matches/${matchId}/story`, { method: "POST" }); } catch { /* the poll reports it */ }
    clearTimeout(timer.current);
    timer.current = setTimeout(check, 3000);
  };
  return { ...state, analyze };
}

// What the match page shows before a story exists
function AnalyzePanel({ status, supported, onAnalyze }) {
  const busy = status === "queued" || status === "running";
  const msg = {
    none: "Turn this game's replay into a story: who went where, the fights, the laming and why the winners won.",
    queued: "Queued. Replays download one at a time, so this can take a few minutes when it's busy.",
    running: "Reading the replay. Usually under a minute.",
    failed: "The story couldn't be built from this replay. You can try again.",
    no_replay: "W3Champions has no replay for this game.",
    unsupported: "This map isn't supported yet.",
    error: "Couldn't reach the story service.",
  }[status];
  if (!supported && status === "none") return null;
  return (
    <Section>
      <Head>
        <Title>From the replay <BetaTag>Beta</BetaTag></Title>
        <Sub>{msg}</Sub>
      </Head>
      {(status === "none" || status === "failed") && supported && <Button $primary onClick={onAnalyze}>Analyze this game</Button>}
      {busy && <Sub>Working on it…</Sub>}
    </Section>
  );
}

const TEAM_COLOR = { 1: "var(--team-blue)", 2: "var(--team-red)" };
const TEAM_HEX = { 1: "#4da6ff", 2: "#ef4444" };
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmt = (n) => n.toLocaleString("en-US");

// Spread labels vertically so none sit closer than `gap`.
function spread(items, gap, lo, hi) {
  const s = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < s.length; i++) if (s[i].y - s[i - 1].y < gap) s[i].y = s[i - 1].y + gap;
  const over = s.length ? s[s.length - 1].y - hi : 0;
  if (over > 0) s.forEach((x) => { x.y -= over; });
  for (let i = s.length - 2; i >= 0; i--) if (s[i + 1].y - s[i].y < gap) s[i].y = s[i + 1].y - gap;
  s.forEach((x) => { x.y = Math.max(lo, x.y); });
  return s;
}

/* ---------------- Key moments ---------------- */

function KeyMoments({ data }) {
  const [hover, setHover] = useState(null);
  const W = 1000, H = 250, L = 44, R = 12, zero = 140;
  const dur = data.durationSec / 60;
  const X = (min) => L + (min / dur) * (W - L - R);
  const maxAbs = Math.max(...data.lead.map(Math.abs), 1000);
  const Y = (v) => zero - (v / maxAbs) * 85;
  const pts = data.lead.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
  const line = `M${pts.join(" L")}`;
  const area = `${line} L${X(data.lead.length - 1).toFixed(1)},${zero} L${L},${zero} Z`;
  const placed = [];
  const moments = data.keyMoments.map((k, i) => {
    const x = X(k.t / 60);
    const row = placed.filter((p) => Math.abs(p - x) < 22).length;
    placed.push(x);
    return { ...k, n: i + 1, x, row };
  });

  return (
    <Panel $wide>
      <PanelHead>
        <PanelTitle>Key moments</PanelTitle>
        <PanelNote>Spend lead per minute. Shaded = fights.</PanelNote>
      </PanelHead>
      <svg viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label="Team spend lead per minute with key moments" style={{ width: "100%", height: "auto", display: "block" }}>
        <defs>
          <clipPath id="ri-above"><rect x="0" y="0" width={W} height={zero} /></clipPath>
          <clipPath id="ri-below"><rect x="0" y={zero} width={W} height={H} /></clipPath>
        </defs>
        {data.fights.map((f) => (
          <rect key={f.min} x={X(f.min - 1)} y={40} width={X(f.min) - X(f.min - 1)} height={H - 48} fill="#fcdb33" fillOpacity="0.08" />
        ))}
        <line x1={L} x2={W - R} y1={zero} y2={zero} stroke="#555" />
        <path d={area} fill={TEAM_HEX[1]} fillOpacity="0.35" clipPath="url(#ri-above)" />
        <path d={area} fill={TEAM_HEX[2]} fillOpacity="0.35" clipPath="url(#ri-below)" />
        <path d={line} fill="none" stroke="#ddd" strokeWidth="1.5" />
        <text x={L + 4} y={56} fill={TEAM_HEX[1]} fontSize="12" fontFamily="var(--font-mono)">TEAM 1 AHEAD</text>
        <text x={L + 4} y={H - 12} fill={TEAM_HEX[2]} fontSize="12" fontFamily="var(--font-mono)">TEAM 2 AHEAD</text>
        <text x={0} y={Y(5000) + 4} fill="#888" fontSize="11" fontFamily="var(--font-mono)">+5k</text>
        <text x={0} y={zero + 4} fill="#888" fontSize="11" fontFamily="var(--font-mono)">0</text>
        <text x={0} y={Y(-5000) + 4} fill="#888" fontSize="11" fontFamily="var(--font-mono)">-5k</text>
        {moments.map((k) => {
          const i = Math.min(data.lead.length - 1, k.t / 60);
          const lo = Math.floor(i), hi = Math.min(data.lead.length - 1, lo + 1);
          const y = Y(data.lead[lo] + (data.lead[hi] - data.lead[lo]) * (i - lo));
          const py = 12 + k.row * 22;
          const on = hover === k.n;
          return (
            <g key={k.n} onMouseEnter={() => setHover(k.n)} onMouseLeave={() => setHover(null)} style={{ cursor: "default" }}>
              <line x1={k.x} x2={k.x} y1={py + 9} y2={y} stroke={TEAM_HEX[k.team]} strokeOpacity={on ? 0.9 : 0.35} strokeDasharray="2 3" />
              <circle cx={k.x} cy={y} r={3} fill={TEAM_HEX[k.team]} />
              <circle cx={k.x} cy={py} r={on ? 11 : 9} fill="#0b0a08" stroke={TEAM_HEX[k.team]} strokeWidth="2" />
              <text x={k.x} y={py + 4} fill="#fff" fontSize="11" fontFamily="var(--font-mono)" textAnchor="middle">{k.n}</text>
            </g>
          );
        })}
        {[0, 5, 10, 15, 20, 25].filter((m) => m <= dur).map((m) => (
          <text key={m} x={X(m)} y={H + 18} fill="#888" fontSize="12" fontFamily="var(--font-mono)" textAnchor="middle">{m}:00</text>
        ))}
      </svg>
      <MomentList>
        {moments.map((k) => (
          <Moment key={k.n} $on={hover === k.n} onMouseEnter={() => setHover(k.n)} onMouseLeave={() => setHover(null)}>
            <MomentNum $team={k.team}>{k.n}</MomentNum>
            <MomentTime>{mmss(k.t)}</MomentTime>
            <MomentText>{k.text}</MomentText>
          </Moment>
        ))}
      </MomentList>
    </Panel>
  );
}

/* ---------------- Tech timeline ---------------- */

function TechTimeline({ data }) {
  const W = 760, L = 120, R = 12, rowH = 40, top = 8;
  const dur = data.durationSec;
  const X = (s) => L + (s / dur) * (W - L - R);
  const rows = [...data.players].sort((a, b) => a.team - b.team);
  const H = top + rows.length * rowH + 30;
  return (
    <Panel>
      <PanelHead>
        <PanelTitle>Tech timeline</PanelTitle>
        <PanelNote>
          <Key><KeyHero /> hero</Key>
          <Key><KeyExpo /> expansion</Key>
          <Key><KeyTier>2</KeyTier> tier</Key>
        </PanelNote>
      </PanelHead>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Heroes, expansions and tier-ups per player" style={{ width: "100%", height: "auto", display: "block" }}>
        {[0, 5, 10, 15, 20, 25].filter((m) => m * 60 <= dur).map((m) => (
          <g key={m}>
            <line x1={X(m * 60)} x2={X(m * 60)} y1={top} y2={H - 26} stroke="#2a2a2a" />
            <text x={X(m * 60)} y={H - 8} fill="#888" fontSize="12" fontFamily="var(--font-mono)" textAnchor="middle">{m}:00</text>
          </g>
        ))}
        {rows.map((p, r) => {
          const cy = top + r * rowH + rowH / 2;
          return (
            <g key={p.name}>
              {r === 4 && <line x1={0} x2={W} y1={cy - rowH / 2} y2={cy - rowH / 2} stroke="#444" />}
              <rect x={0} y={cy - 8} width={3} height={16} fill={TEAM_HEX[p.team]} />
              <text x={10} y={cy + 5} fill="#fcdb33" fontSize="15" fontFamily="var(--font-display)">{p.name}</text>
              <line x1={L} x2={W - R} y1={cy} y2={cy} stroke="#333" />
              {p.tech.map((e, i) => {
                const x = X(e.t);
                if (e.kind === "hero") return (
                  <g key={i}>
                    <title>{`${e.label} ${mmss(e.t)}`}</title>
                    <clipPath id={`ri-h-${r}-${i}`}><rect x={x - 12} y={cy - 12} width={24} height={24} rx={3} /></clipPath>
                    <image href={`/heroes/${e.icon}.jpeg`} x={x - 12} y={cy - 12} width={24} height={24} clipPath={`url(#ri-h-${r}-${i})`} />
                    <rect x={x - 12} y={cy - 12} width={24} height={24} rx={3} fill="none" stroke="#888" />
                  </g>
                );
                if (e.kind === "expo") return (
                  <g key={i}>
                    <title>{`Expansion ${mmss(e.t)}`}</title>
                    <rect x={x - 6} y={cy - 6} width={12} height={12} transform={`rotate(45 ${x} ${cy})`} fill="#4ade80" stroke="#0b0a08" />
                  </g>
                );
                return (
                  <g key={i}>
                    <title>{`${e.label} ${mmss(e.t)}`}</title>
                    <rect x={x - 10} y={cy - 10} width={20} height={20} rx={10} fill="#0b0a08" stroke="#fcdb33" />
                    <text x={x} y={cy + 4} fill="#fcdb33" fontSize="12" fontFamily="var(--font-mono)" textAnchor="middle">{e.label.slice(-1)}</text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </Panel>
  );
}

/* ---------------- Income ---------------- */

function Income({ data }) {
  const W = 760, H = 300, L = 8, R = 170, top = 10, bot = 24;
  const n = data.players[0].spend.length;
  const max = Math.max(...data.players.map((p) => p.spend[p.spend.length - 1]));
  const X = (i) => L + (i / (n - 1)) * (W - L - R);
  const Y = (v) => top + (1 - v / max) * (H - top - bot);
  const labels = spread(data.players.map((p) => ({ name: p.name, team: p.team, total: p.spend[p.spend.length - 1], y: Y(p.spend[p.spend.length - 1]) })), 15, top + 4, H - bot);
  const [hover, setHover] = useState(null);
  return (
    <Panel>
      <PanelHead>
        <PanelTitle>Income</PanelTitle>
        <PanelNote>Gold + wood spent, running total</PanelNote>
      </PanelHead>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cumulative spend per player" style={{ width: "100%", height: "auto", display: "block" }}>
        {[0, 10, 20].map((m) => (
          <text key={m} x={X(m)} y={H - 6} fill="#888" fontSize="12" fontFamily="var(--font-mono)" textAnchor="middle">{m}:00</text>
        ))}
        {data.players.map((p) => {
          const on = hover === null || hover === p.name;
          return (
            <path key={p.name} d={`M${p.spend.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" L")}`}
              fill="none" stroke={TEAM_HEX[p.team]} strokeWidth={hover === p.name ? 2.5 : 1.5} strokeOpacity={on ? 0.9 : 0.15}
              onMouseEnter={() => setHover(p.name)} onMouseLeave={() => setHover(null)} />
          );
        })}
        {labels.map((l) => (
          <text key={l.name} x={W - R + 8} y={l.y + 4} fontSize="12" fontFamily="var(--font-mono)"
            fill={hover === null || hover === l.name ? "#ddd" : "#555"}
            onMouseEnter={() => setHover(l.name)} onMouseLeave={() => setHover(null)}>
            <tspan fill={TEAM_HEX[l.team]}>■ </tspan>{l.name} {fmt(Math.round(l.total / 100) / 10)}k
          </text>
        ))}
      </svg>
    </Panel>
  );
}

/* ---------------- Feeding ---------------- */

function Feeding({ data }) {
  const expoOf = Object.fromEntries(data.players.map((p) => [p.name, p.expos]));
  const totals = [1, 2].map((t) => data.transfers.filter((x) => x.team === t).reduce((a, x) => a + x.gold + x.wood, 0));
  return (
    <Panel>
      <PanelHead>
        <PanelTitle>Feeding</PanelTitle>
        <PanelNote>
          <TeamNames $team={1}>Team 1 {fmt(totals[0])}</TeamNames>
          <Vs> · </Vs>
          <TeamNames $team={2}>Team 2 {fmt(totals[1])}</TeamNames>
        </PanelNote>
      </PanelHead>
      <FeedList>
        {data.transfers.map((x, i) => {
          const afterExpo = (expoOf[x.to] || []).find((s) => x.t - s >= 0 && x.t - s <= 120);
          return (
            <FeedRow key={i}>
              <MomentTime>{mmss(x.t)}</MomentTime>
              <span>
                <TeamBarSmall $team={x.team} />
                <Name>{x.from}</Name> <Vs>→</Vs> <Name>{x.to}</Name>
                {afterExpo !== undefined && <Tag>{x.t - afterExpo}s after expo</Tag>}
              </span>
              <Amount>
                {x.gold > 0 && <span style={{ color: "#fcdb33" }}>{fmt(x.gold)}g</span>}
                {x.wood > 0 && <span style={{ color: "#4ade80" }}>{fmt(x.wood)}w</span>}
              </Amount>
            </FeedRow>
          );
        })}
      </FeedList>
    </Panel>
  );
}

export default function ReplayInsights({ matchId, mapId, profilePics, playerCountries, scoreboard }) {
  const { status, data, analyze } = useReplayStory(matchId);
  const [recap, setRecap] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("story") === "llm");
  if (status === "loading") return null;
  if (!data) return <AnalyzePanel status={status} supported={STORY_MAPS.has(cleanMap(mapId))} onAnalyze={analyze} />;
  return (
    <Section>
      <Head>
        <Title>From the replay <BetaTag>Beta</BetaTag></Title>
        <Sub>Built automatically from the W3C replay, so it can get things wrong: replays record orders, not what happened to them.</Sub>
      </Head>
      <Grid>
        {!data.story && <KeyMoments data={data} />}
        {data.story && (
          <Panel>
            <PanelHead>
              <PanelTitle>The game on the map</PanelTitle>
              <PanelNote>Scroll to play it</PanelNote>
            </PanelHead>
            {data.storyLlm && (
              <Toggle role="tablist" aria-label="Story view">
                <button type="button" role="tab" aria-selected={!recap} className={!recap ? "on" : ""} onClick={() => setRecap(false)}>Step by step</button>
                <button type="button" role="tab" aria-selected={recap} className={recap ? "on" : ""} onClick={() => setRecap(true)}>Short recap</button>
              </Toggle>
            )}
            <ReplayStory key={recap ? "recap" : "steps"} data={recap && data.storyLlm ? { ...data, story: data.storyLlm } : data} mapId={mapId} profilePics={profilePics} playerCountries={playerCountries} scoreboard={scoreboard} />
          </Panel>
        )}
        <TechTimeline data={data} />
        <Feeding data={data} />
        <Income data={data} />
      </Grid>
    </Section>
  );
}

const Section = styled.section`
  max-width: 1400px;
  margin: var(--space-8) auto 0;
  padding: 0 var(--space-4);
`;
const Head = styled.div`
  text-align: center;
  margin-bottom: var(--space-6);
`;
const Toggle = styled.div`
  display: inline-flex; gap: 4px; margin-bottom: var(--space-3);
  button { font: var(--text-xxs) var(--font-mono); text-transform: uppercase; letter-spacing: 0.08em; color: var(--grey-light);
    background: transparent; border: 1px solid var(--grey-mid); border-radius: var(--radius-sm); padding: 4px 10px; cursor: pointer; }
  button.on { color: #0b0a08; background: var(--gold); border-color: var(--gold); }
`;
const BetaTag = styled.span`
  font: 700 var(--text-xxs) var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase;
  color: #0b0a08; background: var(--gold); border-radius: var(--radius-sm); padding: 2px 6px; vertical-align: middle; margin-left: 6px;
`;
const Title = styled.h2`
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--gold);
  margin-bottom: var(--space-2);
`;
const Sub = styled.p`
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--grey-light);
`;
const Grid = styled.div`
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
  gap: var(--space-4);
  @media (max-width: 900px) { grid-template-columns: minmax(0, 1fr); }
  & > :nth-child(-n + 3) { grid-column: 1 / -1; }
`;
const Panel = styled.div`
  background: var(--panel-bg, rgba(0, 0, 0, 0.45));
  border: 1px solid var(--grey-mid);
  border-radius: var(--radius-md);
  padding: var(--space-4) var(--space-6);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
`;
const PanelHead = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-2);
`;
const PanelTitle = styled.h3`
  font-family: var(--font-display);
  font-size: var(--text-base);
  color: #fff;
  margin: 0;
`;
const PanelNote = styled.span`
  font-family: var(--font-mono);
  font-size: var(--text-xxs);
  color: var(--grey-light);
  display: inline-flex;
  gap: var(--space-3);
  align-items: center;
`;
const MomentList = styled.ol`
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px var(--space-6);
  @media (max-width: 900px) { grid-template-columns: minmax(0, 1fr); }
`;
const Moment = styled.li`
  display: grid;
  grid-template-columns: 24px 44px 1fr;
  gap: var(--space-2);
  align-items: baseline;
  padding: 6px 4px;
  border-radius: var(--radius-sm);
  background: ${(p) => (p.$on ? "rgba(252, 219, 51, 0.08)" : "transparent")};
`;
const MomentNum = styled.span`
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid ${(p) => TEAM_COLOR[p.$team]};
  font: 11px var(--font-mono);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  align-self: center;
`;
const MomentTime = styled.span`
  font: var(--text-xs) var(--font-mono);
  color: var(--grey-light);
`;
const MomentText = styled.span`
  font-family: var(--font-body);
  font-size: var(--text-xs);
  color: var(--text-body, #ddd);
  line-height: 1.5;
`;
const TeamNames = styled.span`
  font-family: var(--font-display);
  color: ${(p) => TEAM_COLOR[p.$team]};
`;
const Vs = styled.span`
  color: var(--grey-light);
`;
const Name = styled.span`
  font-family: var(--font-display);
  color: var(--gold);
`;
const Key = styled.span`
  display: inline-flex;
  gap: 4px;
  align-items: center;
`;
const KeyHero = styled.span`
  width: 12px; height: 12px; border: 1px solid #888; border-radius: 2px; background: #555;
`;
const KeyExpo = styled.span`
  width: 9px; height: 9px; background: #4ade80; transform: rotate(45deg);
`;
const KeyTier = styled.span`
  width: 14px; height: 14px; border: 1px solid #fcdb33; border-radius: 50%; color: #fcdb33;
  font-size: 10px; display: inline-flex; align-items: center; justify-content: center;
`;
const FeedList = styled.div`
  display: flex;
  flex-direction: column;
`;
const FeedRow = styled.div`
  display: grid;
  grid-template-columns: 48px 1fr auto;
  gap: var(--space-2);
  align-items: baseline;
  padding: 6px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  font-size: var(--text-xs);
`;
const TeamBarSmall = styled.span`
  display: inline-block;
  width: 3px;
  height: 12px;
  margin-right: 8px;
  background: ${(p) => TEAM_COLOR[p.$team]};
`;
const Tag = styled.span`
  margin-left: 8px;
  font: var(--text-xxxs) var(--font-mono);
  color: #4ade80;
  border: 1px solid rgba(74, 222, 128, 0.4);
  border-radius: var(--radius-sm);
  padding: 1px 5px;
  white-space: nowrap;
`;
const Amount = styled.span`
  font-family: var(--font-mono);
  display: inline-flex;
  gap: 8px;
`;
