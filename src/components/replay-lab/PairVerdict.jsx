import React, { useEffect, useState } from "react";
import useAdmin from "../../lib/useAdmin";
import useSeasons from "../../lib/useSeasons";
import { RELAY_URL } from "../../lib/relay";
import { getHandoff, formatGap } from "../../lib/handoff";

// Fewer replays than this on either side and the fingerprint is a rough read
const THIN_REPLAYS = 15;

const short = (tag) => (tag || "").split("#")[0];
const sameKey = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join("|");

const STATUS_TEXT = {
  confirmed: "Confirmed same player",
  same: "Confirmed same player",
  watch: "On the watchlist",
  different: "Marked not a match",
  unsure: "Marked not sure",
};

/**
 * Verdict bar for one compared pair on the Identify page: the timing and
 * sample-size evidence in words, then Same player / Watch / Not a match.
 * "Same" confirms the pair (and can put it on both profiles); "Watch" keeps
 * it on the Smurfs tab's watchlist; "Not a match" records two different
 * people, which the scorer's evals use as a clean negative.
 */
export default function PairVerdict({ query, candidate, queryReplays, candidateReplays, labels, confirmed, onChanged }) {
  const { adminKey, isAdmin } = useAdmin();
  const { currentSeason } = useSeasons();
  const [timing, setTiming] = useState(null);
  const [notes, setNotes] = useState("");
  const [makePublic, setMakePublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const key = sameKey(query, candidate);
  const confirmedPair = confirmed.get(key);
  const status = confirmedPair ? "confirmed" : labels.get(key) || null;

  useEffect(() => {
    if (currentSeason == null) return;
    let cancelled = false;
    setTiming(null);
    getHandoff(query, candidate, currentSeason).then((t) => { if (!cancelled) setTiming(t); }).catch(() => {});
    return () => { cancelled = true; };
  }, [query, candidate, currentSeason]);

  const send = async (label) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`${RELAY_URL}/api/fingerprints/pair-label`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": adminKey.trim() },
        body: JSON.stringify({ tagA: query, tagB: candidate, label, notes }),
      });
      if (!res.ok) throw new Error(res.status === 401 ? "Admin key rejected" : `HTTP ${res.status}`);
      if (label === "same" && makePublic) {
        // The confirmed pair now exists; find its id and switch it on for profiles
        const v = await fetch(`${RELAY_URL}/api/fingerprints/validation`).then((r) => r.json());
        const pair = (v.pairs || []).find((p) => sameKey(p.tagMain, p.tagSmurf) === key);
        if (pair) {
          await fetch(`${RELAY_URL}/api/fingerprints/validation/${pair.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json", "x-api-key": adminKey.trim() },
            body: JSON.stringify({ public: true }),
          });
        }
      }
      window.dispatchEvent(new Event("pair-labelled"));
      onChanged?.();
    } catch (e) {
      setError(`Couldn't save: ${e.message}`);
    }
    setSaving(false);
  };

  const thin = [
    queryReplays < THIN_REPLAYS && `${short(query)} has ${queryReplays}`,
    candidateReplays < THIN_REPLAYS && `${short(candidate)} has ${candidateReplays}`,
  ].filter(Boolean);

  let timingText = "Checking when each account played this season...";
  if (timing) {
    const { a, b, handoff } = timing;
    if (!a || !b) timingText = `${short(!a ? query : candidate)} has no 4v4 games this season, so there is no handoff to check.`;
    else if (handoff) {
      const fromSpan = handoff.from === query ? a : b;
      const stopped = Date.now() - fromSpan.lastEnd > 2 * 86400000;
      timingText = `${short(handoff.to)}'s first game this season started ${formatGap(handoff.gapMs)} after ${short(handoff.from)}'s last one ended${stopped ? `, and ${short(handoff.from)} has not played since` : ""}.`;
    } else timingText = "Both accounts played this season over the same stretch, so there is no handoff.";
  }

  return (
    <div className="pair-verdict" data-status={status || "none"}>
      <div className="pair-verdict-head">
        <span className="pair-verdict-title">{short(query)} <span>vs</span> {short(candidate)}</span>
        {status && <span className={`pair-verdict-status ${status}`}>{STATUS_TEXT[status]}{confirmedPair?.public ? ", on profiles" : ""}</span>}
      </div>
      <ul className="pair-verdict-evidence">
        <li>{timingText}</li>
        {thin.length > 0 && <li className="warn">Thin sample: {thin.join(", ")} parsed replays. Treat the fingerprint match as rough until there are {THIN_REPLAYS}+.</li>}
      </ul>
      {isAdmin && !confirmedPair && (
        <div className="pair-verdict-actions">
          <input
            className="pair-verdict-notes"
            placeholder="Note (why)"
            value={notes}
            maxLength={500}
            onChange={(e) => setNotes(e.target.value)}
          />
          <button type="button" className="pv-btn same" disabled={saving} onClick={() => send("same")}>Same player</button>
          <label className="pv-public" title="Name the pair on both profiles and the ladder">
            <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} /> show on profiles
          </label>
          <button type="button" className={`pv-btn watch ${status === "watch" ? "active" : ""}`} disabled={saving} onClick={() => send(status === "watch" ? null : "watch")}>
            {status === "watch" ? "Stop watching" : "Watch"}
          </button>
          <button type="button" className={`pv-btn different ${status === "different" ? "active" : ""}`} disabled={saving} onClick={() => send(status === "different" ? null : "different")}>
            Not a match
          </button>
        </div>
      )}
      {error && <div className="pair-verdict-error">{error}</div>}
    </div>
  );
}

/**
 * Labels and confirmed pairs for the verdict bars, refetched after a save.
 * Returns { labels: Map(key -> label), confirmed: Map(key -> pair), reload }.
 */
export function usePairStatus() {
  const [state, setState] = useState({ labels: new Map(), confirmed: new Map() });
  const [n, setN] = useState(0);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`${RELAY_URL}/api/fingerprints/pair-labels`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${RELAY_URL}/api/fingerprints/validation`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([l, v]) => {
      if (cancelled) return;
      setState({
        labels: new Map((l?.labels || []).map((x) => [sameKey(x.tagA, x.tagB), x.label])),
        confirmed: new Map((v?.pairs || []).map((p) => [sameKey(p.tagMain, p.tagSmurf), p])),
      });
    });
    return () => { cancelled = true; };
  }, [n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}
