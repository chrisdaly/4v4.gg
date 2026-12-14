import { describe, it, expect } from 'vitest';
import { sheetHeadline, cleanMapName, sideClause } from '../components/profile/PlaystyleSheet';

const cells = (pairs) => pairs.map(([stance, path, games]) => ({ stance, path, games }));

describe('sheetHeadline', () => {
  it('names the top path and stance with its games', () => {
    expect(sheetHeadline({ games: 7, cells: cells([['aggressive', 'tech', 5], ['neutral', '1 base', 2]]) })).toEqual({ text: 'Aggressive tech', games: 5 });
  });
  it('says one-base for the 1 base path', () => {
    expect(sheetHeadline({ games: 5, cells: cells([['neutral', '1 base', 3], ['aggressive', 'tech', 2]]) }).text).toBe('Neutral one-base');
  });
  it('is Mixed when no cell holds 40% of games', () => {
    expect(sheetHeadline({ games: 12, cells: cells([['neutral', '1 base', 4], ['defensive', 'expand', 4], ['aggressive', 'tech', 4]]) }).text).toBe('Mixed');
  });
});

describe('cleanMapName', () => {
  it('keeps the map name from a W3C file name', () => {
    expect(cleanMapName('Maps/W3Champions/4v4/w3c_260615_2308_Arathor_v1.2.w3x')).toBe('Arathor');
    expect(cleanMapName('(4)Ferocity.w3x')).toBe('Ferocity');
    expect(cleanMapName('5149_w3c_260919_1153_MountHyjal_v1.25')).toBe('Mount Hyjal');
    expect(cleanMapName('')).toBe('');
  });
});

describe('sideClause', () => {
  // FOALS: expands inside, one base or tech outside
  const sheet = {
    games: 30,
    cells: cells([['neutral', 'expand', 19], ['neutral', 'tech', 4], ['neutral', '1 base', 7]]),
    sides: {
      inside: { games: 18, paths: { expand: 16, tech: 0, '1 base': 2 } },
      outside: { games: 12, paths: { expand: 3, tech: 4, '1 base': 5 } },
    },
  };
  it('names what changes on the outside spawn', () => {
    expect(sideClause(sheet)).toEqual({ side: 'outside', text: 'One base or tech when outside', games: 9, of: 12 });
  });
  it('is null when a side plays the habit or has too few games', () => {
    expect(sideClause({ ...sheet, sides: { inside: sheet.sides.inside, outside: { games: 3, paths: { expand: 0, tech: 1, '1 base': 2 } } } })).toBe(null);
    expect(sideClause({ ...sheet, sides: undefined })).toBe(null);
  });
});
