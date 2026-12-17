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
    expect(b.units[0]).toMatchObject({ id: 'ugho', games: 2 });
    expect(b.units.map((u) => u.id)).not.toContain('uaco');
    expect(b.expands).toBe(2);
  });

  it('ranks units by share of the army, not by games with any', () => {
    // MOCKBA: one Archer every game, then mass Dryads and Chimaeras
    const rows = [row([], { earc: 1, edry: 12, echm: 4 }, {}), row([], { earc: 1, edry: 10 }, {})];
    const b = buildsOf(rows);
    expect(b.units.map((u) => u.id)).toEqual(['edry', 'echm', 'earc']);
    expect(b.units[2]).toEqual({ id: 'earc', games: 2, share: 2 / 28 });
  });

  it('is null with no summaries', () => {
    expect(buildsOf([{ heroes: '[]', units_summary: null, buildings_summary: null }])).toBeNull();
  });
});

describe('strats', () => {
  it('splits games by main unit, with the usual count when made', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const chims = { earc: 1, echm: 10, ewsp: 20 };
    const archers = { earc: 20, edot: 2 };
    const hunts = { esen: 20 };
    const rows = [chims, chims, { earc: 1, echm: 9 }, archers, archers, archers, hunts, hunts, hunts, { earc: 2 }];
    const s = stratsOf(rows);
    expect(s.map((x) => [x.main, x.games])).toEqual([['echm', 3], ['earc', 3], ['esen', 3]]);
    expect(s[0].of).toBe(9); // the 2-Archer game had no army yet
    expect(s[0].units[0]).toEqual({ id: 'echm', usual: 10, games: 3 });
  });

  it('carries each strat\'s heroes and maps, and marks a rush from a defensive player as a pocket strat', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const turtle = (map) => ({ units: { echm: 10, earc: 8 }, heroes: ['Ekee'], stance: 'defensive', map });
    const rush = (heroes) => ({ units: { esen: 14 }, heroes, stance: 'aggressive', map: '12_w3c_260919_1153_MurgulOasis' });
    const rows = [...Array(14).fill(0).map((_, i) => turtle(i % 2 ? 'Arathor' : 'Lilious')), rush(['Emoo']), rush(['Emoo', 'Ekee']), rush(['Ekee'])];
    const [main, pocket] = stratsOf(rows);
    expect(main).toMatchObject({ main: 'echm', tier: 'go', stance: 'defensive', heroes: [{ ids: ['Ekee'], games: 14 }] });
    expect(pocket).toMatchObject({ main: 'esen', tier: 'pocket', stance: 'aggressive', games: 3 });
    expect(pocket.maps).toEqual([{ name: 'Murgul Oasis', games: 3 }]);
    expect(pocket.heroes.map((h) => h.ids)).toContainEqual(['Emoo']);
  });

  it('keeps a defensive variant of a neutral player as a minor strat, not a pocket one', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const usual = { units: { hfoo: 12, hpea: 5 }, stance: 'neutral' };
    const turtle = { units: { hrif: 12 }, stance: 'defensive' };
    const s = stratsOf([...Array(16).fill(usual), turtle, turtle, turtle]);
    expect(s.find((x) => x.main === 'hrif').tier).toBe('some');
  });

  it('names the third hero a pair takes', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const g = (heroes) => ({ units: { orai: 12 }, heroes });
    const [st] = stratsOf([g(['Obla', 'Oshd', 'Otch']), g(['Obla', 'Oshd', 'Otch']), g(['Obla', 'Oshd'])]);
    expect(st.heroes[0]).toEqual({ ids: ['Obla', 'Oshd'], games: 3, third: { id: 'Otch', games: 2 } });
  });

  it('groups games inside the race standard as one strat, named by what they add', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    // AM, MK, Paladin with Footmen, Priests, Knights is the Human standard; Gyros are a variation, not a strat
    const std = (extra) => ({ units: { hfoo: 14, hmpr: 4, hkni: 4, hgyr: 4, ...extra }, heroes: ['Hamg', 'Hmkg', 'Hpal'] });
    const gryphons = { units: { hfoo: 10, hgry: 8 }, heroes: ['Hmkg', 'Hamg'] };
    const [st, gry] = stratsOf([std(), std({ hkni: 0 }), std(), gryphons, gryphons, gryphons]);
    expect(st).toMatchObject({ race: 'h', title: null, main: 'hfoo', games: 3, variations: ['unit:hgyr'] });
    expect(gry).toMatchObject({ race: 'h', title: 'hgry', main: 'hgry', games: 3 });
    expect(gry.variations).toEqual(expect.arrayContaining(['first:Hmkg', 'skip:hmpr', 'skip:hkni']));
  });

  it('keeps a Random player\'s standard games apart by race', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const human = { units: { hfoo: 14, hmpr: 4 }, heroes: ['Hamg'] };
    const orc = { units: { ohun: 12, oshm: 4 }, heroes: ['Ofar', 'Oshd'] };
    const s = stratsOf([human, human, human, orc, orc, orc]);
    expect(s.map((x) => [x.race, x.title, x.variations])).toEqual([['h', null, []], ['o', null, ['first:Ofar']]]);
  });

  it('leaves out one-offs', async () => {
    const { stratsOf } = await import('../../server/src/playstyleSummary.js');
    const rows = [...Array(9).fill({ echm: 10 }), { esen: 20 }, { esen: 20 }];
    expect(stratsOf(rows).map((x) => x.main)).toEqual(['echm']);
  });
});
