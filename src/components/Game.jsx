import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { CountryFlag, RaceIcon, ResultBadge } from "./ui";
import { FaTwitch } from "react-icons/fa";

import { MmrComparison } from "./MmrComparison";
import MatchNote from "./MatchNote";
import { calculateElapsedTime, calculatePercentiles, detectArrangedTeams, buildATGroupIdMap } from "../lib/utils";
import { raceMapping } from "../lib/constants";
import { getMapImageUrl, geometricMean } from "../lib/formatters";
import FormDots from "./FormDots";

const Game = ({ playerData: rawPlayerData, metaData, profilePics, playerCountries, sessionData, liveStreamers = {}, compact, streamerTag, initialATGroups, showStats = true, mapInCenter = false, summary = false }) => {
  const [atGroups, setAtGroups] = useState(initialATGroups || {});
  const [mobileStatsView, setMobileStatsView] = useState("team");

  // an ongoing match has no duration yet (formatDuration gives null for 0)
  const isLive = !metaData.gameLength;  const [elapsedMins, setElapsedMins] = useState(() =>
    isLive && metaData.startTime ? calculateElapsedTime(metaData.startTime) : null
  );
  useEffect(() => {
    if (!isLive || !metaData.startTime) return;
    const id = setInterval(() => setElapsedMins(calculateElapsedTime(metaData.startTime)), 60000);
    return () => clearInterval(id);
  }, [isLive, metaData.startTime]);

  const excludedKeys = ["mercsHired", "itemsObtained", "lumberCollected"];
  // Reorder team 1 players (reverse) for display, don't mutate props
  const playerData = useMemo(
    () => [...rawPlayerData.slice(0, 4).reverse(), ...rawPlayerData.slice(4)],
    [rawPlayerData]
  );

  // Detect arranged teams (skip if initialATGroups provided)
  const battleTagKey = useMemo(
    () => rawPlayerData.map((p) => p.battleTag).join(","),
    [rawPlayerData]
  );

  useEffect(() => {
    if (initialATGroups) return;
    let cancelled = false;
    const detect = async () => {
      const groups = await detectArrangedTeams(rawPlayerData);
      if (!cancelled) setAtGroups(groups);
    };
    detect();
    return () => {
      cancelled = true;
    };
  }, [battleTagKey, initialATGroups]);

  // Check if a player is in an AT group
  const isPlayerAT = (battleTag) => {
    return battleTag.toLowerCase() in atGroups;
  };

  // Get AT partners for a player
  const getATPartners = (battleTag) => {
    return atGroups[battleTag.toLowerCase()] || [];
  };

  // Get AT group size (0 for non-AT, 2/3/4 for AT groups)
  const getATGroupSize = (battleTag) => {
    const partners = getATPartners(battleTag);
    return partners.length > 0 ? partners.length + 1 : 0;
  };

  // Get AT group ID (0 for solo, 1+ for AT groups)
  // Returns the same ID for all members of the same AT group
  const atGroupIdCache = React.useMemo(() => buildATGroupIdMap(atGroups), [atGroups]);

  const getATGroupId = (battleTag) => {
    return atGroupIdCache[battleTag.toLowerCase()] || 0;
  };

  // Check if player has an AT partner to their right (next in display order)
  const hasATPartnerRight = (playerIndex) => {
    if (playerIndex >= playerData.length - 1) return false;
    const current = playerData[playerIndex];
    const next = playerData[playerIndex + 1];
    // Must be same team
    const sameTeam = (playerIndex < 4 && playerIndex + 1 < 4) || (playerIndex >= 4 && playerIndex + 1 < 8);
    if (!sameTeam) return false;
    // Check if they're AT partners
    const partners = getATPartners(current.battleTag);
    return partners.some(p => p.toLowerCase() === next.battleTag.toLowerCase());
  };

  const hasATPartnerLeft = (playerIndex) => playerIndex > 0 && hasATPartnerRight(playerIndex - 1);

  // Determine player relationship to streamer (for stream overlay coloring)
  const getPlayerRelation = (battleTag, playerIndex) => {
    if (!streamerTag) return null;
    const isStreamer = battleTag.toLowerCase() === streamerTag.toLowerCase();
    if (isStreamer) return "streamer";

    // Find which team the streamer is on
    const streamerIndex = playerData.findIndex(p => p.battleTag.toLowerCase() === streamerTag.toLowerCase());
    if (streamerIndex === -1) return null;

    const streamerTeam = streamerIndex < 4 ? 0 : 1;
    const playerTeam = playerIndex < 4 ? 0 : 1;

    return playerTeam === streamerTeam ? "ally" : "opponent";
  };

  const keyDisplayNameMapping = {
    heroesKilled: "Heroes Killed",
    expGained: "Experience Gained",
    goldCollected: "Gold Mined",
    unitsProduced: "Units Produced",
    unitsKilled: "Units Killed",
    largestArmy: "Largest Army",
    lumberCollected: "Lumber Harvested",
    goldUpkeepLost: "Gold Lost to Upkeep",
  };

  const getCellStyle = (percentile) => {
    if (percentile >= 90) return "green-text";
    if (percentile >= 25) return "white-text";
    return "red-text";
  };

  // Inline secondary stats: map parent stat → derived label + value
  const inlineStats = {
    unitsKilled: { label: "kill ratio", key: "killRatio", format: (v) => v.toFixed(2) },
    goldCollected: { label: "kills/1k gold", key: "killEfficiency", format: (v) => v.toFixed(1) },
    goldUpkeepLost: { label: "upkeep rate", key: "upkeepRate", format: (v) => `${v}%`, invert: true },
  };

  // Pre-compute efficiency percentiles for secondary value coloring
  const efficiencyPercentiles = useMemo(() => {
    if (!playerData[0]?.efficiencyScore) return {};
    const result = {};
    for (const [, config] of Object.entries(inlineStats)) {
      const scores = playerData.map((p) => p.efficiencyScore[config.key]);
      let pcts = calculatePercentiles(scores);
      if (config.invert) {
        pcts = pcts.map((d) => 100 - d);
      }
      result[config.key] = pcts;
    }
    return result;
  }, [playerData]);

  const renderTableCells = (scoreType, statName, teamIndex, percentiles) => {
    const inline = inlineStats[statName];
    return playerData.slice(teamIndex * 4, (teamIndex + 1) * 4).map((playerScore, index) => {
      const value = playerScore[scoreType][statName];
      const percentile = percentiles[teamIndex * 4 + index];
      const className = getCellStyle(percentile);
      const playerIndex = teamIndex * 4 + index;
      const secondaryValue = inline && playerScore.efficiencyScore
        ? inline.format(playerScore.efficiencyScore[inline.key])
        : null;
      const secondaryClass = inline && efficiencyPercentiles[inline.key]
        ? getCellStyle(efficiencyPercentiles[inline.key][playerIndex])
        : "";
      return (
        <td key={`team${teamIndex + 1}-${index}`} className={`${className} number team-${teamIndex}`}>
          {value.toLocaleString("en-US")}
          {secondaryValue && (
            <span className={`stat-secondary ${secondaryClass}`}>{secondaryValue}</span>
          )}
        </td>
      );
    });
  };

  const renderTableRows = (scoreType) => {
    if (!playerData[0].unitScore) {
      return <></>;
    }
    return Object.entries(playerData[0][scoreType])
      .filter(([statName]) => !excludedKeys.includes(statName))
      .map(([statName, _]) => {
        const scores = playerData.map((player) => player[scoreType][statName]);
        // A row of eight zeros (upkeep in a short game, no hero kills)
        // says nothing; skip it rather than print "0 / 0%" eight times
        if (scores.every((s) => !s)) return null;
        let percentiles = calculatePercentiles(scores);

        if (statName === "goldUpkeepLost") {
          percentiles = percentiles.map((d) => 100 - d);
        }

        return (
          <tr key={statName} className="game-stat-row" data-stat={statName}>
            {renderTableCells(scoreType, statName, 0, percentiles)}
            <td className="th-center stat-label">
              {keyDisplayNameMapping[statName] || statName}
              {inlineStats[statName] && (
                <span className="stat-label-secondary">{inlineStats[statName].label}</span>
              )}
            </td>
            {renderTableCells(scoreType, statName, 1, percentiles)}
          </tr>
        );
      });
  };

  const renderHero = (hero) => {
    return (
      <div className="hero-container">
        <img src={`/heroes/${hero.icon}.jpeg`} alt="Hero Icon" className="hero-pic" />
        <span className="hero-level">{hero.level}</span>
      </div>
    );
  };

  const renderHeroRows = () => {
    if (!playerData[0].heroScore) {
      return <></>;
    }
    return (
      <tr className="heroes-row">
        {playerData.slice(0, 4).map((playerScore, index) => (
          <td key={`team1-hero-${index}`} className="hero-cell">
            <div className="heroes-wrapper">
              {playerScore.heroes.map((hero, heroIndex) => (
                <React.Fragment key={`team0-hero-${index}-${heroIndex}`}>
                  {renderHero(hero)}
                </React.Fragment>
              ))}
            </div>
          </td>
        ))}
        <td className="th-center stat-label">Heroes</td>

        {playerData.slice(4).map((playerScore, index) => (
          <td key={`team2-hero-${index}`} className="hero-cell">
            <div className="heroes-wrapper">
              {playerScore.heroes.map((hero, heroIndex) => (
                <React.Fragment key={`team1-hero-${index}-${heroIndex}`}>
                  {renderHero(hero)}
                </React.Fragment>
              ))}
            </div>
          </td>
        ))}
      </tr>
    );
  };

  const renderPlayerCell = (player, teamClassName, playerIndex) => {
    const { oldMmr } = player;
    const flagPosition = teamClassName === "team-0" ? { top: 0, right: 0 } : { top: 0, left: 0 };
    const playerSession = sessionData?.[player.battleTag];
    const sessionDelta = playerSession?.mmrChange || 0;
    const playerIsAT = isPlayerAT(player.battleTag);
    // An arranged team's cells sit side by side (they share an MMR), and each
    // draws its piece of one team-colour bracket over the portraits (cell tops
    // always line up; the bottoms move with each player's session dots): the
    // run's first and last cells turn its ends down.
    const atRight = hasATPartnerRight(playerIndex);
    const atLeft = hasATPartnerLeft(playerIndex);
    const atSegClass = atRight || atLeft
      ? `at-bracket-seg ${teamClassName}${atLeft ? "" : " at-bracket-start"}${atRight ? "" : " at-bracket-end"}`
      : null;
    const playerRelation = getPlayerRelation(player.battleTag, playerIndex);

    return (
      <th key={player.battleTag} style={{ position: 'relative', overflow: 'visible' }} className={`player-cell ${playerRelation ? `at-${playerRelation}` : ""} ${playerIsAT ? "is-at" : ""}`}>
        {atSegClass && <div className={atSegClass} title="Arranged team" />}
        <div
          className={`playerDiv ${teamClassName} ${compact ? "compact" : ""} ${playerRelation ? `at-${playerRelation}` : ""} ${playerIsAT ? "is-at" : ""} ${streamerTag && player.battleTag?.toLowerCase() === streamerTag.toLowerCase() ? "streamer-highlight" : ""}`}
        >
          {/* Profile pic with flag and MVP badge */}
          <div style={{ position: "relative", display: "inline-block" }}>
            {profilePics[player.battleTag] ? (
              <img
                src={profilePics[player.battleTag]}
                alt="Player Profile Pic"
                className={`profile-pic ${player.isMvp ? "mvp" : ""} ${playerIsAT ? "at" : ""} ${playerRelation ? `relation-${playerRelation}` : ""}`}
              />
            ) : null}
            {playerCountries[player.battleTag] ? (
              <CountryFlag
                name={playerCountries[player.battleTag].toLowerCase()}
                className={`${teamClassName} flag player-flag`}
              />
            ) : null}
            {player.isMvp && (
              <div className={`mvp-badge ${teamClassName}`}>
                <span className="mvp-text">MVP</span>
              </div>
            )}
            {/* Race icon overlay */}
            <img
              src={raceMapping[player.race]}
              alt=""
              className="race-overlay"
            />
          </div>

          {/* Player name */}
          <div className="player-name-row">
            <Link to={`/player/${player.battleTag.replace("#", "%23")}`}>
              <h2 className="player-name">{player.name}</h2>
            </Link>
            {liveStreamers[player.battleTag] && (
              <a
                href={`https://twitch.tv/${liveStreamers[player.battleTag].twitchName}`}
                target="_blank"
                rel="noopener noreferrer"
                className="twitch-link"
                title={liveStreamers[player.battleTag].title || "Live on Twitch"}
              >
                <FaTwitch className="twitch-icon" />
              </a>
            )}
          </div>

          {/* MMR line */}
          <div className="player-mmr-line">
            {oldMmr && oldMmr > 0 ? (
              <>
                <span className="mmr-value">{oldMmr.toLocaleString('en-US')}</span>
                <span className="mmr-label"> MMR</span>
              </>
            ) : (
              <span className="mmr-label-muted">Unranked</span>
            )}
          </div>

          {/* The whole session, oldest on the left, eight dots to a row,
              with the W-L line under it once it runs past one row */}
          <div className="form-dots-wrapper">
            <FormDots form={playerSession?.form} size="small" />
          </div>
        </div>
      </th>
    );
  };

  const renderMobilePlayer = (player, teamClassName) => {
    const { oldMmr } = player;
    const playerSession = sessionData?.[player.battleTag];
    const playerIsAT = isPlayerAT(player.battleTag);

    return (
      <div key={player.battleTag} className={`gm-player ${teamClassName} ${playerIsAT ? "is-at" : ""} ${player.isMvp ? "is-mvp" : ""}`}>
        <div style={{ position: "relative", display: "inline-block" }}>
          {profilePics[player.battleTag] && (
            <img
              src={profilePics[player.battleTag]}
              alt=""
              className={`profile-pic ${player.isMvp ? "mvp" : ""}`}
            />
          )}
          {playerCountries[player.battleTag] && (
            <CountryFlag
              name={playerCountries[player.battleTag].toLowerCase()}
              className={`${teamClassName} flag player-flag`}
            />
          )}
          {player.isMvp && (
            <div className={`mvp-badge ${teamClassName}`}>
              <span className="mvp-text">MVP</span>
            </div>
          )}
          <img src={raceMapping[player.race]} alt="" className="race-overlay" />
        </div>
        <div className="gm-player-name-row">
          <Link to={`/player/${player.battleTag.replace("#", "%23")}`} className="gm-player-name">
            {player.name}
          </Link>
          {liveStreamers[player.battleTag] && (
            <a
              href={`https://twitch.tv/${liveStreamers[player.battleTag].twitchName}`}
              target="_blank"
              rel="noopener noreferrer"
              className="twitch-link gm-twitch-link"
              title={liveStreamers[player.battleTag].title || "Live on Twitch"}
            >
              <FaTwitch className="twitch-icon" />
            </a>
          )}
        </div>
        <div className="gm-player-mmr">
          {oldMmr && oldMmr > 0 ? (
            <span className="mmr-value">{oldMmr.toLocaleString("en-US")}</span>
          ) : (
            <span className="mmr-label-muted">-</span>
          )}
        </div>
        <FormDots form={playerSession?.form} size="small" />
        {player.heroes?.length > 0 && (
          <div className="gm-heroes">
            {player.heroes.map((hero, i) => (
              <span key={i} className="gm-hero" title={`${hero.name || ""}${hero.level ? ` · level ${hero.level}` : ""}`}>
                <img src={`/heroes/${hero.icon}.jpeg`} alt={hero.name || ""} className="gm-hero-pic" />
                {hero.level > 0 && <span className="gm-hero-level">{hero.level}</span>}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  // The per-player table's label column is ~90px on a phone
  const shortLabels = {
    heroesKilled: "Hero kills",
    expGained: "XP",
    unitsProduced: "Units made",
    unitsKilled: "Units killed",
    largestArmy: "Max army",
    goldCollected: "Gold mined",
    goldUpkeepLost: "Upkeep lost",
  };

  // Short numbers so four columns fit a phone: 23,214 -> 23.2k
  const shortNum = (v) => (v >= 10000 ? `${(v / 1000).toFixed(1)}k` : v.toLocaleString("en-US"));

  const renderMobileStats = () => {
    if (!playerData[0]?.unitScore) return null;

    const team1 = playerData.slice(0, 4);
    const team2 = playerData.slice(4);
    const sumTeam = (players, scoreType, statName) =>
      players.reduce((acc, p) => acc + (p[scoreType]?.[statName] || 0), 0);

    const statGroups = [
      { type: "heroScore", stats: Object.keys(playerData[0].heroScore || {}).filter(k => !excludedKeys.includes(k)) },
      { type: "unitScore", stats: Object.keys(playerData[0].unitScore).filter(k => !excludedKeys.includes(k)) },
      { type: "resourceScore", stats: Object.keys(playerData[0].resourceScore || {}).filter(k => !excludedKeys.includes(k)) },
    ];

    // One row per stat (plus the desktop's inline efficiency stats as rows
    // of their own), coloured by percentile across all eight players so a
    // phone shows who carried, not just which team won the totals
    const playerRows = [];
    statGroups.forEach(({ type, stats }) => {
      stats.forEach((statName) => {
        const scores = playerData.map((p) => p[type]?.[statName] || 0);
        if (scores.every((v) => !v)) return;
        let pcts = calculatePercentiles(scores);
        if (statName === "goldUpkeepLost") pcts = pcts.map((d) => 100 - d);
        playerRows.push({
          key: `${type}-${statName}`,
          label: shortLabels[statName] || keyDisplayNameMapping[statName] || statName,
          values: scores.map(shortNum),
          classes: pcts.map(getCellStyle),
        });
        const inline = inlineStats[statName];
        if (inline && playerData[0].efficiencyScore && efficiencyPercentiles[inline.key]) {
          playerRows.push({
            key: `eff-${inline.key}`,
            label: inline.label.replace("kills/1k gold", "kills/1k"),
            secondary: true,
            values: playerData.map((p) => inline.format(p.efficiencyScore[inline.key])),
            classes: efficiencyPercentiles[inline.key].map(getCellStyle),
          });
        }
      });
    });

    const renderTeamTable = (teamIndex) => {
      const players = teamIndex === 0 ? team1 : team2;
      const offset = teamIndex * 4;
      return (
        <div className="gm-pt-team">
          <div className="gm-pt-row gm-pt-head">
            <span className={`gm-pt-team-label team-${teamIndex}`}>Team {teamIndex + 1}</span>
            {players.map((p) => (
              <span key={p.battleTag} className="gm-pt-name">{p.name}</span>
            ))}
          </div>
          {playerRows.map((row) => (
            <div key={row.key} className={`gm-pt-row ${row.secondary ? "gm-pt-secondary" : ""}`}>
              <span className="gm-pt-label">{row.label}</span>
              {row.values.slice(offset, offset + 4).map((v, i) => (
                <span key={i} className={`gm-pt-value ${row.classes[offset + i]}`}>{v}</span>
              ))}
            </div>
          ))}
        </div>
      );
    };

    return (
      <div className="gm-stats">
        <div className="gm-stats-head">
          <span className="gm-stats-title">Match Stats</span>
          <div className="gm-stats-toggle" role="tablist" aria-label="Stats view">
            <button type="button" role="tab" aria-selected={mobileStatsView === "team"} className={mobileStatsView === "team" ? "on" : ""} onClick={() => setMobileStatsView("team")}>Team</button>
            <button type="button" role="tab" aria-selected={mobileStatsView === "players"} className={mobileStatsView === "players" ? "on" : ""} onClick={() => setMobileStatsView("players")}>Players</button>
          </div>
        </div>
        {mobileStatsView === "players" ? (
          <>
            {renderTeamTable(0)}
            {renderTeamTable(1)}
          </>
        ) : (
          statGroups.map(({ type, stats }) =>
            stats.map(statName => {
              const t1 = sumTeam(team1, type, statName);
              const t2 = sumTeam(team2, type, statName);
              if (!t1 && !t2) return null;
              const label = keyDisplayNameMapping[statName] || statName;
              const lowerIsBetter = statName === "goldUpkeepLost";
              const t1Win = lowerIsBetter ? t1 <= t2 : t1 >= t2;
              const t2Win = lowerIsBetter ? t2 <= t1 : t2 >= t1;
              return (
                <div key={`${type}-${statName}`} className="gm-stat-row">
                  <span className={`gm-stat-value ${t1Win ? "green-text" : "red-text"}`}>
                    {t1.toLocaleString("en-US")}
                  </span>
                  <span className="gm-stat-label">{label}</span>
                  <span className={`gm-stat-value ${t2Win ? "green-text" : "red-text"}`}>
                    {t2.toLocaleString("en-US")}
                  </span>
                </div>
              );
            })
          )
        )}
      </div>
    );
  };

  // Calculate team MMRs (geometric mean) and standard deviation
  const { team1MmrArray, team2MmrArray, team1AvgMmr, team2AvgMmr } = useMemo(() => {
    if (!playerData || playerData.length < 8) return { team1MmrArray: [], team2MmrArray: [], team1AvgMmr: 0, team2AvgMmr: 0 };
    const t1 = playerData.slice(0, 4).map((d) => d.oldMmr);
    const t2 = playerData.slice(4).map((d) => d.oldMmr);
    return {
      team1MmrArray: t1,
      team2MmrArray: t2,
      team1AvgMmr: Math.round(geometricMean(t1)),
      team2AvgMmr: Math.round(geometricMean(t2)),
    };
  }, [playerData]);

  // Guard against missing data
  if (!metaData || !playerData || playerData.length < 8) return null;

  const team1Won = playerData[0].won;
  const team2Won = playerData[4].won;

  // Longest name on the card, in characters; a Twitch icon beside a name
  // takes about two more. Game.css sizes every name on the card from it so
  // the longest one fits its cell and the row stays one size.
  const nameLen = Math.max(
    8,
    ...playerData.map((p) => (p.name?.length || 0) + (liveStreamers[p.battleTag] ? 2 : 0))
  );

  return (
    <div className="Game" style={{ "--name-len": nameLen }}>
      {!compact && metaData.matchId && (
        <a
          href={`https://www.w3champions.com/match/${metaData.matchId}`}
          target="_blank"
          rel="noopener noreferrer"
          title="View on W3Champions"
          className="game-w3c-link"
        >
          <img src="/frames/w3c-logos/small-logo.png" alt="W3Champions" className="game-w3c-logo" />
        </a>
      )}
      <table className={`game-table ${compact ? "compactTable" : ""} ${mapInCenter ? "map-in-center" : ""}`}>
        <thead>
          <tr>
            <th colSpan={4} className={`team-0 team-header ${team1Won ? "winner" : ""}`}>
              <div>
                <h2 className="team-name">{team1Won && <ResultBadge $winner $size="sm" className="winner-badge">W</ResultBadge>} TEAM 1</h2>
                <div className="team-mmr-line">
                  <span className="mmr-value">{team1AvgMmr.toLocaleString('en-US')}</span>
                  <span className="mmr-label"> MMR</span>
                </div>
                <div className="image-container">
                  {playerData
                    .slice(0, 4)
                    .map((d, i) => (
                      <RaceIcon key={i} race={d.race} rndRace={d.rndRace} className="race teamHeaderRace" />
                    ))}
                </div>
              </div>
            </th>
            <th className="th-center" style={{ position: "relative" }}>
              {mapInCenter ? (
                // Only the map up here; time sits under the chart. The server
                // is on hover: useful, not worth a line on every card.
                <div className="center-map" title={metaData.server || undefined}>
                  <img
                    src={getMapImageUrl(metaData.mapId)}
                    alt=""
                    className="center-map-img"
                    onError={(e) => { e.target.style.display = "none"; }}
                  />
                  <span className="meta-map-name">{metaData.mapName}</span>
                </div>
              ) : (
                <h2>VS</h2>
              )}
            </th>
            <th colSpan={4} className={`team-1 team-header ${team2Won ? "winner" : ""}`}>
              <div>
                <h2 className="team-name">TEAM 2 {team2Won && <ResultBadge $winner $size="sm" className="winner-badge">W</ResultBadge>}</h2>
                <div className="team-mmr-line">
                  <span className="mmr-value">{team2AvgMmr.toLocaleString('en-US')}</span>
                  <span className="mmr-label"> MMR</span>
                </div>
                <div className="image-container">
                  {playerData
                    .slice(4)
                    .map((d, i) => (
                      <RaceIcon key={i} race={d.race} rndRace={d.rndRace} className="race teamHeaderRace" />
                    ))}
                </div>
              </div>
            </th>
          </tr>
          <tr>
            {playerData.map((playerScore, index) => {
              const teamIndex = index < 4 ? 0 : 1;
              const teamClassName = `team-${teamIndex}`;
              return (
                <React.Fragment key={`player-${index}`}>
                  {renderPlayerCell(playerScore, teamClassName, index)}
                  {index === 3 && (
                    <th className={`th-center ${compact ? "compact" : ""}`} style={{ position: "relative", verticalAlign: "top" }}>
                      <div className="mmr-chart-container">
                        <MmrComparison
                          data={{
                            teamOneMmrs: team1MmrArray,
                            teamTwoMmrs: team2MmrArray,
                            teamOneAT: playerData.slice(0, 4).map((d) => getATGroupId(d.battleTag)),
                            teamTwoAT: playerData.slice(4).map((d) => getATGroupId(d.battleTag)),
                          }}
                          variant="scorecard"
                          compact={compact}
                        />
                      </div>
                      {mapInCenter && (
                        <span className="meta-details center-time">
                          {isLive && <span className="live-dot"></span>}
                          {isLive ? `${elapsedMins} min` : metaData.gameLength}
                        </span>
                      )}
                    </th>
                  )}
                </React.Fragment>
              );
            })}
          </tr>
        </thead>

        {!summary && <tbody>
          {!playerData[0].unitScore ? (
            <></>
          ) : (
            <>
              {renderHeroRows()}
              {/* showStats=false keeps the heroes but drops the numbers, for
                  the home panel, which is one viewport tall */}
              {showStats && (
                <>
                  {renderTableRows("heroScore")}
                  <tr className="section-divider">
                    <td colSpan={9}></td>
                  </tr>
                  {renderTableRows("unitScore")}
                  <tr className="section-divider">
                    <td colSpan={9}></td>
                  </tr>
                  {renderTableRows("resourceScore")}
                </>
              )}
            </>
          )}
          {!mapInCenter && <tr className="meta">
            <td colSpan={9}>
              <div className="meta-bar">
                <div className="meta-map-centered">
                  <img
                    src={getMapImageUrl(metaData.mapId)}
                    alt="map"
                    className="meta-map-img"
                    onError={(e) => { e.target.style.display = 'none'; }}
                  />
                  <div className="meta-map-info">
                    <span className="meta-map-name">{metaData.mapName}</span>
                    <span className="meta-details">
                      {isLive ? `${elapsedMins} mins` : metaData.gameLength}
                      {isLive && <span className="live-dot"></span>}
                    </span>
                    {metaData.startTime && metaData.gameLength && (
                      <span className="meta-time">
                        {new Date(metaData.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                    {metaData.server && (
                      <span className="meta-server">{metaData.server}</span>
                    )}
                    {compact && metaData.note && (
                      <MatchNote
                        note={metaData.note}
                        avatarUrl={metaData.note.tag ? profilePics[metaData.note.tag] : null}
                      />
                    )}
                  </div>
                </div>
                {metaData.matchId && metaData.gameLength && (
                  <Link to={`/match/${metaData.matchId}`} className="meta-match-id">
                    #{metaData.matchId}
                  </Link>
                )}
              </div>
            </td>
          </tr>}
        </tbody>}
      </table>

      {/* Mobile layout - stacked, no horizontal scroll */}
      <div className="game-mobile">
        <div className={`gm-team-header ${team1Won ? "winner" : ""}`}>
          {team1Won && <ResultBadge $winner $size="sm" className="winner-badge">W</ResultBadge>}
          <span className="gm-team-label">TEAM 1</span>
          <span className="gm-team-mmr">
            <span className="mmr-value">{team1AvgMmr.toLocaleString("en-US")}</span>
            <span className="mmr-label"> MMR</span>
          </span>
          <div className="gm-race-icons">
            {playerData.slice(0, 4).map((d, i) => (
              <RaceIcon key={i} race={d.race} rndRace={d.rndRace} className="race teamHeaderRace" />
            ))}
          </div>
        </div>

        <div className="gm-players">
          {playerData.slice(0, 4).map((player) => renderMobilePlayer(player, "team-0"))}
        </div>

        <div className="gm-chart">
          <MmrComparison
            data={{
              teamOneMmrs: team1MmrArray,
              teamTwoMmrs: team2MmrArray,
              teamOneAT: playerData.slice(0, 4).map((d) => getATGroupId(d.battleTag)),
              teamTwoAT: playerData.slice(4).map((d) => getATGroupId(d.battleTag)),
            }}
            variant="scorecard"
            compact={true}
          />
        </div>

        <div className="gm-players">
          {playerData.slice(4).map((player) => renderMobilePlayer(player, "team-1"))}
        </div>
        <div className={`gm-team-header ${team2Won ? "winner" : ""}`}>
          <span className="gm-team-label">TEAM 2</span>
          <span className="gm-team-mmr">
            <span className="mmr-value">{team2AvgMmr.toLocaleString("en-US")}</span>
            <span className="mmr-label"> MMR</span>
          </span>
          {team2Won && <ResultBadge $winner $size="sm" className="winner-badge">W</ResultBadge>}
          <div className="gm-race-icons">
            {playerData.slice(4).map((d, i) => (
              <RaceIcon key={i} race={d.race} rndRace={d.rndRace} className="race teamHeaderRace" />
            ))}
          </div>
        </div>

        {showStats && renderMobileStats()}

        <div className="gm-meta">
          <img
            src={getMapImageUrl(metaData.mapId)}
            alt="map"
            className="gm-meta-map"
            onError={(e) => { e.target.style.display = "none"; }}
          />
          <div className="gm-meta-info">
            <span className="meta-map-name">{metaData.mapName}</span>
            <span className="meta-details">
              {isLive ? `${elapsedMins} mins` : metaData.gameLength}
              {isLive && <span className="live-dot"></span>}
            </span>
            {metaData.startTime && metaData.gameLength && (
              <span className="meta-time">
                {new Date(metaData.startTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            {metaData.server && metaData.gameLength && <span className="meta-server">{metaData.server}</span>}
          </div>
          {metaData.matchId && metaData.gameLength && (
            <Link to={`/match/${metaData.matchId}`} className="meta-match-id gm-meta-link">
              #{metaData.matchId}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};

export default React.memo(Game);
