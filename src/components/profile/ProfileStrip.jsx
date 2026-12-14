import React from "react";
import { Link } from "react-router-dom";
import { Skeleton } from "../ui";

// Another mode's rating beats 4v4 by this much before the strip calls it out.
// Below it the gap is inside the noise between modes.
export const SKILL_CALLOUT_GAP = 100;
export const OTHER_MODE_MIN_GAMES = 10;

const fmt = (n) => n.toLocaleString("en-US");

/**
 * Which other rating, if any, says more about the player than their 4v4 MMR.
 * Exported for the test: the rule matters more than the markup.
 */
export function skillCallout(playerData, soloStats) {
  if (!playerData?.mmr) return null;
  const candidates = [];
  if (soloStats) candidates.push({ key: "solo", label: "Solo", mmr: soloStats.mmr, season: soloStats.season || null });
  if (playerData.twos?.games >= OTHER_MODE_MIN_GAMES) candidates.push({ key: "twos", label: "2v2", mmr: playerData.twos.mmr });
  if (!playerData.arrangedOnly && playerData.at?.games >= OTHER_MODE_MIN_GAMES) {
    candidates.push({ key: "at", label: "4v4 AT", mmr: playerData.at.mmr });
  }
  const best = candidates.sort((a, b) => b.mmr - a.mmr)[0];
  return best && best.mmr - playerData.mmr >= SKILL_CALLOUT_GAP ? best : null;
}

function ratingRows(playerData, soloStats) {
  const rows = [];
  if (playerData.arrangedOnly) {
    rows.push({ key: "at", label: "4v4 AT", mmr: playerData.mmr, games: playerData.wins + playerData.losses, color: "var(--at-purple)", team: playerData.atTeam });
  } else {
    rows.push({ key: "4v4", label: "4v4", mmr: playerData.mmr, games: playerData.wins + playerData.losses, color: "var(--gold)" });
  }
  if (soloStats) {
    rows.push({ key: "solo", label: "Solo", mmr: soloStats.mmr, games: soloStats.games, season: soloStats.season, color: "var(--cyan)" });
  }
  if (playerData.twos?.games > 0) {
    rows.push({ key: "twos", label: "2v2", mmr: playerData.twos.mmr, games: playerData.twos.games, color: "var(--blue)" });
  }
  if (!playerData.arrangedOnly && playerData.at?.games > 0) {
    rows.push({ key: "at", label: "4v4 AT", mmr: playerData.at.mmr, games: playerData.at.games, color: "var(--at-purple)", team: playerData.atTeam });
  }
  return rows;
}

/**
 * The numbers on the right of the banner: 4v4 MMR with league and rank, the
 * season record, where the MMR sits in the season's range, and a chip for
 * each other rating the player has. One block, so the MMR shows once.
 */
export default function ProfileStrip({ playerData, ladderStanding, soloStats, seasonMmrs, atPeak, isLoading }) {
  if (!playerData) {
    if (!isLoading) return null;
    return (
      <section className="ps ps--loading" aria-label="Season summary">
        <Skeleton $w="220px" $h="56px" />
        <Skeleton $w="240px" $h="14px" />
      </section>
    );
  }

  const games = playerData.wins + playerData.losses;
  const winrate = games > 0 ? Math.round((playerData.wins / games) * 100) : 0;
  const callout = skillCallout(playerData, soloStats);
  const [primary, ...others] = ratingRows(playerData, soloStats);
  const rank = ladderStanding?.playerRank > 0 ? ladderStanding.playerRank : null;
  const league = ladderStanding?.league;
  const leagueLabel = league
    ? `${league.name}${ladderStanding.leagueDivision > 0 ? ` ${ladderStanding.leagueDivision}` : ""}`
    : null;
  const hasRange = seasonMmrs.length > 2;
  const low = hasRange ? Math.min(...seasonMmrs) : null;
  const peak = hasRange ? Math.max(...seasonMmrs) : null;
  const current = hasRange ? seasonMmrs[seasonMmrs.length - 1] : null;
  const pos = hasRange && peak > low ? ((current - low) / (peak - low)) * 100 : 50;

  return (
    <section className="ps" aria-label="Season summary">
      <div className="ps-main">
        {league?.icon && <img src={league.icon} alt="" className="ps-league-icon" />}
        <div className="ps-ladder-text">
          <span className="ps-mmr-line">
            <span className="ps-mode" data-mode={primary.key}>{primary.label}</span>
            <span
              className="ps-mmr"
              title={playerData.arrangedOnly ? "From arranged-team games only" : undefined}
            >
              {fmt(playerData.mmr || 0)}
            </span>
            <span className="ps-unit">MMR</span>
          </span>
          {(rank || leagueLabel) && (
            <span className="ps-rank">
              {rank ? `#${fmt(rank)} ` : ""}
              {leagueLabel}
            </span>
          )}
        </div>
        <div className="ps-side">
          <span className="ps-record">
            <span className="ps-w">{playerData.wins}W</span> <span className="ps-l">{playerData.losses}L</span>
            <span className="ps-of"> · {winrate}% of {fmt(games)}</span>
          </span>
          {hasRange ? (
            <span
              className="ps-range"
              id="season-mmr"
              role="img"
              aria-label={`Season range: low ${fmt(low)}, now ${fmt(current)}, peak ${fmt(peak)}`}
            >
              <span className="ps-range-track">
                <span className="ps-range-marker" style={{ left: `${pos}%` }} />
              </span>
              <span className="ps-range-ends">
                <span><span className="ps-range-low">{fmt(low)}</span> low</span>
                {atPeak ? (
                  <span className="ps-peak" data-at-peak>at season peak</span>
                ) : (
                  <span>peak <span className="ps-range-high">{fmt(peak)}</span></span>
                )}
              </span>
            </span>
          ) : (
            <span className="ps-empty">A range shows after a few more games</span>
          )}
        </div>
      </div>

      {others.length > 0 && (
        <div className="ps-modes">
          {others.map((r) => (
            <span
              className="ps-rt"
              key={r.key}
              data-mode={r.key}
              data-callout={r.key === callout?.key ? "true" : undefined}
              style={{ "--mode": r.color }}
              title={r.key === callout?.key ? `${fmt(r.mmr - playerData.mmr)} higher than 4v4` : undefined}
            >
              <span className="ps-rt-label">{r.label}</span>
              <span className="ps-rt-mmr">{fmt(r.mmr)}</span>
              <span className="ps-rt-games">{r.season ? `${r.games} in S${r.season}` : `${fmt(r.games)} games`}</span>
              {r.team?.mates?.length > 0 && (
                <span className="ps-rt-team">
                  with{" "}
                  {r.team.mates.map((m, i) => (
                    <React.Fragment key={m.battleTag}>
                      {i > 0 && ", "}
                      <Link to={`/player/${encodeURIComponent(m.battleTag)}`}>{m.name}</Link>
                    </React.Fragment>
                  ))}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
