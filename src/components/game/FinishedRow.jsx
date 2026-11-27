import React from "react";
import { Link } from "react-router-dom";
import "./FinishedRow.css";

import MiniTeamsRow from "../MiniMatchCard";
import { getMapImageUrl, formatDuration, formatTimeAgo } from "../../lib/formatters";

const isWin = (p) => p?.won === true || p?.won === 1;

const teamAvg = (players = []) => {
  const mmrs = players.map((p) => p.oldMmr).filter((m) => m > 0);
  return mmrs.length ? Math.round(mmrs.reduce((a, b) => a + b, 0) / mmrs.length) : null;
};

const toMini = (team) => ({
  winner: isWin(team?.players?.[0]),
  players: (team?.players || []).map((p) => ({
    battleTag: p.battleTag,
    name: p.name,
    race: p.race,
    mmr: p.oldMmr || 0,
  })),
});

/**
 * One finished game on /finished: map, both teams either side of the MMR dot
 * chart (fixed 700-2700 scale, so spread compares across rows), the winning
 * side marked and the losing side dimmed.
 */
const FinishedRow = ({ game }) => {
  const match = game?.match || game;
  if (!match) return null;

  const teams = match.teams || [];
  const [teamA, teamB] = teams;
  const mapName = match.mapName || "";
  const cleanMapName = mapName.replace(/^\(\d\)\s*/, "") || "Unknown";
  const mapUrl = getMapImageUrl(mapName);

  const aWon = isWin(teamA?.players?.[0]);
  const winner = aWon ? teamA : teamB;
  const winnerPlayer = winner?.players?.[0];
  const delta = winnerPlayer && winnerPlayer.currentMmr && winnerPlayer.oldMmr
    ? winnerPlayer.currentMmr - winnerPlayer.oldMmr
    : null;

  const avgA = teamAvg(teamA?.players);
  const avgB = teamAvg(teamB?.players);

  const header = (won, avg, right) => (
    <span className={`fr-team-head${right ? " right" : ""}${won ? "" : " lost"}`}>
      {won && <span className="fr-win">WIN</span>}
      {avg != null && <>avg <b>{avg}</b></>}
    </span>
  );

  return (
    <Link to={`/match/${match.id}`} className="finished-row">
      <img className="fr-map" src={mapUrl} alt="" loading="lazy" />
      <div className="fr-meta">
        <span className="fr-map-name">{cleanMapName}</span>
        <span className="fr-sub">{formatDuration(match.durationInSeconds)}</span>
      </div>
      <div className="fr-teams">
        <div className="fr-heads">
          {header(aWon, avgA, false)}
          <span className="fr-heads-mid" />
          {header(!aWon, avgB, true)}
        </div>
        {teamA && teamB && <MiniTeamsRow teamA={toMini(teamA)} teamB={toMini(teamB)} dimLosers />}
      </div>
      <div className="fr-when">
        {delta != null && <span className="fr-delta">+{delta}</span>}
        <span className="fr-sub">{match.endTime ? formatTimeAgo(match.endTime) : ""}</span>
      </div>
    </Link>
  );
};

export default React.memo(FinishedRow);
