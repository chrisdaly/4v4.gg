import React from "react";
import { Link } from "react-router-dom";
import { GiCrossedSwords } from "react-icons/gi";
import { FaTwitch } from "react-icons/fa";

import { raceMapping } from "../lib/constants";
import { Dot } from "./ui";
import MmrSparkline from "./MmrSparkline";
import { isSessionFresh, isIdle, formatAgo } from "../lib/session";

const LadderRow = ({ rank, sparklineData, session, detectedRace, twitch, isStreaming, streamInfo, isLive }) => {
  const { name, mmr, wins, losses, winrate, race: playerRace } = rank.player || {};
  const battleTag = rank.playersInfo?.[0]?.battleTag || rank.player?.playerIds?.[0]?.battleTag || "";
  // Use detected race from sparkline data (most accurate), then player.race, then calculatedRace
  const race = detectedRace ?? playerRace ?? rank.playersInfo?.[0]?.calculatedRace;
  const raceIcon = raceMapping[race];
  const rankNumber = rank.rankNumber;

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
        <span className="rank-number">{rankNumber}</span>
      </div>
      <div className="col-player">
        {/* Phones drop the Session column and squeeze the rank column, so
            "in game" moves here as a dot (Ladder.css shows it ≤768px) */}
        {isLive && <span className="ladder-live-dot" title="In game" />}
        <img src={raceIcon} alt="" className="player-race-icon" />
        <Link to={`/player/${encodedBattleTag}`} className="player-name-link">
          {name}
        </Link>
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
      </div>
      <div className="col-mmr">
        <span className="mmr-value">{mmr}</span>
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
      </div>
      <div className="col-winrate">
        <span className="winrate-value">
          {winratePercent.toFixed(1)}%
          <span className="winrate-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, winratePercent)}%` }} /></span>
        </span>
      </div>
      <div className="col-session">
        {session && fresh ? (
          <div className="session-inline-row">
            <span className="session-record">
              <span className="wins">{session.wins}</span>
              <span className="record-separator">-</span>
              <span className="losses">{session.losses}</span>
            </span>
            <span className={`session-mmr ${session.mmrChange >= 0 ? "positive" : "negative"}`}>
              {session.mmrChange >= 0 ? "+" : ""}{session.mmrChange}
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
        {sparklineData.length >= 2 ? (
          <MmrSparkline data={sparklineData} maxPoints={50} width={80} height={18} />
        ) : (
          <span className="col-empty">-</span>
        )}
      </div>
    </div>
  );
};

export default React.memo(LadderRow);
