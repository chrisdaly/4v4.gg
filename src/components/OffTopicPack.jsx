import React, { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import ChatMessage from "./chat/ChatMessage";
import data from "../lib/data/offTopic.json";
import people from "../lib/data/offTopicPeople.json";

/**
 * The circle pack behind "What We Talk About When We're Not Talking About
 * Warcraft": one circle per off-topic exchange, inside its sub-topic, inside
 * its theme, sized by how many lines it ran.
 *
 *   StoryPack     the sticky chart of the scroll story. Each step zooms to a
 *                 theme or sub-topic and rings one exchange, or ("time")
 *                 slides every circle onto a Feb to Nov timeline, one row per
 *                 theme, and lights the sub-topics the step names.
 *   PackExplorer  the same pack to browse: hover or click to read, keyword
 *                 buttons and a search, results stepped through in date order.
 *   Exchange      a stretch of chat, as the post quotes it.
 *
 * The relay saved almost no chat from May 21 to June 10 (the June outage), so
 * the timeline shades that stretch rather than let it read as a quiet month.
 */

export const GROUPS = data.groups;
export const LEAVES = data.leaves;
export const THEME_COLORS = ["var(--cyan)", "var(--amber)", "var(--at-purple)", "var(--red)", "var(--green)", "var(--team-blue)"];

const S = 900;
const TR = 3.1; // circle radius on the timeline
const GAP = [new Date(Date.UTC(2026, 4, 21)), new Date(Date.UTC(2026, 5, 11))];
const parseDay = d3.utcParse("%Y-%m-%d");
const fmtDay = d3.utcFormat("%b %-d");

/** "HH:MM name: text" -> { t, who, text } */
export const speakerOf = (line) => {
  const m = line.match(/^(\d\d:\d\d) ([^:]+): (.*)$/);
  return m ? { t: m[1], who: m[2], text: m[3] } : { t: "", who: "", text: line };
};

/** Pack and timeline positions, computed once for every chart on the page. */
const layout = (() => {
  let cached = null;
  return () => {
    if (cached) return cached;
    const byG = d3.group(LEAVES, (d) => d.g, (d) => d.s);
    const root = d3
      .hierarchy({
        children: [...byG].map(([g, subs]) => ({
          g,
          name: GROUPS[g],
          children: [...subs].map(([s, ls]) => ({ g, name: s, children: ls })),
        })),
      })
      .sum((d) => (d.n ? Math.max(d.n, 10) : 0))
      .sort((a, b) => b.value - a.value);
    d3.pack().size([S, S - 30]).padding((d) => (d.depth === 0 ? 28 : d.depth === 1 ? 8 : 2))(root);
    root.each((n) => { n.y += 30; });
    const groups = root.children;
    const subs = root.descendants().filter((d) => d.depth === 2);
    const leaves = root.leaves();

    // Timeline: x is the date, one row per theme, circles nudged apart
    const tx = d3.scaleUtc().domain([new Date(Date.UTC(2026, 1, 1)), new Date(Date.UTC(2026, 10, 20))]).range([40, 880]);
    const rowH = (S - 130) / GROUPS.length;
    const rowY = (g) => 100 + rowH * g + rowH / 2 + 6;
    const nodes = leaves.map((d) => ({ d, x: tx(parseDay(d.data.d)), y: rowY(d.data.g), x0: tx(parseDay(d.data.d)), y0: rowY(d.data.g) }));
    const sim = d3
      .forceSimulation(nodes)
      .force("x", d3.forceX((n) => n.x0).strength(1))
      .force("y", d3.forceY((n) => n.y0).strength(0.05))
      .force("c", d3.forceCollide(TR + 0.45))
      .stop();
    for (let i = 0; i < 220; i++) sim.tick();
    nodes.forEach((n) => {
      n.d.tx = n.x;
      n.d.ty = Math.max(n.y0 - rowH / 2 + 18, Math.min(n.y0 + rowH / 2 - 4, n.y));
    });
    // Every conversation in the lobby as a dot on a sunflower spiral. A fixed shuffle picks which
    // spots are the conversations that drifted off the game; each exchange sits on one of them
    // (a conversation that drifted twice holds two). Only the counts are real, not the placement.
    const nAll = data.conversations, nOff = data.withOffTopic;
    const spacing = 415 / Math.sqrt(nAll);
    const spots = d3.range(nAll).map((i) => {
      const a = i * 2.39996323, r = spacing * Math.sqrt(i + 0.5);
      return [S / 2 + r * Math.cos(a), S / 2 + 15 + r * Math.sin(a)];
    });
    const shuffled = d3.shuffler(d3.randomLcg(0.4))(d3.range(nAll));
    const offSpots = shuffled.slice(0, nOff);
    const offSet = new Set(offSpots);
    leaves.forEach((d, i) => {
      const [x, y] = spots[offSpots[i % nOff]];
      d.sx = x;
      d.sy = y;
    });
    const quietSpots = spots.filter((_, i) => !offSet.has(i));
    cached = { root, groups, subs, leaves, tx, rowH, rowY, spots: quietSpots, dotR: Math.max(spacing * 0.42, 1) };
    return cached;
  };
})();

/** Draws themes, sub-topics and exchanges (plus the hidden timeline frame) into an svg. */
function drawPack(svgEl) {
  const L = layout();
  const svg = d3.select(svgEl);
  svg.selectAll("*").remove();
  const g = svg.append("g");

  const tl = g.append("g").attr("class", "otp-tl").attr("opacity", 0).style("pointer-events", "none");
  const months = d3.utcMonths(new Date(Date.UTC(2026, 1, 1)), new Date(Date.UTC(2026, 10, 2)));
  tl.selectAll("line").data(months).join("line")
    .attr("x1", (d) => L.tx(d)).attr("x2", (d) => L.tx(d)).attr("y1", 100).attr("y2", S - 30)
    .attr("class", "otp-grid");
  const g0 = L.tx(GAP[0]), g1 = L.tx(GAP[1]);
  tl.append("rect").attr("x", g0).attr("y", 100).attr("width", g1 - g0).attr("height", S - 130).attr("class", "otp-gap");
  tl.append("text").attr("class", "otp-month").attr("x", (g0 + g1) / 2).attr("y", 92).attr("text-anchor", "middle").text("chat not saved");
  tl.selectAll(".otp-month-label").data(months).join("text").attr("class", "otp-month otp-month-label")
    .attr("x", (d) => L.tx(d) + 4).attr("y", S - 14).text(d3.utcFormat("%b"));
  tl.selectAll(".otp-row").data(GROUPS).join("text").attr("class", "otp-row")
    .attr("x", 40).attr("y", (d, i) => L.rowY(i) - L.rowH / 2 + 10).attr("fill", (d, i) => THEME_COLORS[i]).text((d) => d);

  // What the bursts are, each backed by exchanges in the data: the strikes on the Gulf (from
  // Feb 28), Ramadan and Eid, Chinese New Year, and the World Cup (Jun 11 to Jul 19)
  const day = (m, d) => L.tx(new Date(Date.UTC(2026, m, d)));
  const world = GROUPS.indexOf("The world"), other = GROUPS.indexOf("Everything else");
  if (world >= 0) {
    const y = L.rowY(world) - L.rowH / 2 + 10;
    tl.append("text").attr("class", "otp-note").attr("data-ev", "strikes").attr("x", day(2, 4)).attr("y", y).text("Strikes on Kuwait and Israel");
    tl.append("line").attr("class", "otp-note-line").attr("data-ev", "strikes").attr("x1", day(2, 1)).attr("x2", day(2, 1)).attr("y1", y + 4).attr("y2", L.rowY(world) - 14);
  }
  // Ramadan (Feb 18 to Mar 19) ran alongside the strikes; Eid fell on Mar 20, a day of sirens in Kuwait
  if (world >= 0) {
    const y = L.rowY(world) + L.rowH / 2 - 14;
    tl.append("path").attr("class", "otp-note-line").attr("data-ev", "ramadan").attr("d", `M${day(1, 18)},${y - 8} v5 H${day(2, 19)} v-5`);
    tl.append("text").attr("class", "otp-note").attr("data-ev", "ramadan").attr("x", day(2, 23)).attr("y", y - 1).text("Ramadan, then Eid");
  }
  // Chinese New Year (Feb 17): the Chinese players went offline
  if (other >= 0) {
    const y = L.rowY(other) + L.rowH / 2 - 14;
    tl.append("line").attr("class", "otp-note-line").attr("data-ev", "cny").attr("x1", day(1, 17)).attr("x2", day(1, 17)).attr("y1", y - 10).attr("y2", y);
    tl.append("text").attr("class", "otp-note").attr("data-ev", "cny").attr("x", day(1, 17) - 4).attr("y", y + 14).text("Chinese New Year");
  }
  if (other >= 0) {
    const y = L.rowY(other) - L.rowH / 2 + 10;
    tl.append("path").attr("class", "otp-note-line").attr("data-ev", "wc")
      .attr("d", `M${day(5, 11)},${y + 8} v-5 H${day(6, 19)} v5`);
    tl.append("text").attr("class", "otp-note").attr("data-ev", "wc").attr("x", day(5, 11)).attr("y", y - 2).text("World Cup");
  }
  // the exchange the step quotes, labelled once the leaf is known (StoryPack)
  tl.append("text").attr("class", "otp-note otp-note--target").attr("opacity", 0);

  const frame = g.selectAll(".otp-theme").data(L.groups).join("circle").attr("class", "otp-theme")
    .attr("cx", (d) => d.x).attr("cy", (d) => d.y).attr("r", (d) => d.r).attr("vector-effect", "non-scaling-stroke");
  const subframe = g.selectAll(".otp-sub").data(L.subs).join("circle").attr("class", "otp-sub")
    .attr("cx", (d) => d.x).attr("cy", (d) => d.y).attr("r", (d) => d.r).attr("vector-effect", "non-scaling-stroke");
  const leaf = g.selectAll(".otp-leaf").data(L.leaves).join("circle").attr("class", "otp-leaf")
    .attr("cx", (d) => d.x).attr("cy", (d) => d.y).attr("r", (d) => Math.max(d.r - 0.5, 1.8))
    .attr("fill", (d) => THEME_COLORS[d.data.g])
    .attr("stroke", "none")
    .attr("stroke-width", 1.4)
    .attr("vector-effect", "non-scaling-stroke");
  const glab = g.selectAll(".otp-glabel").data(L.groups).join("text").attr("class", "otp-glabel")
    .attr("x", (d) => d.x).attr("y", (d) => d.y - d.r - 10).attr("text-anchor", "middle").text((d) => d.data.name);
  const slab = g.selectAll(".otp-slabel").data(L.subs).join("text").attr("class", "otp-slabel")
    .attr("x", (d) => d.x).attr("y", (d) => d.y + d.r - 6).attr("text-anchor", "middle").text((d) => d.data.name)
    .attr("opacity", (d) => (d.r > 36 ? 1 : 0));
  return { g, tl, frame, subframe, leaf, glab, slab };
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The scroll story's chart. `step` is { zoom: "root" | "g:N" | "s:name" |
 * "time", leaf?: text to find in a quote, hl?: "sub,sub" lit on the timeline,
 * ev?: "cny,ramadan,strikes,wc" notes lit, win?: "from,to" ISO dates lit }.
 */
export function StoryPack({ step }) {
  const ref = useRef(null);
  const canvasRef = useRef(null);
  const chart = useRef(null);
  const first = useRef(true);
  useEffect(() => {
    chart.current = drawPack(ref.current);
  }, []);
  // the conversations that stayed on the game: 14k+ dots, drawn once on a canvas behind the svg
  useEffect(() => {
    const draw = () => {
      const cv = canvasRef.current, svg = ref.current;
      if (!cv || !svg) return;
      const L = layout();
      // match the svg's viewBox fit (centred, preserveAspectRatio meet)
      const w = svg.clientWidth, h = svg.clientHeight, dpr = window.devicePixelRatio || 1;
      cv.width = w * dpr;
      cv.height = h * dpr;
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      const ctx = cv.getContext("2d");
      const k = (Math.min(w, h) * dpr) / S;
      const ox = ((w * dpr) - S * k) / 2, oy = ((h * dpr) - S * k) / 2;
      ctx.fillStyle = "rgba(170, 170, 170, 0.55)";
      L.spots.forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(ox + x * k, oy + y * k, L.dotR * k, 0, Math.PI * 2);
        ctx.fill();
      });
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, []);
  const mode = step && (step.zoom === "all" || step.zoom === "filter") ? step.zoom : "pack";
  useEffect(() => {
    const c = chart.current;
    if (!c || !step) return;
    const L = layout();
    const t = reducedMotion() || first.current ? 0 : 1000;
    first.current = false;
    const target = (d) => step.leaf && d.data.q.some((q) => q[0].includes(step.leaf));
    const time = step.zoom === "time";
    const scatter = step.zoom === "all" || step.zoom === "filter";
    // grey among all conversations, gold once filtered, theme colours with the pack (CSS fades the fill)
    c.leaf.classed("otp-leaf--grey", step.zoom === "all").classed("otp-leaf--plain", step.zoom === "filter");
    if (scatter) {
      c.tl.transition().duration(t).attr("opacity", 0);
      c.tl.select(".otp-note--target").attr("opacity", 0);
      c.frame.transition().duration(t).attr("opacity", 0);
      c.subframe.transition().duration(t).attr("opacity", 0);
      c.glab.transition().duration(t / 2).attr("opacity", 0);
      c.slab.transition().duration(t / 2).attr("opacity", 0);
      c.leaf.classed("otp-leaf--target", false).attr("stroke", "none");
      c.g.transition().duration(t).ease(d3.easeCubicInOut).attr("transform", "translate(0,0) scale(1)");
      c.leaf.transition().duration(t).ease(d3.easeCubicInOut).delay((d, i) => (t ? (i % 40) * 8 : 0))
        .attr("cx", (d) => d.sx).attr("cy", (d) => d.sy).attr("r", step.zoom === "all" ? L.dotR : L.dotR * 1.8).attr("opacity", 1);
      return;
    }
    c.tl.transition().duration(t).attr("opacity", time ? 1 : 0);
    c.frame.transition().duration(t).attr("opacity", time ? 0 : 1);
    c.subframe.transition().duration(t).attr("opacity", time ? 0 : 1);
    c.leaf.classed("otp-leaf--target", target);
    // only the quoted dot is ringed (otp-leaf--target)
    c.leaf.attr("stroke", "none");
    const label = c.tl.select(".otp-note--target");
    const hit = time && step.leaf ? L.leaves.find(target) : null;
    if (hit && step.note) {
      label.attr("x", hit.tx + 12).attr("y", hit.ty - 10).text(step.note).attr("opacity", 1);
    } else {
      label.attr("opacity", 0);
    }
    if (time) {
      const lit = (step.hl || "").split(",").filter(Boolean);
      // one event per step: its note lit, the others faint, and only its dates' dots on
      const evs = (step.ev || "").split(",").filter(Boolean);
      c.tl.selectAll("[data-ev]").transition().duration(t)
        .attr("opacity", function () { return !evs.length || evs.includes(this.dataset.ev) ? 1 : 0.2; });
      const [w0, w1] = (step.win || "").split(",");
      const inWin = (d) => !w0 || (d.data.d >= w0 && d.data.d <= w1);
      const on = (d) => (!lit.length || lit.includes(d.data.s)) && inWin(d);
      c.g.transition().duration(t).ease(d3.easeCubicInOut).attr("transform", "translate(0,0) scale(1)");
      c.leaf.transition().duration(t).ease(d3.easeCubicInOut).delay((d) => (t ? d.data.g * 60 : 0))
        .attr("cx", (d) => d.tx).attr("cy", (d) => d.ty).attr("r", (d) => (target(d) ? TR + 2.5 : TR))
        .attr("opacity", (d) => (target(d) || on(d) ? 1 : 0.15));
      c.glab.transition().duration(t / 2).attr("opacity", 0);
      c.slab.transition().duration(t / 2).attr("opacity", 0);
      return;
    }
    let node = L.root;
    if (step.zoom.startsWith("g:")) node = L.groups.find((d) => d.data.g === +step.zoom.slice(2)) || L.root;
    else if (step.zoom.startsWith("s:")) node = L.subs.find((d) => d.data.name === step.zoom.slice(2)) || L.root;
    const k = node === L.root ? 1 : Math.min(S / (node.r * 2.3), 6);
    const x = node === L.root ? 0 : S / 2 - node.x * k;
    const y = node === L.root ? 0 : S / 2 - node.y * k;
    const inNode = (d) => node === L.root || d.ancestors().includes(node);
    c.g.transition().duration(t).ease(d3.easeCubicInOut).attr("transform", `translate(${x},${y}) scale(${k})`);
    c.leaf.transition().duration(t).ease(d3.easeCubicInOut).delay((d) => (t ? d.data.g * 40 : 0))
      .attr("cx", (d) => d.x).attr("cy", (d) => d.y).attr("r", (d) => Math.max(d.r - 0.5, 1.8))
      .attr("opacity", (d) => (!step.leaf ? (inNode(d) ? 1 : 0.25) : target(d) ? 1 : inNode(d) ? 0.5 : 0.12));
    c.glab.transition().duration(t).style("font-size", `${18 / k}px`).style("stroke-width", `${4 / k}px`)
      .attr("opacity", (d) => (node === L.root || d === node || d === node.parent ? 1 : 0.3)).attr("y", (d) => d.y - d.r - 10 / k);
    c.slab.transition().duration(t).style("font-size", `${(node === L.root ? 11 : 16) / k}px`).style("stroke-width", `${3 / k}px`)
      .attr("opacity", (d) => ((node === L.root ? d.r > 36 : inNode(d.children[0])) ? 1 : 0)).attr("y", (d) => d.y + d.r - 6 / k);
  }, [step]);
  return (
    <div className="otp-stack" data-mode={mode}>
      <svg ref={ref} className="otp-svg" viewBox={`0 0 ${S} ${S}`} aria-hidden="true" />
      <canvas ref={canvasRef} className="otp-canvas" aria-hidden="true" />
    </div>
  );
}

/**
 * A stretch of chat, drawn like the /chat stream (ChatMessage, feed variant).
 * `rows` are [speaker, line, optional translation, optional ISO time];
 * consecutive lines by the same speaker form one message group. A null
 * speaker is a narrator's aside. `when` is the date under it.
 */
export function Exchange({ rows, when }) {
  const runs = [];
  rows.forEach(([who, text, translation, sentAt], i) => {
    const last = runs[runs.length - 1];
    const line = { id: undefined, text, translation, sentAt };
    if (who !== null && last && last.who === who) last.lines.push(line);
    else runs.push({ who, lines: [line], key: i });
  });
  return (
    <div className="nt-exchange">
      {runs.map((r) => {
        if (r.who === null) return <span className="nt-aside" key={r.key}>{r.lines[0].text}</span>;
        const p = people[r.who];
        return (
          <ChatMessage
            key={r.key}
            variant="feed"
            group={{ author: { battleTag: p?.tag, userName: r.who }, lines: r.lines }}
            meta={{ avatarUrl: p?.avatar, countryCode: p?.country }}
          />
        );
      })}
      {when && <span className="nt-when">{when}</span>}
    </div>
  );
}

const KEYWORDS = [
  ["money", "salary|earn|earns|wage|paid|money|euro|euros"],
  ["virgins", "virgin"],
  ["mums", "mom|mum|mother|mama"],
  ["the weather", "sun|sunny|cold|snow|hot|rain"],
  ["whiskey", "whiskey|whisky|beer|vodka|drunk|wine"],
  ["kids", "kid|kids|child|children|baby|son|daughter"],
  ["the war", "war|missile|drone|siren|bomb|army"],
  ["God", "god|allah|jesus|christ|church|ramadan|haram"],
];

const hay = (d) => (d.sum + " " + d.q.map((q) => q[0] + " " + q[1]).join(" ")).toLowerCase();

/** The browsable pack: keywords, search, results in date order, and a reader beside it. */
export function PackExplorer({ start }) {
  const ref = useRef(null);
  const chart = useRef(null);
  const [query, setQuery] = useState("");
  const [kw, setKw] = useState(null);
  const [cur, setCur] = useState(0);
  const [shown, setShown] = useState(() => LEAVES.find((d) => d.q.some((q) => q[0].includes(start || ""))) || LEAVES[0]);
  const pinned = useRef(shown);

  const rx = useMemo(() => {
    if (kw) return new RegExp(`\\b(${kw})\\b`, "i");
    const v = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return v.length > 1 ? new RegExp(v, "i") : null;
  }, [kw, query]);
  const hits = useMemo(
    () => (rx ? layout().leaves.filter((d) => rx.test(hay(d.data))).sort((a, b) => (a.data.d < b.data.d ? -1 : 1)) : []),
    [rx]
  );

  useEffect(() => {
    const c = (chart.current = drawPack(ref.current));
    c.leaf
      .attr("tabindex", 0).attr("role", "button").attr("aria-label", (d) => d.data.sum)
      .on("mouseenter", (e, d) => setShown(d.data))
      .on("click", (e, d) => { pinned.current = d.data; setShown(d.data); })
      .on("keydown", (e, d) => { if (e.key === "Enter") { pinned.current = d.data; setShown(d.data); } });
    d3.select(ref.current).on("mouseleave", () => setShown(pinned.current));
  }, []);

  useEffect(() => { setCur(0); }, [rx]);

  // the current result is read and ringed; every hit is lit
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const on = hits[cur];
    if (on) { pinned.current = on.data; setShown(on.data); }
    c.leaf
      .attr("opacity", (d) => (!rx || rx.test(hay(d.data)) ? 1 : 0.1))
      .attr("stroke", (d) => (d === on ? "var(--gold)" : rx && rx.test(hay(d.data)) ? "#fff" : "none"))
      .attr("stroke-width", (d) => (d === on ? 3.5 : 1.4));
  }, [hits, cur, rx]);

  const go = (i) => hits.length && setCur((i + hits.length) % hits.length);
  useEffect(() => {
    const onKey = (e) => {
      if (!hits.length || e.target.tagName === "INPUT") return;
      if (e.key === "ArrowRight" || e.key === "j") go(cur + 1);
      if (e.key === "ArrowLeft" || e.key === "k") go(cur - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const rows = shown.q.map(([l, en], i) => {
    const s = speakerOf(l);
    // Lines sent in the same minute need distinct times: ChatMessage keys lines
    // by sentAt, and a duplicate key left the last exchange's lines on screen.
    const sec = String(i % 60).padStart(2, "0");
    return [s.who || null, s.text, en || undefined, s.t ? `${shown.d}T${s.t}:${sec}Z` : undefined];
  });

  return (
    <div className="otp-explorer">
      <p>
        Every circle is one exchange. Click one to read it, or start with what keeps coming back:{" "}
        {KEYWORDS.map(([label, q], i) => (
          <React.Fragment key={label}>
            <button
              type="button"
              className={`otp-kw${kw === q ? " otp-kw--on" : ""}`}
              onClick={() => { setQuery(""); setKw(kw === q ? null : q); }}
            >
              {label}
            </button>
            {i < KEYWORDS.length - 2 ? ", " : i === KEYWORDS.length - 2 ? " and " : "."}
          </React.Fragment>
        ))}
      </p>
      <div className="otp-tools">
        <input
          className="otp-search"
          type="search"
          placeholder="Search the exchanges"
          aria-label="Search the exchanges"
          value={query}
          onChange={(e) => { setKw(null); setQuery(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") go(cur + (e.shiftKey ? -1 : 1)); }}
        />
        <span className="otp-count">{rx ? `${hits.length} of ${LEAVES.length} exchanges` : `${LEAVES.length} exchanges`}</span>
      </div>
      <div className="otp-legend">
        {GROUPS.map((g, i) => (
          <span key={g}><i style={{ background: THEME_COLORS[i] }} />{g}</span>
        ))}
      </div>
      <div className="otp-browse">
        <svg ref={ref} className="otp-svg" viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Off-topic lobby exchanges grouped by theme" />
        <aside className="otp-reader" aria-live="polite">
          {hits.length > 1 && (
            <div className="otp-pager">
              <button type="button" onClick={() => go(cur - 1)} aria-label="Previous result">&lsaquo; prev</button>
              <span>{cur + 1} of {hits.length}</span>
              <button type="button" onClick={() => go(cur + 1)} aria-label="Next result">next &rsaquo;</button>
            </div>
          )}
          <div className="otp-meta">{fmtDay(parseDay(shown.d))} &middot; {GROUPS[shown.g]} &middot; {shown.s}</div>
          <p className="otp-sum">{shown.sum}</p>
          <Exchange key={shown.d + shown.sum} rows={rows} />
        </aside>
      </div>
    </div>
  );
}
