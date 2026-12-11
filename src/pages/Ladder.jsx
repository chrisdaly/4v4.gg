import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useHistory, useLocation } from "react-router-dom";

import LadderRow from "../components/LadderRow";
import PeonLoader from "../components/PeonLoader";
import { PageLayout, PageHero } from "../components/PageLayout";
import { Select, PlayerSearch, CountryPicker } from "../components/ui";
import { gateway } from "../lib/params";
import { fetchPlayerSessionData } from "../lib/utils";
import { isSessionFresh, hoursSince } from "../lib/session";
import { getPlayerProfile, getPlayerTimelinePoints, getLadder, getLadderCached, getLeagueDivisions } from "../lib/api";
import { cache } from "../lib/cache";
import useSeasons from "../lib/useSeasons";
import useOngoingMatches from "../lib/useOngoingMatches";
import { getLiveStreamers } from "../lib/twitchService";
import { leagueTier, divisionLabel, DEFAULT_LEAGUE_DIVISIONS, raceMapping } from "../lib/constants";
import { countryNameOf } from "../lib/chat/regions";
import { formTrend } from "../lib/ladderForm";
import { useAltClusters, useFreshAccounts, useFollowing, useWatchlist, freshFromTimeline, summarizeRows } from "../lib/ladderExtras";
import useAdmin from "../lib/useAdmin";
import "../styles/pages/Ladder.css";

// Initialize rankings from cache for instant UI on navigation
const getInitialRankings = (leagueId, seasonId) => {
  if (!seasonId) return [];
  return getLadderCached(leagueId, seasonId) || [];
};

// League select value for "every division of the season at once".
const ALL_LEAGUES = -1;

export const RACE_OPTIONS = [
  { id: 1, name: "Human" },
  { id: 2, name: "Orc" },
  { id: 4, name: "Night Elf" },
  { id: 8, name: "Undead" },
  { id: 0, name: "Random" },
];

// One-click filters. Each is a whole-ladder question, so turning one on
// switches to All leagues.
const QUICK_FILTERS = [
  { key: "live", label: "In game" },
  { key: "fresh", label: "New & returning", title: "First game, or first after 60+ days away, in the last 21 days" },
  { key: "alts", label: "Known smurfs", title: "Accounts in a confirmed main/smurf pair" },
  { key: "following", label: "Following", title: "Players you follow (star on hover), saved in this browser" },
  { key: "watching", label: "Watching", title: "Accounts in a pair on the Truesight watchlist", admin: true },
];

// Above this many rows, skip the per-player sparkline/session/profile
// fetches (three calls each) in all-leagues mode.
const PLAYER_DATA_LIMIT = 120;

// Chosen flag first, else W3C's auto-detected connection country.
export const rowCountry = (rank) => {
  const info = rank.playersInfo?.[0];
  return (info?.countryCode || info?.location || "").toUpperCase() || null;
};

export const rowRace = (rank) => rank.player?.race ?? rank.playersInfo?.[0]?.calculatedRace ?? null;

const readFilters = (search) => {
  const q = new URLSearchParams(search);
  const race = q.get("race");
  const league = q.get("league");
  const country = (q.get("country") || "").toUpperCase() || null;
  const hasRace = race !== null && race !== "" && !Number.isNaN(+race);
  let leagueId = 0;
  if (league === "all") leagueId = ALL_LEAGUES;
  else if (league !== null && !Number.isNaN(+league)) leagueId = +league;
  // A country or race link with no league scans the whole ladder.
  else if (country || hasRace) leagueId = ALL_LEAGUES;
  const only = new Set((q.get("only") || "").split(",").filter((k) => QUICK_FILTERS.some((f) => f.key === k)));
  if (only.size && league === null && !country && !hasRace) leagueId = ALL_LEAGUES;
  return { country, race: hasRace ? +race : null, league: leagueId, only };
};

const Ladder = () => {
  const history = useHistory();
  const location = useLocation();
  const initialFilters = useMemo(() => readFilters(location.search), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [selectedSeason, setSelectedSeason] = useState(null);
  const [selectedLeague, setSelectedLeague] = useState(initialFilters.league);
  const [countryFilter, setCountryFilter] = useState(initialFilters.country);
  const [raceFilter, setRaceFilter] = useState(initialFilters.race);
  const [quick, setQuick] = useState(initialFilters.only);
  const [groupAlts, setGroupAlts] = useState(false);
  const altClusters = useAltClusters();
  const relayFresh = useFreshAccounts();
  const [following, toggleFollow] = useFollowing();
  const { isAdmin } = useAdmin();
  const watchlist = useWatchlist(isAdmin);
  const [divisions, setDivisions] = useState(DEFAULT_LEAGUE_DIVISIONS);
  const { seasons: availableSeasons, currentSeason } = useSeasons();

  // The season's divisions drive the league select. If the chosen id is not
  // in the new season's constellation, fall back to Grandmaster.
  useEffect(() => {
    if (selectedSeason === null) return;
    let cancelled = false;
    getLeagueDivisions(selectedSeason).then((list) => {
      if (cancelled) return;
      setDivisions(list);
      setSelectedLeague((id) => (id === ALL_LEAGUES || list.some((d) => d.id === id) ? id : 0));
    });
    return () => { cancelled = true; };
  }, [selectedSeason]);

  // Initialize rankings from cache for instant UI
  const [rankings, setRankings] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sparklineData, setSparklineData] = useState({});
  const [sessionData, setSessionData] = useState({});
  const [detectedRaces, setDetectedRaces] = useState({});
  const [twitchLinks, setTwitchLinks] = useState({});
  const [liveStreamers, setLiveStreamers] = useState(new Map());
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  const [sortField, setSortField] = useState("rank");
  const [sortDirection, setSortDirection] = useState("asc");

  // Select the latest season once seasons load
  useEffect(() => {
    if (currentSeason === null) return;
    setSelectedSeason(currentSeason);

    // Check if we have cached rankings for instant display
    if (initialFilters.league !== 0) return;
    const cachedRankings = getLadderCached(0, currentSeason);
    if (cachedRankings) {
      setRankings(cachedRankings);
      setIsLoading(false);
    }
  }, [currentSeason]);

  // Ongoing games (30s poll) to check who's live
  const { matches: ongoingMatches } = useOngoingMatches();
  const ongoingPlayers = useMemo(() => {
    const livePlayers = new Set();
    ongoingMatches.forEach((match) => {
      match.teams?.forEach((team) => {
        team.players?.forEach((player) => {
          if (player.battleTag) {
            livePlayers.add(player.battleTag.toLowerCase());
          }
        });
      });
    });
    return livePlayers;
  }, [ongoingMatches]);

  // Check Twitch live status for players with linked accounts
  useEffect(() => {
    const twitchNames = Object.values(twitchLinks).filter(Boolean);
    if (twitchNames.length === 0) {
      setLiveStreamers(new Map());
      return;
    }

    const checkLiveStatus = async () => {
      const live = await getLiveStreamers(twitchNames);
      setLiveStreamers(live);
    };

    checkLiveStatus();
    // Refresh live status every 60 seconds
    const interval = setInterval(checkLiveStatus, 60000);
    return () => clearInterval(interval);
  }, [twitchLinks]);

  // Fetch ladder data when season or league changes
  useEffect(() => {
    if (selectedSeason === null) return;

    let cancelled = false;
    const isCancelled = () => cancelled;
    const playerDataCacheKey = `ladderPlayerData:v3:${selectedLeague}:${selectedSeason}`;

    const fetchLadderData = async () => {
      // Check cache first for instant display
      const cachedRankings = selectedLeague === ALL_LEAGUES ? null : getLadderCached(selectedLeague, selectedSeason);
      const cachedPlayerData = cache.get(playerDataCacheKey);

      if (cachedRankings && cachedRankings.length > 0) {
        setRankings(cachedRankings);
        setIsLoading(false);

        // Also restore cached player data (sparklines, sessions, etc.)
        if (cachedPlayerData) {
          setSparklineData(cachedPlayerData.sparklines || {});
          setSessionData(cachedPlayerData.sessions || {});
          setDetectedRaces(cachedPlayerData.races || {});
          setTwitchLinks(cachedPlayerData.twitch || {});
        }
      } else {
        setIsLoading(true);
        setSparklineData({});
        setSessionData({});
        setDetectedRaces({});
        setTwitchLinks({});
      }

      try {
        if (selectedLeague === ALL_LEAGUES) {
          const lists = await Promise.all(divisions.map((d) => getLadder(d.id, selectedSeason)));
          if (cancelled) return;
          setRankings(lists.flatMap((l) => (Array.isArray(l) ? l : [])));
          // Player data for the filtered rows is fetched by its own effect.
          return;
        }
        const result = await getLadder(selectedLeague, selectedSeason);
        if (cancelled) return;
        setRankings(result);

        // Batch fetch sparkline and session data for all players
        fetchPlayerData(result, selectedSeason, playerDataCacheKey, isCancelled);
      } catch (e) {
        if (cancelled) return;
        console.error("Failed to fetch ladder:", e);
        setRankings([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchLadderData();

    return () => { cancelled = true; };
  }, [selectedSeason, selectedLeague, selectedLeague === ALL_LEAGUES ? divisions : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Batch fetch sparklines and session data for all players
  // Now uses cached API layer to avoid redundant calls
  const fetchPlayerData = async (players, season, playerDataCacheKey, isCancelled = () => false) => {
    const batchSize = 5;

    // Accumulate all data for caching at the end
    const allSparklines = {};
    const allSessions = {};
    const allRaces = {};
    const allTwitch = {};

    for (let i = 0; i < players.length; i += batchSize) {
      if (isCancelled()) return;
      const batch = players.slice(i, i + batchSize);
      const promises = batch.map(async (rank) => {
        const battleTag = rank.playersInfo[0]?.battleTag;
        // Use race from ladder data - no need for 5-race discovery loop
        const race = rank.player?.race ?? rank.playersInfo[0]?.calculatedRace;
        if (!battleTag) return null;

        // Fetch sparkline data using merged timeline (caches each race call)
        let sparkline = [];
        try {
          sparkline = await getPlayerTimelinePoints(battleTag, season);
        } catch (e) {
          // Silently fail - sparkline will just be empty
        }

        // Fetch session data (uses cached API internally)
        let session = null;
        try {
          const sessionResult = await fetchPlayerSessionData(battleTag, race);
          session = sessionResult?.session || null;
        } catch (e) {
          // Silently fail
        }

        // Fetch Twitch info from player profile (cached, deduplicated)
        let twitch = null;
        try {
          const profile = await getPlayerProfile(battleTag);
          twitch = profile?.twitch || null;
        } catch (e) {
          // Silently fail
        }

        return { battleTag, sparkline, session, detectedRace: race, twitch };
      });

      const results = await Promise.all(promises);
      if (isCancelled()) return;

      results.forEach((result) => {
        if (result) {
          allSparklines[result.battleTag] = result.sparkline;
          allSessions[result.battleTag] = result.session;
          if (result.detectedRace !== undefined && result.detectedRace !== null) {
            allRaces[result.battleTag] = result.detectedRace;
          }
          if (result.twitch) {
            allTwitch[result.battleTag] = result.twitch;
          }
        }
      });

      // Update UI progressively
      setSparklineData((prev) => ({ ...prev, ...allSparklines }));
      setSessionData((prev) => ({ ...prev, ...allSessions }));
      setDetectedRaces((prev) => ({ ...prev, ...allRaces }));
      setTwitchLinks((prev) => ({ ...prev, ...allTwitch }));
    }

    if (isCancelled()) return;

    // Cache all player data together (5 minute TTL)
    cache.set(playerDataCacheKey, {
      sparklines: allSparklines,
      sessions: allSessions,
      races: allRaces,
      twitch: allTwitch,
    }, 5 * 60 * 1000);
  };

  const handleSeasonChange = (e) => {
    setSelectedSeason(parseInt(e.target.value, 10));
  };

  const handleLeagueChange = (e) => {
    setSelectedLeague(parseInt(e.target.value, 10));
    // Clear search when changing league
    setSearchQuery("");
    setSearchResults(null);
  };

  // Cross-league player search
  useEffect(() => {
    if (!searchQuery || searchQuery.length < 2) {
      setSearchResults(null);
      setIsSearching(false);
      return;
    }

    const searchPlayers = async () => {
      setIsSearching(true);
      try {
        // Search the W3Champions API for players
        const response = await fetch(
          `https://website-backend.w3champions.com/api/ladder/search?gateWay=${gateway}&searchFor=${encodeURIComponent(searchQuery)}&gameMode=4&season=${selectedSeason}`
        );
        const results = await response.json();
        setSearchResults(results || []);
      } catch (e) {
        console.error("Search failed:", e);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    };

    // Debounce search
    const timeoutId = setTimeout(searchPlayers, 300);
    return () => clearTimeout(timeoutId);
  }, [searchQuery, selectedSeason]);

  // Filters live in the URL so a filtered ladder can be linked
  // (profile flags link to /ladder?country=XX).
  useEffect(() => {
    const q = new URLSearchParams();
    if (countryFilter) q.set("country", countryFilter);
    if (raceFilter !== null) q.set("race", String(raceFilter));
    if (quick.size) q.set("only", [...quick].join(","));
    const implicitAll = countryFilter || raceFilter !== null || quick.size;
    if (selectedLeague === ALL_LEAGUES) {
      if (!implicitAll) q.set("league", "all");
    } else if (selectedLeague !== 0 || implicitAll) {
      q.set("league", String(selectedLeague));
    }
    const next = q.toString() ? `?${q}` : "";
    if (next !== location.search) history.replace({ pathname: location.pathname, search: next });
  }, [countryFilter, raceFilter, selectedLeague, quick]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleQuick = (key) => {
    setQuick((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else { next.add(key); setSelectedLeague(ALL_LEAGUES); }
      return next;
    });
  };

  // Clicking a flag shows that country across every league; clicking the
  // active flag clears it. A race click filters the current view.
  const handleCountryClick = useCallback((code) => {
    setCountryFilter((cur) => {
      if (cur === code) return null;
      setSelectedLeague(ALL_LEAGUES);
      return code;
    });
    setSearchQuery("");
    setSearchResults(null);
  }, []);

  const handleRaceClick = useCallback((race) => {
    setRaceFilter((cur) => (cur === race ? null : race));
  }, []);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      // Default to asc for rank, desc for everything else
      setSortDirection(field === "rank" || field === "race" ? "asc" : "desc");
    }
  };

  // Use search results if searching, otherwise use current league rankings
  const unfilteredRankings = searchResults !== null ? searchResults : rankings;
  // New or back after a long break: the relay's list when deployed, else
  // whatever the loaded season timelines show.
  const freshOf = useCallback((tag) => {
    const k = (tag || "").toLowerCase();
    if (relayFresh?.has(k)) return relayFresh.get(k);
    return freshFromTimeline(sparklineData[tag]);
  }, [relayFresh, sparklineData]);

  const displayRankings = useMemo(() => {
    const tagOf = (r) => r.playersInfo?.[0]?.battleTag || "";
    let rows = unfilteredRankings.filter((r) =>
      (!countryFilter || rowCountry(r) === countryFilter) &&
      (raceFilter === null || rowRace(r) === raceFilter) &&
      (!quick.has("live") || ongoingPlayers.has(tagOf(r).toLowerCase())) &&
      (!quick.has("fresh") || freshOf(tagOf(r))) &&
      (!quick.has("alts") || altClusters.has(tagOf(r).toLowerCase())) &&
      (!quick.has("following") || following.has(tagOf(r).toLowerCase())) &&
      (!quick.has("watching") || watchlist.has(tagOf(r).toLowerCase()))
    );
    if (groupAlts && altClusters.size) {
      // Keep the highest-rated account of each cluster in view
      const best = new Map();
      rows.forEach((r) => {
        const cluster = altClusters.get(tagOf(r).toLowerCase());
        if (!cluster) return;
        const key = cluster[0].toLowerCase();
        const cur = best.get(key);
        if (!cur || (r.player?.mmr || 0) > (cur.player?.mmr || 0)) best.set(key, r);
      });
      rows = rows.filter((r) => {
        const cluster = altClusters.get(tagOf(r).toLowerCase());
        return !cluster || best.get(cluster[0].toLowerCase()) === r;
      });
    }
    return rows;
  }, [unfilteredRankings, countryFilter, raceFilter, quick, ongoingPlayers, freshOf, altClusters, following, groupAlts, watchlist]);

  const countrySummary = useMemo(
    () => (countryFilter && searchResults === null ? summarizeRows(displayRankings, rowRace) : null),
    [countryFilter, searchResults, displayRankings]
  );

  // Countries in the loaded rows, most players first. The active filter
  // stays listed even when the current view has none of them.
  const countryOptions = useMemo(() => {
    const counts = new Map();
    unfilteredRankings.forEach((r) => {
      const code = rowCountry(r);
      if (!code) return;
      const prev = counts.get(code);
      counts.set(code, { code, name: countryNameOf(code), count: (prev?.count || 0) + 1 });
    });
    if (countryFilter && !counts.has(countryFilter)) counts.set(countryFilter, { code: countryFilter, name: countryNameOf(countryFilter), count: 0 });
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [unfilteredRankings, countryFilter]);

  // Which players are on screen, as a string: the fetch below keys on it, so
  // timelines landing (which rebuild displayRankings) do not restart it.
  const visibleKey = useMemo(
    () => displayRankings.map((r) => r.playersInfo?.[0]?.battleTag || "").join(","),
    [displayRankings]
  );

  // In all-leagues mode, fetch sparklines/sessions for the filtered rows only.
  useEffect(() => {
    if (selectedLeague !== ALL_LEAGUES || selectedSeason === null || searchResults !== null) return;
    if (displayRankings.length === 0 || displayRankings.length > PLAYER_DATA_LIMIT) return;
    let cancelled = false;
    let h = 0;
    for (let i = 0; i < visibleKey.length; i++) h = (h * 31 + visibleKey.charCodeAt(i)) | 0;
    const key = `ladderPlayerData:v3:all:${selectedSeason}:${displayRankings.length}:${h}`;
    const cached = cache.get(key);
    if (cached) {
      setSparklineData((p) => ({ ...p, ...cached.sparklines }));
      setSessionData((p) => ({ ...p, ...cached.sessions }));
      setDetectedRaces((p) => ({ ...p, ...cached.races }));
      setTwitchLinks((p) => ({ ...p, ...cached.twitch }));
      return;
    }
    fetchPlayerData(displayRankings, selectedSeason, key, () => cancelled);
    return () => { cancelled = true; };
  }, [visibleKey, selectedLeague, selectedSeason]); // eslint-disable-line react-hooks/exhaustive-deps

  // Helper to calculate momentum (session MMR change or sparkline trend)
  const getMomentum = (rank) => {
    const battleTag = rank.playersInfo?.[0]?.battleTag;
    const session = sessionData[battleTag];
    if (session?.mmrChange !== undefined) {
      return session.mmrChange;
    }
    // Fallback to sparkline trend (simple: last - first of recent)
    const sparkline = sparklineData[battleTag];
    if (sparkline?.length >= 2) {
      const recent = sparkline.slice(-10);
      return recent[recent.length - 1].mmr - recent[0].mmr;
    }
    return 0;
  };

  // Helper to check if player is live
  const isPlayerLive = (rank) => {
    const battleTag = rank.playersInfo?.[0]?.battleTag;
    return battleTag && ongoingPlayers.has(battleTag.toLowerCase()) ? 1 : 0;
  };

  // Sort results (memoized to avoid re-sorting on unrelated state changes)
  const sortedRankings = useMemo(() => [...displayRankings].sort((a, b) => {
    let aVal, bVal;

    switch (sortField) {
      case "rank":
        // Across leagues, rank means league first, then place in it.
        aVal = (a.league ?? 0) * 10000 + a.rankNumber;
        bVal = (b.league ?? 0) * 10000 + b.rankNumber;
        break;
      case "mmr":
        aVal = a.player?.mmr || 0;
        bVal = b.player?.mmr || 0;
        break;
      case "wins":
        aVal = a.player?.wins || 0;
        bVal = b.player?.wins || 0;
        break;
      case "losses":
        aVal = a.player?.losses || 0;
        bVal = b.player?.losses || 0;
        break;
      case "winrate": {
        const aWins = a.player?.wins || 0;
        const aLosses = a.player?.losses || 0;
        const bWins = b.player?.wins || 0;
        const bLosses = b.player?.losses || 0;
        aVal = aWins + aLosses > 0 ? aWins / (aWins + aLosses) : 0;
        bVal = bWins + bLosses > 0 ? bWins / (bWins + bLosses) : 0;
        break;
      }
      case "games":
        aVal = (a.player?.wins || 0) + (a.player?.losses || 0);
        bVal = (b.player?.wins || 0) + (b.player?.losses || 0);
        break;
      case "race":
        aVal = a.player?.race ?? a.playersInfo?.[0]?.calculatedRace ?? 99;
        bVal = b.player?.race ?? b.playersInfo?.[0]?.calculatedRace ?? 99;
        break;
      case "momentum": {
        // Recent sessions first in either direction, ranked by swing; then
        // everyone else by how recently they last played.
        const aS = sessionData[a.playersInfo?.[0]?.battleTag];
        const bS = sessionData[b.playersInfo?.[0]?.battleTag];
        const aFresh = isSessionFresh(aS);
        const bFresh = isSessionFresh(bS);
        if (aFresh !== bFresh) return aFresh ? -1 : 1;
        if (!aFresh) return (hoursSince(aS?.endTime) ?? Infinity) - (hoursSince(bS?.endTime) ?? Infinity);
        aVal = getMomentum(a);
        bVal = getMomentum(b);
        break;
      }
      case "live":
        aVal = isPlayerLive(a);
        bVal = isPlayerLive(b);
        break;
      case "peak": {
        // Distance below the season peak; 0 = at their best right now
        const gap = (r) => {
          const pts = sparklineData[r.playersInfo?.[0]?.battleTag];
          if (!pts?.length) return null;
          return (r.player?.mmr || 0) - Math.max(...pts.map((p) => p.mmr), r.player?.mmr || 0);
        };
        const aG = gap(a);
        const bG = gap(b);
        if ((aG == null) !== (bG == null)) return aG == null ? 1 : -1;
        aVal = aG ?? 0;
        bVal = bG ?? 0;
        break;
      }
      case "form": {
        // Players without enough games sink to the bottom either way
        const aT = formTrend(sparklineData[a.playersInfo?.[0]?.battleTag]);
        const bT = formTrend(sparklineData[b.playersInfo?.[0]?.battleTag]);
        if ((aT == null) !== (bT == null)) return aT == null ? 1 : -1;
        aVal = aT ?? 0;
        bVal = bT ?? 0;
        break;
      }
      default:
        return 0;
    }

    return sortDirection === "asc" ? aVal - bVal : bVal - aVal;
  }), [displayRankings, sortField, sortDirection, sparklineData, sessionData, ongoingPlayers]);

  // Count how many players in this ladder are currently in game
  const inGameCount = useMemo(() => rankings.filter((rank) => {
    const battleTag = rank.playersInfo?.[0]?.battleTag;
    return battleTag && ongoingPlayers.has(battleTag.toLowerCase());
  }).length, [rankings, ongoingPlayers]);

  const isAll = selectedLeague === ALL_LEAGUES;
  const isFiltered = countryFilter !== null || raceFilter !== null || quick.size > 0;
  const currentDivision = divisions.find((d) => d.id === selectedLeague) || divisions[0];
  const currentLeague = isAll ? null : leagueTier(currentDivision?.order);
  const countryName = countryOptions.find((c) => c.code === countryFilter)?.name;
  const raceName = RACE_OPTIONS.find((r) => r.id === raceFilter)?.name;
  const filterTitle = [countryName, raceName].filter(Boolean).join(" ");
  // W3C rows say leagueOrder 0 everywhere; `league` is the division id.
  const divisionById = useMemo(() => new Map(divisions.map((d) => [d.id, d])), [divisions]);
  const divisionCount = divisions.filter((d) => d.order === currentDivision?.order).length;

  const ladderHeader = (
    <>
      <PageHero
        title={searchResults !== null ? "Search Results" : isAll ? (filterTitle || "All Leagues") : (<>{currentLeague?.icon && <img src={currentLeague.icon} alt="" className="ladder-title-icon" />}{currentLeague?.name}{filterTitle && <span className="ladder-title-filter">{filterTitle}</span>}</>)}
        actions={<div className="ladder-controls-row">
        <div className="ladder-search">
          <PlayerSearch
            placeholder="Search all leagues"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => { setSearchQuery(""); setSearchResults(null); }}
          />
        </div>
        <div className="ladder-selectors">
          <CountryPicker
            options={countryOptions}
            value={countryFilter}
            onChange={setCountryFilter}
          />
          <div className="ladder-filter">
            <Select
              id="race-select"
              aria-label="Race"
              value={raceFilter === null ? "" : raceFilter}
              onChange={(e) => setRaceFilter(e.target.value === "" ? null : +e.target.value)}
            >
              <option value="">All races</option>
              {RACE_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
          </div>
          <div className="league-selector">
            {!isAll && <img src={currentLeague?.icon} alt="" className="league-icon" />}
            <Select
              id="league-select"
              value={selectedLeague}
              onChange={handleLeagueChange}
              disabled={searchResults !== null}
              style={isAll ? undefined : { paddingLeft: '34px' }}
            >
              <option value={ALL_LEAGUES}>All leagues</option>
              {divisions.map((division) => (
                <option key={division.id} value={division.id}>
                  {divisionLabel(division, divisions)}
                </option>
              ))}
            </Select>
          </div>
          <div className="season-selector">
            <Select
              id="season-select"
              value={selectedSeason || ""}
              onChange={handleSeasonChange}
            >
              {availableSeasons.map((s) => (
                <option key={s.id} value={s.id}>
                  S{s.id}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </div>}
      >
        <div className="page-stats">
          {searchResults !== null ? (
            <span className="stat-item">{displayRankings.length} players found</span>
          ) : (
            <>
              <span className="stat-item">
                {isFiltered ? `${displayRankings.length} of ${rankings.length}` : rankings.length} players
              </span>
              {isAll && isFiltered && <span className="stat-item">all leagues</span>}
              {!isAll && divisionCount > 1 && (
                <span className="stat-item">Division {currentDivision.division} of {divisionCount}</span>
              )}
              {inGameCount > 0 && (
                <span className="stat-item in-game">
                  <span className="live-dot" />
                  {inGameCount} in game
                </span>
              )}
            </>
          )}
        </div>
        {countrySummary && (
          <div className="ladder-summary">
            <span>
              Best{" "}
              <Link to={`/player/${encodeURIComponent(countrySummary.best.battleTag || "")}`} className="ladder-summary-name">
                {countrySummary.best.name}
              </Link>{" "}
              {countrySummary.best.mmr}
            </span>
            <span>Average {countrySummary.avg} MMR</span>
            <span className="ladder-summary-races">
              {countrySummary.races.map(([race, n]) => (
                <span key={race} title={RACE_OPTIONS.find((r) => r.id === race)?.name}>
                  {raceMapping[race] && <img src={raceMapping[race]} alt="" />}
                  {n}
                </span>
              ))}
            </span>
          </div>
        )}
        <div className="ladder-quick" role="group" aria-label="Quick filters">
          {QUICK_FILTERS.filter((f) => !f.admin || isAdmin).map((f) => (
            <button
              key={f.key}
              type="button"
              className={`ladder-quick-chip ${quick.has(f.key) ? "active" : ""}`}
              aria-pressed={quick.has(f.key)}
              title={f.title}
              onClick={() => toggleQuick(f.key)}
            >
              {f.key === "live" && <span className="live-dot" />}
              {f.label}
            </button>
          ))}
          <button
            type="button"
            className={`ladder-quick-chip ghost ${groupAlts ? "active" : ""}`}
            aria-pressed={groupAlts}
            title="Show one row per confirmed player: the highest-rated account, with its alts listed"
            onClick={() => setGroupAlts((g) => !g)}
          >
            Group alts
          </button>
        </div>
      </PageHero>
    </>
  );

  return (
    <PageLayout fullHeight header={ladderHeader}>
      {isLoading || isSearching ? (
        <div className="page-loader">
          <PeonLoader />
        </div>
      ) : (
        <div className="ladder-table reveal" style={{ "--delay": "0.05s" }}>
          <div className="ladder-header-row">
            <div className={`col-rank sortable ${sortField === "rank" ? "active" : ""}`} onClick={() => handleSort("rank")}>Rank</div>
            <div className={`col-player sortable ${sortField === "race" ? "active" : ""}`} onClick={() => handleSort("race")}>Player</div>
            <div className={`col-mmr sortable ${sortField === "mmr" ? "active" : ""}`} onClick={() => handleSort("mmr")}>MMR</div>
            <div className="col-record">
              <span className={`sortable ${sortField === "games" ? "active" : ""}`} onClick={() => handleSort("games")}>Games</span>
              <span className={`sortable ${sortField === "winrate" ? "active" : ""}`} onClick={() => handleSort("winrate")}>Win%</span>
            </div>
            <div className={`col-session sortable ${sortField === "momentum" ? "active" : ""}`} onClick={() => handleSort("momentum")}>Session</div>
            <div className="col-form">
              <span className={`form-head-range sortable ${sortField === "peak" ? "active" : ""}`} onClick={() => handleSort("peak")} title="Season low, current and peak MMR; sorts by distance below peak">Season MMR</span>
              <span className={`form-head-trend sortable ${sortField === "form" ? "active" : ""}`} onClick={() => handleSort("form")} title="MMR over the last 30 games; sorts by its trend">Trend</span>
            </div>
          </div>
          <div className="ladder-body scrollbar-thin">
            {sortedRankings.length === 0 ? (
              <div className="ladder-no-results">
                {searchResults !== null
                  ? `No players found matching "${searchQuery}"`
                  : isFiltered ? "No players match these filters" : "No players in this league"}
              </div>
            ) : (
              sortedRankings.map((rank) => {
                const battleTag = rank.playersInfo?.[0]?.battleTag || rank.player?.playerIds?.[0]?.battleTag;
                const isLive = battleTag && ongoingPlayers.has(battleTag.toLowerCase());
                const twitchName = twitchLinks[battleTag];
                const isStreaming = twitchName && liveStreamers.has(twitchName.toLowerCase());
                const streamInfo = isStreaming ? liveStreamers.get(twitchName.toLowerCase()) : null;

                return (
                  <LadderRow
                    key={rank.id}
                    rank={rank}
                    timeline={sparklineData[battleTag]}
                    session={sessionData[battleTag] || null}
                    detectedRace={detectedRaces[battleTag]}
                    twitch={twitchName || null}
                    isStreaming={isStreaming}
                    streamInfo={streamInfo}
                    isLive={isLive}
                    division={isAll || searchResults !== null ? divisionById.get(rank.league) : null}
                    divisions={divisions}
                    onCountryClick={handleCountryClick}
                    onRaceClick={handleRaceClick}
                    activeCountry={countryFilter}
                    activeRace={raceFilter}
                    alts={altClusters.get((battleTag || "").toLowerCase()) || null}
                    altsGrouped={groupAlts}
                    freshAccount={freshOf(battleTag)}
                    followed={following.has((battleTag || "").toLowerCase())}
                    onToggleFollow={toggleFollow}
                    watchedWith={isAdmin ? watchlist.get((battleTag || "").toLowerCase()) || null : null}
                    isAdmin={isAdmin}
                  />
                );
              })
            )}
          </div>
        </div>
      )}
    </PageLayout>
  );
};

export default Ladder;
