// Ladder quick filters and side data: alt clusters, fresh accounts,
// followed players, country summary.
import { useCallback, useEffect, useState } from "react";
import { RELAY_URL } from "./relay";
import { fetchWithCache } from "./cache";
import { getLadder, getLeagueDivisions } from "./api";
import useSeasons from "./useSeasons";

const DAY = 86400000;
export const FRESH_DAYS = 21;
export const FRESH_GAP_DAYS = 60;

const lc = (t) => (t || "").toLowerCase();

/**
 * Confirmed pairs -> clusters (pairs chain: A~B and B~C is one player).
 * Returns Map(lowercase tag -> array of every tag in that cluster).
 */
export function buildAltClusters(pairs) {
  const parent = new Map();
  const display = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const add = (t) => {
    const k = lc(t);
    if (!parent.has(k)) { parent.set(k, k); display.set(k, t); }
    return k;
  };
  for (const p of pairs || []) {
    if (!p?.tagMain || !p?.tagSmurf) continue;
    const a = find(add(p.tagMain));
    const b = find(add(p.tagSmurf));
    if (a !== b) parent.set(a, b);
  }
  const groups = new Map();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(display.get(k));
  }
  const out = new Map();
  for (const tags of groups.values()) for (const t of tags) out.set(lc(t), tags);
  return out;
}

/**
 * Fresh from a season timeline ([{ t, mmr }] oldest first): first game of
 * the season inside the window, or a return inside it after a long gap.
 * Returns { returning: bool, since: ms } or null.
 */
export function freshFromTimeline(points, now = Date.now(), days = FRESH_DAYS, gapDays = FRESH_GAP_DAYS) {
  if (!points?.length) return null;
  const start = now - days * DAY;
  if (points[0].t >= start) return { returning: false, since: points[0].t };
  for (let i = points.length - 1; i > 0; i--) {
    if (points[i].t < start) break;
    if (points[i].t - points[i - 1].t > gapDays * DAY) return { returning: true, since: points[i].t };
  }
  return null;
}

/** Header line for a country view: count, best player, average, races. */
export function summarizeRows(rows, raceOf) {
  if (!rows.length) return null;
  const mmrs = rows.map((r) => r.player?.mmr || 0);
  const best = rows.reduce((a, b) => ((b.player?.mmr || 0) > (a.player?.mmr || 0) ? b : a));
  const races = new Map();
  rows.forEach((r) => {
    const k = raceOf(r);
    races.set(k, (races.get(k) || 0) + 1);
  });
  return {
    count: rows.length,
    best: { name: best.player?.name, battleTag: best.playersInfo?.[0]?.battleTag, mmr: best.player?.mmr },
    avg: Math.round(mmrs.reduce((a, b) => a + b, 0) / mmrs.length),
    races: [...races.entries()].sort((a, b) => b[1] - a[1]),
  };
}

/** Confirmed public pairs from the Smurfs page, as clusters. */
export function useAltClusters() {
  const [clusters, setClusters] = useState(() => new Map());
  useEffect(() => {
    let cancelled = false;
    fetchWithCache(`${RELAY_URL}/api/fingerprints/validation`, { cacheKey: "ladder:validation", ttl: 30 * 60 * 1000 })
      .then((d) => {
        if (cancelled) return;
        const pairs = (d?.pairs || []).filter((p) => p.public);
        setClusters(buildAltClusters(pairs));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return clusters;
}

/**
 * Relay's fresh list (new or back after a long break, last 21 days).
 * Map(lowercase tag -> { returning, since }) or null when the relay has no
 * such endpoint yet; the ladder then falls back to timelines it has loaded.
 */
export function useFreshAccounts() {
  const [fresh, setFresh] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchWithCache(`${RELAY_URL}/api/matches/fresh?days=${FRESH_DAYS}&gap=${FRESH_GAP_DAYS}`, { cacheKey: "ladder:fresh", ttl: 10 * 60 * 1000 })
      .then((d) => {
        if (cancelled || !Array.isArray(d?.players)) return;
        setFresh(new Map(d.players.map((p) => [lc(p.battleTag), { returning: p.returning, since: new Date(p.firstSeen).getTime() }])));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return fresh;
}

// Where the player connects from (W3C's IP-based location). The chosen flag
// is self-selected and often a joke, so it is only a fallback.
export const rowCountryCode = (r) => {
  const info = r.playersInfo?.[0];
  return (info?.location || info?.countryCode || "").toUpperCase() || null;
};

// The flag the player picked, when it differs from where they connect from.
export const rowChosenCountry = (r) => {
  const info = r.playersInfo?.[0];
  const chosen = (info?.countryCode || "").toUpperCase();
  return chosen && chosen !== rowCountryCode(r) ? chosen : null;
};

/**
 * Where a player stands in their country on the current 4v4 ladder:
 * { rank, total, code } or null (not ranked this season). Reads every
 * division (cached, the same requests the ladder's All leagues view makes).
 */
export function useCountryRank(battleTag) {
  const { currentSeason } = useSeasons();
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!battleTag || currentSeason == null) return;
    let cancelled = false;
    setResult(null);
    (async () => {
      const divisions = await getLeagueDivisions(currentSeason);
      const lists = await Promise.all(divisions.map((d) => getLadder(d.id, currentSeason)));
      if (cancelled) return;
      const rows = lists.flatMap((l) => (Array.isArray(l) ? l : []));
      const me = rows.find((r) => lc(r.playersInfo?.[0]?.battleTag) === lc(battleTag));
      const code = me && rowCountryCode(me);
      if (!code) return;
      const same = rows.filter((r) => rowCountryCode(r) === code);
      const rank = same.filter((r) => (r.player?.mmr || 0) > (me.player?.mmr || 0)).length + 1;
      setResult({ rank, total: same.length, code });
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [battleTag, currentSeason]);
  return result;
}

/**
 * Admin watchlist as Map(lowercase tag -> other tags it is watched with).
 * Empty until the relay has /watchlist, or for non-admins (not fetched).
 */
export function useWatchlist(enabled) {
  const [watch, setWatch] = useState(() => new Map());
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(`${RELAY_URL}/api/fingerprints/watchlist`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.pairs) return;
        const m = new Map();
        for (const p of d.pairs) {
          for (const [x, y] of [[p.tagA, p.tagB], [p.tagB, p.tagA]]) {
            const k = lc(x);
            m.set(k, [...(m.get(k) || []), y]);
          }
        }
        setWatch(m);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled]);
  return watch;
}

const FOLLOW_KEY = "ladder:following";

const readFollowing = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(FOLLOW_KEY) || "[]"));
  } catch {
    return new Set();
  }
};

/** Followed players, per browser. Returns [Set(lowercase tags), toggle(tag)]. */
export function useFollowing() {
  const [following, setFollowing] = useState(readFollowing);
  const toggle = useCallback((tag) => {
    setFollowing((cur) => {
      const next = new Set(cur);
      const k = lc(tag);
      if (next.has(k)) next.delete(k); else next.add(k);
      try { localStorage.setItem(FOLLOW_KEY, JSON.stringify([...next])); } catch { /* private mode */ }
      return next;
    });
  }, []);
  return [following, toggle];
}
