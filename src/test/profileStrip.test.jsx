import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProfileStrip, { skillCallout } from '../components/profile/ProfileStrip';
import ProfileBanner from '../components/profile/ProfileBanner';

afterEach(cleanup);

const fourVsFour = (over = {}) => ({ mmr: 1882, wins: 13, losses: 7, solo: null, twos: null, at: null, ...over });

describe('skill callout', () => {
  it('calls out a solo rating 100+ above 4v4, with its season', () => {
    const c = skillCallout(fourVsFour(), { mmr: 2110, games: 10, season: 24 });
    expect(c).toMatchObject({ key: 'solo', label: 'Solo', mmr: 2110, season: 24 });
  });

  it('stays quiet when the gap is under 100', () => {
    expect(skillCallout(fourVsFour(), { mmr: 1950, games: 40 })).toBeNull();
  });

  it('needs 10 games before a 2v2 or AT rating counts', () => {
    expect(skillCallout(fourVsFour({ at: { mmr: 2300, games: 4 } }), null)).toBeNull();
    expect(skillCallout(fourVsFour({ at: { mmr: 2300, games: 12 } }), null)).toMatchObject({ key: 'at' });
  });

  it('picks the strongest of several, and ignores AT when the 4v4 number already is AT', () => {
    const p = fourVsFour({ twos: { mmr: 2050, games: 30 }, at: { mmr: 2200, games: 30 } });
    expect(skillCallout(p, { mmr: 2100, games: 20 })).toMatchObject({ key: 'at' });
    expect(skillCallout({ ...p, arrangedOnly: true }, null)).toMatchObject({ key: 'twos' });
  });
});

describe('profile strip', () => {
  it('shows MMR once with its rank, the record, and a chip per other rating', () => {
    render(
      <ProfileStrip
        playerData={{ mmr: 2536, wins: 546, losses: 521, solo: null, twos: null, at: { mmr: 2175, games: 2 } }}
        ladderStanding={{ playerRank: 1, league: { name: 'Grandmaster', icon: '/x.png' }, leagueDivision: 0 }}
        soloStats={{ mmr: 2378, games: 12 }}
        seasonMmrs={[2305, 2400, 2568, 2536]}
        atPeak={false}
      />
    );
    expect(screen.getByText('2,536', { selector: '.ps-mmr' })).toBeInTheDocument();
    expect(screen.getByText('#1 Grandmaster')).toBeInTheDocument();
    expect(screen.getAllByText('2,536')).toHaveLength(1);
    expect(screen.getByText(/of 1,067/)).toBeInTheDocument();
    expect(document.querySelector('.ps-rt[data-mode="solo"]')).toHaveTextContent('12 games');
    expect(document.querySelector('.ps-rt[data-mode="at"]')).toHaveTextContent('2 games');
    // The 4v4 rating is the big number, not a chip
    expect(document.querySelector('.ps-rt[data-mode="4v4"]')).toBeNull();
    expect(screen.getByRole('img', { name: 'Season range: low 2,305, now 2,536, peak 2,568' })).toBeInTheDocument();
    expect(document.querySelector('[data-callout]')).toBeNull();
  });
});

describe('profile banner', () => {
  const base = {
    playerName: 'Poppy',
    battleTag: 'Poppy#22165',
    profilePic: null,
    isLoading: false,
    mostPlayedRace: 2,
    country: 'SE',
    availableSeasons: [{ id: 23 }, { id: 24 }, { id: 25 }],
    playedSeasons: [24, 25],
    seasonChips: [23, 24, 25],
    selectedSeason: 25,
    onPickSeason: () => {},
  };

  it('links W3C always and the home page only when it is an address', () => {
    const { rerender } = render(<MemoryRouter><ProfileBanner {...base} /></MemoryRouter>);
    expect(screen.getByLabelText('W3Champions profile')).toHaveAttribute('href', 'https://www.w3champions.com/player/Poppy%2322165');
    expect(screen.queryByTitle('Homepage')).toBeNull();
    rerender(<MemoryRouter><ProfileBanner {...base} homePage="4v4.gg" /></MemoryRouter>);
    expect(screen.getByTitle('Homepage')).toHaveAttribute('href', 'https://4v4.gg');
  });

  it('marks unplayed seasons and the selected one', () => {
    render(<MemoryRouter><ProfileBanner {...base} /></MemoryRouter>);
    expect(screen.getByTitle('Season 23: no games')).toHaveAttribute('data-empty', 'true');
    expect(screen.getByTitle('Season 25')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('2 seasons')).toBeInTheDocument();
    expect(screen.queryByText(/viewing/i)).toBeNull();
  });

  it('moves "away" into the season bar and drops "Played" while away or in a game', () => {
    const { rerender } = render(<MemoryRouter><ProfileBanner {...base} lastSeen="99d ago" away={99} career={{ games: 10491, since: 2021 }} /></MemoryRouter>);
    expect(screen.getByText('Away 99 days')).toBeInTheDocument();
    expect(screen.getByText('2 seasons · 10,491 games · since 2021')).toBeInTheDocument();
    expect(screen.queryByText(/Played/)).toBeNull();
    rerender(<MemoryRouter><ProfileBanner {...base} lastSeen="1d ago" inGame /></MemoryRouter>);
    expect(screen.queryByText(/Played/)).toBeNull();
    rerender(<MemoryRouter><ProfileBanner {...base} lastSeen="1d ago" /></MemoryRouter>);
    expect(screen.getByText('Played 1d ago')).toBeInTheDocument();
  });

  it('shows the smurf flag with the issue it came from', () => {
    render(<MemoryRouter><ProfileBanner {...base} smurf={{ week_start: '2026-12-01', issueNo: 11 }} /></MemoryRouter>);
    expect(screen.getByText('Likely smurf').closest('a')).toHaveAttribute('href', '/news?week=2026-12-01');
    expect(screen.getByText('New Blood, No. 11')).toBeInTheDocument();
  });
});

describe('linked accounts', () => {
  const base = {
    playerName: 'Poppy', battleTag: 'Poppy#22165', profilePic: null, isLoading: false, mostPlayedRace: 2,
    availableSeasons: [{ id: 25 }], playedSeasons: [25], seasonChips: [25], selectedSeason: 25, onPickSeason: () => {},
  };

  it('lists confirmed accounts from either side of a pair, linked', () => {
    render(<MemoryRouter><ProfileBanner {...base} linkedAccounts={{ smurfs: ['Alt#1'], mains: ['Main#9'] }} /></MemoryRouter>);
    expect(screen.getByText('Smurfs')).toBeInTheDocument();
    expect(screen.getByText('Main')).toHaveAttribute('href', '/player/Main%239');
    expect(screen.getByText('Alt')).toHaveAttribute('href', '/player/Alt%231');
  });

  it('shows nothing without a confirmed pair', () => {
    render(<MemoryRouter><ProfileBanner {...base} linkedAccounts={{ smurfs: [], mains: [] }} /></MemoryRouter>);
    expect(document.querySelector('.pb-alts')).toBeNull();
  });
});
