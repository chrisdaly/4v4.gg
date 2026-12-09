import { describe, it, expect } from 'vitest';
import { parseDigestSections, parseStatLine, extractHeadline, extractTeaser, parseNewBlood } from '../lib/digestUtils';
import { parseDramaFromText, parseHighlightsFromText, parseWeekTrendFromText, parseMostTalkedAboutFromText } from '../lib/useDigestData';
import { keyNumbers } from '../lib/news/issueRules';
import { quoteOfTheDay } from '../lib/home/quoteOfTheDay';

/**
 * Digests already in the database must keep rendering. There are weekly
 * issues back to March 2026 and dailies before July 2026, written by a
 * generator that no longer runs, and their format is the contract: no
 * headlines on sub-stories, no WEEK_TREND, no MOST_TALKED_ABOUT, no quotes
 * on the spotlight cards. See docs/GRAVEYARD.md.
 */

// The shape a March 2026 issue actually has
const OLD_WEEKLY = [
  'TOPICS: instagram wars, CaSpEND, tower rushes',
  'DRAMA: Instagram Wars | CaSpEND lost it at Mogul over an ignored chat "CaSpEND: he ignore chat" "Mogul: cry more"; Serein and Toast argued about expansions for an hour "Serein: you never expo"',
  'HIGHLIGHTS: GosuXtreme summed up the ladder "GosuXtreme: when u enter 4s u entering a zoo"',
  'BEST_OF_CHAT: "GosuXtreme: when u enter 4s u entering a zoo"',
  'RECAP: A loud week on the ladder, with more shouting than usual.',
  'WINNER: Serein#2103[NE] +180 MMR (40W-20L) WLWWL',
  'LOSER: Toast#1187[ORC] -150 MMR (18W-33L)',
  'HOTSTREAK: Mogul#2211[UD] 9W streak +60 MMR (25W-14L)',
  'POWER_RANKINGS: 1. Serein#2103 +180 MMR (40W-20L); 2. Mogul#2211 +60 MMR (25W-14L)',
  'NEW_BLOOD: Newbie#1234 debuted at 1200 MMR (30 games, 50% WR) first:2026-03-23',
  'MENTIONS: CaSpEND#2318,Mogul#2211,Serein#2103,Toast#1187,GosuXtreme#2101,Newbie#1234',
].join('\n');

const OLD_DAILY = [
  'DRAMA: CaSpEND rage-quit after Mogul went AFK "CaSpEND: 1 lvl harras"',
  'HIGHLIGHTS: Serein won his first six of the day',
  'MENTIONS: CaSpEND#2318,Mogul#2211,Serein#2103',
].join('\n');

describe('old digests keep working', () => {
  it('parses a March 2026 weekly, sections and all', () => {
    const secs = parseDigestSections(OLD_WEEKLY);
    expect(secs.map((s) => s.key)).toEqual([
      'TOPICS', 'DRAMA', 'HIGHLIGHTS', 'BEST_OF_CHAT', 'RECAP',
      'WINNER', 'LOSER', 'HOTSTREAK', 'POWER_RANKINGS', 'NEW_BLOOD', 'MENTIONS',
    ]);
    expect(extractHeadline(OLD_WEEKLY)).toBe('Instagram Wars');
    expect(extractTeaser(OLD_WEEKLY)).toContain('CaSpEND lost it at Mogul');
  });

  it('renders sub-stories that never had a headline', () => {
    const secs = parseDigestSections(OLD_WEEKLY);
    const drama = parseDramaFromText(secs);
    expect(drama).toHaveLength(2);
    expect(drama[0].headline).toBe('Instagram Wars');
    // The second item predates per-item headlines and must still carry its text
    expect(drama[1].headline).toBeUndefined();
    expect(drama[1].summary).toBe('Serein and Toast argued about expansions for an hour');
    expect(drama[1].quotes).toEqual([{ speaker: 'Serein', text: 'you never expo' }]);

    const highlights = parseHighlightsFromText(secs);
    expect(highlights[0].headline).toBeUndefined();
    expect(highlights[0].summary).toBe('GosuXtreme summed up the ladder');
  });

  it('treats the sections added later as absent, not broken', () => {
    const secs = parseDigestSections(OLD_WEEKLY);
    expect(parseWeekTrendFromText(secs)).toBeNull();
    expect(parseMostTalkedAboutFromText(secs)).toBeNull();
    // No stats column on an old row either
    expect(keyNumbers({ weekly: { digest: OLD_WEEKLY } })).toEqual([]);
  });

  it('still reads stat lines with and without a trailing form string', () => {
    const secs = parseDigestSections(OLD_WEEKLY);
    const winner = parseStatLine(secs.find((s) => s.key === 'WINNER').content);
    expect(winner).toMatchObject({ battleTag: 'Serein#2103', race: 'NE', mmrChange: 180, wins: 40, losses: 20, form: 'WLWWL' });
    const loser = parseStatLine(secs.find((s) => s.key === 'LOSER').content);
    expect(loser).toMatchObject({ battleTag: 'Toast#1187', mmrChange: -150, form: '' });
    const hot = parseStatLine(secs.find((s) => s.key === 'HOTSTREAK').content);
    expect(hot).toMatchObject({ streakLen: 9, streakType: 'W' });
  });

  it('still finds a quote in an old daily, which has no BEST_OF_CHAT', () => {
    expect(quoteOfTheDay({ digest: OLD_DAILY })).toMatchObject({
      speaker: 'CaSpEND', text: '1 lvl harras', battleTag: 'CaSpEND#2318',
    });
    const secs = parseDigestSections(OLD_DAILY);
    expect(parseDramaFromText(secs)[0].summary).toBe('CaSpEND rage-quit after Mogul went AFK');
  });
});

describe('every section key the relay writes is registered', () => {
  it('parses each one separately instead of swallowing it into the one before', () => {
    // An unregistered key is not an error: it is absorbed as text into the
    // previous section, which then fails its own parse. SPOTLIGHT_DAILY did
    // exactly that to COLDSTREAK.
    const written = [
      'TOPICS', 'DRAMA', 'HIGHLIGHTS', 'BEST_OF_CHAT', 'RECAP',
      'WEEK_TREND', 'WEEK_TREND_BLURB', 'MOST_TALKED_ABOUT', 'MOST_TALKED_ABOUT_BLURB', 'MOST_TALKED_ABOUT_QUOTES',
      'WINNER', 'LOSER', 'GRINDER', 'HOTSTREAK', 'COLDSTREAK',
      'SPOTLIGHT_DAILY', 'SPOTLIGHT_MMR',
      'HEROSLAYER', 'HEROSLAYER_HEROES', 'HEROSLAYER_TOTAL', 'HEROSLAYER_GAME', 'HEROSLAYER_MAX', 'HEROSLAYER_DISTRIBUTION',
      'STREAK_SPECTRUM', 'POWER_RANKINGS', 'UPSET', 'AT_SPOTLIGHT', 'FEATS', 'NEW_BLOOD', 'MENTIONS',
    ];
    const text = written.map((k) => `${k}: value for ${k}`).join('\n');
    const parsed = parseDigestSections(text);
    expect(parsed.map((s) => s.key)).toEqual(written);
    for (const s of parsed) expect(s.content).toBe(`value for ${s.key}`);
  });
});

describe('a card blurb says what the form actually shows', () => {
  it('only claims a closing streak when the player was on one at the end', async () => {
    const { buildStatBlurb, trailingRun } = await import('../lib/digestUtils');

    // CNYerou's real week: an 8-win run, then a loss, then one win
    const form = 'WLWWLWWWLLWWLWWWWWWWWLW';
    expect(trailingRun(form)).toEqual({ char: 'W', len: 1 });

    const lines = buildStatBlurb({ wins: 17, losses: 6, mmrChange: 239, race: 1, form }, 'green');
    const text = lines.join(' ');
    expect(text).not.toContain('Closed the week on');
    expect(text).toContain('Longest run of the week: 8 straight wins');

    // Someone who really did finish on a run gets the other sentence
    const closer = buildStatBlurb({ wins: 12, losses: 3, mmrChange: 90, race: 2, form: 'WLLWWWWWW' }, 'green');
    expect(closer.join(' ')).toContain('Closed the week on a 6-game win streak');

    expect(trailingRun('')).toEqual({ char: '', len: 0 });
    expect(trailingRun('WWLLL')).toEqual({ char: 'L', len: 3 });
  });
});

/**
 * The real NEW_BLOOD line prod writes for the week of 2026-09-14, after the
 * games floor moved from 10 to 3. Every candidate that week is a returning
 * player, so this also guards the returning path, which the page renders in
 * its own section with the trivial-gap filter applied.
 */
describe("NEW_BLOOD from prod", () => {
  const LINE = "Chemluth#21147 debuted at 1736 MMR (7 games, 71% WR) [returning:2025-09-24] first:2026-09-16; "
    + "nyash#21821 debuted at 1377 MMR (5 games, 40% WR) [returning:2025-05-03] first:2026-09-14; "
    + "redwood#21563 debuted at 1356 MMR (6 games, 50% WR) [returning:2025-08-09] first:2026-09-18; "
    + "Lowell#1735 debuted at 1218 MMR (5 games, 60% WR) [returning:2025-08-01] first:2026-09-20";

  it("reads every player, their MMR, games and return date", () => {
    const players = parseNewBlood(LINE);
    expect(players).toHaveLength(4);
    expect(players[0]).toMatchObject({
      battleTag: "Chemluth#21147", mmr: 1736, games: 7, winPct: 71,
      returning: true, lastActive: "2025-09-24",
    });
    expect(players.every((p) => p.returning)).toBe(true);
    expect(players.map((p) => p.games)).toEqual([7, 5, 6, 5]);
    expect(players.every((p) => p.smurf === false)).toBe(true);
  });

  it("reads a smurf flag at the end of a debut, and only there", () => {
    const players = parseNewBlood(
      "Poppy#22165 debuted at 1863 MMR (16 games, 56% WR) first:2026-12-05 smurf; "
      + "Knuffy#21436 debuted at 1417 MMR (3 games, 33% WR) [returning:2026-01-24] first:2026-12-01"
    );
    expect(players).toHaveLength(2);
    expect(players[0]).toMatchObject({ battleTag: "Poppy#22165", firstDate: "2026-12-05", smurf: true });
    expect(players[1].smurf).toBe(false);
  });
});
