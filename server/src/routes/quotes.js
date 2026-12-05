import { Router } from 'express';
import { requireApiKey } from '../middleware/auth.js';
import { listPickedQuotes, pickQuote, unpickQuote, featureQuote } from '../db.js';

/**
 * Chat quotes for the /news page. Nothing reaches the public list unless an
 * admin picked it: the candidates come from /api/admin/story-candidates,
 * which ranks by laughs and is too noisy to publish as-is.
 */
const router = Router();

router.get('/', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 200);
  res.json({ quotes: listPickedQuotes(limit) });
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.post('/pick', requireApiKey, (req, res) => {
  const q = req.body || {};
  if (typeof q.id !== 'string' || !q.id || typeof q.text !== 'string' || !q.text
      || typeof q.name !== 'string' || !q.name || typeof q.at !== 'string'
      || !DATE_RE.test(String(q.weekStart || ''))) {
    return res.status(400).json({ error: 'id, name, text, at and weekStart (YYYY-MM-DD) are required' });
  }
  // Context is what the reader sees around the quote: keep it to the lines
  // the picker showed, never the whole archive window.
  const context = Array.isArray(q.context)
    ? q.context.slice(0, 12).map((c) => ({
        at: String(c.at || ''), name: String(c.name || ''), tag: c.tag ? String(c.tag) : null,
        text: String(c.text || ''), isQuote: !!c.isQuote,
      }))
    : [];
  // An exchange: the printed lines, each with its speaker. Edited for
  // spelling and punctuation only; the context keeps what was really said.
  const lines = Array.isArray(q.lines)
    ? q.lines.slice(0, 6)
        .map((l) => ({ name: String(l.name || ''), tag: l.tag ? String(l.tag) : null, text: String(l.text || '') }))
        .filter((l) => l.name && l.text)
    : [];
  pickQuote({ ...q, context, lines });
  res.json({ ok: true });
});

router.delete('/:id', requireApiKey, (req, res) => {
  res.json({ ok: true, removed: unpickQuote(req.params.id) });
});

router.post('/:id/feature', requireApiKey, (req, res) => {
  if (!featureQuote(req.params.id)) return res.status(404).json({ error: 'Not a picked quote' });
  res.json({ ok: true });
});

export default router;
