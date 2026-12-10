import { describe, it, expect } from 'vitest';
import { buildTimings, milestones, buildTags, unitBaseline } from '../../server/src/buildTags.js';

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
  it('tags a fast expand when most games expand before 5:00, with the median', () => {
    const { tags, medians } = buildTags({ timed: [...times(alanHarper, 4), ...times({ ...alanHarper, htow: 330 }, 2)] });
    expect(tags.find((t) => t.key === 'fast-expand')).toMatchObject({ value: 267, games: 4, of: 6 });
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

  it('calls out mass Batriders, a Chimaera rush, and an unusual unit', () => {
    const bats = buildTags({ units: [...times({ opeo: 20, otbr: 12, ohun: 2 }, 5), ...times({ ohun: 8, oshm: 4 }, 5)] });
    expect(bats.tags.find((t) => t.key === 'mass-otbr')).toMatchObject({ label: 'Mass Batriders', games: 5, of: 10 });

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
});
