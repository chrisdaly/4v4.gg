import React, { useState, useRef, useEffect } from "react";
import { rowCountryCode, rowChosenCountry } from "../lib/ladderExtras";
import { Link } from "react-router-dom";
import { GiCrossedSwords } from "react-icons/gi";
import { FaTwitch } from "react-icons/fa";

import { raceMapping, leagueTier, divisionLabel } from "../lib/constants";
import { countryNameOf } from "../lib/chat/regions";
import { Dot, CountryFlag } from "./ui";
import MmrSparkline from "./MmrSparkline";
import MmrRangeBar from "./MmrRangeBar";
import { formTrend, smoothSeries, FORM_GAMES } from "../lib/ladderForm";
import { isSessionFresh, isIdle, formatAgo } from "../lib/session";

// "+2" after a name: other accounts confirmed as the same player. Click
// lists them as profile links.
function AltsChip({ tags, grouped }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  return (
    <span className="ladder-alts" ref={ref}>
      <button
        type="button"
        className={`ladder-badge alts ${grouped ? "grouped" : ""}`}
        title={`Confirmed same player as ${tags.join(", ")}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        +{tags.length} {tags.length === 1 ? "alt" : "alts"}
      </button>
      {open && (
        <span className="ladder-alts-list" role="menu">
          {tags.map((t) => (
            <Link key={t} to={`/player/${encodeURIComponent(t)}`} role="menuitem">
              {t}
            </Link>
          ))}
        </span>
      )}
    </span>
  );
}

const LadderRow = ({ rank, timeline, session, detectedRace, twitch, isStreaming, streamInfo, isLive, division, divisions, onCountryClick, onRaceClick, activeCountry, activeRace, alts, altsGrouped, freshAccount, followed, onToggleFollow, watchedWith, isAdmin }) => {
  const { name, mmr, wins, losses, winrate, race: playerRace } = rank.player || {};
  const battleTag = rank.playersInfo?.[0]?.battleTag || rank.player?.playerIds?.[0]?.battleTag || "";
  // Use detected race from sparkline data (most accurate), then player.race, then calculatedRace
  const race = detectedRace ?? playerRace ?? rank.playersInfo?.[0]?.calculatedRace;
  const raceIcon = raceMapping[race];
  const rankNumber = rank.rankNumber;
  const info = rank.playersInfo?.[0];
  const countryCode = rowCountryCode(rank) || "";
  const countryName = countryNameOf(countryCode);
  const chosenCountry = rowChosenCountry(rank);
  // The filter matches the ladder's race, not the sparkline-detected one.
  const ladderRace = playerRace ?? info?.calculatedRace;
  const tier = division ? leagueTier(division.order) : null;
  const otherAlts = (alts || []).filter((t) => t.toLowerCase() !== battleTag.toLowerCase());
  // Season low/peak over every game; the line shows the last 50, placed by
  // time so it stops where the player stopped.
  const points = timeline || [];
  const formPoints = points.slice(-FORM_GAMES);
  const trend = formTrend(points);
  const mmrs = points.map((p) => p.mmr).concat(mmr ? [mmr] : []);
  const low = mmrs.length ? Math.min(...mmrs) : mmr;
  const peak = mmrs.length ? Math.max(...mmrs) : mmr;
  const tierLabel = division ? divisionLabel(division, divisions) : "";

  const winratePercent = winrate ? Math.round(winrate * 10000) / 100 : 0;
  const encodedBattleTag = battleTag.replace("#", "%23");
  // Only a recent session gets live numbers; an old one becomes "3d ago",
  // and a week without a game dims the row (sitting on their rating).
  const fresh = isSessionFresh(session);
  const idle = !isLive && isIdle(session);

  return (
    <div className={`ladder-row ${isLive ? "is-live" : ""} ${rank.rankNumber <= 3 ? "podium" : ""} ${idle ? "is-idle" : ""}`}>
      <div className="col-rank">
        {isLive && <GiCrossedSwords className="in-game-icon" />}
        {tier && <img src={tier.icon} alt={tierLabel} title={tierLabel} className="rank-league-icon" />}
        <span className="rank-number">{rankNumber}</span>
      </div>
      <div className="col-player">
        {/* Phones drop the Session column and squeeze the rank column, so
            "in game" moves here as a dot (Ladder.css shows it ≤768px) */}
        {isLive && <span className="ladder-live-dot" title="In game" />}
        {raceIcon && (
          <button
            type="button"
            className={`ladder-chip ${activeRace === ladderRace ? "active" : ""}`}
            title={activeRace === ladderRace ? "Show all races" : "Show only this race"}
            onClick={() => onRaceClick?.(ladderRace)}
          >
            <img src={raceIcon} alt="" className="player-race-icon" />
          </button>
        )}
        <Link to={`/player/${encodedBattleTag}`} className="player-name-link">
          {name}
        </Link>
        {countryCode && (
          <button
            type="button"
            className={`ladder-chip ladder-flag-chip ${activeCountry === countryCode ? "active" : ""}`}
            title={`${activeCountry === countryCode ? "Show all countries" : `Plays from ${countryName}: show players from here`}${chosenCountry ? ` (flag set to ${countryNameOf(chosenCountry)})` : ""}`}
            onClick={() => onCountryClick?.(countryCode)}
          >
            <CountryFlag name={countryCode} />
          </button>
        )}
        {freshAccount && (
          <span
            className={`ladder-badge ${freshAccount.returning ? "back" : "new"}`}
            title={`${freshAccount.returning ? "Back after 60+ days away" : "First game"} on ${new Date(freshAccount.since).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`}
          >
            {freshAccount.returning ? "Back" : "New"}
          </span>
        )}
        {otherAlts.length > 0 && <AltsChip tags={otherAlts} grouped={altsGrouped} />}
        {watchedWith?.length > 0 && (
          <Link
            className="ladder-badge watching"
            to={`/truesight?tab=identify&q=${encodeURIComponent(battleTag)}&c=${encodeURIComponent(watchedWith[0])}`}
            title={`On the watchlist with ${watchedWith.join(", ")}: open the comparison`}
          >
            Watching
          </Link>
        )}
        {twitch && isStreaming && (
          <a
            href={`https://twitch.tv/${twitch}`}
            target="_blank"
            rel="noopener noreferrer"
            className="twitch-link"
            title={`${streamInfo?.title || "Streaming"} (${streamInfo?.viewerCount || 0} viewers)`}
          >
            <FaTwitch className="twitch-icon" />
          </a>
        )}
        {isAdmin && !watchedWith?.length && (
          <Link
            className="ladder-compare"
            to={`/truesight?tab=identify&q=${encodeURIComponent(battleTag)}`}
            title="Open in Truesight: closest-playing accounts and a verdict bar"
          >
            Compare
          </Link>
        )}
        <button
          type="button"
          className={`ladder-follow ${followed ? "on" : ""}`}
          aria-pressed={followed}
          title={followed ? "Unfollow" : "Follow (saved in this browser)"}
          onClick={() => onToggleFollow?.(battleTag)}
        >
          {followed ? "\u2605" : "\u2606"}
        </button>
      </div>
      <div className="col-mmr">
        <span className="mmr-value">{mmr}</span>
        {/* Trend for phones, where the Trend column is hidden */}
        {trend != null && Math.abs(trend) >= 10 && (
          <span className={`mmr-trend-chip ${trend > 0 ? "up" : "down"}`} title={`${trend > 0 ? "+" : ""}${trend} over the last 30 games`}>
            {trend > 0 ? "\u25B2" : "\u25BC"}
          </span>
        )}
        {/* Today's swing, for phones where the Session column is hidden */}
        {fresh && session?.mmrChange ? (
          <span className={`mmr-session-chip ${session.mmrChange > 0 ? "positive" : "negative"}`}>
            {session.mmrChange > 0 ? "+" : ""}{session.mmrChange}
          </span>
        ) : null}
      </div>
      <div className="col-record">
        <span className="wins">{wins}</span>
        <span className="record-separator">-</span>
        <span className="losses">{losses}</span>
        <span className="record-winrate">{Math.round(winratePercent)}%</span>
      </div>
      <div className="col-session">
        {session && fresh ? (
          <div className="session-inline-row" title="Today's session: games, MMR change, results">
            <span className="session-record">
              {session.wins}-{session.losses}
            </span>
            <span className={`session-mmr ${session.mmrChange > 0 ? "positive" : session.mmrChange < 0 ? "negative" : ""}`}>
              {session.mmrChange > 0 ? "+" : ""}{session.mmrChange}
            </span>
            {session.form?.length > 0 && (
              <div className="form-dots-inline">
                {session.form.map((won, idx) => (
                  <Dot key={idx} $win={won} $size={5} />
                ))}
              </div>
            )}
          </div>
        ) : session ? (
          <span className="session-ago" title={`Last game ${new Date(session.endTime).toLocaleString("en-GB")}`}>
            {formatAgo(session.endTime)}
          </span>
        ) : (
          <span className="col-empty">-</span>
        )}
      </div>
      <div className="col-form">
        {formPoints.length >= 2 ? (
          <div className="ladder-form">
            <MmrRangeBar detail="row" low={low} current={mmr} peak={peak} className="ladder-range" />
            <MmrSparkline
              data={smoothSeries(formPoints.map((p) => p.mmr))}
              smooth
              title={trend == null ? null : `${trend > 0 ? "+" : ""}${trend} MMR trend over the last ${formPoints.length} games`}
              times={formPoints.map((p) => p.t)}
              end={Date.now()}
              width={64}
              height={18}
              className="ladder-spark"
            />
          </div>
        ) : (
          <span className="col-empty">-</span>
        )}
      </div>
    </div>
  );
};

export default React.memo(LadderRow);
