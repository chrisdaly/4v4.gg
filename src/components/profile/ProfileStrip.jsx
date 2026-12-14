import React from "react";
import { Link } from "react-router-dom";
import MmrRangeBar from "../MmrRangeBar";
import { Skeleton } from "../ui";

// Same fixed scale the team charts use (MmrComparison), so a bar here means
// the same thing as a dot there.
const SCALE_MIN = 700;
const SCALE_MAX = 2700;
const barPct = (mmr) => `${Math.max(2, Math.min(100, ((mmr - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100)).toFixed(1)}%`;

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
 * The numbers under the banner: ladder standing and record, every mode's
 * rating side by side, and where the current MMR sits in the season's range.
 */
export default function ProfileStrip({ playerData, ladderStanding, soloStats, seasonMmrs, atPeak, isLoading }) {
  if (!playerData) {
    if (!isLoading) return null;
    return (
      <section className="ps ps--loading" aria-label="Season summary">
        {[0, 1, 2].map((i) => (
          <div className="ps-cell" key={i}>
            <Skeleton $w="80px" $h="12px" />
            <Skeleton $w="160px" $h="32px" />
            <Skeleton $w="120px" $h="14px" />
          </div>
        ))}
      </section>
    );
  }

  const games = playerData.wins + playerData.losses;
  const winrate = games > 0 ? Math.round((playerData.wins / games) * 100) : 0;
  const callout = skillCallout(playerData, soloStats);
  const rows = ratingRows(playerData, soloStats);
  const rank = ladderStanding?.playerRank > 0 ? ladderStanding.playerRank : null;
  const league = ladderStanding?.league;
  const leagueLabel = league
    ? `${league.name}${ladderStanding.leagueDivision > 0 ? ` ${ladderStanding.leagueDivision}` : ""}`
    : null;
  const hasRange = seasonMmrs.length > 2;
  const low = hasRange ? Math.min(...seasonMmrs) : null;
  const peak = hasRange ? Math.max(...seasonMmrs) : null;

  return (
    <section className="ps reveal" style={{ "--delay": "0.08s" }} aria-label="Season summary">
      <div className="ps-cell ps-ladder">
        <span className="ps-label">{playerData.arrangedOnly ? "4v4 ladder · AT only" : "4v4 ladder"}</span>
        <div className="ps-ladder-main">
          {league?.icon && <img src={league.icon} alt="" className="ps-league-icon" />}
          <div className="ps-ladder-text">
            <span className="ps-mmr-line">
              <span
                className="ps-mmr"
                title={playerData.arrangedOnly ? "From arranged-team games only" : undefined}
              >
                {fmt(playerData.mmr || 0)}
              </span>
              <span className="ps-unit">MMR</span>
              {callout && (
                <span
                  className="ps-callout"
                  data-callout={callout.key}
                  title={`${callout.label} rating${callout.season ? `, season ${callout.season}` : ""} is ${fmt(callout.mmr - playerData.mmr)} higher than 4v4`}
                >
                  <span aria-hidden="true">▲</span> {callout.label}: {fmt(callout.mmr)}
                </span>
              )}
            </span>
            {(rank || leagueLabel) && (
              <span className="ps-rank">
                {rank ? `#${fmt(rank)} ` : ""}
                {leagueLabel}
              </span>
            )}
          </div>
        </div>
        <span className="ps-record">
          <span className="ps-w">{playerData.wins}W</span> <span className="ps-l">{playerData.losses}L</span>
          {" · "}
          {winrate}% · {fmt(games)} games
        </span>
      </div>

      <div className="ps-cell ps-ratings">
        <span className="ps-label">Ratings</span>
        <div className="ps-rt ps-rt--head" aria-hidden="true">
          <span />
          <span />
          <span className="ps-label ps-label--small">MMR</span>
          <span />
        </div>
        {rows.map((r) => (
          <div className="ps-rt" key={r.key} data-mode={r.key}>
            <span className="ps-rt-label" style={{ color: r.key === callout?.key ? r.color : undefined }}>{r.label}</span>
            <span className="ps-rt-bar">
              <span style={{ width: barPct(r.mmr), background: r.color }} />
            </span>
            <span className="ps-rt-mmr" style={{ color: r.color }}>{fmt(r.mmr)}</span>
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
                {r.team.teams > 1 && <span className="ps-rt-teams"> · highest of {r.team.teams} teams</span>}
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="ps-cell ps-range" id="season-mmr">
        <span className="ps-label">
          Season range
          {atPeak && <span className="ps-peak" data-at-peak>At season peak</span>}
        </span>
        {hasRange ? (
          <MmrRangeBar detail="tag" low={low} peak={peak} current={seasonMmrs[seasonMmrs.length - 1]} />
        ) : (
          <span className="ps-empty">A range shows after a few more games this season</span>
        )}
      </div>
    </section>
  );
}
