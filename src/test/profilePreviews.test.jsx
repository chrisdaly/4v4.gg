import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import ProfilePreviews, { alliesSummary, careerBars, seasonYear } from '../components/profile/ProfilePreviews';

afterEach(cleanup);

const p = (name, wins, losses) => ({ battleTag: `${name}#1`, name, wins, losses, total: wins + losses });

describe('allies summary', () => {
  it('needs 8 games together, and names the most-played ally separately', () => {
    const allAllies = [p('Lucky', 3, 0), p('Solana', 16, 2), p('element', 40, 40)];
    const allNemesis = [p('Stranger', 4, 0), p('Odinnsdagr', 8, 2)];
    const s = alliesSummary({ allAllies, allNemesis });
    expect(s.bestAlly.name).toBe('Solana');
    expect(s.nemesis.name).toBe('Odinnsdagr');
    expect(s.mostWith.name).toBe('element');
  });
});

describe('career bars', () => {
  it('runs from the first season to the current one, with gaps as zeros', () => {
    const c = careerBars([{ season: 22, games: 30 }, { season: 24, games: 10 }, { season: 23, games: 0 }], 25);
    expect(c.bars.map((b) => b.games)).toEqual([30, 0, 10, 0]);
    expect(c).toMatchObject({ since: 2025, seasons: 2, games: 40 });
    expect(c.bars.map((b) => b.yearLabel)).toEqual(["'25", "'26", null, null]);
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
