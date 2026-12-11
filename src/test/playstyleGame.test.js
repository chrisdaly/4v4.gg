import { describe, it, expect } from 'vitest';
import { classifyGame, playstyleSheet } from '../../server/src/playstyleGame.js';

// [seconds, order id] pairs to the click log's { ms, oid }
const seq = (...pairs) => pairs.map(([s, oid]) => ({ ms: s * 1000, oid }));

describe('classifyGame', () => {
  it('returns null for a click log with no orders', () => {
    expect(classifyGame('Human', [{ ms: 1000 }])).toBe(null);
  });

  it('a standard one-base game is neutral', () => {
    const g = classifyGame('Human', seq([7, 'halt'], [19, 'hbar'], [60, 'hfoo'], [355, 'hkee']));
    expect(g).toMatchObject({ path: '1 base', stance: 'neutral' });
  });

  it('a hall by 5:00 is an expand', () => {
    expect(classifyGame('Human', seq([19, 'hbar'], [267, 'htow'], [355, 'hkee'])).path).toBe('expand');
  });

  it('Tier 2 before barracks is aggressive tech', () => {
    expect(classifyGame('Orc', seq([10, 'oalt'], [120, 'ostr'], [200, 'obar']))).toMatchObject({ path: 'tech', stance: 'aggressive' });
  });

  it('fast tech behind a tower is defensive', () => {
    const g = classifyGame('Undead', seq([20, 'usep'], [120, 'uzg1'], [175, 'unp1']));
    expect(g).toMatchObject({ path: 'tech', stance: 'defensive' });
    expect(g.why).toContain('tower-before-tech');
  });

  it('one early tower and towers covering the expansion are part of the build', () => {
    const g = classifyGame('Human', seq([19, 'hbar'], [101, 'hatw'], [240, 'hatw'], [267, 'htow'], [355, 'hkee']));
    expect(g.stance).toBe('neutral');
  });

  it('two towers outside the build make a game defensive, one does not', () => {
    const base = [[19, 'hbar'], [355, 'hkee']];
    expect(classifyGame('Human', seq(...base, [300, 'hgtw'])).stance).toBe('neutral');
    expect(classifyGame('Human', seq(...base, [300, 'hgtw'], [420, 'hgtw'])).stance).toBe('defensive');
  });

  it('Night Elf Tree of Life first is an aggressive expand', () => {
    const g = classifyGame('Night Elf', seq([35, 'etol'], [56, 'emow'], [87, 'eate'], [126, 'eaom']));
    expect(g).toMatchObject({ path: 'expand', stance: 'aggressive' });
    expect(g.why).toContain('tree-first');
  });

  it('an Ancient of War that stays home is defensive, one that uproots to creep is not', () => {
    const open = [[6, 'eate'], [17, 'emow'], [32, 'eaom'], [400, 'etoa']];
    expect(classifyGame('Night Elf', seq(...open)).stance).toBe('defensive');
    expect(classifyGame('Night Elf', seq(...open, [150, 'd00c5'])).stance).toBe('neutral');
  });

  it('Death Knight and ghouls with no skull and no expansion are aggressive', () => {
    expect(classifyGame('Undead', seq([20, 'usep'], [40, 'Udea'], [90, 'ugho'], [300, 'unp1'])).stance).toBe('aggressive');
    expect(classifyGame('Undead', seq([20, 'usep'], [40, 'Udea'], [90, 'ugho'], [100, 'skul'], [300, 'unp1'])).stance).toBe('neutral');
  });

  it('Orc Fortress then the pocket hall is an expand', () => {
    expect(classifyGame('Orc', seq([20, 'obar'], [200, 'ostr'], [420, 'ofrt'], [500, 'ogre'])).path).toBe('expand');
  });

  it('a Night Elf AP rush is aggressive and flagged', () => {
    const g = classifyGame('Night Elf', seq([20, 'eaom'], [120, 'edob'], [200, 'etrp'], [230, 'etrp']));
    expect(g).toMatchObject({ stance: 'aggressive', ap: true });
  });
});

describe('playstyleSheet', () => {
  const row = (race, path, stance, ap = false, map = 'Ferocity') => ({ race, map, playstyle: { path, stance, ap } });

  it('counts only the main race', () => {
    const s = playstyleSheet([
      row('Orc', 'tech', 'aggressive'), row('Orc', 'tech', 'aggressive'), row('Orc', '1 base', 'neutral'),
      row('Human', 'expand', 'defensive'),
    ]);
    expect(s.race).toBe('Orc');
    expect(s.games).toBe(3);
    expect(s.cells.find((c) => c.stance === 'aggressive' && c.path === 'tech').games).toBe(2);
    expect(s.avg.x).toBeCloseTo(2 / 3);
    expect(s.avg.y).toBeCloseTo(2 / 3);
  });

  it('names a rare AP rush as a surprise, with its maps', () => {
    const rows = [row('Night Elf', 'expand', 'aggressive', true, 'Arathor'), ...Array.from({ length: 9 }, () => row('Night Elf', 'expand', 'neutral'))];
    expect(playstyleSheet(rows).surprise).toEqual({ kind: 'ap-rush', games: 1, maps: ['Arathor'] });
  });

  it('is null with no classified games', () => {
    expect(playstyleSheet([{ race: 'Orc', playstyle: null }])).toBe(null);
  });
});

describe('Orc Fortress expand', () => {
  it('a hall long after the Fortress is not the pocket expand', () => {
    // KODOFORSAKEN, replay 23685: Fortress 5:42, Great Hall 10:51
    const g = classifyGame('Orc', seq([6, 'oalt'], [48, 'ovln'], [147, 'ostr'], [342, 'ofrt'], [651, 'ogre']));
    expect(g).toMatchObject({ path: 'tech', stance: 'aggressive' });
  });
});
