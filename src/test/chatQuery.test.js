import { describe, it, expect } from 'vitest';
import { parseChatQuery, ftsMatch, negativeMatch, highlightTerms } from '../../server/src/chatQuery.js';
import { termsPattern } from '../components/chat/ChatArchiveSearch';

const match = (q) => ftsMatch(parseChatQuery(q).terms);

describe('chat search syntax', () => {
  it('matches plain words as word prefixes, all of them', () => {
    expect(match('gg wp')).toBe('"gg"* AND "wp"*');
  });

  it('keeps a quoted phrase exact and whole-word', () => {
    expect(match('"gg wp"')).toBe('"gg wp"');
  });

  it('leaves out negated words and phrases', () => {
    expect(match('rush -tower -"no tp"')).toBe('("rush"*) NOT ("tower"* OR "no tp")');
    // negatives alone are not an FTS query; the relay answers 400 for them
    const neg = parseChatQuery('-noob').terms;
    expect(ftsMatch(neg)).toBeNull();
    expect(negativeMatch(neg)).toBe('"noob"*');
  });

  it('reads from:, before: and after:, and keeps them out of the words', () => {
    const p = parseChatQuery('kodo from:Moon#2356 before:2026-12-01 after:2026-11-01');
    expect(p.from).toBe('Moon#2356');
    expect(p.before).toBe('2026-12-01 00:00:00');
    // after a date means after that whole day
    expect(p.after).toBe('2026-11-01 23:59:59');
    expect(ftsMatch(p.terms)).toBe('"kodo"*');
  });

  it('searches for an operator it cannot read instead of failing', () => {
    expect(match('before:soon')).toBe('"before soon"*');
  });

  it('never lets typed quotes or punctuation break the FTS expression', () => {
    expect(match('4v4.gg')).toBe('"4v4 gg"*');
    expect(match('"unclosed phrase')).toBe('"unclosed phrase"');
    expect(match('""')).toBeNull();
    expect(match('a"b')).toBe('"a b"*');
  });

  it('hands back the positive terms to highlight', () => {
    expect(highlightTerms(parseChatQuery('"gg wp" kodo -tower from:x').terms)).toEqual(['gg wp', 'kodo']);
  });
});

describe('result highlighting', () => {
  it('marks words and phrases across punctuation, longest first', () => {
    const re = termsPattern(['gg wp', 'gg']);
    expect('so GG, wp all'.split(re)).toEqual(['so ', 'GG, wp', ' all']);
  });

  it('marks nothing for no terms', () => {
    expect(termsPattern([])).toBeNull();
  });
});
