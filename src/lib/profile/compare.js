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
 * [{ battleTag, name, games }]. Feeds the compare picker's suggestions.
 */
export function coPlayers(matches, meTag) {
  const meLower = lower(meTag);
  const byTag = new Map();
  for (const match of matches || []) {
    for (const team of match?.teams || []) {
      for (const p of team.players || []) {
        const key = lower(p.battleTag);
        if (!key || key === meLower) continue;
        const row = byTag.get(key) || { battleTag: p.battleTag, name: p.name, games: 0 };
        row.games += 1;
        byTag.set(key, row);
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
