import React, { useEffect, useState } from "react";
import { Button } from "../ui";
import { TheChat, toIso } from "./QuoteWall";
import "./QuoteWall.css";

/**
 * Admin only, on /news: the week's quote candidates from the story desk
 * ranking (laughs within two minutes), each shown with its chat so a pick is
 * made in context. Pick puts a quote on the public wall; Feature makes it the
 * week's big one. Nothing is public until picked.
 */

const RELAY_URL = import.meta.env.VITE_CHAT_RELAY_URL || "https://4v4gg-chat-relay.fly.dev";

/** Monday (UTC) of the week containing `date`, as YYYY-MM-DD. */
export function mondayOf(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const offset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

const shiftWeek = (weekStart, n) => {
  const d = new Date(`${weekStart}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * n);
  return d.toISOString().slice(0, 10);
};

export default function QuotePicker({ adminKey, picked, onChange }) {
  const [week, setWeek] = useState(() => mondayOf());
  const [candidates, setCandidates] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const thisWeek = mondayOf();

  useEffect(() => {
    let live = true;
    setCandidates(null);
    setError("");
    fetch(`${RELAY_URL}/api/admin/story-candidates/${week}`, { headers: { "X-API-Key": adminKey } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (live) setCandidates(d.quotes || []); })
      .catch((e) => { if (live) setError(`Could not load candidates: ${e.message}`); });
    return () => { live = false; };
  }, [week, adminKey]);

  const pickedById = new Map((picked || []).map((q) => [q.id, q]));

  const call = async (id, url, init) => {
    setBusy(id);
    setError("");
    try {
      const r = await fetch(url, { ...init, headers: { "X-API-Key": adminKey, "Content-Type": "application/json" } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      await onChange();
    } catch (e) {
      setError(`Save failed: ${e.message}`);
    } finally {
      setBusy("");
    }
  };

  const pick = (q) =>
    call(q.id, `${RELAY_URL}/api/quotes/pick`, {
      method: "POST",
      body: JSON.stringify({ id: q.id, weekStart: week, at: q.at, name: q.name, tag: q.tag, text: q.text, laughs: q.laughs, context: q.context }),
    });
  const unpick = (q) => call(q.id, `${RELAY_URL}/api/quotes/${encodeURIComponent(q.id)}`, { method: "DELETE" });
  const feature = (q) => call(q.id, `${RELAY_URL}/api/quotes/${encodeURIComponent(q.id)}/feature`, { method: "POST" });

  return (
    <section className="nw-section qp" data-quote-picker>
      <div className="qp-head">
        <span className="nw-eyebrow">Pick quotes (admin, only picked ones go public)</span>
        <div className="qp-week">
          <Button $ghost onClick={() => setWeek((w) => shiftWeek(w, -1))} aria-label="Previous week">&larr;</Button>
          <span>{week}</span>
          <Button $ghost onClick={() => setWeek((w) => shiftWeek(w, 1))} disabled={week >= thisWeek} aria-label="Next week">&rarr;</Button>
        </div>
      </div>
      {error && <p className="qp-msg qp-msg--err">{error}</p>}
      {!candidates && !error && <p className="qp-msg">Loading candidates...</p>}
      {candidates && candidates.length === 0 && <p className="qp-msg">No candidates this week.</p>}
      {candidates && candidates.length > 0 && (
        <div className="qp-list">
          {candidates.map((q) => {
            const p = pickedById.get(q.id);
            return (
              <div key={q.id} className={p ? "qp-row qp-row--picked" : "qp-row"} data-candidate={q.id}>
                <div className="qp-row-top">
                  <blockquote className="qw-text">{q.text}</blockquote>
                  <span className="qp-laughs">{q.name} · {q.laughs} laughs · {new Date(toIso(q.at)).toLocaleDateString("en-GB", { weekday: "short" })}</span>
                </div>
                <TheChat context={q.context} speaker={q.name} />
                <div className="qp-actions">
                  {p ? (
                    <>
                      <Button $secondary disabled={busy === q.id} onClick={() => unpick(q)}>Unpick</Button>
                      <Button $primary={!p.featured} $ghost={p.featured} disabled={busy === q.id || p.featured} onClick={() => feature(q)}>
                        {p.featured ? "Featured" : "Feature"}
                      </Button>
                    </>
                  ) : (
                    <Button $primary disabled={busy === q.id} onClick={() => pick(q)}>Pick</Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
