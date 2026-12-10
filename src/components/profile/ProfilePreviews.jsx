import React from "react";
import { Skeleton } from "../ui";
import TransitionGlyph from "../replay-lab/TransitionGlyph";
import { HERO_IMAGES, SHORT_NAMES } from "../replay-lab/PlaystyleReport";

// Games together before a teammate or opponent counts in the preview. Lower
// and a 3-0 stranger tops the list.
export const PREVIEW_MIN_GAMES = 8;
// Seasons played before the history card calls someone a veteran
export const VETERAN_SEASONS = 15;
// Days since the last game, any mode, before the history card says the player
// is away. Matches the three-week inactive stretch on the Activity tab.
export const AWAY_DAYS = 21;

/** Whole days since the last game, or null when the player is still active. */
export function awayDays(lastGameAt, now = Date.now()) {
  if (!lastGameAt) return null;
  const days = Math.floor((now - new Date(lastGameAt).getTime()) / 86400000);
  return days >= AWAY_DAYS ? days : null;
}

const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// First season of each calendar year. W3C's seasons endpoint carries no dates,
// so this is read off players' MMR timelines (season 19 opens 2024-09-28,
// season 25 on 2026-06-16).
const SEASON_YEAR_STARTS = [
  [0, 2020],
  [5, 2021],
  [10, 2022],
  [13, 2023],
  [17, 2024],
  [20, 2025],
  [23, 2026],
];

export function seasonYear(season) {
  let year = SEASON_YEAR_STARTS[0][1];
  for (const [s, y] of SEASON_YEAR_STARTS) if (season >= s) year = y;
  return year;
}

const fmt = (n) => n.toLocaleString("en-US");

/**
 * The three teammates and opponents the preview names, from the Stats tab's
 * season aggregates (already sorted by Wilson score).
 */
export function alliesSummary({ allAllies = [], allNemesis = [] }) {
  const enough = (p) => p.total >= PREVIEW_MIN_GAMES;
  const allies = allAllies.filter(enough);
  const bestAlly = allies[0] || null;
  const nemesis = allNemesis.filter(enough)[0] || null;
  const mostWith = allies.reduce((top, p) => (!top || p.total > top.total ? p : top), null);
  return { bestAlly, nemesis, mostWith };
}

/**
 * Games per season from the first season played to the current one, with
 * gaps as zeros so a break reads as a break.
 */
export function careerBars(seasonGames, currentSeason) {
  const played = (seasonGames || []).filter((s) => s.games > 0);
  if (played.length === 0) return null;
  const first = Math.min(...played.map((s) => s.season));
  const last = Math.max(currentSeason || 0, ...played.map((s) => s.season));
  const bySeason = new Map(played.map((s) => [s.season, s.games]));
  const bars = [];
  let prevYear = null;
  for (let s = first; s <= last; s++) {
    const year = seasonYear(s);
    bars.push({ season: s, games: bySeason.get(s) || 0, yearLabel: year !== prevYear ? `'${String(year).slice(2)}` : null });
    prevYear = year;
  }
  return {
    bars,
    since: seasonYear(first),
    seasons: played.length,
    games: played.reduce((n, s) => n + s.games, 0),
  };
}

function Card({ label, extra, onOpen, children }) {
  return (
    <button type="button" className="pv-card" onClick={onOpen}>
      <span className="pv-head">
        <span className="ps-label">{label}</span>
        <span className="pv-head-right">
          {extra}
          <span className="pv-open">Open ›</span>
        </span>
      </span>
      {children}
    </button>
  );
}

function PersonRow({ label, person, record, tone }) {
  return (
    <>
      <span className="ps-label ps-label--row">{label}</span>
      <span className="pv-name">{person.name}</span>
      <span className={`pv-rec pv-rec--${tone}`}>{record}</span>
    </>
  );
}

// One hero opens at least this share of games before the card names just
// that hero. Below it, the spread is the story.
export const ONE_HERO_SHARE = 0.6;

const heroImg = (id) => (HERO_IMAGES[id] ? `/heroes/${HERO_IMAGES[id]}.jpeg` : null);
const heroName = (id) => SHORT_NAMES[id] || id;

function FirstHeroes({ hero }) {
  const top = hero.top || [{ id: hero.id, games: hero.games }];
  if (hero.games / hero.of >= ONE_HERO_SHARE || top.length < 2) {
    return (
      <span className="pv-hero">
        {heroImg(hero.id) && <img src={heroImg(hero.id)} alt="" />}
        <span>
          {heroName(hero.id)} first, {fmt(hero.games)} of {fmt(hero.of)}
        </span>
      </span>
    );
  }
  return (
    <span className="pv-heroes">
      <span className="ps-label ps-label--row">Opens with</span>
      <span className="pv-hero-row">
        {top.map((h) => (
          <span key={h.id} className="pv-hero-pick" title={`${heroName(h.id)} first in ${h.games} of ${hero.of}`}>
            {heroImg(h.id) ? <img src={heroImg(h.id)} alt={heroName(h.id)} /> : <span className="pv-hero-txt">{heroName(h.id)}</span>}
            <span>{Math.round((h.games / hero.of) * 100)}%</span>
          </span>
        ))}
      </span>
      {hero.distinct > top.length && <span className="pv-hero-more">{hero.distinct} different heroes first</span>}
    </span>
  );
}

function PlaystyleCard({ playstyle, battleTag, onOpen }) {
  const s = playstyle?.summary;
  const hero = s?.firstHero;
  return (
    <Card label="Playstyle" onOpen={() => onOpen("playstyle")}>
      {s ? (
        <span className="pv-style">
          <span className="pv-glyph">
            <TransitionGlyph
              mini
              transitionPairs={s.transitionPairs}
              groupUsage={s.groupUsage}
              groupCompositions={s.groupCompositions}
              segments={s.segments}
              playerName={battleTag}
            />
          </span>
          {hero && <FirstHeroes hero={hero} />}
        </span>
      ) : playstyle?.failed ? (
        <span className="pv-empty">Could not reach the replay server</span>
      ) : playstyle?.missing ? (
        <span className="pv-empty">No replays read yet. Open the tab to import them.</span>
      ) : (
        <Skeleton $w="120px" $h="120px" />
      )}
      {s && <span className="pv-foot">from {fmt(s.replayCount)} replays</span>}
    </Card>
  );
}

/**
 * The row of small cards between the strip and the tabs: a taste of what the
 * Playstyle, Stats and Activity tabs hold, each opening its tab.
 */
export default function ProfilePreviews({ playstyle, battleTag, stats, statsLoading, seasonGames, currentSeason, lastGameAt, onOpen }) {
  const { bestAlly, nemesis, mostWith } = alliesSummary(stats || {});
  const career = careerBars(seasonGames, currentSeason);
  const maxGames = career ? Math.max(...career.bars.map((b) => b.games)) : 0;
  const hasPeople = bestAlly || nemesis;
  const away = awayDays(lastGameAt);

  return (
    <section className="pv reveal" style={{ "--delay": "0.085s" }} aria-label="More on this player">
      <PlaystyleCard playstyle={playstyle} battleTag={battleTag} onOpen={onOpen} />
      <Card label="Allies and rivals" onOpen={() => onOpen("stats")}>
        {statsLoading && !hasPeople ? (
          <span className="pv-people">
            {[0, 1, 2].map((i) => <Skeleton key={i} $w="100%" $h="16px" style={{ gridColumn: "1 / -1" }} />)}
          </span>
        ) : hasPeople ? (
          <span className="pv-people">
            {bestAlly && <PersonRow label="Best ally" person={bestAlly} record={`${bestAlly.wins}W ${bestAlly.losses}L`} tone="win" />}
            {nemesis && <PersonRow label="Nemesis" person={nemesis} record={`${nemesis.losses}W ${nemesis.wins}L`} tone="loss" />}
            {mostWith && mostWith !== bestAlly && (
              <PersonRow label="Most with" person={mostWith} record={`${fmt(mostWith.total)} games`} tone="plain" />
            )}
          </span>
        ) : (
          <span className="pv-empty">No one with {PREVIEW_MIN_GAMES}+ games together yet this season</span>
        )}
        <span className="pv-foot">this season, {PREVIEW_MIN_GAMES}+ games together</span>
      </Card>

      <Card
        label={career ? `On W3C since ${career.since}` : "Account history"}
        extra={
          career ? (
            <>
              {away && <span className="pv-badge pv-badge--away" title={`Last game ${fmtDate(lastGameAt)}`}>Away {away} days</span>}
              {career.seasons >= VETERAN_SEASONS && <span className="pv-badge">Veteran</span>}
            </>
          ) : null
        }
        onOpen={() => onOpen("activity")}
      >
        {career ? (
          <>
            <span
              className="pv-bars"
              role="img"
              aria-label={`Games per season, season ${career.bars[0].season} to ${career.bars[career.bars.length - 1].season}`}
            >
              {career.bars.map((b) => (
                <span
                  key={b.season}
                  title={`Season ${b.season}: ${fmt(b.games)} games`}
                  data-current={b.season === currentSeason ? (away ? "away" : "true") : undefined}
                  style={{ height: b.games ? `${Math.max(4, (b.games / maxGames) * 100)}%` : "1px" }}
                />
              ))}
            </span>
            <span className="pv-years" aria-hidden="true">
              {career.bars.map((b) => <span key={b.season}>{b.yearLabel}</span>)}
            </span>
            <span className="pv-foot">
              {career.seasons} {career.seasons === 1 ? "season" : "seasons"} · {fmt(career.games)} games
              {away && ` · last game ${fmtDate(lastGameAt)}`}
            </span>
          </>
        ) : (
          <Skeleton $w="100%" $h="64px" />
        )}
      </Card>
    </section>
  );
}
