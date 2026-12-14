import { timingSafeEqual } from 'crypto';
import config from '../config.js';

// True when `key` is the admin API key (constant-time compare)
export function isValidApiKey(key) {
  if (!config.ADMIN_API_KEY || typeof key !== 'string' || key.length === 0) return false;
  const provided = Buffer.from(key);
  const expected = Buffer.from(config.ADMIN_API_KEY);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function requireApiKey(req, res, next) {
  if (!isValidApiKey(req.headers['x-api-key'])) {
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }
  next();
}
