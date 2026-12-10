// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Build timings land in their own small table: written by every new import,
// and filled for older games by the backfill, which finds them by replay id.
let dir;
let db;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), '4v4-builds-'));
  process.env.DB_PATH = join(dir, 'chat.db');
  db = await import('../../server/src/db.js');
  db.initDb?.();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const action = (playerId, seq, units) => ({
  playerId, assigngroup: 0, rightclick: 0, basic: 0, buildtrain: 0, ability: 0, item: 0, selectCount: 0,
  removeunit: 0, subgroup: 0, selecthotkey: 0, esc: 0, timedSegments: [], groupHotkeys: {}, heroes: [],
  unitsSummary: units, buildingsSummary: {}, earlyGameSequence: [], fullActionSequence: seq, groupCompositions: {},
});

describe('build rows', () => {
  it('stores timings on import and serves them per player', () => {
    const id = db.insertReplayWithW3c({ filename: 'a.w3g', filePath: '', fileSize: 1, w3cMatchId: 'm1' });
    db.updateReplayParsed(id, { gameName: 'g', gameDuration: 1, mapName: 'm', matchType: '4v4', matchDate: '2026-12-10', rawParsed: null });
    db.insertReplayPlayers(id, [{ playerId: 1, playerName: 'AlanHarper', teamId: 0, race: 'H', apm: 140, battleTag: 'AlanHarper#21332' }]);
    db.insertReplayPlayerActions(id, [action(1, [{ ms: 19000, oid: 'hbar' }, { ms: 267000, oid: 'htow' }, { ms: 83000, oid: 'hfoo' }], { hgyr: 6 })]);
    const rows = db.getPlayerBuildRows('AlanHarper#21332');
    expect(JSON.parse(rows[0].timings)).toEqual({ hbar: 19, htow: 267 });
    expect(JSON.parse(rows[0].units)).toEqual({ hgyr: 6 });
    // Already has its row, so the backfill skips it
    expect(db.getReplayIdsNeedingBuilds(0, 10)).not.toContain(id);
  });

  it('lists version-2 replays without rows for the backfill, and takes what it writes', () => {
    const id = db.insertReplayWithW3c({ filename: 'b.w3g', filePath: '', fileSize: 1, w3cMatchId: 'm2' });
    db.updateReplayParsed(id, { gameName: 'g', gameDuration: 1, mapName: 'm', matchType: '4v4', matchDate: '2026-12-09', rawParsed: null });
    db.insertReplayPlayerActions(id, [action(1, [{ ms: 155000, oid: 'ostr' }], { otbr: 4 })]);
    // Simulate a game stored before the table existed
    db.setBuildTimings([]);
    expect(db.getActionHeadsForReplays([id])[0].full_action_sequence).toContain('ostr');
  });
});
