/**
 * Profile "compare with": the profile player against one other player, over
 * the season's matches already fetched for the Stats tab. Pure helpers.
 */

const lower = (s) => (s || "").toLowerCase();
const isWin = (p) => p?.won === true || p?.won === 1;

/** Each team's side of a match, from `meLower`'s point of view, or null. */
function sides(match, meLower) {
  let mine = null;
  let theirs = null;
  let me = null;
  for (const team of match?.teams || []) {
    const p = (team.players || []).find((x) => lower(x.battleTag) === meLower);
    if (p) { mine = team; me = p; } else theirs = team;
  }
  return mine ? { mine, theirs, me } : null;
}

/**
 * Everyone who shared a game with the player this season, most games first:
 * [{ battleTag, name, race, games, together, against }]. `race` is from their
 * most recent shared game. Feeds the compare picker's suggestions.
 */
export function coPlayers(matches, meTag) {
  const meLower = lower(meTag);
  const byTag = new Map();
  for (const match of matches || []) {
    const s = sides(match, meLower);
    if (!s) continue;
    for (const [team, key] of [[s.mine, "together"], [s.theirs, "against"]]) {
      for (const p of team?.players || []) {
        const tag = lower(p.battleTag);
        if (!tag || tag === meLower) continue;
        let row = byTag.get(tag);
        if (!row) {
          row = { battleTag: p.battleTag, name: p.name, race: p.race, games: 0, together: 0, against: 0 };
          byTag.set(tag, row);
        }
        row.games += 1;
        row[key] += 1;
      }
    }
  }
  return [...byTag.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

const emptySide = () => ({ wins: 0, losses: 0, mmr: 0, matches: [] });

/**
 * The two players' shared games split by side:
 * { together: { wins, losses, mmr, matches }, against: { ... } }.
 * Wins, losses and the summed MMR change are the profile player's.
 */
export function compareWith(matches, meTag, otherTag) {
  const meLower = lower(meTag);
  const otherLower = lower(otherTag);
  const out = { together: emptySide(), against: emptySide() };
  if (!otherLower || otherLower === meLower) return out;

  for (const match of matches || []) {
    const s = sides(match, meLower);
    if (!s) continue;
    const onMine = (s.mine.players || []).some((p) => lower(p.battleTag) === otherLower);
    const onTheirs = !onMine && (s.theirs?.players || []).some((p) => lower(p.battleTag) === otherLower);
    if (!onMine && !onTheirs) continue;
    const side = onMine ? out.together : out.against;
    if (isWin(s.me)) side.wins += 1; else side.losses += 1;
    side.mmr += (s.me.currentMmr || 0) - (s.me.oldMmr || 0);
    side.matches.push(match);
  }
  return out;
}
