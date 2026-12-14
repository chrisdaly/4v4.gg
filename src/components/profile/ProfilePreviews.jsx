import React from "react";
import { Skeleton } from "../ui";
import TransitionGlyph from "../replay-lab/TransitionGlyph";
import ProfileBuilds from "./ProfileBuilds";
import PlaystyleSheet, { SHEET_MIN_GAMES } from "./PlaystyleSheet";
import { HERO_IMAGES, SHORT_NAMES, getGroupUnits, inferRole } from "../replay-lab/PlaystyleReport";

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
 * The teammates and opponents the preview names, from the Stats tab's season
 * aggregates (each list already sorted by Wilson score). Nobody appears on
 * both ends of the same list.
 */
export function alliesSummary({ allAllies = [], allWorstAllies = [], allNemesis = [], allPrey = [] }) {
  const enough = (p) => p.total >= PREVIEW_MIN_GAMES;
  const bestAlly = allAllies.filter(enough)[0] || null;
  const worstAlly = allWorstAllies.filter((p) => enough(p) && p.battleTag !== bestAlly?.battleTag)[0] || null;
  const nemesis = allNemesis.filter(enough)[0] || null;
  const prey = allPrey.filter((p) => enough(p) && p.battleTag !== nemesis?.battleTag)[0] || null;
  return { bestAlly, worstAlly, nemesis, prey };
}

// W3C's first ladder season (2020). Every timeline starts here so accounts
// are compared on the same axis, not squashed to their own active span.
export const W3C_FIRST_SEASON = 1;

/**
 * Games per season from W3C's first season to the current one, with seasons
 * not played as zeros so a late start or a break reads as one.
 */
export function careerBars(seasonGames, currentSeason) {
  const played = (seasonGames || []).filter((s) => s.games > 0);
  if (played.length === 0) return null;
  const first = Math.min(...played.map((s) => s.season));
  const start = Math.min(W3C_FIRST_SEASON, first);
  const last = Math.max(currentSeason || 0, ...played.map((s) => s.season));
  const bySeason = new Map(played.map((s) => [s.season, s.games]));
  const bars = [];
  let prevYear = null;
  for (let s = start; s <= last; s++) {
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

function Card({ label, extra, onOpen, title, children }) {
  return (
    <button type="button" className="pv-card" onClick={onOpen} title={title}>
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

// Openers under this share are left to "and N more"
const MIN_OPENER_SHARE = 0.03;

function FirstHeroes({ hero }) {
  const all = hero.top || [{ id: hero.id, games: hero.games }];
  const top = all.filter((h, i) => i === 0 || h.games / hero.of >= MIN_OPENER_SHARE);
  // One usual opener: "Runs" below already names it
  if (hero.games / hero.of >= ONE_HERO_SHARE || all.length < 2) return null;
  return (
    <span className="pv-heroes">
      <span className="ps-label ps-label--row">Opens with {hero.distinct} different heroes</span>
      <span className="pv-hero-row" data-many={top.length > 4 ? "true" : undefined}>
        {top.map((h) => {
          const pct = Math.round((h.games / hero.of) * 100);
          return (
            <span key={h.id} className="pv-hero-pick" title={`${heroName(h.id)} first in ${h.games} of ${hero.of}`}>
              {heroImg(h.id) ? <img src={heroImg(h.id)} alt={heroName(h.id)} /> : <span className="pv-hero-txt">{heroName(h.id)}</span>}
              <span>{pct >= 1 ? `${pct}%` : "<1%"}</span>
            </span>
          );
        })}
      </span>
      {hero.distinct > top.length && <span className="pv-hero-more">and {hero.distinct - top.length} more</span>}
    </span>
  );
}

function PlaystyleCard({ playstyle, onOpen }) {
  const s = playstyle?.summary;
  const hero = s?.firstHero;
  // Enough games on the main race: the path and stance map leads the card
  const sheet = s?.sheet?.games >= SHEET_MIN_GAMES ? s.sheet : null;
  return (
    <Card label="Playstyle" onOpen={() => onOpen("playstyle")} title={s ? (sheet ? `Path and stance from ${sheet.race}, ${sheet.games} recent games; builds from ${fmt(s.replayCount)} replays` : `From ${fmt(s.replayCount)} replays`) : undefined}>
      {sheet ? (
        <PlaystyleSheet sheet={sheet} />
      ) : s ? (
        hero && <FirstHeroes hero={hero} />
      ) : (
        <CardStatus playstyle={playstyle} />
      )}
      {s?.builds && <ProfileBuilds builds={s.builds} compact sheet={!!sheet} />}
    </Card>
  );
}

/**
 * The control groups a player uses: each group's share of presses and what is
 * usually in it, and the pair of groups they flick between most.
 */
export function groupsSummary(groupUsage, groupCompositions) {
  // The same count as the Mechanics tab's group list: presses plus assigns, every group used
  const used = (groupUsage || []).filter((g) => g.used + g.assigned > 0);
  const total = used.reduce((t, g) => t + g.used + g.assigned, 0);
  if (total === 0) return null;
  const top = Math.max(...used.map((g) => g.used + g.assigned));
  const groups = [...used]
    .sort((a, b) => (a.group === 0) - (b.group === 0) || a.group - b.group)
    .map((g) => {
      const units = getGroupUnits(groupCompositions?.[String(g.group)] || []);
      return {
        group: g.group,
        share: (g.used + g.assigned) / total,
        bar: (g.used + g.assigned) / top,
        role: inferRole(units),
        units: units.slice(0, 4),
      };
    });
  return { groups };
}

/** How the player's hands work: the control-group fingerprint, their groups and their main loop. */
function MechanicsCard({ playstyle, battleTag, onOpen }) {
  const s = playstyle?.summary;
  const g = s && groupsSummary(s.groupUsage, s.groupCompositions);
  return (
    <Card label="Mechanics" onOpen={() => onOpen("mechanics")} title={s ? `From ${fmt(s.replayCount)} replays` : undefined}>
      {s ? (
        <span className="pv-style pv-style--mech">
          <span className="pv-glyph pv-glyph--lg">
            <TransitionGlyph
              mini
              transitionPairs={s.transitionPairs}
              groupUsage={s.groupUsage}
              groupCompositions={s.groupCompositions}
              segments={s.segments}
              playerName={battleTag}
            />
          </span>
          {g ? (
            <span className="pv-mech">
              {g.groups.map((x) => (
                <span key={x.group} className="pv-mech-group" title={`Group ${x.group}: ${Math.round(x.share * 100)}% of group presses and assigns`}>
                  <span className="pv-mech-key">{x.group}</span>
                  <span className="pv-mech-bar"><span style={{ width: `${Math.round(x.bar * 100)}%` }} /></span>
                  <span className="pv-mech-pct">{Math.round(x.share * 100)}%</span>
                  <span className="pv-mech-role" style={{ color: x.role.color }}>{x.role.label}</span>
                  <span className="pv-mech-units">
                    {x.units.map((u) => (u.img ? <img key={u.id} src={u.img} alt={u.name} title={u.name} /> : <span key={u.id} className="pv-mech-uname">{u.name}</span>))}
                  </span>
                </span>
              ))}
            </span>
          ) : (
            <span className="pv-mech-caption">Which control groups they press, and in what order</span>
          )}
        </span>
      ) : (
        <CardStatus playstyle={playstyle} />
      )}
    </Card>
  );
}

/** Loading, unreachable, or nothing imported yet: shared by both replay cards. */
function CardStatus({ playstyle }) {
  if (playstyle?.failed) return <span className="pv-empty">Could not reach the replay server</span>;
  if (playstyle?.missing) return <span className="pv-empty">No replays read yet. Open the tab to import them.</span>;
  return <Skeleton $w="120px" $h="120px" />;
}

/**
 * The row of small cards between the strip and the tabs: a taste of what the
 * Playstyle, Stats and Activity tabs hold, each opening its tab.
 */
export default function ProfilePreviews({ playstyle, battleTag, stats, statsLoading, seasonGames, currentSeason, lastGameAt, onOpen }) {
  const { bestAlly, worstAlly, nemesis, prey } = alliesSummary(stats || {});
  const career = careerBars(seasonGames, currentSeason);
  const maxGames = career ? Math.max(...career.bars.map((b) => b.games)) : 0;
  const hasPeople = bestAlly || worstAlly || nemesis || prey;
  const away = awayDays(lastGameAt);

  return (
    <section className="pv reveal" style={{ "--delay": "0.085s" }} aria-label="More on this player">
      <PlaystyleCard playstyle={playstyle} onOpen={onOpen} />
      <MechanicsCard playstyle={playstyle} battleTag={battleTag} onOpen={onOpen} />
      <Card label="Allies and rivals" onOpen={() => onOpen("stats")}>
        {statsLoading && !hasPeople ? (
          <span className="pv-people">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} $w="100%" $h="16px" style={{ gridColumn: "1 / -1" }} />)}
          </span>
        ) : hasPeople ? (
          <span className="pv-people">
            {bestAlly && <PersonRow label="Best ally" person={bestAlly} record={`${bestAlly.wins}W ${bestAlly.losses}L`} tone="win" />}
            {worstAlly && <PersonRow label="Worst ally" person={worstAlly} record={`${worstAlly.wins}W ${worstAlly.losses}L`} tone="loss" />}
            {/* Opponent rows count from the opponent's side: their wins are the player's losses */}
            {nemesis && <PersonRow label="Hardest opponent" person={nemesis} record={`${nemesis.losses}W ${nemesis.wins}L`} tone="loss" />}
            {prey && <PersonRow label="Easiest opponent" person={prey} record={`${prey.losses}W ${prey.wins}L`} tone="win" />}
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
                  data-empty={b.games ? undefined : "true"}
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
