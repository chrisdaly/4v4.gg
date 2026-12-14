import { describe, it, expect } from 'vitest';
import { spawnsOf } from '../../server/src/replayParser.js';

describe('spawnsOf', () => {
  it('joins each lobby slot to where that player placed their first building', () => {
    const slots = [{ playerId: 3 }, { playerId: 5 }, { playerId: null }];
    expect(spawnsOf(slots, { 3: { x: 2656, y: 7648 } })).toEqual({ 3: { slot: 0, x: 2656, y: 7648 }, 5: { slot: 1 } });
  });

  it('adds the start mine as mx, my', () => {
    expect(spawnsOf([{ playerId: 3 }], { 3: { x: 3424, y: 7264 } }, { 3: { x: 2624, y: 7936 } })).toEqual({ 3: { slot: 0, x: 3424, y: 7264, mx: 2624, my: 7936 } });
  });

  it('keeps a first building whose player has no slot record', () => {
    expect(spawnsOf([], { 2: { x: 1, y: 2 } })).toEqual({ 2: { slot: null, x: 1, y: 2 } });
  });
});
