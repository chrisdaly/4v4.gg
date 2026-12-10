// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Confirmed pairs train the scorer; only the ones switched to public are
// named on profiles. A pair confirmed for training must never leak.
let dir;
let db;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), '4v4-linked-'));
  process.env.DB_PATH = join(dir, 'chat.db');
  db = await import('../../server/src/db.js');
  db.initDb?.();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('linked accounts', () => {
  it('keeps a confirmed pair private until it is marked public', () => {
    const { lastInsertRowid } = db.insertValidationPair('Main#1', 'Alt#2', 'test');
    db.insertValidationPair('Chris#3', 'ChrisAlt#4', 'mine, training only');
    expect(db.getLinkedAccounts('Main#1')).toEqual({ group: [] });

    db.setValidationPairPublic(Number(lastInsertRowid), true);
    expect(db.getLinkedAccounts('main#1')).toEqual({ group: ['Alt#2'] });
    expect(db.getLinkedAccounts('Alt#2')).toEqual({ group: ['Main#1'] });
    expect(db.getLinkedAccounts('Chris#3')).toEqual({ group: [] });

    db.setValidationPairPublic(Number(lastInsertRowid), false);
    expect(db.getLinkedAccounts('Main#1')).toEqual({ group: [] });
  });

  it('follows chains of public pairs, and a private pair breaks the chain', () => {
    const id = (r) => Number(r.lastInsertRowid);
    db.setValidationPairPublic(id(db.insertValidationPair('kazM#1', 'AlanHarper#2')), true);
    db.setValidationPairPublic(id(db.insertValidationPair('kazM#1', 'olobor#3')), true);
    db.insertValidationPair('olobor#3', 'Secret#4');
    expect(db.getLinkedAccounts('AlanHarper#2')).toEqual({ group: ['kazM#1', 'olobor#3'] });
    expect(db.getLinkedAccounts('Secret#4')).toEqual({ group: [] });
  });
});
