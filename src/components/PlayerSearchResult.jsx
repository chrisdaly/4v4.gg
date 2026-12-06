import React from "react";
import { CountryFlag } from "./ui";

/**
 * One row in a player-search dropdown (navbar, Replay Lab scout, profile
 * compare): avatar with a race-icon fallback and country flag, name and
 * #tag, a meta line, and an optional right-hand value. Wrap rows in
 * `.navbar-search-dropdown`; styles live in Navbar.css.
 *
 * raceIcon is an image URL, since callers map race ids through different
 * tables. meta and right are nodes.
 */
export default function PlayerSearchResult({
  battleTag, avatarUrl, country, raceIcon, meta, right, active, ...rest
}) {
  const [name, hashNum] = (battleTag || "").split("#");
  return (
    <button
      type="button"
      className="navbar-search-result"
      data-active={active ? "true" : undefined}
      {...rest}
    >
      <span className="navbar-search-avatar-wrap">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="navbar-search-avatar" />
        ) : raceIcon ? (
          <img src={raceIcon} alt="" className="navbar-search-avatar race-fallback" />
        ) : (
          <span className="navbar-search-avatar placeholder" />
        )}
        {country && (
          <span className="navbar-search-flag">
            <CountryFlag name={country.toLowerCase()} style={{ width: 12, height: 9 }} />
          </span>
        )}
      </span>
      {raceIcon && avatarUrl && <img src={raceIcon} alt="" className="navbar-search-race" />}
      <span className="navbar-search-info">
        <span className="navbar-search-name-row">
          <span className="navbar-search-name">{name}</span>
          {hashNum && <span className="navbar-search-tag">#{hashNum}</span>}
        </span>
        {meta != null && <span className="navbar-search-meta">{meta}</span>}
      </span>
      {right != null && <span className="navbar-search-mmr">{right}</span>}
    </button>
  );
}
