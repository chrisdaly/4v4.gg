import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StatsPanels, { statRow, GROUP_ROWS } from '../components/profile/StatsPanels';

afterEach(cleanup);

const person = (name, wins, losses) => ({ name, battleTag: `${name}#1`, wins, losses });

describe('stat rows', () => {
  it('grows the bar from 50% toward the side the record falls on', () => {
    expect(statRow({ wins: 16, losses: 3 })).toMatchObject({ pct: 84, good: true, bar: { left: '50%', width: '34%' } });
    expect(statRow({ wins: 1, losses: 9 })).toMatchObject({ pct: 10, good: false, bar: { left: '10%', width: '40%' } });
  });
});

describe('stats panels', () => {
  it('shows three rows a group, links players, and expands on request', () => {
    const many = Array.from({ length: 5 }, (_, i) => person(`Mate${i}`, 5, 1));
    const toggled = [];
    render(
      <MemoryRouter>
        <StatsPanels
          expanded={{}}
          onToggle={(k) => toggled.push(k)}
          panels={[
            { key: 'teammates', title: 'Teammates', groups: [{ key: 'bestAllies', label: 'Win with', tone: 'win', rows: many }] },
            { key: 'maps', title: 'Maps', isMap: true, groups: [{ key: 'bestMaps', label: 'Best', tone: 'win', rows: [{ name: 'Gold Rush', wins: 21, losses: 11 }] }] },
            { key: 'empty', title: 'Opponents', groups: [{ key: 'prey', label: 'Beat', tone: 'win', rows: [] }] },
          ]}
        />
      </MemoryRouter>
    );
    expect(document.querySelectorAll('.spn-panel')).toHaveLength(2);
    expect(screen.getAllByText(/^Mate/)).toHaveLength(GROUP_ROWS);
    expect(screen.getByText('Mate0').closest('a')).toHaveAttribute('href', '/player/Mate0%231');
    expect(screen.getByText('Gold Rush').closest('a')).toBeNull();
    screen.getByText('Show all 5').click();
    expect(toggled).toEqual(['bestAllies']);
  });
});
