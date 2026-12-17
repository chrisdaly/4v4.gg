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
  it("shows the nemesis's record from the player's side, and no career card", () => {
    render(
      <ProfilePreviews
        stats={{ allAllies: [p('Solana', 16, 2)], allNemesis: [p('Odinnsdagr', 8, 2)] }}
        statsLoading={false}
        onOpen={() => {}}
      />
    );
    expect(screen.getByText('16W 2L')).toBeInTheDocument();
    // Odinnsdagr won 8 of their 10 games against the player
    expect(screen.getByText('2W 8L')).toBeInTheDocument();
    // Career and away moved to the banner's season bar
    expect(screen.queryByText(/On W3C since/)).toBeNull();
    expect(screen.queryByText('Veteran')).toBeNull();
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
    // The Mechanics card is the glyph alone: the group list lives on the tab
    expect(document.querySelector('.pv-mech')).toBeNull();
    expect(screen.queryByText(/Open/)).toBeNull();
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

  it('calls the race standard Standard and names a strat by the unit it adds', async () => {
    const { stratName, variationText } = await import('../components/profile/ProfileBuilds');
    expect(stratName({ main: 'hfoo', title: null, stance: 'neutral', path: 'expand' })).toBe('Standard');
    expect(stratName({ main: 'ugho', title: null, stance: 'aggressive', path: '1 base' })).toBe('Ghoul rush');
    expect(stratName({ main: 'ohun', title: null, stance: 'aggressive', path: 'tech' })).toBe('Fast tech');
    expect(stratName({ main: 'echm', title: 'echm', stance: 'neutral', path: 'expand' })).toBe('Chimaeras');
    expect(stratName({ main: 'owyv', title: 'owyv', stance: 'aggressive', path: 'tech' })).toBe('Fast Wind Riders');
    // A rush is an opening: early ghouls into Frost Wyrms is a Frost Wyrm strat, not a Frost Wyrm rush
    expect(stratName({ main: 'ufro', title: 'ufro', stance: 'aggressive', path: '1 base' })).toBe('Frost Wyrms');
    expect(stratName({ main: 'ohun', race: 'o', title: null, stance: 'neutral' }, { withRace: true })).toBe('Orc standard');
    expect(['first:Ofar', 'hero:Hblm', 'unit:hgyr', 'unit:okod', 'skip:hmpr'].map(variationText)).toEqual(['FS first', '+Blood Mage', '+Gyros', '+Kodo', 'No Priests']);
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
