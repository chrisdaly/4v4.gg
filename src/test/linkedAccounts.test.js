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
    expect(db.getLinkedAccounts('Main#1')).toEqual({ smurfs: [], mains: [] });

    db.setValidationPairPublic(Number(lastInsertRowid), true);
    expect(db.getLinkedAccounts('main#1')).toEqual({ smurfs: ['Alt#2'], mains: [] });
    expect(db.getLinkedAccounts('Alt#2')).toEqual({ smurfs: [], mains: ['Main#1'] });
    expect(db.getLinkedAccounts('Chris#3')).toEqual({ smurfs: [], mains: [] });

    db.setValidationPairPublic(Number(lastInsertRowid), false);
    expect(db.getLinkedAccounts('Main#1')).toEqual({ smurfs: [], mains: [] });
  });
});
