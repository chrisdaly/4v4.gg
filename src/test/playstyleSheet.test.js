import { describe, it, expect } from 'vitest';
import { sheetHeadline, cleanMapName } from '../components/profile/PlaystyleSheet';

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
