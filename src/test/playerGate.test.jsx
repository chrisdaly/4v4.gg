import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route } from 'react-router-dom';

vi.mock('../lib/api', () => ({
  searchPlayersByName: vi.fn(),
  playerExists: vi.fn(),
}));
import { searchPlayersByName, playerExists } from '../lib/api';
import PlayerGate from '../components/profile/PlayerGate';

const BONG = [
  { battleTag: 'Bongzilla#11662', name: 'Bongzilla', seasons: [10] },
  { battleTag: 'bongzilla#21528', name: 'bongzilla', seasons: [25, 24, 20] },
];

function renderAt(path) {
  let loc;
  render(
    <MemoryRouter initialEntries={[path]}>
      <PlayerGate><div>PROFILE</div></PlayerGate>
      <Route path="*" render={({ location }) => { loc = location; return null; }} />
    </MemoryRouter>,
  );
  return () => loc;
}

describe('PlayerGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    playerExists.mockResolvedValue(true);
  });

  it('redirects a bare name with one exact match to its battletag', async () => {
    searchPlayersByName.mockResolvedValue([BONG[1], { battleTag: 'bongzillas#1', name: 'bongzillas', seasons: [] }]);
    const loc = renderAt('/player/bongzilla?season=24');
    await waitFor(() => expect(loc().pathname).toBe('/player/bongzilla%2321528'));
    expect(loc().search).toBe('?season=24');
  });

  it('lists accounts when several share the name', async () => {
    searchPlayersByName.mockResolvedValue(BONG);
    renderAt('/player/bongzilla');
    expect(await screen.findByText('2 W3C accounts are called bongzilla.')).toBeInTheDocument();
    expect(screen.getByText('#21528').closest('a')).toHaveAttribute('href', '/player/bongzilla%2321528');
    expect(screen.getByText('S20 · S24 · S25')).toBeInTheDocument();
    // most recent account leads and is marked as the likely one
    const rows = screen.getAllByRole('link').filter((a) => a.className.includes('pg-row'));
    expect(rows[0]).toHaveAttribute('href', '/player/bongzilla%2321528');
    expect(rows[0].className).toContain('pg-row--likely');
  });

  it('says not found for a name W3C does not know', async () => {
    searchPlayersByName.mockResolvedValue([]);
    renderAt('/player/zzqx');
    expect(await screen.findByText('Player not found')).toBeInTheDocument();
  });

  it('renders the profile for a known battletag', async () => {
    playerExists.mockResolvedValue(true);
    renderAt('/player/bongzilla%2321528');
    expect(screen.getByText('PROFILE')).toBeInTheDocument();
    await waitFor(() => expect(playerExists).toHaveBeenCalledWith('bongzilla#21528'));
    expect(screen.getByText('PROFILE')).toBeInTheDocument();
  });

  it('swaps to not found when the battletag 404s, suggesting same-name accounts', async () => {
    playerExists.mockResolvedValue(false);
    searchPlayersByName.mockResolvedValue(BONG);
    renderAt('/player/bongzilla%2399999');
    expect(await screen.findByText('Player not found')).toBeInTheDocument();
    expect(screen.getByText('#11662')).toBeInTheDocument();
  });
});

describe('scouting', () => {
  it('shows the name while the search runs', () => {
    searchPlayersByName.mockReturnValue(new Promise(() => {}));
    renderAt('/player/bongzilla');
    expect(screen.getByText(/Scouting for/)).toBeInTheDocument();
  });
});
