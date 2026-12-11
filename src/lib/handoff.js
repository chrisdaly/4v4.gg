// When one account stops and another starts: the timing evidence for a
// suspected main/smurf pair, from each account's first and last 4v4 game
// of the season.
import { fetchWithCache } from "./cache";
import { gateway } from "./params";

const W3C = "https://website-backend.w3champions.com/api";

const end = (m) => new Date(m.endTime || m.startTime).getTime();
const start = (m) => new Date(m.startTime).getTime();

async function seasonSpan(tag, season) {
  const url = (offset) =>
    `${W3C}/matches/search?playerId=${encodeURIComponent(tag)}&gameMode=4&season=${season}&gateway=${gateway}&pageSize=1&offset=${offset}`;
  const newest = await fetchWithCache(url(0), { cacheKey: `span:new:${tag}:${season}`, ttl: 5 * 60 * 1000 });
  const count = newest?.count || 0;
  if (!count) return null;
  const oldest = count === 1 ? newest : await fetchWithCache(url(count - 1), { cacheKey: `span:old:${tag}:${season}:${count}`, ttl: 60 * 60 * 1000 });
  const first = oldest?.matches?.[0];
  const last = newest?.matches?.[0];
  if (!first || !last) return null;
  return { count, firstStart: start(first), lastEnd: end(last) };
}

/**
 * { a, b, handoff } where a/b are { count, firstStart, lastEnd } (or null
 * when the account has no games this season) and handoff, when the later
 * starter began after the other's last game ended, is
 * { from, to, gapMs }.
 */
export async function getHandoff(tagA, tagB, season) {
  const [a, b] = await Promise.all([seasonSpan(tagA, season), seasonSpan(tagB, season)]);
  let handoff = null;
  if (a && b) {
    const [early, late, earlyTag, lateTag] = a.firstStart <= b.firstStart ? [a, b, tagA, tagB] : [b, a, tagB, tagA];
    if (late.firstStart > early.lastEnd) {
      handoff = { from: earlyTag, to: lateTag, gapMs: late.firstStart - early.lastEnd };
    }
  }
  return { a, b, handoff };
}

/** "74 min", "5 h", "3 days" */
export function formatGap(ms) {
  const min = Math.round(ms / 60000);
  if (min < 120) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}
