import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getPlayerProfilesBatch } from '../lib/api';

const ok = (body) => ({ ok: true, json: async () => body });
const tooMany = () => ({ ok: false, status: 429, json: async () => ({}) });
const profile = (id) => ({ id, location: 'DE', profilePicture: { race: 1, pictureId: 3, isClassic: false } });

describe('getPlayerProfilesBatch', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retries a failed /many request instead of returning every player without a portrait', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(tooMany())
      .mockResolvedValueOnce(ok([profile('RetryA#1'), profile('RetryB#2')]));
    vi.stubGlobal('fetch', fetchMock);

    const pending = getPlayerProfilesBatch(['RetryA#1', 'RetryB#2']);
    await vi.runAllTimersAsync();
    const results = await pending;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results.get('RetryA#1').profilePicUrl).toMatch(/HUMAN_3\.jpg$/);
    expect(results.get('RetryB#2').profilePicUrl).toMatch(/HUMAN_3\.jpg$/);
  });

  it('gives up after the retries and returns null portraits', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const pending = getPlayerProfilesBatch(['DownA#1']);
    await vi.runAllTimersAsync();
    const results = await pending;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(results.get('DownA#1').profilePicUrl).toBe(null);
  });

  it('does not retry a 200 that leaves a player out', async () => {
    const fetchMock = vi.fn().mockResolvedValue(ok([profile('HasPic#1')]));
    vi.stubGlobal('fetch', fetchMock);

    const results = await getPlayerProfilesBatch(['HasPic#1', 'NoProfile#2']);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(results.get('HasPic#1').profilePicUrl).not.toBe(null);
    expect(results.get('NoProfile#2').profilePicUrl).toBe(null);
  });
});
