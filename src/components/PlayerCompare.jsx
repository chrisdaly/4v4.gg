import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button, PlayerSearch, Skeleton } from "./ui";
import { GameRow } from "./game/index";
import PlayerSearchResult from "./PlayerSearchResult";
import { getPlayerSeasonMatches, getPlayerProfilesBatch } from "../lib/api";
import { raceMapping } from "../lib/constants";
import { coPlayers, compareWith } from "../lib/profile/compare";

const SUGGESTIONS = 8;
const GAMES_SHOWN = 10;

const pct = (w, l) => (w + l > 0 ? Math.round((w / (w + l)) * 100) : null);
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

function SideCard({ title, subtitle, side }) {
  const { wins, losses, mmr } = side;
  const total = wins + losses;
  const rate = pct(wins, losses);
  const tone = rate === null ? "" : rate >= 50 ? " compare-side--up" : " compare-side--down";
  return (
    <div className={`compare-side${tone}`}>
      <h4 className="compare-side-title">{title}</h4>
      <p className="compare-side-subtitle">{subtitle}</p>
      {total === 0 ? (
        <p className="compare-side-empty">No games</p>
      ) : (
        <>
          <div className="compare-side-record">
            <span className="compare-w">{wins}W</span>
            <span className="compare-dash">-</span>
            <span className="compare-l">{losses}L</span>
            <span className="compare-rate">{rate}%</span>
          </div>
          <div className="compare-side-mmr">
            <span className={mmr >= 0 ? "compare-w" : "compare-l"}>{signed(mmr)}</span> MMR over {total} game{total === 1 ? "" : "s"}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * "Compare with": the profile player's record with and against one other
 * player this season. The other player sits in the URL (`?vs=`) so a
 * comparison can be linked. Candidates are everyone who shared a game with
 * the player, since nobody else can have a record against them.
 */
export default function PlayerCompare({ battleTag, playerName, seasonId, vsTag, onVsChange }) {
  const [matches, setMatches] = useState(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [profiles, setProfiles] = useState(new Map());

  useEffect(() => {
    if (!battleTag || seasonId == null) return;
    let live = true;
    setMatches(null);
    getPlayerSeasonMatches(battleTag, seasonId)
      .then((m) => { if (live) setMatches(m); })
      .catch(() => { if (live) setMatches([]); });
    return () => { live = false; };
  }, [battleTag, seasonId]);

  useEffect(() => { setShowAll(false); }, [vsTag]);

  const candidates = useMemo(() => coPlayers(matches, battleTag), [matches, battleTag]);
  const vs = useMemo(
    () => candidates.find((c) => c.battleTag.toLowerCase() === (vsTag || "").toLowerCase()),
    [candidates, vsTag]
  );
  const result = useMemo(
    () => (vsTag ? compareWith(matches, battleTag, vsTag) : null),
    [matches, battleTag, vsTag]
  );

  const q = query.trim().toLowerCase();
  const suggestions = useMemo(
    () => (q ? candidates.filter((c) => c.battleTag.toLowerCase().includes(q)) : candidates).slice(0, SUGGESTIONS),
    [candidates, q]
  );
  useEffect(() => { setActiveIndex(0); }, [q]);

  // Avatars and flags for the visible suggestions, one batched call
  const suggestionKey = suggestions.map((c) => c.battleTag).join(",");
  useEffect(() => {
    if (!open || !suggestionKey) return;
    let live = true;
    getPlayerProfilesBatch(suggestionKey.split(",")).then((m) => {
      if (live) setProfiles((prev) => new Map([...prev, ...m]));
    });
    return () => { live = false; };
  }, [open, suggestionKey]);

  const pick = (tag) => {
    onVsChange(tag);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (e) => {
    const n = suggestions.length;
    if (e.key === "Escape") { setOpen(false); e.currentTarget.blur(); return; }
    if (!n) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActiveIndex((i) => (i + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setOpen(true); setActiveIndex((i) => (i - 1 + n) % n); }
    else if (e.key === "Enter") { e.preventDefault(); pick(suggestions[Math.min(activeIndex, n - 1)].battleTag); }
  };

  const shared = result
    ? [...result.together.matches, ...result.against.matches].sort(
        (a, b) => new Date(b.endTime) - new Date(a.endTime)
      )
    : [];
  const shown = showAll ? shared : shared.slice(0, GAMES_SHOWN);
  const vsName = vs?.name || (vsTag || "").split("#")[0];

  return (
    <section className="stat-card player-compare">
      <div className="player-compare-head">
        <h3 className="stat-card-title">Compare</h3>
        <div className="player-compare-picker">
          <PlayerSearch
            placeholder={matches ? "Compare with a player" : "Loading season..."}
            value={query}
            disabled={!matches}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onClear={() => setQuery("")}
            onKeyDown={onKeyDown}
            $width="240px"
          />
          {open && matches && (
            <div className="navbar-search-dropdown player-compare-suggest" role="listbox">
              {suggestions.length === 0 ? (
                <p className="player-compare-suggest-empty">No shared games this season</p>
              ) : suggestions.map((c, idx) => {
                const profile = profiles.get(c.battleTag);
                return (
                  <PlayerSearchResult
                    key={c.battleTag}
                    battleTag={c.battleTag}
                    avatarUrl={profile?.profilePicUrl}
                    country={profile?.country}
                    raceIcon={raceMapping[c.race]}
                    meta={<span className="navbar-search-wl">{c.together} with · {c.against} vs</span>}
                    right={`${c.games} game${c.games === 1 ? "" : "s"}`}
                    active={idx === activeIndex}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(c.battleTag)}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {!vsTag && (
        <p className="stat-card-subtitle player-compare-hint">
          Pick a player to see {playerName || "this player"}'s record with them and against them this season.
        </p>
      )}

      {vsTag && !matches && <Skeleton $h="96px" $radius="var(--radius-md)" />}

      {vsTag && matches && (
        <>
          <div className="player-compare-vs">
            <span className="compare-me">{playerName}</span>
            <span className="compare-and">and</span>
            <Link className="compare-them" to={`/player/${encodeURIComponent(vsTag)}`}>{vsName}</Link>
            <Button type="button" $icon className="compare-clear" onClick={() => onVsChange(null)} aria-label="Clear comparison">&times;</Button>
          </div>
          <div className="player-compare-sides">
            <SideCard title="Together" subtitle="Same team" side={result.together} />
            <SideCard title="Against" subtitle="Opposite teams" side={result.against} />
          </div>
          {shared.length === 0 ? (
            <p className="stat-card-subtitle">No shared games this season.</p>
          ) : (
            <div className="match-history-table player-compare-games">
              {shown.map((m, i) => (
                <GameRow key={m.id} game={m} playerBattleTag={battleTag} striped={i % 2 === 1} />
              ))}
              {shared.length > GAMES_SHOWN && (
                <Button $pill className="card-toggle-btn player-compare-more" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Show fewer" : `Show all ${shared.length} games`}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
