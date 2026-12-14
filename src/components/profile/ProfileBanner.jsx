import React from "react";
import { Link } from "react-router-dom";
import { FaTwitch } from "react-icons/fa";
import { FiLink } from "react-icons/fi";
import { GiCrossedSwords } from "react-icons/gi";
import { CountryFlag, RaceIcon, Select, SkeletonCircle } from "../ui";
import { useCountryRank } from "../../lib/ladderExtras";

// Race id -> banner art in public/backgrounds. Random (0) has no art of its
// own and falls back to the theme panel.
const RACE_BACKGROUND = { 1: "human", 2: "orc", 4: "nightelf", 8: "undead" };
const RACE_NAME = { 0: "Random", 1: "Human", 2: "Orc", 4: "Night Elf", 8: "Undead" };

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

// W3C stores a two-letter code; the overrides table can hold a name already
export function countryName(country) {
  if (!country) return null;
  if (country.length !== 2 || !regionNames) return country;
  try {
    return regionNames.of(country.toUpperCase()) || country;
  } catch {
    return country;
  }
}

const playerHref = (tag) => `/player/${encodeURIComponent(tag)}`;

// Confirmed pairs only (the Smurfs page's Confirmed list), so naming them is
// a statement, not a guess. One list for both sides: pairs confirmed from the
// review queue are stored in whatever order they came, so which account is
// the main is not known.
function LinkedAccounts({ linked }) {
  const tags = linked?.group || (linked ? [...new Set([...(linked.mains || []), ...(linked.smurfs || [])])] : []);
  if (tags.length === 0) return null;
  return (
    <p className="pb-alts">
      <span className="pb-alts-label">Smurfs</span>
      {tags.map((t, i) => (
        <React.Fragment key={t}>
          {i > 0 && ", "}
          <Link to={playerHref(t)} className="pb-alt-link">{t.split("#")[0]}</Link>
        </React.Fragment>
      ))}
    </p>
  );
}

/**
 * The profile's identity block: art for the player's main race, avatar with a
 * race badge, name, quote, where they are from, when they last played, their
 * links, their numbers (ProfileStrip, passed in as `stats`), and along the
 * bottom the seasons they have played, which doubles as the season picker.
 */
export default function ProfileBanner({
  playerName,
  battleTag,
  profilePic,
  isLoading,
  mostPlayedRace,
  country,
  quote,
  homePage,
  twitchName,
  isStreaming,
  streamInfo,
  inGame,
  lastSeen,
  lastSeenMode,
  smurf,
  linkedAccounts,
  seasonChips,
  playedSeasons,
  selectedSeason,
  availableSeasons,
  onPickSeason,
  stats,
  career,
  away,
  lastGameLabel,
}) {
  const bg = RACE_BACKGROUND[mostPlayedRace];
  const countryRank = useCountryRank(battleTag);
  const homeLabel = homePage ? homePage.replace(/^https?:\/\//, "").replace(/\/$/, "") : null;
  const homeHref = homePage ? (/^https?:\/\//.test(homePage) ? homePage : `https://${homePage}`) : null;

  return (
    <header
      className={`pb reveal${bg ? "" : " pb--plain"}`}
      style={{ "--delay": "0.05s", ...(bg ? { "--pb-art": `url(/backgrounds/${bg}.jpg)` } : {}) }}
      data-race={bg || "none"}
    >
      <div className="pb-inner">
        <div className="pb-id">
          <div className="pb-avatar">
            {profilePic ? (
              <img src={profilePic} alt="" className="pb-pic" />
            ) : (
              isLoading && <SkeletonCircle $size="112px" />
            )}
            {mostPlayedRace != null && (
              <span className="pb-race" title={RACE_NAME[mostPlayedRace] || undefined}>
                <RaceIcon race={mostPlayedRace} className="pb-race-icon" />
              </span>
            )}
          </div>

          <div className="pb-text">
            {smurf && (
              <Link
                to={`/news?week=${smurf.week_start}`}
                className="pb-smurf"
                data-story-tag="smurf"
                title={`Flagged in No. ${smurf.issueNo}`}
              >
                <span className="pb-smurf-label">Likely smurf</span>
                <span className="pb-smurf-src">New Blood, No. {smurf.issueNo}</span>
              </Link>
            )}
            <h1 className="pb-name">
              {playerName}
              {inGame && (
                <a href="#live" className="pb-ingame" title="In a game now">
                  <GiCrossedSwords aria-hidden="true" />
                  <span>In game</span>
                </a>
              )}
            </h1>
            {quote && <p className="pb-quote" title={quote}>&ldquo;{quote}&rdquo;</p>}
            <LinkedAccounts linked={linkedAccounts} />
            <div className="pb-meta">
              {country && (
                <Link
                  to={`/ladder?country=${country.toUpperCase()}`}
                  className="pb-country"
                  title={`Ladder players from ${countryName(country)}`}
                >
                  <CountryFlag name={country.toLowerCase()} className="pb-flag" />
                  {countryName(country)}
                  {countryRank && countryRank.code === country.toUpperCase() && (
                    <span className="pb-country-rank" title={`${countryRank.rank} of ${countryRank.total} ranked 4v4 players from here this season, by MMR`}>
                      #{countryRank.rank} of {countryRank.total}
                    </span>
                  )}
                </Link>
              )}
              {lastSeen && !inGame && !away && (
                <span className="pb-seen">
                  Played {lastSeen}
                  {lastSeenMode ? ` in ${lastSeenMode}` : ""}
                </span>
              )}
              <span className="pb-links">
                {twitchName && (
                  <a
                    href={`https://twitch.tv/${twitchName}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`pb-link pb-link--twitch${isStreaming ? " pb-link--live" : ""}`}
                    title={isStreaming ? streamInfo?.title || "Live on Twitch" : `twitch.tv/${twitchName}, offline`}
                    aria-label={isStreaming ? "Live on Twitch" : "Twitch"}
                  >
                    <FaTwitch aria-hidden="true" />
                    {isStreaming && <span>Live</span>}
                  </a>
                )}
                <a
                  href={`https://www.w3champions.com/player/${encodeURIComponent(battleTag)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pb-link pb-link--w3c"
                  title={`${playerName} on W3Champions`}
                  aria-label="W3Champions profile"
                >
                  <img src="/frames/w3c-logos/small-logo.png" alt="" />
                </a>
                {homeHref && (
                  <a
                    href={homeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pb-link pb-link--home"
                    title="Homepage"
                  >
                    <FiLink aria-hidden="true" />
                    <span>{homeLabel}</span>
                  </a>
                )}
              </span>
            </div>
          </div>
        </div>

        {stats && <div className="pb-stats">{stats}</div>}
      </div>

      {seasonChips ? (
        <nav className="pb-seasons" aria-label="Seasons played">
          <span className="pb-seasons-label">Seasons</span>
          <span className="pb-season-grid">
            <span className="pb-season-strip">
              {seasonChips.map((id) => {
                const played = playedSeasons.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className="pb-season"
                    data-active={id === selectedSeason ? "true" : undefined}
                    data-empty={played ? undefined : "true"}
                    aria-current={id === selectedSeason ? "true" : undefined}
                    aria-label={`Season ${id}`}
                    title={played ? `Season ${id}` : `Season ${id}: no games`}
                    onClick={() => onPickSeason(id)}
                  />
                );
              })}
            </span>
            <span className="pb-season-years" aria-hidden="true">
              {seasonChips.map((id, i) => (
                <span key={id}>{i === 0 || id % 5 === 0 || (i === seasonChips.length - 1 && id % 5 > 2) ? id : ""}</span>
              ))}
            </span>
          </span>
          <span className="pb-career">
            {playedSeasons.length} {playedSeasons.length === 1 ? "season" : "seasons"}
            {career && ` · ${career.games.toLocaleString("en-US")} games · since ${career.since}`}
          </span>
          {away && (
            <span className="pb-away" title={lastGameLabel ? `Last game ${lastGameLabel}` : undefined}>
              Away {away} days
            </span>
          )}
        </nav>
      ) : (
        <div className="pb-seasons">
          <Select value={selectedSeason ?? ""} onChange={(e) => onPickSeason(parseInt(e.target.value, 10))}>
            {availableSeasons.map((s) => (
              <option key={s.id} value={s.id}>
                S{s.id}
              </option>
            ))}
          </Select>
        </div>
      )}
    </header>
  );
}
