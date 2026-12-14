import { describe, it, expect } from 'vitest';
import { buildTimings, milestones, buildTags, unitBaseline, firstHeroId, raceOf, heroBaseline } from '../../server/src/buildTags.js';

// Real openings from 10 Dec replays, as the click log stores them
const alanHarper = { halt: 7, hhou: 19, hbar: 19, hwtw: 101, hatw: 156, hvlt: 196, htow: 267, hkee: 355 };
const buche = { oalt: 7, otrb: 17, ovln: 68, ofor: 87, ostr: 155, obar: 194, ofrt: 305 }; // Tier 2 before barracks
const shocker = { usep: 6, uaod: 10, uzig: 23, unp1: 309, unpl: 368, unp2: 470 };
const times = (t, n) => Array.from({ length: n }, () => t);

describe('build timings', () => {
  it('keeps the first order of each building and skips units, items and research', () => {
    const seq = [
      { ms: 3000, oid: 'hpea' }, { ms: 7000, oid: 'halt' }, { ms: 19000, oid: 'hbar' },
      { ms: 21000, oid: 'hbar' }, { ms: 83000, oid: 'hfoo' }, { ms: 262000, oid: 'plcl' },
      { ms: 267000, oid: 'htow' }, { ms: 9000, id: 22 },
    ];
    expect(buildTimings(seq)).toEqual({ halt: 7, hbar: 19, htow: 267 });
  });

  it('reads the milestones, and knows Undead by the Crypt-first opening', () => {
    expect(milestones(alanHarper)).toMatchObject({ undead: false, barracks: 19, tier2: 355, expand: 267 });
    expect(milestones(shocker)).toMatchObject({ undead: true, tier2: 309, expand: 368, tier3: 470 });
  });
});

describe('build tags', () => {
  it('tags a fast expand when most games expand before 4:00, with the median', () => {
    const { tags, medians } = buildTags({ timed: [...times({ ...alanHarper, htow: 215 }, 4), ...times(alanHarper, 2)] });
    expect(tags.find((t) => t.key === 'fast-expand')).toMatchObject({ value: 215, games: 4, of: 6 });
    expect(medians.games).toBe(6);
  });

  it('tags fast tech for Tier 2 before barracks, and for Undead Tier 2 before 4:00', () => {
    expect(buildTags({ timed: times(buche, 5) }).tags.map((t) => t.key)).toContain('fast-tech');
    expect(buildTags({ timed: times(alanHarper, 5) }).tags.map((t) => t.key)).not.toContain('fast-tech');
    expect(buildTags({ timed: times(shocker, 5) }).tags).toEqual([]);
    expect(buildTags({ timed: times({ ...shocker, unp1: 200 }, 5) }).tags.map((t) => t.key)).toContain('fast-tech');
  });

  it('needs five timed games before any timing tag', () => {
    expect(buildTags({ timed: times(buche, 4) }).tags).toEqual([]);
  });

  it('calls out a base raider, a Chimaera rush, and an unusual unit', () => {
    const raid = buildTags({ units: [...times({ opeo: 20, otbr: 4, orai: 6, ohun: 4 }, 5), ...times({ ohun: 8, oshm: 4 }, 5)] });
    expect(raid.tags.map((t) => t.key)).toEqual(['base-raider', 'batmaster']);
    expect(raid.tags[0]).toMatchObject({ label: 'Base raider', games: 5, of: 10 });

    const chim = buildTags({ units: [...times({ echm: 7, earc: 2 }, 2), ...times({ earc: 10, ehip: 4 }, 8)] });
    expect(chim.tags.find((t) => t.key === 'chimaera')).toMatchObject({ games: 2, of: 10 });

    const baseline = unitBaseline([
      ...times({ ugho: 10, unec: 4 }, 1), ...times({ ugho: 10, ucry: 4 }, 19), ...times({ hfoo: 8 }, 5),
    ]);
    expect(baseline.unec).toBeCloseTo(0.05);
    const necro = buildTags({ units: times({ uaco: 10, unec: 5, ugho: 10, umtw: 3 }, 10), baseline });
    expect(necro.tags.find((t) => t.key === 'rare-unec')).toMatchObject({ unit: 'unec', armyShare: 28, raceShare: 5 });
  });

  it('gives a standard build no tags', () => {
    const { tags } = buildTags({ timed: times(shocker, 10), units: times({ ugho: 10, ucry: 8, uobs: 6 }, 10), baseline: { ugho: 1, ucry: 0.9, uobs: 0.8 } });
    expect(tags).toEqual([]);
  });

  it('tags fast Tier 3 before 6:00', () => {
    const tags = buildTags({ timed: times({ ...buche, ofrt: 340 }, 5) }).tags;
    expect(tags.find((t) => t.key === 'fast-t3')).toMatchObject({ value: 340, games: 5 });
    expect(buildTags({ timed: times({ ...buche, ofrt: 450 }, 5) }).tags.map((t) => t.key)).not.toContain('fast-t3');
  });

  it('tags a tavern opener, and an off-meta race hero against the ladder', () => {
    const heroShare = heroBaseline([
      ...times({ hero: 'Obla', race: 'o' }, 50), ...times({ hero: 'Ofar', race: 'o' }, 45), ...times({ hero: 'Otch', race: 'o' }, 5),
    ]);
    expect(heroShare.o.Otch).toBeCloseTo(0.05);
    const tc = buildTags({ openers: [...times({ hero: 'Otch', race: 'o' }, 6), ...times({ hero: 'Obla', race: 'o' }, 4)], heroShare });
    expect(tc.tags).toEqual([expect.objectContaining({ key: 'offmeta-Otch', hero: 'Otch', games: 6, of: 10, raceShare: 5 })]);
    const tink = buildTags({ openers: [...times({ hero: 'Ntin', race: 'h' }, 3), ...times({ hero: 'Hamg', race: 'h' }, 7)], heroShare });
    expect(tink.tags).toEqual([expect.objectContaining({ key: 'tavern', heroes: ['Ntin'], games: 3, of: 10 })]);
    expect(buildTags({ openers: times({ hero: 'Obla', race: 'o' }, 10), heroShare }).tags).toEqual([]);
  });

  it('reads the first hero by first skill point, and the race by units', () => {
    expect(firstHeroId([{ id: 'Hamg', abilityOrder: [{ time: 9000 }] }, { id: 'Ntin', abilityOrder: [{ time: 4000 }] }])).toBe('Ntin');
    expect(raceOf({ hpea: 5, hfoo: 4, ogru: 1 }, 'Ntin')).toBe('h');
    expect(raceOf({}, 'Udea')).toBe('u');
  });

  it('tags an air army and a caster-heavy one, but not air on top of a Chimaera rush', () => {
    const air = buildTags({ units: [...times({ hgry: 8, hfoo: 4 }, 5), ...times({ hfoo: 10 }, 5)] });
    expect(air.tags.map((t) => t.key)).toEqual(['air']);
    const chim = buildTags({ units: times({ echm: 8, earc: 2 }, 10) });
    expect(chim.tags.map((t) => t.key)).toEqual(['chimaera']);
    const cast = buildTags({ units: times({ hmpr: 4, hsor: 2, hfoo: 10 }, 10) });
    expect(cast.tags.find((t) => t.key === 'casters')).toMatchObject({ armyShare: 38 });
  });

  it('tags a Shredder habit, and an unpredictable opener spread', () => {
    const shred = buildTags({ units: [...times({ ngir: 1, hfoo: 8 }, 4), ...times({ hfoo: 8 }, 6)] });
    expect(shred.tags.find((t) => t.key === 'shredder')).toMatchObject({ games: 4, of: 10 });
    const ids = ['Hamg', 'Hmkg', 'Hpal', 'Obla', 'Ofar', 'Ekee', 'Edem', 'Udea', 'Ulic', 'Udre'];
    const spread = buildTags({ openers: ids.flatMap((hero) => times({ hero, race: hero[0].toLowerCase() }, 2)) });
    expect(spread.tags.find((t) => t.key === 'unpredictable')).toMatchObject({ distinct: 10, topShare: 10 });
  });

  it('calls fast tech into flyers Fast air, and a usual early hall a fast expand', () => {
    const air = buildTags({ timed: times(buche, 5), units: times({ owyv: 6, ogru: 4 }, 10) });
    expect(air.tags.map((t) => t.key)).toEqual(expect.arrayContaining(['fast-air', 'air']));
    expect(air.tags.map((t) => t.key)).not.toContain('fast-tech');
    // Expands in 4 of 6 games, median 3:44, but only 3 under 4:00
    const timed = [...times({ ...alanHarper, htow: 200 }, 2), { ...alanHarper, htow: 224 }, { ...alanHarper, htow: 250 }, ...times({ halt: 7, hbar: 19 }, 2)];
    expect(buildTags({ timed }).tags.find((t) => t.key === 'fast-expand')).toMatchObject({ value: 224, games: 3, of: 6 });
  });
});

describe('expansion share', () => {
  it('counts a hall in the first eight minutes only', async () => {
    const { buildTags } = await import('../../server/src/buildTags.js');
    const early = { ogre: 300, obar: 40 };
    const late = { ogre: 1210, obar: 40 };
    const none = { obar: 40 };
    const { medians } = buildTags({ timed: [early, late, none, none] });
    expect(medians.expandShare).toBe(0.25);
    expect(medians.expand).toBe(300);
  });
});
