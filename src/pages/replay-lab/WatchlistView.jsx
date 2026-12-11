import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import PeonLoader from "../../components/PeonLoader";
import useAdmin from "../../lib/useAdmin";
import usePlayerMeta from "../../lib/usePlayerMeta";
import { RELAY_URL } from "../../lib/relay";
import { PairRow, usePastMmr } from "./SmurfsTab";

const THIN_REPLAYS = 15;

const compareHref = (a, b) =>
  `/truesight?tab=identify&q=${encodeURIComponent(a)}&c=${encodeURIComponent(b)}`;

/**
 * Pairs on watch: suspicious, not yet called. The score is recomputed on
 * every load, so a pair firms up (or falls away) as replays get parsed.
 * Same player / Not a match here call it, the same as on the Identify page.
 */
export default function WatchlistView() {
  const { adminKey, isAdmin } = useAdmin();
  const [data, setData] = useState(null);
  const [openIdx, setOpenIdx] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    fetch(`${RELAY_URL}/api/fingerprints/watchlist`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("pair-labelled", load);
    return () => window.removeEventListener("pair-labelled", load);
  }, [load]);

  const pairs = useMemo(() => data?.pairs || [], [data]);
  const tags = useMemo(() => pairs.flatMap((p) => [p.tagA, p.tagB]), [pairs]);
  const meta = usePlayerMeta(tags);
  const pastMmr = usePastMmr(tags, meta.stats);

  const call = async (pair, label) => {
    const res = await fetch(`${RELAY_URL}/api/fingerprints/pair-label`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": adminKey.trim() },
      body: JSON.stringify({ tagA: pair.tagA, tagB: pair.tagB, label, notes: pair.notes }),
    }).catch(() => null);
    if (!res?.ok) { setError(res?.status === 401 ? "Admin key rejected" : "Couldn't save"); return; }
    setOpenIdx(null);
    window.dispatchEvent(new Event("pair-labelled"));
  };

  if (error && !data) {
    return <p className="watchlist-empty">The watchlist needs the relay update ({error}).</p>;
  }
  if (!data) return <PeonLoader />;
  if (pairs.length === 0) {
    return <p className="watchlist-empty">Nothing on watch. Use Watch on a pair on the Identify page or in To review.</p>;
  }

  return (
    <div className="watchlist">
      {error && <p className="pair-verdict-error">{error}</p>}
      {pairs.map((p, i) => {
        const thin = p.replaysA < THIN_REPLAYS || p.replaysB < THIN_REPLAYS;
        return (
          <PairRow
            key={`${p.tagA}|${p.tagB}`}
            pair={p}
            index={i}
            open={openIdx === i}
            onToggle={() => setOpenIdx(openIdx === i ? null : i)}
            meta={meta}
            pastMmr={pastMmr}
            verdict={{ label: thin ? "Watching · thin sample" : "Watching", color: "var(--amber)" }}
            scoreText={p.similarity == null ? "-" : p.percentile != null ? `p${Math.round(p.percentile)}` : `${Math.round(p.similarity * 100)}%`}
            footer={
              <div className="watchlist-footer">
                <div className="watchlist-meta">
                  Watching since {new Date(p.watchedAt.replace(" ", "T") + "Z").toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  {" · "}{p.replaysA} / {p.replaysB} replays
                  {" · "}{p.sharedReplays ? `${p.sharedReplays} games together (different people)` : "never in the same game"}
                  {p.notes ? <> · <em>{p.notes}</em></> : null}
                </div>
                <div className="pair-verdict-actions">
                  <Link className="pv-btn" to={compareHref(p.tagA, p.tagB)}>Compare</Link>
                  {isAdmin && (
                    <>
                      <button type="button" className="pv-btn same" onClick={() => call(p, "same")}>Same player</button>
                      <button type="button" className="pv-btn different" onClick={() => call(p, "different")}>Not a match</button>
                      <button type="button" className="pv-btn" onClick={() => call(p, null)}>Stop watching</button>
                    </>
                  )}
                </div>
              </div>
            }
          />
        );
      })}
    </div>
  );
}
