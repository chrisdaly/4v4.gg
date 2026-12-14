import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getMessages, getStats, getEvents, getEventsSummary, queryMessages, countMessages, locateMessage } from '../db.js';
import { addClient } from '../sse.js';
import { getOnlineUsers, getStatus } from '../signalr.js';
import { publicLimiter } from '../middleware/rateLimit.js';
import { isValidApiKey } from '../middleware/auth.js';
import { parseChatQuery, highlightTerms } from '../chatQuery.js';
import { generateMatchBlurb } from '../matchBlurb.js';

const router = Router();

// ── Public message search ───────────────────────────────
// Registered ahead of the router-wide publicLimiter: the /chat search panel
// fires a request per (debounced) keystroke, so it gets its own budget
// instead of eating the one shared with /messages and /stream.

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many search requests, try again in a minute' },
});

const SEARCH_SINCE_HOURS = { '24h': 24, '7d': 168, '30d': 720, all: null };
const SEARCH_MAX_LIMIT = 50;
// Without the admin key, search only reaches back this far
const PUBLIC_SINCE = '24h';

// ISO date -> received_at cursor (sqlite datetime('now') format, UTC).
// null when absent, undefined when unparseable.
function toCursor(value) {
  if (!value) return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

// GET /api/chat/search?q=&player=&fields=&since=24h|7d|30d|all&before=&after=&offset=&limit=
//   q       search syntax (chatQuery.js): words (each a word prefix),
//           "exact phrase", -exclude, from:author, before:/after:date
//   fields  'message' (default): words match the message text only;
//           'all': a single plain word also matches an author's name prefix
//   player  battleTag (exact) or name prefix; from: in q does the same
//   since   lookback, default 24h. Anything wider needs the admin key in
//           X-API-Key; without it the relay answers 403.
//   before/after  ISO bounds on received_at (optional), always inside `since`;
//           before:/after: in q do the same
// -> { query, player, since, windowHours, terms, results, total, offset, limit }
//   terms   the words a client should highlight in each result
router.get('/search', searchLimiter, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q && q.length < 2) {
    return res.status(400).json({ error: 'q must be at least 2 characters' });
  }
  const parsed = parseChatQuery(q);
  const player = String(req.query.player || parsed.from || '').trim();
  if (!parsed.terms.some((t) => !t.neg) && !player) {
    return res.status(400).json({ error: 'search for a word or from:someone, not only -exclusions' });
  }
  if (player && player.length < 2) {
    return res.status(400).json({ error: 'player must be at least 2 characters' });
  }
  const since = req.query.since === undefined ? PUBLIC_SINCE : String(req.query.since);
  if (!(since in SEARCH_SINCE_HOURS)) {
    return res.status(400).json({ error: 'since must be one of 24h, 7d, 30d, all' });
  }
  if (since !== PUBLIC_SINCE && !isValidApiKey(req.headers['x-api-key'])) {
    return res.status(403).json({ error: `Searching beyond ${PUBLIC_SINCE} needs the admin key` });
  }
  const before = toCursor(req.query.before);
  const after = toCursor(req.query.after);
  if (before === undefined || after === undefined) {
    return res.status(400).json({ error: 'before/after must be ISO dates' });
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), SEARCH_MAX_LIMIT);
  const offset = Math.max(parseInt(req.query.offset || '0', 10) || 0, 0);

  const plain = parsed.terms.length === 1 && !parsed.terms[0].neg && !parsed.terms[0].phrase && !parsed.from;
  const windowHours = SEARCH_SINCE_HOURS[since];
  const filters = {
    terms: parsed.terms,
    nameTerm: req.query.fields === 'all' && plain ? parsed.terms[0].text : null,
    player: player || null,
    playerMatch: 'prefix',
    sinceHours: windowHours,
    before: before || parsed.before,
    after: after || parsed.after,
  };
  let results;
  let total;
  try {
    results = queryMessages(filters, limit, offset);
    total = countMessages(filters);
  } catch (err) {
    // every term reaches FTS5 quoted, so this should not happen; if a query
    // still trips the parser, say so rather than 500
    if (/fts5|MATCH/i.test(err.message)) {
      return res.status(400).json({ error: 'could not read that search' });
    }
    throw err;
  }
  res.json({
    query: q || null,
    player: player || null,
    since,
    windowHours,
    terms: highlightTerms(parsed.terms),
    results,
    total,
    offset,
    limit,
  });
});

// GET /api/chat/locate?q=&player=
// Where one known line sits, anywhere in the archive: the newest message by
// `player` (battleTag exact, or name) whose text contains `q`. Answers
// { id, received_at } or 404, never the text, so it finds a line the caller
// already has (the home page's quote of the day) without being a search.
router.get('/locate', searchLimiter, (req, res) => {
  const q = String(req.query.q || '').trim();
  const player = String(req.query.player || '').trim();
  if (q.length < 2 || player.length < 2) {
    return res.status(400).json({ error: 'q and player are required' });
  }
  const hit = locateMessage(q, player);
  if (!hit) return res.status(404).json({ error: 'not found' });
  res.json({ id: hit.id, received_at: hit.received_at });
});

router.use(publicLimiter);

// Paginated message history (cursor-based)
router.get('/messages', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
  const before = req.query.before || null;
  const after = req.query.after || null;
  const messages = getMessages({ limit, before, after });
  res.json(messages);
});

// SSE stream - sends last 50 messages as initial history event, then live updates
router.get('/stream', (req, res) => {
  addClient(res);

  const history = getMessages({ limit: 50 });
  res.write(`event: history\ndata: ${JSON.stringify(history.reverse())}\n\n`);
  res.write(`event: users_init\ndata: ${JSON.stringify(getOnlineUsers())}\n\n`);
  // Current relay state so a fresh client sees auth_failed / banned at once
  res.write(`event: status\ndata: ${JSON.stringify({ state: getStatus().state })}\n\n`);
});

// LLM one-liner for a finished match - generated once, cached forever
router.get('/match-blurb/:matchId', async (req, res) => {
  const { matchId } = req.params;
  if (!/^[a-f0-9]{24}$/i.test(matchId)) {
    return res.status(400).json({ error: 'Invalid match id' });
  }
  const result = await generateMatchBlurb(matchId);
  res.json({
    matchId,
    blurb: result.blurb || null,
    parts: result.parts || null,
    pending: result.pending || false,
    retryInMs: result.retryInMs,
    badges: result.badges || [],
    rivals: result.rivals || [],
  });
});

// Chat stats - cached for 60s (runs ~12 aggregate queries)
const STATS_CACHE_TTL = 60_000;
let statsCache = { data: null, expires: 0 };

router.get('/stats', (_req, res) => {
  const now = Date.now();
  if (!statsCache.data || statsCache.expires <= now) {
    statsCache = { data: getStats(), expires: now + STATS_CACHE_TTL };
  }
  res.json(statsCache.data);
});

// ── Replay API ──────────────────────────────────────────

// GET /api/chat/events?from=ISO&to=ISO&types=join,leave,game_start,game_end
router.get('/events', (req, res) => {
  const { from, to, types } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: 'from and to query parameters required (ISO dates)' });
  }

  const typeList = types ? types.split(',').map(t => t.trim()).filter(Boolean) : null;
  const events = getEvents({ from, to, types: typeList });

  // Parse payload JSON for each event
  const parsed = events.map(e => ({
    id: e.id,
    type: e.type,
    timestamp: e.timestamp,
    payload: JSON.parse(e.payload),
  }));

  res.json({ events: parsed });
});

// GET /api/chat/events/summary - available date ranges and event counts
router.get('/events/summary', (_req, res) => {
  const summary = getEventsSummary();
  res.json(summary);
});

export default router;
