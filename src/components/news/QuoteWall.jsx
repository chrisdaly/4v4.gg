import React, { useState } from "react";
import { Link } from "react-router-dom";
import ChatMessage from "../chat/ChatMessage";
import "./QuoteWall.css";

/**
 * The quote-led front of /news: the latest week's featured quote large, the
 * rest of the picked quotes under it by week. Every quote is one Chris
 * picked (/api/quotes); nothing here is ranked or chosen automatically.
 * "The chat" opens the lines around a quote, because a line read cold often
 * means something else than it did in the room.
 */

// "2026-11-23 00:29:43" (relay, UTC) -> ISO
export const toIso = (at) => (at && !at.includes("T") ? `${at.replace(" ", "T")}Z` : at);

export function weekLabel(weekStart) {
  const d = new Date(`${weekStart}T12:00:00Z`);
  return `Week of ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
}

/** Picked quotes -> [{ weekStart, lead, rest }], newest week first. */
export function groupByWeek(quotes) {
  const weeks = new Map();
  for (const q of quotes) {
    if (!weeks.has(q.weekStart)) weeks.set(q.weekStart, []);
    weeks.get(q.weekStart).push(q);
  }
  return [...weeks.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([weekStart, qs]) => {
      const lead = qs.find((q) => q.featured) || qs[0];
      return { weekStart, lead, rest: qs.filter((q) => q !== lead) };
    });
}

/** Context lines -> ChatMessage transcript groups (consecutive speaker runs). */
export function contextGroups(context) {
  const groups = [];
  for (const c of context || []) {
    const last = groups[groups.length - 1];
    const line = { text: c.text, sentAt: toIso(c.at), isQuote: c.isQuote };
    if (last && last.author.userName === c.name) last.lines.push(line);
    else groups.push({ author: { userName: c.name, battleTag: c.tag || undefined }, lines: [line] });
  }
  return groups;
}

const Speaker = ({ q }) =>
  q.tag ? (
    <Link to={`/player/${encodeURIComponent(q.tag)}`} className="qw-name">{q.name}</Link>
  ) : (
    <span className="qw-name">{q.name}</span>
  );

const When = ({ at }) => {
  const d = new Date(toIso(at));
  if (Number.isNaN(d.getTime())) return null;
  return (
    <time className="qw-when" dateTime={d.toISOString()}>
      {d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
    </time>
  );
};

export const TheChat = ({ context, speaker }) => (
  <div className="qw-chat" data-quote-chat>
    {contextGroups(context).map((g, i) => (
      <ChatMessage
        key={i}
        variant="transcript"
        group={g}
        target={g.lines.some((l) => l.isQuote) && g.author.userName === speaker}
        renderLine={(line) => (line.isQuote ? <mark className="qw-said">{line.text}</mark> : line.text)}
      />
    ))}
  </div>
);

/** A picked exchange: two or more speakers, printed as a short script. */
const Exchange = ({ lines }) => (
  <div className="qw-exchange" data-quote-exchange>
    {lines.map((l, i) => (
      <div key={i} className="qw-ex-line">
        <Speaker q={l} />
        <blockquote className="qw-text">{l.text}</blockquote>
      </div>
    ))}
  </div>
);

const QuoteCard = ({ q, lead }) => {
  const [open, setOpen] = useState(false);
  const hasChat = (q.context || []).length > 1;
  const isExchange = (q.lines || []).length > 1;
  return (
    <figure className={lead ? "qw-card qw-card--lead" : "qw-card"} data-quote={q.id}>
      {isExchange ? <Exchange lines={q.lines} /> : <blockquote className="qw-text">{q.text}</blockquote>}
      <figcaption className="qw-cap">
        {!isExchange && <Speaker q={q} />}
        <When at={q.at} />
        {hasChat && (
          <button type="button" className="qw-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Hide the chat" : "The chat"}
          </button>
        )}
      </figcaption>
      {open && <TheChat context={q.context} speaker={q.name} />}
    </figure>
  );
};

export default function QuoteWall({ quotes }) {
  if (!quotes || quotes.length === 0) return null;
  const [latest, ...older] = groupByWeek(quotes);
  return (
    <>
      <section className="nw-section" data-quote-wall>
        <span className="nw-eyebrow">Said in chat · {weekLabel(latest.weekStart)}</span>
        <QuoteCard q={latest.lead} lead />
        {latest.rest.length > 0 && (
          <div className="qw-grid">
            {latest.rest.map((q) => <QuoteCard key={q.id} q={q} />)}
          </div>
        )}
      </section>
      {older.map((w) => (
        <section key={w.weekStart} className="nw-section" data-quote-week={w.weekStart}>
          <span className="nw-eyebrow">{weekLabel(w.weekStart)}</span>
          <div className="qw-grid">
            {[w.lead, ...w.rest].map((q) => <QuoteCard key={q.id} q={q} />)}
          </div>
        </section>
      ))}
    </>
  );
}
