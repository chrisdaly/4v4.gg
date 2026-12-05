// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { groupByWeek, contextGroups } from '../components/news/QuoteWall';
import { mondayOf } from '../components/news/QuotePicker';

// The /news quote wall shows only what an admin picked; these cover the
// store behind it (a real SQLite file) and how the page groups it.
let dir;
let db;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), '4v4-quotes-'));
  process.env.DB_PATH = join(dir, 'chat.db');
  db = await import('../../server/src/db.js');
  db.initDb?.();
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const quote = (id, weekStart, laughs, extra = {}) => ({
  id, weekStart, laughs, at: `${weekStart} 10:00:00`, name: `P${id}`, tag: `P${id}#1`,
  text: `line ${id}`, context: [{ at: `${weekStart} 09:59:00`, name: 'X', text: 'before', isQuote: false }],
  ...extra,
});

describe('picked quotes store', () => {
  it('stores a pick with its context and lists newest week first', () => {
    db.pickQuote(quote('a', '2026-11-16', 2));
    db.pickQuote(quote('b', '2026-11-23', 1));
    db.pickQuote(quote('c', '2026-11-23', 5));
    const list = db.listPickedQuotes();
    expect(list.map((q) => q.id)).toEqual(['c', 'b', 'a']);
    expect(list[0].context[0].text).toBe('before');
    expect(list[0].featured).toBe(false);
  });

  it('picking twice does not duplicate', () => {
    db.pickQuote(quote('a', '2026-11-16', 3));
    expect(db.listPickedQuotes().filter((q) => q.id === 'a')).toHaveLength(1);
  });

  it('featuring one clears the rest of its week only', () => {
    db.featureQuote('c');
    db.featureQuote('b');
    db.featureQuote('a');
    const byId = Object.fromEntries(db.listPickedQuotes().map((q) => [q.id, q.featured]));
    expect(byId).toEqual({ a: true, b: true, c: false });
    expect(db.featureQuote('nope')).toBe(0);
  });

  it('stores an exchange and lets a re-pick edit the printed text', () => {
    const lines = [{ name: 'A', tag: null, text: 'Watch the replay.' }, { name: 'B', tag: null, text: 'They won’t.' }];
    db.pickQuote(quote('x', '2026-11-09', 0, { lines }));
    db.pickQuote(quote('x', '2026-11-09', 0, { lines, text: 'edited' }));
    const x = db.listPickedQuotes().find((q) => q.id === 'x');
    expect(x.lines).toEqual(lines);
    expect(x.text).toBe('edited');
    db.unpickQuote('x');
  });

  it('unpick removes it', () => {
    expect(db.unpickQuote('b')).toBe(1);
    expect(db.listPickedQuotes().map((q) => q.id)).toEqual(['c', 'a']);
  });
});

describe('quote wall grouping', () => {
  it('leads each week with its featured quote, else the first', () => {
    const weeks = groupByWeek([
      { id: 'x', weekStart: '2026-11-23', featured: false },
      { id: 'y', weekStart: '2026-11-23', featured: true },
      { id: 'z', weekStart: '2026-11-16', featured: false },
    ]);
    expect(weeks.map((w) => [w.weekStart, w.lead.id, w.rest.map((q) => q.id)])).toEqual([
      ['2026-11-23', 'y', ['x']],
      ['2026-11-16', 'z', []],
    ]);
  });

  it('groups consecutive context lines by speaker', () => {
    const g = contextGroups([
      { name: 'A', text: '1', at: '2026-11-23 00:00:01' },
      { name: 'A', text: '2', at: '2026-11-23 00:00:02' },
      { name: 'B', text: '3', at: '2026-11-23 00:00:03', isQuote: true },
    ]);
    expect(g.map((x) => [x.author.userName, x.lines.length])).toEqual([['A', 2], ['B', 1]]);
    expect(g[1].lines[0].sentAt).toBe('2026-11-23T00:00:03Z');
  });

  it('mondayOf finds the UTC Monday', () => {
    expect(mondayOf(new Date('2026-12-05T12:00:00Z'))).toBe('2026-11-30');
    expect(mondayOf(new Date('2026-11-30T00:30:00Z'))).toBe('2026-11-30');
    expect(mondayOf(new Date('2026-11-29T23:00:00Z'))).toBe('2026-11-23');
  });
});
