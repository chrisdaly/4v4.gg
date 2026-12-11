import { describe, it, expect } from 'vitest';
import { createStampedCache, stampKey, firstHeroOf, buildsOf } from '../../server/src/playstyleSummary.js';

describe('stamped cache', () => {
  it('serves an entry only while the stamp matches', () => {
    const c = createStampedCache();
    c.set('Shocker#21685', stampKey({ n: 52, maxId: 900 }), { apm: 165 });
    expect(c.get('Shocker#21685', stampKey({ n: 52, maxId: 900 }))).toEqual({ apm: 165 });
    // A new import adds a row: count and newest id move
    expect(c.get('Shocker#21685', stampKey({ n: 53, maxId: 901 }))).toBeUndefined();
  });

  it('drops the least recently used entry past its size', () => {
    const c = createStampedCache(2);
    c.set('a', 's', 1);
    c.set('b', 's', 2);
    c.get('a', 's');
    c.set('c', 's', 3);
    expect(c.get('b', 's')).toBeUndefined();
    expect(c.get('a', 's')).toBe(1);
    expect(c.size).toBe(2);
  });
});

describe('first hero', () => {
  const hero = (id, ...times) => ({ id, abilityOrder: times.map((time) => ({ type: 'ability', time, value: 'X' })) });

  it('takes the hero that levelled first, and counts it over replays that name one', () => {
    const rows = [
      { heroes: JSON.stringify([hero('Ulic', 400000), hero('Udea', 170000)]) },
      { heroes: JSON.stringify([hero('Udea', 244000), hero('Ulic', 500000)]) },
      { heroes: JSON.stringify([hero('Ucrl', 150000)]) },
      { heroes: '[]' },
      { heroes: null },
    ];
    expect(firstHeroOf(rows)).toMatchObject({ id: 'Udea', games: 2, of: 3, distinct: 2 });
    expect(firstHeroOf(rows).top).toEqual([{ id: 'Udea', games: 2 }, { id: 'Ucrl', games: 1 }]);
  });

  it('is null with no heroes at all', () => {
    expect(firstHeroOf([{ heroes: '[]' }])).toBeNull();
  });
});

describe('builds', () => {
  const hero = (id, t) => ({ id, abilityOrder: [{ type: 'ability', time: t, value: 'X' }] });
  const row = (heroes, units, buildings) => ({
    heroes: JSON.stringify(heroes), units_summary: JSON.stringify(units), buildings_summary: JSON.stringify(buildings),
  });

  it('counts hero pairs in pick order, units per game without workers, and expansions', () => {
    const rows = [
      row([hero('Ulic', 400000), hero('Udea', 170000), hero('Udre', 700000)], { uaco: 14, ugho: 7, ucry: 8 }, { unpl: 1, unp1: 1 }),
      row([hero('Udea', 160000), hero('Ulic', 380000)], { uaco: 12, ugho: 9, ufro: 2 }, { unp1: 1 }),
      row([hero('Ekee', 150000), hero('Emoo', 300000)], { ewsp: 5, ehip: 6 }, { etol: 1 }),
    ];
    const b = buildsOf(rows);
    expect(b.of).toBe(3);
    expect(b.heroPairs[0]).toEqual({ ids: ['Udea', 'Ulic'], games: 2, third: { id: 'Udre', games: 1 } });
    expect(b.heroPairs[1].third).toBeNull();
    expect(b.units[0]).toEqual({ id: 'ugho', games: 2 });
    expect(b.units.map((u) => u.id)).not.toContain('uaco');
    expect(b.expands).toBe(2);
  });

  it('is null with no summaries', () => {
    expect(buildsOf([{ heroes: '[]', units_summary: null, buildings_summary: null }])).toBeNull();
  });
});
