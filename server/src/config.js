const config = {
  PORT: parseInt(process.env.PORT || '3002', 10),
  ADMIN_API_KEY: process.env.ADMIN_API_KEY || '',
  DB_PATH: process.env.DB_PATH || './data/chat.db',
  CORS_ORIGINS: (process.env.CORS_ORIGINS || 'https://4v4.gg,http://localhost:3000,http://localhost:3001').split(','),
  BOT_ENABLED: process.env.BOT_ENABLED === 'true',
  ANNOUNCE_ENABLED: process.env.ANNOUNCE_ENABLED === 'true',
  // Match blurbs: a Sonnet call per finished game, ~230 games a day. Off
  // until the generation is worth what it costs; cached blurbs still serve.
  BLURB_ENABLED: process.env.BLURB_ENABLED === 'true',
  // Daily/weekly news digests: the 2h daily refresh, midnight finalize and
  // the Monday 01:00 UTC weekly. Off: weeklies are hand-built through the
  // admin endpoints instead (auto issues broke the editorial rules).
  DIGEST_ENABLED: process.env.DIGEST_ENABLED === 'true',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || '',
  TWITCH_CLIENT_ID: process.env.TWITCH_CLIENT_ID || '',
  TWITCH_CLIENT_SECRET: process.env.TWITCH_CLIENT_SECRET || '',
  // Replicate (for FLUX image generation)
  REPLICATE_API_TOKEN: process.env.REPLICATE_API_TOKEN || '',
  // GitHub (for feedback issue creation)
  GITHUB_TOKEN: process.env.GITHUB_TOKEN || '',
  GITHUB_REPO: process.env.GITHUB_REPO || 'chrisdaly/4v4-gg',
  // Operator alert email (via Resend). Inert until both the key and the
  // recipient are set; see src/alerts.js.
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  ALERT_EMAIL_TO: process.env.ALERT_EMAIL_TO || '',
  ALERT_EMAIL_FROM: process.env.ALERT_EMAIL_FROM || '4v4.gg relay <onboarding@resend.dev>',
  // ML embed sidecar
  EMBED_URL: process.env.EMBED_URL || 'http://localhost:8081',
  // Replay storage directory (should be on persistent volume in production)
  REPLAY_DIR: process.env.REPLAY_DIR || './data/replays',
};

export default config;
