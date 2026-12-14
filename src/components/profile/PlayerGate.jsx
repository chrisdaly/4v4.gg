import React, { useEffect, useState } from "react";
import { Link, useHistory, useLocation } from "react-router-dom";
import { PageNav } from "../ui";
import { searchPlayersByName, playerExists } from "../../lib/api";
import { season as currentSeason } from "../../lib/params";

const tagFromPath = (pathname) => decodeURIComponent(pathname.split("/").filter(Boolean).slice(-1)[0] || "");
/** Newest season first; accounts that played most recently lead the list. */
export function sortAccounts(rows) {
  return rows.slice().sort((a, b) => (b.seasons[0] || 0) - (a.seasons[0] || 0));
}

const UnitQuote = ({ text, who }) => (
  <p className="pg-line"><q>{text}</q> <span className="pg-who">{who}</span></p>
);

/** Searching: the same splash frame the result lands in, so nothing jumps. */
function Scouting({ name }) {
  return (
    <div className="pg-splash" aria-busy="true">
      <div className="pg-hero pg-fade">
        <div>
          <UnitQuote text="Work, work." who="Peon" />
          <h1 className="pg-title">Scouting for <span className="pg-name">{name}</span></h1>
        </div>
      </div>
    </div>
  );
}

function SeasonStrip({ seasons, last }) {
  const played = new Set(seasons);
  return (
    <span className="pg-strip" aria-hidden="true">
      {Array.from({ length: last }, (_, i) => <i key={i} data-on={played.has(i + 1) || undefined} />)}
    </span>
  );
}

function AccountList({ rows, search }) {
  const last = Math.max(currentSeason || 0, ...rows.map((r) => r.seasons[0] || 0));
  return (
    <ul className="pg-list pg-fade">
      {rows.map((c, i) => (
        <li key={c.battleTag}>
          <Link to={profileUrl(c.battleTag, search)} className={`pg-row${i === 0 && c.seasons.length ? " pg-row--likely" : ""}`}>
            <span className="pg-name">{c.name}</span>
            <span className="pg-tag">#{c.battleTag.split("#")[1]}</span>
            <SeasonStrip seasons={c.seasons} last={last} />
            <span className="pg-seasons">
              {c.seasons.length ? c.seasons.slice().reverse().map((s) => `S${s}`).join(" · ") : "No ladder seasons"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// The searching frame stays up at least this long, so a fast lookup does not
// flash it and the next state has time to fade in.
export const SEARCH_HOLD_MS = 700;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const profileUrl = (battleTag, search = "") => `/player/${encodeURIComponent(battleTag)}${search}`;

/**
 * Sits in front of the profile so a bad URL never renders an empty profile.
 *
 * - "/player/name" (no #number): one account with that exact name redirects
 *   to it; several show a pick list; none shows not found.
 * - "/player/name#1234": the profile renders straight away while W3C is asked
 *   whether the tag exists, and swaps to not found on a 404.
 */
export default function PlayerGate({ children }) {
  const location = useLocation();
  const history = useHistory();
  const tag = tagFromPath(location.pathname);
  const name = tag.split("#")[0];
  const hasNumber = tag.includes("#");
  // checking | ok | missing | choose
  const [status, setStatus] = useState(hasNumber ? "ok" : "checking");
  const [candidates, setCandidates] = useState([]);

  useEffect(() => {
    let cancelled = false;
    const suggest = async () => {
      const rows = await searchPlayersByName(name).catch(() => []);
      if (cancelled) return null;
      const exact = rows.filter((r) => r.name.toLowerCase() === name.toLowerCase());
      return exact.length ? exact : rows;
    };

    if (hasNumber) {
      setStatus("ok");
      playerExists(tag).then(async (exists) => {
        if (cancelled || exists !== false) return;
        const rows = await suggest();
        if (!rows) return;
        setCandidates(rows);
        setStatus("missing");
      });
    } else {
      setStatus("checking");
      Promise.all([suggest(), wait(SEARCH_HOLD_MS)]).then(([rows]) => {
        if (!rows) return;
        const exact = rows.filter((r) => r.name.toLowerCase() === name.toLowerCase());
        if (exact.length === 1) {
          history.replace(profileUrl(exact[0].battleTag, location.search));
          return;
        }
        setCandidates(rows);
        setStatus(exact.length > 1 ? "choose" : "missing");
      });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag]);

  if (status === "ok") return children;
  if (status === "checking") return <Scouting name={name} />;

  const rows = sortAccounts(candidates);

  if (status === "choose") {
    return (
      <div className="pg-splash">
        <PageNav backTo="/ladder" backLabel="Ladder" />
        <div className="pg-hero pg-fade">
          <img className="pg-portrait pg-portrait--sm" src="/heroes/shadowhunter.jpeg" alt="" />
          <div>
            <UnitQuote text="Who do you voodoo, bwoy?" who="Shadow Hunter" />
            <h1 className="pg-title">Which <span className="pg-name">{name}</span>?</h1>
            <p className="pg-sub">{rows.length} W3C accounts are called {name}.</p>
          </div>
        </div>
        <AccountList rows={rows} search={location.search} />
      </div>
    );
  }

  return (
    <div className="pg-splash pg-splash--missing">
      <PageNav backTo="/ladder" backLabel="Ladder" />
      <div className="pg-hero pg-fade">
        <img className="pg-portrait" src="/heroes/demonhunter.jpeg" alt="" />
        <div>
          <UnitQuote text="I'm blind, not deaf." who="Demon Hunter" />
          <h1 className="pg-title">Player not found</h1>
          <p className="pg-sub">
            Even he can't find <span className="pg-name">{hasNumber ? tag : name}</span> on W3C.
            {rows.length > 0 && " Did you mean:"}
          </p>
        </div>
      </div>
      {rows.length > 0 && <AccountList rows={rows} search={location.search} />}
    </div>
  );
}
