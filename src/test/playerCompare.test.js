import { describe, it, expect } from 'vitest';
import { coPlayers, compareWith } from '../lib/profile/compare';

const p = (battleTag, won, oldMmr = 1500, delta = won ? 10 : -10) => ({
  battleTag, name: battleTag.split('#')[0], won, oldMmr, currentMmr: oldMmr + delta,
});
const match = (id, endTime, mine, theirs) => ({ id, endTime, teams: [{ players: mine }, { players: theirs }] });

const matches = [
  // Ally on my team, won
  match('a', '2026-12-03', [p('Me#1', true), p('Ally#2', true)], [p('Foe#3', false)]),
  // Ally on my team, lost
  match('b', '2026-12-02', [p('Me#1', false, 1500, -12), p('Ally#2', false)], [p('Foe#3', true)]),
  // Ally against me (I'm on the second team), I won
  match('c', '2026-12-01', [p('Ally#2', false)], [p('me#1', true, 1500, 7)]),
  // Ally absent
  match('d', '2026-11-30', [p('Me#1', true)], [p('Foe#3', false)]),
];

describe('compareWith', () => {
  it('splits shared games into together and against, from my side', () => {
    const r = compareWith(matches, 'Me#1', 'ally#2');
    expect(r.together).toMatchObject({ wins: 1, losses: 1, mmr: -2 });
    expect(r.together.matches.map((m) => m.id)).toEqual(['a', 'b']);
    expect(r.against).toMatchObject({ wins: 1, losses: 0, mmr: 7 });
    expect(r.against.matches.map((m) => m.id)).toEqual(['c']);
  });

  it('returns nothing for myself or a stranger', () => {
    expect(compareWith(matches, 'Me#1', 'Me#1').together.matches).toEqual([]);
    expect(compareWith(matches, 'Me#1', 'Nobody#9').against.matches).toEqual([]);
  });
});

describe('coPlayers', () => {
  it('lists everyone who shared a game, most games first, without me', () => {
    expect(coPlayers(matches, 'Me#1')).toEqual([
      { battleTag: 'Ally#2', name: 'Ally', race: undefined, games: 3, together: 2, against: 1 },
      { battleTag: 'Foe#3', name: 'Foe', race: undefined, games: 3, together: 0, against: 3 },
    ]);
  });
});
