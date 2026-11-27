import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Game from '../components/Game';

afterEach(cleanup);

// The phone layout (.game-mobile) is always in the DOM; CSS decides which
// layout shows, so these tests can read it at any viewport.
const player = (name, i, extra = {}) => ({
  battleTag: `${name}#1`,
  name,
  oldMmr: 1500 + i * 10,
  race: 1,
  won: i < 4,
  heroes: [{ icon: 'archmage', name: 'Archmage', level: 5 }],
  heroScore: { heroesKilled: i, itemsObtained: 3, mercsHired: 1, expGained: 1000 + i },
  unitScore: { unitsProduced: 50 + i, unitsKilled: 40 + i, largestArmy: 60 },
  resourceScore: { goldCollected: 20000 + i * 100, lumberCollected: 5000, goldUpkeepLost: 100 * i },
  efficiencyScore: { killRatio: 1 + i / 10, killEfficiency: 2 + i / 10, upkeepRate: i },
  ...extra,
});

const players = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n, i) => player(n, i));
const meta = { matchId: 'm1', mapId: '(4)Ferocity', mapName: 'Ferocity', gameLength: '20:00', startTime: Date.now() };

const renderGame = (props = {}) =>
  render(
    <MemoryRouter>
      <Game
        playerData={players}
        metaData={meta}
        profilePics={{}}
        playerCountries={{}}
        sessionData={{}}
        initialATGroups={{}}
        {...props}
      />
    </MemoryRouter>
  );

describe('Game phone layout', () => {
  it('shows each player\'s heroes with their level', () => {
    const { container } = renderGame();
    const heroes = container.querySelectorAll('.game-mobile .gm-hero');
    expect(heroes).toHaveLength(8);
    expect(heroes[0].querySelector('.gm-hero-level').textContent).toBe('5');
  });

  it('team totals leave out the stats the desktop table excludes', () => {
    const { container } = renderGame();
    const labels = [...container.querySelectorAll('.gm-stat-label')].map((el) => el.textContent);
    expect(labels).not.toContain('itemsObtained');
    expect(labels).not.toContain('mercsHired');
    expect(labels).toContain('Heroes Killed');
  });

  it('the Players view shows one value per player for each stat', () => {
    const { container, getByText } = renderGame();
    fireEvent.click(getByText('Players'));
    const tables = container.querySelectorAll('.gm-pt-team');
    expect(tables).toHaveLength(2);
    const unitsKilled = [...tables[0].querySelectorAll('.gm-pt-row')]
      .find((r) => r.querySelector('.gm-pt-label')?.textContent === 'Units killed');
    expect(unitsKilled.querySelectorAll('.gm-pt-value')).toHaveLength(4);
    // Five-figure gold is shortened so four columns fit
    expect(tables[0].textContent).toMatch(/20\.\dk/);
  });

  it('draws the arranged-team bar between partners, as desktop does', () => {
    // Team 1 renders reversed, so D and C sit next to each other on the left
    const { container } = renderGame({ initialATGroups: { 'd#1': ['C#1'], 'c#1': ['D#1'] } });
    expect(container.querySelectorAll('.game-mobile .gm-at-connector')).toHaveLength(1);
  });

  it('formats MMR with thousands separators', () => {
    const { container } = renderGame({ playerData: players.map((p) => ({ ...p, oldMmr: 2354 })) });
    expect(container.querySelector('.gm-player-mmr .mmr-value').textContent).toBe('2,354');
  });
});
