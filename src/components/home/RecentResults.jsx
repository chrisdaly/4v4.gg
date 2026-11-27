import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getFinishedMatches } from "../../lib/api";
import { getMapImageUrl, formatTimeAgo } from "../../lib/formatters";

const REFRESH_MS = 60 * 1000;

const isWin = (p) => p?.won === true || p?.won === 1;

const avgMmr = (match) => {
  const mmrs = (match.teams || []).flatMap((t) => (t.players || []).map((p) => p.oldMmr || 0)).filter((m) => m > 0);
  return mmrs.length ? Math.round(mmrs.reduce((a, b) => a + b, 0) / mmrs.length) : null;
};

// "Pa2Ma's team": the highest-rated player on the winning side
const winnerLabel = (match) => {
  const team = (match.teams || []).find((t) => isWin(t.players?.[0]));
  const top = (team?.players || []).slice().sort((a, b) => (b.oldMmr || 0) - (a.oldMmr || 0))[0];
  const name = top?.name || top?.battleTag?.split("#")[0];
  return name ? `${name}'s team` : null;
};

/**
 * The home page's "Just finished" strip under the live panel: the last three
 * finished 4v4s, each linking to its match page.
 */
export default function RecentResults({ count = 3 }) {
  const [matches, setMatches] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getFinishedMatches(10, 0)
        .then(({ matches: list }) => {
          if (cancelled) return;
          setMatches((list || []).filter((m) => m.teams?.length === 2).slice(0, count));
        })
        .catch(() => {});
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [count]);

  if (!matches.length) return null;

  return (
    <section className="hm-recent" aria-label="Just finished">
      <h2 className="hm-recent-title">Just finished</h2>
      <div className="hm-recent-grid">
        {matches.map((m) => {
          const mapName = (m.mapName || "").replace(/^\(\d\)\s*/, "");
          const avg = avgMmr(m);
          const winner = winnerLabel(m);
          return (
            <Link key={m.id} to={`/match/${m.id}`} className="hm-recent-card hm-panel">
              <img src={getMapImageUrl(m.mapName)} alt="" className="hm-recent-map" loading="lazy" />
              <span className="hm-recent-body">
                <span className="hm-recent-head">
                  {mapName}
                  {avg != null && <span className="hm-recent-mmr"> · {avg.toLocaleString("en-US")}</span>}
                </span>
                <span className="hm-recent-sub">
                  {winner && <span className="hm-recent-win">{winner}</span>}
                  {winner && " won · "}
                  {m.endTime ? formatTimeAgo(m.endTime) : ""}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
