import { Router } from 'express';
import { publicLimiter } from '../middleware/rateLimit.js';
import rateLimit from 'express-rate-limit';
import { getMatchPlayerScoresByIds, getFreshPlayers, getReplayStory } from '../db.js';
import { enqueueStory, storyQueueState } from '../storyRunner.js';

const router = Router();

router.use(publicLimiter);

const MAX_IDS = 50;
const ID_RE = /^[0-9a-f]{24}$/;

// The five headline stats behind the MVP badge, the same five the match
// page ranks on (src/lib/matchNotes.js MVP_KEYS). Each player's score is the
// sum over the five of how many players in the match they are at or above.
const MVP_COLS = ['heroes_killed', 'exp_gained', 'gold_collected', 'units_killed', 'largest_army'];

function computeMvp(rows) {
  let best = null;
  let bestScore = -Infinity;
  for (const r of rows) {
    let sum = 0;
    for (const col of MVP_COLS) {
      const v = r[col] ?? 0;
      sum += rows.filter((o) => (o[col] ?? 0) <= v).length;
    }
    if (sum > bestScore) {
      bestScore = sum;
      best = r.battle_tag;
    }
  }
  return best;
}

// GET /api/matches/:id/story -> { status: none|queued|running|ready|failed|unsupported|no_replay, story? }
// The story JSON is stored as text and sent as is, without parsing it on the request thread.
router.get('/:id/story', (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'bad match id' });
  const row = getReplayStory(id);
  if (!row) return res.json({ status: 'none' });
  if (row.status === 'ready' && row.story) {
    res.type('application/json');
    return res.send(`{"status":"ready","updatedAt":${JSON.stringify(row.updated_at)},"story":${row.story}}`);
  }
  res.json({ status: row.status, updatedAt: row.updated_at, ...(row.status === 'queued' ? storyQueueState() : {}) });
});

// POST /api/matches/:id/story -> queue the story (the match page's Analyze button)
const analyzeLimiter = rateLimit({ windowMs: 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many analyze requests, try again in a minute' } });
router.post('/:id/story', analyzeLimiter, (req, res) => {
  const { id } = req.params;
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'bad match id' });
  res.json({ status: enqueueStory(id, { requested: true }), ...storyQueueState() });
});

// GET /api/matches/fresh?days=21&gap=60
// -> { since, players: [{ battleTag, firstSeen, returning, prevDate, maxMmr, games }] }
//
// Accounts that started playing, or came back after more than `gap` idle
// days, within the last `days`. Read from daily_player_stats, so it only
// knows games the importer has seen (4v4, since early 2026).
router.get('/fresh', (req, res) => {
  const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 21));
  const gap = Math.min(365, Math.max(7, parseInt(req.query.gap, 10) || 60));
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const players = getFreshPlayers(since, gap).map((r) => ({
    battleTag: r.battle_tag,
    firstSeen: r.first_recent,
    returning: r.prev_date != null,
    prevDate: r.prev_date,
    maxMmr: r.max_mmr,
    games: r.games,
  }));
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ since, players });
});

// GET /api/matches/mvp?ids=a,b,c
// -> { mvp: { "a": "Tag#123" | null } }
//
// The per-player score lines behind this are fetched nightly for the previous
// day's 4v4 games (digest.js fetchDailyMatchScores), so a match from today, or
// a 1v1, comes back null rather than costing a W3C round trip here.
router.get('/mvp', (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => ID_RE.test(id))
    .slice(0, MAX_IDS);
  if (ids.length === 0) {
    return res.status(400).json({ error: 'ids query parameter is required' });
  }

  const byMatch = new Map(ids.map((id) => [id, []]));
  for (const row of getMatchPlayerScoresByIds(ids)) {
    byMatch.get(row.match_id)?.push(row);
  }
  const mvp = {};
  for (const [id, rows] of byMatch) {
    mvp[id] = rows.length ? computeMvp(rows) : null;
  }

  // A stored result never changes; a missing one fills in overnight
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ mvp });
});

export default router;
