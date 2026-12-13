/**
 * Daily chat screen for smurf talk: "who is X", "X's smurf", "new account",
 * "same guy". Pure functions so they can be tested without a database.
 *
 * Talk about smurfs is common and mostly general ("anyone can make a new
 * account"), so a line is kept when it matches one of the patterns, and the
 * accounts it names are the ones that get screened. "who is X" counts only
 * when X is a ladder name, which drops "who is searching" and the like.
 */

const TALK = [
  /\bsmurf/i,
  /\b(\d+(st|nd|rd|th)|new|alt|main|second|other|another|old|which|real)\s+(acc|acct|account)s?\b/i,
  /\b(alt|smurf|main)\s+(of|from)\b/i,
  /\bsame\s+(guy|person|player|dude)\b/i,
];
const WHO_IS = /\bwho\s*(?:is|'?s|r|are)\s+([^\s?!.,]{3,})/gi;

const STOP = new Set(['the', 'and', 'you', 'him', 'his', 'her', 'she', 'they', 'this', 'that', 'what', 'who', 'whos',
  'smurf', 'account', 'acc', 'new', 'alt', 'main', 'same', 'guy', 'player', 'with', 'from', 'for', 'not', 'are',
  'was', 'one', 'all', 'just', 'gg', 'lol', 'game', 'team', 'orc', 'human', 'hum', 'elf', 'undead', 'random']);

/**
 * Lookup from lowercased name to battle tags. Names shorter than 3 letters or
 * that are everyday words are left out, since they match chat by accident.
 * @param {{battle_tag: string, name: string, last_date: string}[]} spans
 */
export function buildNameIndex(spans) {
  const index = new Map();
  for (const s of spans) {
    const name = (s.name || s.battle_tag.split('#')[0]).toLowerCase();
    if (name.length < 3 || STOP.has(name)) continue;
    if (!index.has(name)) index.set(name, []);
    index.get(name).push(s.battle_tag);
  }
  return index;
}

/** Ladder accounts a message names, except the speaker. */
function namedIn(message, nameIndex, speakerTag) {
  const out = new Set();
  for (const word of message.toLowerCase().split(/[^\p{L}\p{N}_]+/u)) {
    for (const tag of nameIndex.get(word) || []) if (tag !== speakerTag) out.add(tag);
  }
  return [...out];
}

/**
 * Flags smurf talk and groups it into conversations.
 * @param {{id, battle_tag, user_name, message, sent_at}[]} messages - oldest first
 * @param {Map<string, string[]>} nameIndex - from buildNameIndex
 * @param {{context?: number, gapMs?: number}} [opts]
 * @returns {{start, end, lines: {user, tag, message, sentAt, flagged}[], named: string[]}[]}
 */
export function screenChat(messages, nameIndex, { context = 3, gapMs = 10 * 60 * 1000 } = {}) {
  const flagged = [];
  messages.forEach((m, i) => {
    const text = m.message || '';
    let hit = TALK.some(re => re.test(text));
    if (!hit) {
      for (const [, word] of text.matchAll(WHO_IS)) {
        if (nameIndex.has(word.toLowerCase())) { hit = true; break; }
      }
    }
    if (hit) flagged.push(i);
  });

  // Flagged lines close together are one conversation; each keeps a few
  // lines either side so the reader sees who and what it is about
  const threads = [];
  for (const i of flagged) {
    const t = Date.parse(messages[i].sent_at);
    const last = threads[threads.length - 1];
    if (last && t - last.lastAt <= gapMs) { last.hits.push(i); last.lastAt = t; }
    else threads.push({ hits: [i], lastAt: t });
  }
  return threads.map(({ hits }) => {
    const from = Math.max(0, hits[0] - context);
    const to = Math.min(messages.length - 1, hits[hits.length - 1] + context);
    const hitSet = new Set(hits);
    const lines = [];
    const named = new Set();
    for (let i = from; i <= to; i++) {
      const m = messages[i];
      lines.push({ user: m.user_name, tag: m.battle_tag, message: m.message, sentAt: m.sent_at, flagged: hitSet.has(i) });
      if (hitSet.has(i)) for (const tag of namedIn(m.message, nameIndex, m.battle_tag)) named.add(tag);
    }
    return { start: lines[0].sentAt, end: lines[lines.length - 1].sentAt, lines, named: [...named] };
  });
}
