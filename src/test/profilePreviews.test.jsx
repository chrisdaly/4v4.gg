import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import ProfilePreviews, { alliesSummary, careerBars, seasonYear } from '../components/profile/ProfilePreviews';

afterEach(cleanup);

const p = (name, wins, losses) => ({ battleTag: `${name}#1`, name, wins, losses, total: wins + losses });

describe('allies summary', () => {
  it('needs 8 games together, and never names one player at both ends', () => {
    const allAllies = [p('Lucky', 3, 0), p('Solana', 16, 2)];
    const allWorstAllies = [p('Solana', 16, 2), p('Anchor', 2, 9)];
    const allNemesis = [p('Stranger', 4, 0), p('Odinnsdagr', 8, 2)];
    const allPrey = [p('Odinnsdagr', 8, 2), p('Victim', 1, 10)];
    const s = alliesSummary({ allAllies, allWorstAllies, allNemesis, allPrey });
    expect(s.bestAlly.name).toBe('Solana');
    expect(s.worstAlly.name).toBe('Anchor');
    expect(s.nemesis.name).toBe('Odinnsdagr');
    expect(s.prey.name).toBe('Victim');
  });
});

describe('career bars', () => {
  it("runs from W3C's first season to the current one, with unplayed seasons as zeros", () => {
    const c = careerBars([{ season: 22, games: 30 }, { season: 24, games: 10 }, { season: 23, games: 0 }], 25);
    expect(c.bars[0].season).toBe(1);
    expect(c.bars.slice(-4).map((b) => b.games)).toEqual([30, 0, 10, 0]);
    expect(c.bars.slice(0, 21).every((b) => b.games === 0)).toBe(true);
    expect(c).toMatchObject({ since: 2025, seasons: 2, games: 40 });
    expect(c.bars.filter((b) => b.yearLabel).map((b) => b.yearLabel)).toEqual(["'20", "'21", "'22", "'23", "'24", "'25", "'26"]);
  });

  it('maps seasons to the year they opened', () => {
    expect(seasonYear(1)).toBe(2020);
    expect(seasonYear(19)).toBe(2024);
    expect(seasonYear(25)).toBe(2026);
  });
});

describe('previews row', () => {
  it("shows the nemesis's record from the player's side and the career totals", () => {
    render(
      <ProfilePreviews
        stats={{ allAllies: [p('Solana', 16, 2)], allNemesis: [p('Odinnsdagr', 8, 2)] }}
        statsLoading={false}
        seasonGames={[{ season: 2, games: 900 }, { season: 25, games: 100 }]}
        currentSeason={25}
        onOpen={() => {}}
      />
    );
    expect(screen.getByText('16W 2L')).toBeInTheDocument();
    // Odinnsdagr won 8 of their 10 games against the player
    expect(screen.getByText('2W 8L')).toBeInTheDocument();
    expect(screen.getByText('On W3C since 2020')).toBeInTheDocument();
    expect(screen.getByText('2 seasons · 1,000 games')).toBeInTheDocument();
  });
});

describe('first heroes', () => {
  const base = { stats: {}, statsLoading: false, seasonGames: [], currentSeason: 25, onOpen: () => {}, battleTag: 'X#1' };
  const summary = (firstHero) => ({ summary: { replayCount: 300, segments: { apm: [0.6], hotkey: [] }, groupUsage: [], transitionPairs: [], groupCompositions: {}, firstHero } });

  it('leaves one usual opener to the Runs row', () => {
    render(<ProfilePreviews {...base} playstyle={summary({ id: 'Udea', games: 300, of: 300, top: [{ id: 'Udea', games: 300 }], distinct: 1 })} />);
    expect(screen.queryByText(/first, 300 of 300/)).not.toBeInTheDocument();
    expect(screen.queryByText(/different heroes/)).not.toBeInTheDocument();
  });

  it('shows the spread when no hero does', () => {
    const top = [{ id: 'Hamg', games: 65 }, { id: 'Udea', games: 50 }, { id: 'Obla', games: 40 }, { id: 'Ekee', games: 30 }];
    render(<ProfilePreviews {...base} playstyle={summary({ id: 'Hamg', games: 65, of: 299, top, distinct: 14 })} />);
    expect(screen.getByText('Opens with 14 different heroes')).toBeInTheDocument();
    expect(screen.getByTitle('AM first in 65 of 299')).toHaveTextContent('22%');
    expect(screen.getByText('and 10 more')).toBeInTheDocument();
  });
});

describe('away', () => {
  it('counts days from the last game, from three weeks', async () => {
    const { awayDays } = await import('../components/profile/ProfilePreviews');
    const now = new Date('2026-12-10T12:00:00Z').getTime();
    expect(awayDays('2026-09-06T20:00:00Z', now)).toBe(94);
    expect(awayDays('2026-11-25T12:00:00Z', now)).toBeNull();
    expect(awayDays(null, now)).toBeNull();
  });

  it('says so on the career card and dates the last game', () => {
    render(
      <ProfilePreviews
        stats={{}}
        statsLoading={false}
        seasonGames={[{ season: 24, games: 500 }, { season: 25, games: 300 }]}
        currentSeason={25}
        lastGameAt={new Date(Date.now() - 95 * 86400000).toISOString()}
        onOpen={() => {}}
      />
    );
    expect(screen.getByText('Away 95 days')).toBeInTheDocument();
    expect(screen.getByText(/last game/)).toBeInTheDocument();
    expect(document.querySelector('[data-current="away"]')).not.toBeNull();
  });
});

describe('playstyle and mechanics cards', () => {
  const base = { stats: {}, statsLoading: false, seasonGames: [], currentSeason: 25, battleTag: 'X#1' };
  const playstyle = { summary: { replayCount: 300, segments: { apm: [0.6], hotkey: [] }, groupUsage: [], transitionPairs: [], groupCompositions: {} } };

  it('opens the Playstyle and Mechanics tabs from their own cards', () => {
    const opened = [];
    render(<ProfilePreviews {...base} playstyle={playstyle} onOpen={(t) => opened.push(t)} />);
    screen.getByRole('button', { name: /^Mechanics/ }).click();
    screen.getByRole('button', { name: /^Playstyle/ }).click();
    expect(opened).toEqual(['mechanics', 'playstyle']);
    expect(screen.getByText('Which control groups they press, and in what order')).toBeInTheDocument();
  });
});

describe('strat lines', () => {
  it('names each strat, leads with its heroes and tiers a pocket strat', async () => {
    const { StratLines } = await import('../components/profile/ProfileBuilds');
    const strats = [
      { main: 'earc', games: 11, of: 34, tier: 'go', stance: 'defensive', heroes: [{ ids: ['Ekee'], games: 7 }], maps: [], units: [{ id: 'earc', usual: 20, games: 11 }] },
      { main: 'esen', games: 5, of: 34, tier: 'pocket', stance: 'aggressive', heroes: [{ ids: ['Emoo'], games: 2 }], maps: [{ name: 'Murgul Oasis', games: 3 }], units: [{ id: 'esen', usual: 13, games: 5 }] },
    ];
    render(<StratLines strats={strats} />);
    expect(screen.getByText('Mass Archers')).toBeInTheDocument();
    expect(screen.getByText('Huntress rush')).toBeInTheDocument();
    expect(screen.getByText('Pocket')).toBeInTheDocument();
    expect(screen.getByAltText('Priestess')).toBeInTheDocument();
    expect(screen.getByTitle('Archers: usually 20, in 11 of 11 games')).toBeInTheDocument();
  });
});

describe('strat names', () => {
  it('calls aggression on one base a rush and off a fast tech a fast build', async () => {
    const { stratName } = await import('../components/profile/ProfileBuilds');
    expect(stratName({ main: 'esen', stance: 'aggressive', path: '1 base' })).toBe('Huntress rush');
    expect(stratName({ main: 'owyv', stance: 'aggressive', path: 'tech' })).toBe('Fast Wind Riders');
    expect(stratName({ main: 'earc', stance: 'defensive', path: 'expand' })).toBe('Mass Archers');
  });
});

describe('expands row', () => {
  it('needs ten games with build timings and uses their share', async () => {
    const { default: ProfileBuilds } = await import('../components/profile/ProfileBuilds');
    const base = { of: 255, heroPairs: [], units: [], expands: 115 };
    const { rerender } = render(<ProfileBuilds builds={{ ...base, timings: { games: 1, expandShare: 0 } }} />);
    expect(screen.queryByText('Expands')).not.toBeInTheDocument();
    rerender(<ProfileBuilds builds={{ ...base, timings: { games: 40, expandShare: 0.1, expand: 300 } }} />);
    expect(screen.getByText(/by 8:00 in 10% of games/)).toBeInTheDocument();
  });
});
