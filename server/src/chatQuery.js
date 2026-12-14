/**
 * Chat search syntax: what one search field can say.
 *
 *   gg wp            every word, each matching the start of a word ("gg"
 *                    finds "ggwp", not "eggs")
 *   "gg wp"          that exact phrase, whole words
 *   kodo*            a word prefix (plain words already are; allowed anyway)
 *   -tower           leave out lines with that word ("-\"a b\"" for a phrase)
 *   from:Moon        by an author: battleTag (Moon#2356) exactly, or a name
 *                    prefix
 *   before:2026-12-01 / after:2026-11-01   received before / after a date
 *
 * parseChatQuery() turns the text into { terms, from, before, after };
 * ftsMatch() turns the terms into an FTS5 MATCH expression. Anything the
 * parser does not recognise is treated as words, so a stray quote or colon
 * never errors: it just searches for what was typed.
 */

const OPERATOR = /^(from|before|after):(.+)$/i;

// FTS5 string literal: wrap in double quotes, double any inside
const ftsString = (s) => `"${s.replace(/"/g, '""')}"`;

// Words the unicode61 tokenizer would see: letters and digits only
const words = (s) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Split the raw text into tokens, keeping "quoted phrases" (and -"negated
 * phrases") together. An unclosed quote runs to the end.
 */
function tokenize(text) {
  const tokens = [];
  const re = /(-?)"([^"]*)"?|(\S+)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[3] !== undefined) tokens.push({ raw: m[3], quoted: false });
    else tokens.push({ raw: `${m[1]}${m[2]}`, quoted: true, neg: m[1] === '-', phrase: m[2] });
  }
  return tokens;
}

// ISO-ish date -> sqlite datetime cursor, or null
function toCursor(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * -> {
 *   terms:  [{ text, phrase, prefix, neg }]   text is the words, space-joined
 *   from:   string | null
 *   before: sqlite datetime | null
 *   after:  sqlite datetime | null
 * }
 */
export function parseChatQuery(text) {
  const out = { terms: [], from: null, before: null, after: null };
  for (const tok of tokenize(String(text || ''))) {
    if (tok.quoted) {
      const w = words(tok.phrase);
      if (w.length) out.terms.push({ text: w.join(' '), phrase: true, prefix: false, neg: tok.neg });
      continue;
    }
    const op = tok.raw.match(OPERATOR);
    if (op) {
      const key = op[1].toLowerCase();
      const value = op[2].trim();
      if (key === 'from') { out.from = value; continue; }
      const cursor = toCursor(value);
      if (cursor) {
        // before: a date means before that day starts; after: a date means
        // after that day ends, so "after:2026-12-01" excludes the 1st
        if (key === 'before') out.before = cursor;
        else out.after = /^\d{4}-\d{2}-\d{2}$/.test(value) ? toCursor(`${value}T23:59:59Z`) : cursor;
        continue;
      }
      // not a date: fall through and search for the words
    }
    const neg = tok.raw.startsWith('-') && tok.raw.length > 1;
    const body = neg ? tok.raw.slice(1) : tok.raw;
    const w = words(body);
    if (!w.length) continue;
    // "ggwp!" is one word; "gg,wp" is two adjacent words, a phrase
    // unquoted words always match as prefixes; "kodo*" is the same thing
    out.terms.push({ text: w.join(' '), phrase: w.length > 1, prefix: true, neg });
  }
  return out;
}

// A prefix term's last word matches as a prefix ("gg wp"* finds "gg wpp")
const termExpr = (t) => (t.prefix ? `${ftsString(t.text)}*` : ftsString(t.text));

/**
 * FTS5 MATCH for the terms, or null when nothing positive is left to match
 * (negatives alone cannot be an FTS query; see negativeMatch).
 */
export function ftsMatch(terms) {
  const pos = terms.filter((t) => !t.neg).map(termExpr);
  if (!pos.length) return null;
  const neg = terms.filter((t) => t.neg).map(termExpr);
  const base = pos.join(' AND ');
  return neg.length ? `(${base}) NOT (${neg.join(' OR ')})` : base;
}

/** FTS5 MATCH for the negated terms alone (used as NOT IN), or null */
export function negativeMatch(terms) {
  const neg = terms.filter((t) => t.neg).map(termExpr);
  return neg.length ? neg.join(' OR ') : null;
}

/** The words a result should highlight: every positive term */
export function highlightTerms(terms) {
  return terms.filter((t) => !t.neg).map((t) => t.text);
}
