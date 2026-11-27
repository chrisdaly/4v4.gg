import React, { useState, useEffect } from "react";
import Game from "./Game";
import { processOngoingGameData } from "../lib/utils";
import { cache } from "../lib/cache";
import { enrichPlayerData } from "../lib/gameDataUtils";

// Get cached player data for a match
const getCachedMatchPlayerData = (matchId) => {
  return cache.get(`matchPlayers:${matchId}`);
};

const OnGoingGame = ({ ongoingGameData, compact, streamerTag, onReady, mapInCenter }) => {
  const matchId = ongoingGameData?.id;
  const cachedData = matchId ? getCachedMatchPlayerData(matchId) : null;

  // Initialize from cache for instant display
  const [playerData, setPlayerData] = useState(cachedData?.playerData || null);
  const [metaData, setMetaData] = useState(cachedData?.metaData || null);
  const [profilePics, setProfilePics] = useState(cachedData?.profilePics || null);
  const [playerCountries, setPlayerCountries] = useState(cachedData?.countries || {});
  const [sessionData, setSessionData] = useState(cachedData?.sessions || {});
  const [liveStreamers, setLiveStreamers] = useState({});
  const [isLoading, setIsLoading] = useState(!cachedData);

  // If initialized from cache, signal ready immediately
  useEffect(() => {
    if (cachedData && matchId && onReady) onReady(matchId);
  }, []);

  useEffect(() => {
    if (!ongoingGameData) return;

    let cancelled = false;

    const { playerData: newPlayerData, metaData: newMetaData } = processOngoingGameData(ongoingGameData);
    setPlayerData(newPlayerData);
    setMetaData(newMetaData);

    // If we had cached data, still refresh in background but don't show loading
    if (!cachedData) {
      setIsLoading(true);
    }

    const fetchRemainingPlayerData = async (processedData, freshMetaData) => {
      try {
        const result = await enrichPlayerData(processedData, {
          fetchSessions: true,
          fetchTwitchStatus: true,
        });

        if (cancelled) return;

        setProfilePics(result.profilePics);
        setPlayerCountries(result.countries);
        setSessionData(result.sessions);
        setLiveStreamers(result.liveStreamers);

        // Cache all player data for this match (2 minute TTL for ongoing matches)
        if (matchId) {
          cache.set(`matchPlayers:${matchId}`, {
            playerData: processedData,
            metaData: freshMetaData,
            profilePics: result.profilePics,
            countries: result.countries,
            sessions: result.sessions,
          }, 2 * 60 * 1000);
        }
      } catch (error) {
        console.error("Error fetching player data:", error);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          if (matchId && onReady) onReady(matchId);
        }
      }
    };

    fetchRemainingPlayerData(newPlayerData, newMetaData);

    return () => {
      cancelled = true;
    };
  // Key on matchId only - player/session data doesn't change mid-game, and re-running
  // on every 30s poll reference change causes MmrComparison to fully redraw each time.
  }, [matchId]);

  if (isLoading) return null;

  if (!playerData || !profilePics) {
    return <div>Error: Failed to load match data</div>;
  }

  return (
    <Game playerData={playerData} metaData={metaData} profilePics={profilePics} playerCountries={playerCountries} sessionData={sessionData} liveStreamers={liveStreamers} compact={compact} streamerTag={streamerTag} mapInCenter={mapInCenter} />
  );
};

export default OnGoingGame;
