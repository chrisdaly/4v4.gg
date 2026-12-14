import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// The page only talks to the relay; the ladder typeahead and profile lookups
// are best-effort extras that would otherwise hit the W3C API
vi.mock('../lib/api', () => ({
  searchLadder: vi.fn(async () => []),
  getPlayerProfile: vi.fn(async () => ({})),
}));
vi.mock('../lib/profileCache', () => ({
  getCachedProfile: () => null,
  fetchAndCacheProfile: async () => ({ pic: null, country: null }),
}));

const fetchCalls = [];
let relayPayload = { results: [], total: 0 };
let contextPayload = [];
global.fetch = vi.fn(async (url) => {
  const href = String(url);
  fetchCalls.push(href);
  return { ok: true, json: async () => (href.includes('/messages/search/context') ? contextPayload : relayPayload) };
});

import ChatArchiveSearch, { buildResultItems } from '../components/chat/ChatArchiveSearch';
import { queryFromSearch } from '../pages/ChatSearch';

describe('the retired /search route', () => {
  it('forwards the words an old link asked for', () => {
    expect(queryFromSearch('')).toBe('');
    expect(queryFromSearch('?q=hola&since=30d')).toBe('hola');
    expect(queryFromSearch('?player=Moon%232356')).toBe('Moon#2356');
    expect(queryFromSearch('?q=Moon&qmode=player&qsince=30d')).toBe('Moon');
  });
});

describe('chat search results', () => {
  const rows = [
    { id: 9, battle_tag: 'Moon#2356', user_name: 'Moon', message: 'gg', received_at: '2026-09-27 10:00:00' },
    { id: 8, battle_tag: 'Moon#2356', user_name: 'Moon', message: 'wp', received_at: '2026-09-27 09:58:00' },
    // same author, but an hour earlier: its own group
    { id: 7, battle_tag: 'Moon#2356', user_name: 'Moon', message: 'anyone up', received_at: '2026-09-27 08:30:00' },
    { id: 6, battle_tag: 'Grubby#1', user_name: 'Grubby', message: 'me', received_at: '2026-09-27 08:29:00' },
  ];

  it('groups consecutive lines from one author when they are close in time', () => {
    const groups = buildResultItems(rows).filter((i) => i.type === 'group');
    expect(groups.map((g) => g.group.lines.map((l) => l.text))).toEqual([
      ['gg', 'wp'],
      ['anyone up'],
      ['me'],
    ]);
    expect(groups[0].group.author).toMatchObject({ battleTag: 'Moon#2356', userName: 'Moon' });
  });

  it('keeps the relay ids and cursors on each line so a hit can link into /chat', () => {
    const [first] = buildResultItems(rows).filter((i) => i.type === 'group');
    expect(first.group.lines[0]).toMatchObject({ msgId: 9, receivedAt: '2026-09-27 10:00:00' });
  });

  it('opens a day divider per calendar day', () => {
    const items = buildResultItems([
      ...rows,
      { id: 5, battle_tag: 'Moon#2356', user_name: 'Moon', message: 'last week', received_at: '2026-09-20 12:00:00' },
    ]);
    expect(items.filter((i) => i.type === 'day')).toHaveLength(2);
    expect(items[0].type).toBe('day');
  });
});

describe('chat archive search', () => {
  beforeEach(() => {
    fetchCalls.length = 0;
    global.fetch.mockClear();
    relayPayload = {
      query: 'gg', player: null, since: '7d', windowHours: 168, offset: 0, limit: 50,
      total: 2,
      results: [
        { id: '6ab81', user_name: 'Moon', clan_tag: '', message: 'gg wp', battle_tag: 'Moon#2356', sent_at: '2026-09-26T19:40:57Z', received_at: '2026-09-26 19:40:57' },
        { id: '6ab80', user_name: 'Grubby', clan_tag: '', message: 'NOT GG YET', battle_tag: 'Grubby#1', sent_at: '2026-09-26T18:44:13Z', received_at: '2026-09-26 18:44:13' },
      ],
    };
  });
  afterEach(cleanup);

  const renderSearch = (props = {}) =>
    render(
      <MemoryRouter initialEntries={['/chat']}>
        <ChatArchiveSearch query="gg" {...props} />
      </MemoryRouter>
    );
  const searchCalls = () => fetchCalls.filter((u) => u.includes('/api/chat/search?'));

  it('searches the last 24h without the admin key, and offers no wider window', async () => {
    renderSearch();
    await screen.findByText(/2 lines/);
    const [url] = searchCalls();
    expect(url).toContain('since=24h');
    expect(url).toContain('q=gg');
    expect(url).toContain('fields=all');
    const [, init] = global.fetch.mock.calls.find((c) => String(c[0]).includes('/api/chat/search?'));
    expect(init?.headers).toBeUndefined();
    expect(screen.queryByRole('button', { name: '7 days' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'All time' })).toBeNull();
    expect(screen.getByText(/2 lines for "gg"/)).toHaveTextContent('last 24h');
    // no whole-archive count for a visitor
    expect(searchCalls()).toHaveLength(1);
  });

  it('gives an admin every window, sending the key with the wider ones', async () => {
    renderSearch({ isAdmin: true, adminKey: 'secret' });
    await screen.findByText(/2 lines/);
    expect(searchCalls()[0]).toContain('since=7d');
    const call = global.fetch.mock.calls.find((c) => String(c[0]).includes('since=7d'));
    expect(call[1].headers).toEqual({ 'X-API-Key': 'secret' });
    fetchCalls.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'All time' }));
    await waitFor(() => expect(searchCalls().some((u) => u.includes('since=all'))).toBe(true));
  });

  it('renders every hit as a transcript row and highlights the query', async () => {
    renderSearch();
    await screen.findByText(/2 lines/);
    expect(document.querySelectorAll('[data-variant="transcript"]')).toHaveLength(2);
    expect(document.querySelector('mark')).toHaveTextContent('gg');
  });

  it('asks nothing for a single letter', async () => {
    renderSearch({ query: 'g' });
    expect(screen.getByText(/at least two letters/)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 400));
    expect(searchCalls()).toHaveLength(0);
  });

  it('tells the panel when a hit is followed into the stream', async () => {
    const onNavigate = vi.fn();
    renderSearch({ onNavigate });
    await screen.findByText(/2 lines/);
    const link = document.querySelector('[data-archive-search] a[href^="/chat?m="]');
    expect(link.getAttribute('href')).toBe('/chat?m=6ab81&at=2026-09-26%2019%3A40%3A57&hl=gg');
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalled();
  });

  it('opens the minutes around a hit in place, and closes them again', async () => {
    contextPayload = [
      { id: '6ab7f', user_name: 'Anica', message: 'gj meta', battle_tag: 'Anica#11244', received_at: '2026-09-26 19:39:55' },
      { id: '6ab81', user_name: 'Moon', message: 'gg wp', battle_tag: 'Moon#2356', received_at: '2026-09-26 19:40:57' },
      { id: '6ab82', user_name: 'Anica', message: 'rematch?', battle_tag: 'Anica#11244', received_at: '2026-09-26 19:41:30' },
    ];
    renderSearch();
    await screen.findByText(/2 lines/);

    fireEvent.click(screen.getAllByRole('button', { name: 'context' })[0]);
    const drawer = await waitFor(() => {
      const el = document.querySelector('[data-context-drawer]');
      expect(el).toBeTruthy();
      return el;
    });
    expect(fetchCalls.some((u) => u.includes('/messages/search/context') && u.includes('padding=3'))).toBe(true);
    await waitFor(() => expect(within(drawer).getByText('rematch?')).toBeTruthy());
    expect(screen.getByText(/2 lines/)).toBeTruthy();
    expect(within(drawer).getByRole('link', { name: /open in chat/i }).getAttribute('href'))
      .toBe('/chat?m=6ab81&at=2026-09-26%2019%3A40%3A57&hl=gg');

    fireEvent.click(within(drawer).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(document.querySelector('[data-context-drawer]')).toBeNull());
  });

  it('extends the drawer earlier and later from its own edges', async () => {
    const around = [
      { id: 'b1', user_name: 'Anica', message: 'gj meta', battle_tag: 'Anica#11244', received_at: '2026-09-26 19:39:55' },
      { id: '6ab81', user_name: 'Moon', message: 'gg wp', battle_tag: 'Moon#2356', received_at: '2026-09-26 19:40:57' },
      { id: 'b3', user_name: 'Anica', message: 'rematch?', battle_tag: 'Anica#11244', received_at: '2026-09-26 19:41:30' },
    ];
    contextPayload = around;
    renderSearch();
    await screen.findByText(/2 lines/);
    fireEvent.click(screen.getAllByRole('button', { name: 'context' })[0]);
    const drawer = await waitFor(() => {
      const el = document.querySelector('[data-context-drawer]');
      expect(within(el).getByText('rematch?')).toBeTruthy();
      return el;
    });

    contextPayload = [
      { id: 'a0', user_name: 'Moon', message: 'who is hosting', battle_tag: 'Moon#2356', received_at: '2026-09-26 19:20:00' },
      ...around,
    ];
    fireEvent.click(within(drawer).getByRole('button', { name: /earlier/ }));
    await waitFor(() => expect(within(drawer).getByText('who is hosting')).toBeTruthy());
    expect(within(drawer).getAllByText('rematch?')).toHaveLength(1);

    contextPayload = around;
    fireEvent.click(within(drawer).getByRole('button', { name: /later/ }));
    const done = await within(drawer).findByRole('button', { name: /nothing later/ });
    expect(done.disabled).toBe(true);
  });

  it('shows what the relay could not read in the query', async () => {
    global.fetch.mockImplementationOnce(async (url) => {
      fetchCalls.push(String(url));
      return { ok: false, status: 400, json: async () => ({ error: 'search for a word or from:someone, not only -exclusions' }) };
    });
    renderSearch({ query: '-noob' });
    expect(await screen.findByText(/not only -exclusions/)).toBeTruthy();
  });

  it('marks the terms the relay parsed, not the raw query', async () => {
    relayPayload = { ...relayPayload, terms: ['wp'] };
    renderSearch({ query: 'wp from:Moon' });
    await screen.findByText(/2 lines/);
    expect([...document.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['wp']);
    expect(document.querySelector('[data-search-hint]')).toHaveTextContent('from:name');
  });

  it('says so when the window holds nothing', async () => {
    relayPayload = { results: [], total: 0 };
    renderSearch({ query: 'nothinghere' });
    expect(await screen.findByText(/Nothing in the last 24h/)).toBeTruthy();
  });
});
