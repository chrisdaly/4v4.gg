import Database from 'better-sqlite3';
import { ftsMatch, negativeMatch } from './chatQuery.js';
import { mkdirSync, existsSync, unlinkSync } from 'fs';
import { execSync } from 'child_process';
import { dirname } from 'path';
import config from './config.js';
import { groupTransitionCounts } from './groupTransitions.js';
import { PARSER_VERSION } from './replayParser.js';
import { buildTimings, firstHeroId } from './buildTags.js';
import { classifyGame, spawnSides } from './playstyleGame.js';

let db;

/**
 * Read-only connection for worker threads (suspectsWorker.js). No schema
 * setup and no recovery: the main thread's initDb() owns both.
 */
export function openDbReadOnly() {
  db = new Database(config.DB_PATH, { readonly: true });
  db.pragma('busy_timeout = 5000');
  db.pragma('cache_size = -20000');
}

function tryAddColumn(sql) {
  try {
    db.exec(sql);
  } catch (err) {
    if (!String(err.message).includes('duplicate column')) throw err;
  }
}

export function initDb() {
  mkdirSync(dirname(config.DB_PATH), { recursive: true });

  // Recovery: never destroy data automatically. The WAL holds committed
  // transactions, and a failed .recover must not be replaced by an empty DB -
  // both cases need an operator (restore from Litestream/snapshot, or run
  // .recover by hand with enough free disk).
  try {
    db = new Database(config.DB_PATH);
    db.pragma('journal_mode = WAL');
  } catch (err) {
    const code = err.code || '';
    if (code.startsWith('SQLITE_IOERR')) {
      console.error(`[DB] FATAL: SQLite I/O error (${code}) opening ${config.DB_PATH}.`);
      console.error('[DB] Likely cause: disk full or unreadable WAL/SHM. NOT deleting the WAL - it contains committed writes.');
      console.error('[DB] Operator action: free disk space (check /data/replays), then restart. If the WAL itself is damaged, copy db+wal+shm aside before any repair attempt.');
      process.exit(1);
    } else if (code === 'SQLITE_CORRUPT') {
      console.log('[DB] Database is corrupt, attempting rebuild via .recover...');
      try { if (db) db.close(); } catch { /* ignore */ }
      const backupPath = config.DB_PATH + '.corrupt';
      const recoveredPath = config.DB_PATH + '.recovered';
      // Rename corrupt DB, dump what's recoverable, and recreate
      execSync(`mv "${config.DB_PATH}" "${backupPath}"`);
      try {
        execSync(`sqlite3 "${backupPath}" ".recover" | sqlite3 "${recoveredPath}"`, { timeout: 300000 });
        execSync(`mv "${recoveredPath}" "${config.DB_PATH}"`);
        console.log(`[DB] Rebuild from .recover successful (corrupt original kept at ${backupPath})`);
      } catch (rebuildErr) {
        // Put the corrupt DB back so the operator sees the original state.
        if (existsSync(recoveredPath)) unlinkSync(recoveredPath);
        if (!existsSync(config.DB_PATH)) execSync(`mv "${backupPath}" "${config.DB_PATH}"`);
        console.error('[DB] FATAL: .recover failed:', rebuildErr.message);
        console.error('[DB] Refusing to start with an empty database. Restore from Litestream/snapshot, or run .recover manually with enough free disk.');
        process.exit(1);
      }
      db = new Database(config.DB_PATH);
      db.pragma('journal_mode = WAL');
    } else {
      throw err;
    }
  }
  db.pragma('busy_timeout = 5000');
  db.pragma('cache_size = -20000'); // limit SQLite page cache to ~20MB

  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id          TEXT PRIMARY KEY,
      battle_tag  TEXT NOT NULL,
      user_name   TEXT NOT NULL,
      clan_tag    TEXT DEFAULT '',
      message     TEXT NOT NULL,
      sent_at     TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      room        TEXT NOT NULL DEFAULT '4 vs 4',
      deleted     INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_messages_sent_at ON messages(sent_at DESC);
    -- search windows and their newest-first order run on received_at
    CREATE INDEX IF NOT EXISTS idx_messages_received_at ON messages(received_at);

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_digests (
      date       TEXT PRIMARY KEY,
      digest     TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS weekly_digests (
      week_start TEXT PRIMARY KEY,
      week_end   TEXT NOT NULL,
      digest     TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS events (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      type      TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      payload   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp);
    CREATE INDEX IF NOT EXISTS idx_events_type ON events(type);

    CREATE TABLE IF NOT EXISTS streamers (
      twitch_login  TEXT PRIMARY KEY,
      twitch_id     TEXT,
      display_name  TEXT,
      battle_tag    TEXT,
      active        INTEGER NOT NULL DEFAULT 1,
      added_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS clips (
      clip_id        TEXT PRIMARY KEY,
      twitch_login   TEXT NOT NULL,
      title          TEXT NOT NULL,
      url            TEXT NOT NULL,
      embed_url      TEXT NOT NULL,
      thumbnail_url  TEXT NOT NULL,
      creator_name   TEXT NOT NULL DEFAULT '',
      view_count     INTEGER NOT NULL DEFAULT 0,
      duration       REAL NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL,
      fetched_at     TEXT NOT NULL DEFAULT (datetime('now')),
      game_id        TEXT DEFAULT '',
      featured       INTEGER NOT NULL DEFAULT 0,
      featured_at    TEXT,
      tag            TEXT,
      relevance_score REAL DEFAULT 0,
      hidden         INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_clips_created ON clips(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clips_featured ON clips(featured, featured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clips_streamer ON clips(twitch_login, created_at DESC);

    CREATE TABLE IF NOT EXISTS clip_fetch_log (
      twitch_login TEXT NOT NULL,
      fetched_date TEXT NOT NULL,
      clip_count   INTEGER NOT NULL DEFAULT 0,
      fetched_at   TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (twitch_login, fetched_date)
    );
  `);

  // Migration: the English translation of a non-Latin message, written once
  // when the model answers. It used to live only in the SSE broadcast, so it
  // survived about two seconds: a reload or a scroll back through history
  // left every Russian and Chinese line untranslated.
  tryAddColumn(`ALTER TABLE messages ADD COLUMN translation TEXT`);

  // Migration: add player_tag column to clips
  tryAddColumn(`ALTER TABLE clips ADD COLUMN player_tag TEXT`);

  // Migration: add auto_feature column to streamers
  tryAddColumn(`ALTER TABLE streamers ADD COLUMN auto_feature INTEGER NOT NULL DEFAULT 0`);

  // Migration: add draft column to daily_digests
  tryAddColumn(`ALTER TABLE daily_digests ADD COLUMN draft TEXT`);

  // Migration: add match_context column to daily_digests
  tryAddColumn(`ALTER TABLE daily_digests ADD COLUMN match_context TEXT`);

  // Migration: add hidden_avatars column to daily_digests
  tryAddColumn(`ALTER TABLE daily_digests ADD COLUMN hidden_avatars TEXT`);

  // Migration: add clips column to daily_digests (JSON array of clip data)
  tryAddColumn(`ALTER TABLE daily_digests ADD COLUMN clips TEXT`);

  // Migration: add is_4v4 and match_id columns to clips
  tryAddColumn(`ALTER TABLE clips ADD COLUMN is_4v4 INTEGER DEFAULT NULL`);
  tryAddColumn(`ALTER TABLE clips ADD COLUMN match_id TEXT`);

  // Migration: daily_player_stats table for weekly aggregation
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_player_stats (
      date        TEXT NOT NULL,
      battle_tag  TEXT NOT NULL,
      name        TEXT NOT NULL,
      race        INTEGER,
      wins        INTEGER NOT NULL DEFAULT 0,
      losses      INTEGER NOT NULL DEFAULT 0,
      mmr_change  REAL NOT NULL DEFAULT 0,
      current_mmr INTEGER NOT NULL DEFAULT 0,
      form        TEXT NOT NULL DEFAULT '',
      win_streak  INTEGER NOT NULL DEFAULT 0,
      loss_streak INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, battle_tag)
    );
  `);

  // Migration: ensure unique constraint on daily_player_stats (fix for tables created before PK was added)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_dps_date_tag ON daily_player_stats(date, battle_tag)`);

  // Migration: daily_matches table for weekly upset detection
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_matches (
      match_id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      map_name TEXT,
      team1_avg_mmr REAL,
      team2_avg_mmr REAL,
      team1_races TEXT,
      team2_races TEXT,
      team1_won INTEGER,
      team1_tags TEXT,
      team2_tags TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_daily_matches_date ON daily_matches(date);
  `);

  // Migration: ensure unique constraint on daily_matches (fix for tables created before PK was added)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_dm_match_id ON daily_matches(match_id)`);

  // Migration: add individual MMR columns to daily_matches
  tryAddColumn(`ALTER TABLE daily_matches ADD COLUMN team1_mmrs TEXT`);
  tryAddColumn(`ALTER TABLE daily_matches ADD COLUMN team2_mmrs TEXT`);

  // Migration: add clips and stats columns to weekly_digests
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN clips TEXT`);
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN stats TEXT`);

  // Migration: add cover_image BLOB column to weekly_digests
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN cover_image BLOB`);

  // Migration: add draft column to weekly_digests (editorial mode)
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN draft TEXT`);

  // Migration: add digest_json column to weekly_digests (structured JSON format)
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN digest_json TEXT`);

  // Migration: add published column to weekly_digests (0 = draft, 1 = published)
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN published INTEGER NOT NULL DEFAULT 0`);

  // Migration: add cover_position column (CSS object-position value, e.g. "50% 30%")
  tryAddColumn(`ALTER TABLE weekly_digests ADD COLUMN cover_position TEXT`);

  // Migration: ensure week_start has a unique index (table may have been created without PRIMARY KEY)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_digests_week_start ON weekly_digests(week_start)`);

  // Migration: match_player_scores table for per-match detail stats
  db.exec(`
    CREATE TABLE IF NOT EXISTS match_player_scores (
      match_id TEXT NOT NULL,
      battle_tag TEXT NOT NULL,
      date TEXT NOT NULL,
      heroes_killed INTEGER DEFAULT 0,
      items_obtained INTEGER DEFAULT 0,
      mercs_hired INTEGER DEFAULT 0,
      exp_gained INTEGER DEFAULT 0,
      units_produced INTEGER DEFAULT 0,
      units_killed INTEGER DEFAULT 0,
      largest_army INTEGER DEFAULT 0,
      gold_collected INTEGER DEFAULT 0,
      lumber_collected INTEGER DEFAULT 0,
      gold_upkeep_lost INTEGER DEFAULT 0,
      duration_seconds INTEGER DEFAULT 0,
      heroes TEXT,
      PRIMARY KEY (match_id, battle_tag)
    );
    CREATE INDEX IF NOT EXISTS idx_mps_date ON match_player_scores(date);
  `);

  // Migration: add duration_seconds column to match_player_scores
  tryAddColumn(`ALTER TABLE match_player_scores ADD COLUMN duration_seconds INTEGER DEFAULT 0`);

  // Cover image generations - stores every generated image with metadata
  db.exec(`
    CREATE TABLE IF NOT EXISTS cover_generations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start  TEXT NOT NULL,
      headline    TEXT,
      scene       TEXT,
      style       TEXT,
      full_prompt TEXT,
      image       BLOB NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_cover_gen_week ON cover_generations(week_start, created_at DESC);
  `);

  // Variant generation tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS weekly_gen_jobs (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      week_start  TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'pending',
      total       INTEGER NOT NULL DEFAULT 3,
      completed   INTEGER NOT NULL DEFAULT 0,
      error       TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS weekly_variants (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id      INTEGER NOT NULL REFERENCES weekly_gen_jobs(id),
      week_start  TEXT NOT NULL,
      variant_idx INTEGER NOT NULL,
      narrative   TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(job_id, variant_idx)
    );
  `);

  // ── Replay tables ──────────────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS replays (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      filename        TEXT NOT NULL,
      file_path       TEXT NOT NULL,
      file_size       INTEGER NOT NULL,
      uploaded_at     TEXT NOT NULL DEFAULT (datetime('now')),
      game_name       TEXT,
      game_duration   INTEGER,
      map_name        TEXT,
      match_type      TEXT,
      w3c_match_id    TEXT,
      match_date      TEXT,
      parse_status    TEXT NOT NULL DEFAULT 'pending',
      parse_error     TEXT,
      raw_parsed      TEXT
    );

    CREATE TABLE IF NOT EXISTS replay_players (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      replay_id   INTEGER NOT NULL REFERENCES replays(id),
      player_id   INTEGER NOT NULL,
      player_name TEXT NOT NULL,
      team_id     INTEGER,
      race        TEXT,
      apm         REAL,
      battle_tag  TEXT,
      UNIQUE(replay_id, player_id)
    );

    CREATE TABLE IF NOT EXISTS replay_chat (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      replay_id   INTEGER NOT NULL REFERENCES replays(id),
      player_id   INTEGER NOT NULL,
      player_name TEXT NOT NULL,
      message     TEXT NOT NULL,
      time_ms     INTEGER NOT NULL,
      mode        TEXT NOT NULL DEFAULT 'All'
    );

    CREATE TABLE IF NOT EXISTS replay_player_actions (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      replay_id       INTEGER NOT NULL REFERENCES replays(id),
      player_id       INTEGER NOT NULL,
      assigngroup     INTEGER DEFAULT 0,
      rightclick      INTEGER DEFAULT 0,
      basic           INTEGER DEFAULT 0,
      buildtrain      INTEGER DEFAULT 0,
      ability         INTEGER DEFAULT 0,
      item            INTEGER DEFAULT 0,
      select_count    INTEGER DEFAULT 0,
      removeunit      INTEGER DEFAULT 0,
      subgroup        INTEGER DEFAULT 0,
      selecthotkey    INTEGER DEFAULT 0,
      esc             INTEGER DEFAULT 0,
      timed_segments  TEXT,
      group_hotkeys   TEXT,
      heroes          TEXT,
      units_summary   TEXT,
      buildings_summary TEXT,
      early_game_sequence TEXT,
      group_compositions TEXT,
      parser_version  INTEGER,
      UNIQUE(replay_id, player_id)
    );
  `);
  // Migration: which parser standard the row's sequence was written at
  // (PARSER_VERSION in replayParser.js; NULL = before 2026-11-18). Also kept
  // per game on replays, which is what coverage and re-parse query: rows of
  // replay_player_actions hold the sequence blobs, so any scan of that table
  // reads gigabytes and stalls the relay for minutes.
  tryAddColumn(`ALTER TABLE replay_player_actions ADD COLUMN parser_version INTEGER`);
  tryAddColumn(`ALTER TABLE replays ADD COLUMN parser_version INTEGER`);

  // Migration: add file_hash column to replays for dedup
  tryAddColumn(`ALTER TABLE replays ADD COLUMN file_hash TEXT`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_replays_file_hash ON replays(file_hash)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_replays_w3c ON replays(w3c_match_id)`);

  // Indexes for replay_players and replay_player_actions lookup by battle_tag
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rp_battle_tag ON replay_players(battle_tag)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_rpa_replay_id ON replay_player_actions(replay_id)`);

  // Migration: add group_compositions column if missing
  tryAddColumn('ALTER TABLE replay_player_actions ADD COLUMN group_compositions TEXT');

  // ── Player fingerprints table ─────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS player_fingerprints (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      replay_id    INTEGER NOT NULL REFERENCES replays(id),
      player_id    INTEGER NOT NULL,
      battle_tag   TEXT,
      player_name  TEXT NOT NULL,
      race         TEXT,
      vector       TEXT NOT NULL,
      action_seg   TEXT NOT NULL,
      apm_seg      TEXT NOT NULL,
      hotkey_seg   TEXT NOT NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(replay_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_fp_battle_tag ON player_fingerprints(battle_tag);
  `);

  // ── On-demand import priority queue ──────────────────
  // Survives restarts; drip drains this before regular discovery each cycle.
  db.exec(`
    CREATE TABLE IF NOT EXISTS import_priority_queue (
      battle_tag   TEXT PRIMARY KEY,
      requested_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
      attempts     INTEGER NOT NULL DEFAULT 0
    );
  `);

  // ── Match blurbs (LLM one-liners) ──
  // Two-phase: an immediate provisional blurb at match end, optionally
  // rewritten once post-game lounge reactions arrive, then finalized.
  db.exec(`
    CREATE TABLE IF NOT EXISTS match_blurbs (
      match_id   TEXT PRIMARY KEY,
      blurb      TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  tryAddColumn(`ALTER TABLE match_blurbs ADD COLUMN finalized INTEGER NOT NULL DEFAULT 1`);
  tryAddColumn(`ALTER TABLE match_blurbs ADD COLUMN end_time_ms INTEGER`);
  tryAddColumn(`ALTER TABLE match_blurbs ADD COLUMN rivals TEXT`);
  tryAddColumn(`ALTER TABLE match_blurbs ADD COLUMN blurb_parts TEXT`);

  // ── Replay stories (the match page's story, built from the replay) ──
  // status: queued | running | ready | failed | unsupported | no_replay
  db.exec(`
    CREATE TABLE IF NOT EXISTS replay_stories (
      match_id    TEXT PRIMARY KEY,
      status      TEXT NOT NULL,
      story       TEXT,
      error       TEXT,
      requested   INTEGER NOT NULL DEFAULT 0,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // ── Feedback issues table ─────────────────────────
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback_issues (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger_msg_ids     TEXT NOT NULL,
      github_issue_number INTEGER,
      github_issue_url    TEXT,
      ai_type             TEXT,
      ai_title            TEXT,
      ai_priority         TEXT,
      actionable          INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Migration: add early_game_sequence column to replay_player_actions
  tryAddColumn(`ALTER TABLE replay_player_actions ADD COLUMN early_game_sequence TEXT`);

  // Migration: add full_action_sequence column for nanoGPT training data
  tryAddColumn(`ALTER TABLE replay_player_actions ADD COLUMN full_action_sequence TEXT`);
  // Control-group switch counts per replay and player (groupTransitions.js).
  // A table of its own: a column on replay_player_actions would sit after the
  // click sequence, and reading it would mean walking that sequence on disk.
  // Chris's verdicts on suspect pairs: 'same' or 'different'. Tags stored in
  // sorted order so a pair has one row. Test cases for scripts/eval-combined.mjs.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pair_labels (
      tag_a      TEXT NOT NULL,
      tag_b      TEXT NOT NULL,
      label      TEXT NOT NULL CHECK (label IN ('same', 'different')),
      labelled_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tag_a, tag_b)
    )
  `);
  // Pairs being watched: suspicious, not yet called. Own table for the same
  // reason as pair_unsure: never a test case until it becomes same/different.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pair_watch (
      tag_a      TEXT NOT NULL,
      tag_b      TEXT NOT NULL,
      notes      TEXT NOT NULL DEFAULT '',
      labelled_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tag_a, tag_b)
    )
  `);
  // Pairs Chris looked at and couldn't call. Kept apart from pair_labels
  // (whose CHECK allows only same/different) so they are never test cases;
  // they only leave the review queue.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pair_unsure (
      tag_a      TEXT NOT NULL,
      tag_b      TEXT NOT NULL,
      labelled_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tag_a, tag_b)
    )
  `);
  // Chat quotes Chris picked for the public /news page. A copy, not a
  // reference into messages: the picked text and the context he saw when he
  // picked it are what goes public, whatever later happens to the archive.
  db.exec(`
    CREATE TABLE IF NOT EXISTS picked_quotes (
      quote_id   TEXT PRIMARY KEY,
      week_start TEXT NOT NULL,
      said_at    TEXT NOT NULL,
      name       TEXT NOT NULL,
      tag        TEXT,
      text       TEXT NOT NULL,
      laughs     INTEGER NOT NULL DEFAULT 0,
      context    TEXT NOT NULL DEFAULT '[]',
      lines      TEXT NOT NULL DEFAULT '[]',
      featured   INTEGER NOT NULL DEFAULT 0,
      picked_at  TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS replay_group_transitions (
      replay_id   INTEGER NOT NULL,
      player_id   INTEGER NOT NULL,
      transitions TEXT NOT NULL,
      PRIMARY KEY (replay_id, player_id)
    )
  `);
  // When each building was first ordered, per player per game, plus the units
  // summary again. Small on purpose: build tags and the race baselines read
  // this, never replay_player_actions, whose rows carry the click logs.
  db.exec(`
    CREATE TABLE IF NOT EXISTS replay_player_builds (
      replay_id INTEGER NOT NULL,
      player_id INTEGER NOT NULL,
      timings   TEXT NOT NULL,
      units     TEXT,
      PRIMARY KEY (replay_id, player_id)
    )
  `);
  // The hero taken first: '' when none, NULL until the hero backfill reads it
  tryAddColumn(`ALTER TABLE replay_player_builds ADD COLUMN first_hero TEXT`);
  // Path and stance of the game as JSON: '' when the click log has no orders, NULL until the playstyle backfill reads it
  tryAddColumn(`ALTER TABLE replay_player_builds ADD COLUMN playstyle TEXT`);
  // Lobby slot and first building position as JSON, for inside or outside spawn. Only games imported since it was added
  tryAddColumn(`ALTER TABLE replay_player_builds ADD COLUMN spawn TEXT`);

  // Migration: add embedding column for nanoGPT embeddings
  tryAddColumn(`ALTER TABLE player_fingerprints ADD COLUMN embedding TEXT`);

  // Migration: add new fingerprint segment columns (tempo, intensity, transitions, rhythm)
  for (const col of ['tempo_seg', 'intensity_seg', 'transitions_seg', 'rhythm_seg']) {
    tryAddColumn(`ALTER TABLE player_fingerprints ADD COLUMN ${col} TEXT`);
  }

  // Blog posts - markdown content with publish/draft workflow
  db.exec(`
    CREATE TABLE IF NOT EXISTS blog_posts (
      slug        TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      date        TEXT NOT NULL,
      tags        TEXT NOT NULL DEFAULT '[]',
      content     TEXT NOT NULL DEFAULT '',
      published   INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Migration: add cover_image column to blog_posts
  tryAddColumn(`ALTER TABLE blog_posts ADD COLUMN cover_image TEXT`);

  // Style thumbnails - preview images for style presets
  db.exec(`
    CREATE TABLE IF NOT EXISTS style_thumbnails (
      style_id    TEXT PRIMARY KEY,
      image       BLOB NOT NULL,
      prompt      TEXT,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Validation pairs - known smurf-main pairs for ground-truth testing
  db.exec(`
    -- The country matchmaking saw for a player's connection in one ladder game.
    -- W3C keeps only the latest on the profile; the history is what shows an
    -- account's usual country through a trip or a VPN session.
    CREATE TABLE IF NOT EXISTS player_game_countries (
      battle_tag TEXT NOT NULL,
      match_id   TEXT NOT NULL,
      played_at  TEXT,
      country    TEXT NOT NULL,
      PRIMARY KEY (battle_tag, match_id)
    );
    CREATE TABLE IF NOT EXISTS player_countries (
      battle_tag TEXT PRIMARY KEY,
      country    TEXT,
      fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS validation_pairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag_main TEXT NOT NULL,
      tag_smurf TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(tag_main, tag_smurf)
    );
  `);
  // Whether a confirmed pair is named on the two profiles. Off by default:
  // pairs are confirmed for training the scorer first, and some (Chris's own)
  // are never to be announced.
  tryAddColumn('ALTER TABLE validation_pairs ADD COLUMN public INTEGER NOT NULL DEFAULT 0');

  // Migration: fix messages with NULL deleted (bug from Feb 23-25 2026)
  const fixed = db.prepare(`UPDATE messages SET deleted = 0 WHERE deleted IS NULL`).run();
  if (fixed.changes > 0) {
    console.log(`[DB] Fixed ${fixed.changes} messages with NULL deleted column`);
  }

  // Migration: ensure daily_digests has UNIQUE constraint on date (required for ON CONFLICT)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_digests_date ON daily_digests(date)`);

  // Startup recovery: mark any running jobs as error
  db.prepare(`
    UPDATE weekly_gen_jobs SET status = 'error', error = 'Server restarted', updated_at = datetime('now')
    WHERE status IN ('pending', 'running')
  `).run();

  setupMessageSearch();

  return db;
}

/* ── Full-text message search (FTS5) ──────────────────────
   messages_fts holds its own copy of each message's text keyed by msg_id
   (not by rowid: the messages table has a TEXT primary key, and its rowids
   are not stable across a VACUUM). Deleted lines stay in the index and are
   dropped by the join on messages.deleted.

   New lines arrive through the insert trigger. Lines from before the index
   existed are copied in by startFtsBackfill() in small batches, so the
   relay keeps serving while it runs; until it finishes, search uses LIKE
   (see buildMessageFilter). Progress lives in settings, so a restart resumes
   it rather than starting over. */

const FTS_BACKFILL_KEY = 'fts_backfill';
const FTS_BATCH = 5000;
let ftsReady = false;

function setupMessageSearch() {
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
      message, msg_id UNINDEXED,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  // The trigger and the backfill's upper bound are set together: every
  // line at or below `until` predates the trigger, every line above it has
  // gone through it.
  db.transaction(() => {
    const hasTrigger = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'messages_fts_ai'`).get();
    if (hasTrigger) return;
    db.exec(`
      CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts (message, msg_id) VALUES (new.message, new.id);
      END;
    `);
    const until = db.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM messages').get().m;
    db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
      .run(FTS_BACKFILL_KEY, JSON.stringify({ done: 0, until }));
  })();
  const state = readFtsState();
  ftsReady = !state || state.done >= state.until;
}

function readFtsState() {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(FTS_BACKFILL_KEY);
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}

/** True once every message is in the full-text index */
export function isFtsReady() {
  return ftsReady;
}

/**
 * Copy pre-index lines into messages_fts, FTS_BATCH at a time, yielding
 * between batches. Safe to call on every start; returns at once when done.
 */
export function startFtsBackfill({ pauseMs = 50, onDone } = {}) {
  const insert = db.prepare(`
    INSERT INTO messages_fts (message, msg_id)
    SELECT message, id FROM messages WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?
  `);
  const lastRowid = db.prepare(`
    SELECT MAX(rowid) AS m FROM (SELECT rowid FROM messages WHERE rowid > ? AND rowid <= ? ORDER BY rowid LIMIT ?)
  `);
  const save = db.prepare(`UPDATE settings SET value = ? WHERE key = ?`);
  const step = db.transaction((state) => {
    const next = lastRowid.get(state.done, state.until, FTS_BATCH).m;
    if (next == null) return { ...state, done: state.until };
    insert.run(state.done, state.until, FTS_BATCH);
    const after = { ...state, done: next };
    save.run(JSON.stringify(after), FTS_BACKFILL_KEY);
    return after;
  });
  const started = Date.now();
  const tick = () => {
    let state = readFtsState();
    if (!state || state.done >= state.until) {
      if (!ftsReady) console.log(`[FTS] Backfill complete in ${Math.round((Date.now() - started) / 1000)}s`);
      ftsReady = true;
      onDone?.();
      return;
    }
    try {
      state = step(state);
      if (state.done >= state.until) save.run(JSON.stringify(state), FTS_BACKFILL_KEY);
    } catch (err) {
      console.error('[FTS] Backfill batch failed, retrying in 60s:', err.message);
      setTimeout(tick, 60_000);
      return;
    }
    setTimeout(tick, pauseMs);
  };
  if (!ftsReady) console.log('[FTS] Backfilling the message search index');
  tick();
}


// ── WAL checkpoint ──────────────────────────────────

export function walCheckpoint() {
  const row = db.pragma('wal_checkpoint(TRUNCATE)');
  return row[0]; // { busy, log, checkpointed }
}

// Graceful shutdown: flush the WAL and close cleanly so deploys/restarts
// always leave a consistent DB file on disk.
export function closeDb() {
  if (!db) return;
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* best effort */ }
  try { db.close(); } catch { /* best effort */ }
  db = null;
}

// ── Variant generation CRUD ──────────────────────────

export function createGenJob(weekStart, total = 3) {
  const result = db.prepare(`
    INSERT INTO weekly_gen_jobs (week_start, total) VALUES (?, ?)
  `).run(weekStart, total);
  return result.lastInsertRowid;
}

export function updateGenJobStatus(id, status, error = null) {
  db.prepare(`
    UPDATE weekly_gen_jobs SET status = ?, error = ?, updated_at = datetime('now') WHERE id = ?
  `).run(status, error, id);
}

export function updateGenJobProgress(id, completed) {
  db.prepare(`
    UPDATE weekly_gen_jobs SET completed = ?, updated_at = datetime('now') WHERE id = ?
  `).run(completed, id);
}

export function getLatestGenJob(weekStart) {
  return db.prepare(`
    SELECT * FROM weekly_gen_jobs WHERE week_start = ? ORDER BY created_at DESC LIMIT 1
  `).get(weekStart);
}

export function getActiveGenJob(weekStart) {
  return db.prepare(`
    SELECT * FROM weekly_gen_jobs WHERE week_start = ? AND status IN ('pending', 'running') ORDER BY created_at DESC LIMIT 1
  `).get(weekStart);
}

export function saveWeeklyVariant(jobId, weekStart, variantIdx, narrative) {
  db.prepare(`
    INSERT OR REPLACE INTO weekly_variants (job_id, week_start, variant_idx, narrative) VALUES (?, ?, ?, ?)
  `).run(jobId, weekStart, variantIdx, narrative);
}

export function getVariantsForJob(jobId) {
  return db.prepare(`
    SELECT * FROM weekly_variants WHERE job_id = ? ORDER BY variant_idx
  `).all(jobId);
}

export function deleteVariantsForWeek(weekStart) {
  db.prepare('DELETE FROM weekly_variants WHERE week_start = ?').run(weekStart);
  db.prepare('DELETE FROM weekly_gen_jobs WHERE week_start = ?').run(weekStart);
}

export function insertMessage(msg) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO messages (id, battle_tag, user_name, clan_tag, message, sent_at, received_at, deleted, room)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'), 0, ?)
  `);
  return stmt.run(
    msg.id,
    msg.battleTag,
    msg.userName,
    msg.clanTag || '',
    msg.message,
    msg.sentAt,
    msg.room || '4 vs 4'
  );
}

/** Store a message's English translation. Returns true when a row changed. */
export function setTranslation(id, translation) {
  if (!id || !translation) return false;
  const result = db.prepare(`
    UPDATE messages SET translation = ? WHERE id = ? AND deleted = 0
  `).run(translation, id);
  return result.changes > 0;
}

export function insertMessages(msgs) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO messages (id, battle_tag, user_name, clan_tag, message, sent_at, received_at, deleted, room)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'), 0, ?)
  `);
  const tx = db.transaction((messages) => {
    for (const msg of messages) {
      stmt.run(
        msg.id,
        msg.battleTag,
        msg.userName,
        msg.clanTag || '',
        msg.message,
        msg.sentAt,
        msg.room || '4 vs 4'
      );
    }
  });
  tx(msgs);
}

export function getMessages({ limit = 50, before = null, after = null } = {}) {
  // Reading forward out of an archive window. Ordered ascending so the limit
  // takes the messages nearest the cursor, then reversed to match the rest.
  if (after) {
    const rows = db.prepare(`
      SELECT * FROM messages
      WHERE deleted = 0 AND received_at > ?
      ORDER BY received_at ASC
      LIMIT ?
    `).all(after, limit);
    return rows.reverse();
  }
  if (before) {
    return db.prepare(`
      SELECT * FROM messages
      WHERE deleted = 0 AND received_at < ?
      ORDER BY received_at DESC
      LIMIT ?
    `).all(before, limit);
  }
  return db.prepare(`
    SELECT * FROM messages
    WHERE deleted = 0
    ORDER BY received_at DESC
    LIMIT ?
  `).all(limit);
}

export function markDeleted(messageId) {
  return db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(messageId);
}

export function markBulkDeleted(messageIds) {
  const tx = db.transaction((ids) => {
    const stmt = db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?');
    for (const id of ids) {
      stmt.run(id);
    }
  });
  tx(messageIds);
}

export function getStats() {
  const total = db.prepare('SELECT COUNT(*) as count FROM messages WHERE deleted = 0').get();
  const deleted = db.prepare('SELECT COUNT(*) as count FROM messages WHERE deleted = 1').get();
  const users = db.prepare('SELECT COUNT(DISTINCT battle_tag) as count FROM messages WHERE deleted = 0').get();
  const last24h = db.prepare(`
    SELECT COUNT(*) as count FROM messages
    WHERE deleted = 0 AND received_at > datetime('now', '-1 day')
  `).get();
  const last7d = db.prepare(`
    SELECT COUNT(*) as count FROM messages
    WHERE deleted = 0 AND received_at > datetime('now', '-7 days')
  `).get();
  const usersLast24h = db.prepare(`
    SELECT COUNT(DISTINCT battle_tag) as count FROM messages
    WHERE deleted = 0 AND received_at > datetime('now', '-1 day')
  `).get();
  const oldest = db.prepare('SELECT MIN(received_at) as ts FROM messages WHERE deleted = 0').get();
  const newest = db.prepare('SELECT MAX(received_at) as ts FROM messages WHERE deleted = 0').get();
  const topChatters = db.prepare(`
    SELECT user_name, battle_tag, COUNT(*) as count
    FROM messages WHERE deleted = 0
    GROUP BY battle_tag
    ORDER BY count DESC
    LIMIT 10
  `).all();
  const avgLength = db.prepare('SELECT AVG(LENGTH(message)) as avg FROM messages WHERE deleted = 0').get();
  const busiestDay = db.prepare(`
    SELECT DATE(received_at) as day, COUNT(*) as count
    FROM messages WHERE deleted = 0
    GROUP BY day ORDER BY count DESC LIMIT 1
  `).get();
  const byHour = db.prepare(`
    SELECT CAST(strftime('%H', received_at) AS INTEGER) as hour, COUNT(*) as count
    FROM messages WHERE deleted = 0
    GROUP BY hour ORDER BY hour
  `).all();
  // Today's messages per UTC hour (the /chat stats strip's busiest hour)
  const byHourToday = db.prepare(`
    SELECT CAST(strftime('%H', received_at) AS INTEGER) as hour, COUNT(*) as count
    FROM messages WHERE deleted = 0 AND DATE(received_at) = DATE('now')
    GROUP BY hour ORDER BY hour
  `).all();
  const perDay = db.prepare(`
    SELECT DATE(received_at) as day, COUNT(*) as count
    FROM messages WHERE deleted = 0 AND received_at > datetime('now', '-14 days')
    GROUP BY day ORDER BY day
  `).all();
  const dbSize = db.prepare("SELECT page_count * page_size as size FROM pragma_page_count(), pragma_page_size()").get();

  return {
    totalMessages: total.count,
    deletedMessages: deleted.count,
    uniqueUsers: users.count,
    messagesLast24h: last24h.count,
    messagesLast7d: last7d.count,
    usersLast24h: usersLast24h.count,
    oldestMessage: oldest.ts,
    newestMessage: newest.ts,
    topChatters,
    avgMessageLength: avgLength?.avg ? Math.round(avgLength.avg) : 0,
    busiestDay: busiestDay || null,
    byHour,
    byHourToday,
    perDay,
    dbSizeBytes: dbSize?.size || 0,
  };
}

const STOP_WORDS = new Set([
  // Common English
  'the','a','an','is','it','in','to','of','and','or','for','on','at','by','no','so',
  'be','do','if','my','up','me','he','we','am','as','go','im','oh','ok','ya','ye',
  'are','was','has','had','but','not','you','all','can','her','his','its','our','she',
  'who','how','did','get','got','let','may','new','now','old','see','way','ur',
  'day','too','use','been','does','dont','each','even','from','have','here','just',
  'like','made','make','many','more','most','much','must','only','over','said','some',
  'such','take','than','that','them','then','they','this','very','what','when','will',
  'with','your','also','back','come','could','into','know','look','never','cant','didnt',
  'other','same','should','still','their','there','these','think','those','doesnt','isnt',
  'time','want','well','were','where','which','while','would','about','wont','wasnt',
  'after','again','being','every','going','gonna','great','might','really','right',
  'shall','thats','thing','until','yeah','why','one','two','out','own','put',
  // Chat slang
  'lol','xd','haha','lmao','idk','btw','imo','tbh','nah','yea','yes','nope','thx','pls',
  'gg','wp','ez','rn','af','omg','wtf','smh','rofl','bruh','bro','dude','man','lmfao',
  // Gaming generic
  'game','games','play','player','players','played','playing','team','teams','vs',
  'win','wins','won','lost','lose','losing','bad','good','best','map','maps',
  'always','never','every','still','pretty','much','tho','though','way','lot',
  // WC3 common (too generic to be interesting)
  'mmr','tp','base','units','orc','human','elf','undead','race',
  // Non-English fragments
  'le','la','de','el','il','en','et','un','une','les','des','que','est','pas',
  'der','die','das','und','ich','ist','ein','nie','mit','von',
]);

export function getTopWords(days = 7) {
  const rows = db.prepare(`
    SELECT message FROM messages
    WHERE deleted = 0 AND received_at > datetime('now', '-' || ? || ' days')
  `).all(days);

  const counts = new Map();
  for (const row of rows) {
    const words = row.message.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/);
    for (const w of words) {
      if (w.length < 3 || STOP_WORDS.has(w)) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([word, count]) => ({ word, count }));
}

export function getMessageBuckets(date, bucketMinutes = 5) {
  const b = Math.max(1, Math.floor(bucketMinutes));
  const rows = db.prepare(`
    SELECT
      strftime('%H', received_at) || ':' || printf('%02d', (CAST(strftime('%M', received_at) AS INTEGER) / ${b}) * ${b}) AS bucket,
      COUNT(*) AS count,
      COUNT(DISTINCT battle_tag) AS users,
      GROUP_CONCAT(DISTINCT user_name) AS names
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) = ?
    GROUP BY bucket
    ORDER BY bucket
  `).all(date);
  return rows;
}

export function getGameStats(date) {
  // Count total unique games that started on this date
  const totalRow = db.prepare(`
    SELECT COUNT(*) as total FROM events
    WHERE type = 'game_start' AND DATE(timestamp) = ?
  `).get(date);

  // Get all game_start and game_end events for this date to compute peak concurrent
  const events = db.prepare(`
    SELECT type, timestamp FROM events
    WHERE type IN ('game_start', 'game_end') AND DATE(timestamp) = ?
    ORDER BY timestamp ASC
  `).all(date);

  let concurrent = 0;
  let peak = 0;
  for (const e of events) {
    if (e.type === 'game_start') concurrent++;
    else concurrent = Math.max(0, concurrent - 1);
    if (concurrent > peak) peak = concurrent;
  }

  return { totalGames: totalRow?.total || 0, peakConcurrent: peak };
}

export function getMessagesByDateAndUsers(date, battleTags, limit = 50) {
  const placeholders = battleTags.map(() => '?').join(',');
  return db.prepare(`
    SELECT user_name, message, sent_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) = ? AND battle_tag IN (${placeholders})
    ORDER BY received_at ASC
    LIMIT ?
  `).all(date, ...battleTags, limit);
}

export function getAllMessagesByDateRange(startDate, endDate, limit = 2000) {
  return db.prepare(`
    SELECT user_name, message, sent_at, received_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) >= ? AND DATE(received_at) <= ?
    ORDER BY received_at ASC
    LIMIT ?
  `).all(startDate, endDate, limit);
}

export function getMessagesByDateRangeAndUser(startDate, endDate, battleTag, limit = 200) {
  return db.prepare(`
    SELECT user_name, message, sent_at, received_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) >= ? AND DATE(received_at) <= ? AND battle_tag = ?
    ORDER BY received_at ASC
    LIMIT ?
  `).all(startDate, endDate, battleTag, limit);
}

export function getMessagesByDateRangeMentioning(startDate, endDate, searchTerms, excludeBattleTag, limit = 200) {
  const likeConditions = searchTerms.map(() => 'LOWER(message) LIKE ?').join(' OR ');
  const likeParams = searchTerms.map(t => `%${t.toLowerCase()}%`);
  return db.prepare(`
    SELECT user_name, message, sent_at, received_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) >= ? AND DATE(received_at) <= ?
      AND battle_tag != ?
      AND (${likeConditions})
    ORDER BY received_at ASC
    LIMIT ?
  `).all(startDate, endDate, excludeBattleTag, ...likeParams, limit);
}

// Format JS Date to SQLite datetime format: "YYYY-MM-DD HH:MM:SS"
function toSqliteDatetime(d) {
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

// Return all messages in a padded window around a time range
function getWindowMessages(date, firstMsg, lastMsg, paddingMinutes, limit) {
  const pad = paddingMinutes * 60 * 1000;
  const from = toSqliteDatetime(new Date(new Date(firstMsg + 'Z').getTime() - pad));
  const to = toSqliteDatetime(new Date(new Date(lastMsg + 'Z').getTime() + pad));
  return db.prepare(`
    SELECT user_name, message, sent_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) = ? AND received_at >= ? AND received_at <= ?
    ORDER BY received_at ASC
    LIMIT ?
  `).all(date, from, to, limit);
}

// Extract distinctive words (4+ chars, lowercased) from quote strings for fuzzy matching
function extractKeywords(quotes) {
  const stopWords = new Set(['this', 'that', 'with', 'from', 'have', 'been', 'were', 'they', 'them', 'their', 'what', 'when', 'your', 'will', 'just', 'like', 'some', 'very', 'also', 'than']);
  const words = new Set();
  for (const q of quotes) {
    for (const w of q.toLowerCase().split(/\W+/)) {
      if (w.length >= 4 && !stopWords.has(w)) words.add(w);
    }
  }
  return [...words];
}

// Find the 5-min window with the most messages (sliding window)
function findDensestCluster(rows) {
  const WINDOW_MS = 5 * 60 * 1000;
  const times = rows.map(m => new Date(m.received_at + 'Z').getTime());
  let bestStart = 0, bestCount = 0;
  for (let i = 0; i < times.length; i++) {
    const windowEnd = times[i] + WINDOW_MS;
    let j = i;
    while (j < times.length && times[j] <= windowEnd) j++;
    const count = j - i;
    if (count > bestCount) {
      bestCount = count;
      bestStart = i;
    }
  }
  const endIdx = Math.min(bestStart + bestCount - 1, rows.length - 1);
  return { first: rows[bestStart].received_at, last: rows[endIdx].received_at };
}

/**
 * Find the conversation context around drama quotes.
 * Strategy (in order):
 *   1. Exact substring match on quotes → padded time window
 *   2. Keyword match: messages FROM target players containing keywords from quotes → padded window
 *   3. Densest cluster: find where target players chatted most intensely (5-min sliding window)
 */
export function getContextAroundQuotes(date, quotes, battleTags = [], paddingMinutes = 3, limit = 100) {
  // Step 1: Exact quote substring match (any message in the DB)
  if (quotes && quotes.length > 0) {
    const likeConditions = quotes.map(() => 'message LIKE ?').join(' OR ');
    const likeParams = quotes.map(q => `%${q}%`);

    const range = db.prepare(`
      SELECT MIN(received_at) AS first_msg, MAX(received_at) AS last_msg
      FROM messages
      WHERE deleted = 0 AND DATE(received_at) = ? AND (${likeConditions})
    `).get(date, ...likeParams);

    if (range?.first_msg) {
      return getWindowMessages(date, range.first_msg, range.last_msg, paddingMinutes, limit);
    }
  }

  // Step 2: Keyword match - find the densest cluster of keyword-matching messages from target players
  if (quotes && quotes.length > 0 && battleTags && battleTags.length > 0) {
    const keywords = extractKeywords(quotes);
    if (keywords.length > 0) {
      const placeholders = battleTags.map(() => '?').join(',');
      const kwConditions = keywords.map(() => 'LOWER(message) LIKE ?').join(' OR ');
      const kwParams = keywords.map(w => `%${w}%`);

      const kwMsgs = db.prepare(`
        SELECT received_at
        FROM messages
        WHERE deleted = 0 AND DATE(received_at) = ?
          AND battle_tag IN (${placeholders})
          AND (${kwConditions})
        ORDER BY received_at ASC
      `).all(date, ...battleTags, ...kwParams);

      if (kwMsgs.length > 0) {
        const cluster = findDensestCluster(kwMsgs);
        return getWindowMessages(date, cluster.first, cluster.last, paddingMinutes, limit);
      }
    }
  }

  // Step 3: Densest activity cluster - find where target players chatted most intensely
  if (battleTags && battleTags.length > 0) {
    const placeholders = battleTags.map(() => '?').join(',');
    const playerMsgs = db.prepare(`
      SELECT received_at
      FROM messages
      WHERE deleted = 0 AND DATE(received_at) = ? AND battle_tag IN (${placeholders})
      ORDER BY received_at ASC
    `).all(date, ...battleTags);

    if (playerMsgs.length === 0) return [];

    const cluster = findDensestCluster(playerMsgs);
    return getWindowMessages(date, cluster.first, cluster.last, paddingMinutes, limit);
  }

  return [];
}

/**
 * Get ALL messages in a specific time window on a date.
 * fromTime/toTime are "HH:MM" strings.
 */
export function getMessagesByTimeWindow(date, fromTime, toTime, limit = 100) {
  const from = `${date} ${fromTime}:00`;
  const to = `${date} ${toTime}:59`;
  return db.prepare(`
    SELECT user_name, message, sent_at, battle_tag
    FROM messages
    WHERE deleted = 0 AND DATE(received_at) = ? AND received_at >= ? AND received_at <= ?
    ORDER BY received_at ASC
    LIMIT ?
  `).all(date, from, to, limit);
}

export function countMessagesByDateRange(startDate, endDate) {
  return db.prepare(
    `SELECT COUNT(*) as count FROM messages
     WHERE received_at >= ? AND received_at < ?
     AND deleted = 0`
  ).get(startDate + ' 00:00:00', endDate + ' 23:59:59')?.count || 0;
}

/**
 * What data actually exists, day by day, for each table an issue is built
 * from. The weekly pipeline reads all four, and when one stops filling the
 * symptom is a missing section rather than an error, so it is worth being
 * able to see coverage directly.
 */
export function pipelineCoverage(startDate, endDate) {
  const from = startDate + ' 00:00:00';
  const to = endDate + ' 23:59:59';
  const byDay = (sql, params) => {
    const rows = db.prepare(sql).all(...params);
    return Object.fromEntries(rows.map((r) => [r.date, r.n]));
  };
  return {
    messages: byDay(
      `SELECT DATE(received_at) AS date, COUNT(*) AS n FROM messages
       WHERE deleted = 0 AND received_at >= ? AND received_at <= ? GROUP BY date`, [from, to]),
    matches: byDay(
      `SELECT date, COUNT(*) AS n FROM daily_matches WHERE date >= ? AND date <= ? GROUP BY date`,
      [startDate, endDate]),
    matchScores: byDay(
      `SELECT date, COUNT(DISTINCT match_id) AS n FROM match_player_scores
       WHERE date >= ? AND date <= ? GROUP BY date`, [startDate, endDate]),
    playerStats: byDay(
      `SELECT date, COUNT(*) AS n FROM daily_player_stats WHERE date >= ? AND date <= ? GROUP BY date`,
      [startDate, endDate]),
    digests: byDay(
      `SELECT date, COUNT(*) AS n FROM daily_digests WHERE date >= ? AND date <= ? GROUP BY date`,
      [startDate, endDate]),
  };
}

/** Every live message between two YYYY-MM-DD days, inclusive, oldest first. */
export function getMessagesInRange(startDate, endDate) {
  return db.prepare(`
    SELECT id, battle_tag, user_name, message, received_at FROM messages
    WHERE deleted = 0 AND received_at >= ? AND received_at <= ?
    ORDER BY received_at ASC
  `).all(startDate + ' 00:00:00', endDate + ' 23:59:59');
}

export function getMessagesByDate(date) {
  return db.prepare(`
    SELECT battle_tag, user_name, message FROM messages
    WHERE deleted = 0 AND DATE(received_at) = ?
    ORDER BY received_at ASC
  `).all(date);
}

export function getDigest(date) {
  return db.prepare('SELECT * FROM daily_digests WHERE date = ?').get(date);
}

export function setDigest(date, digest) {
  db.prepare(`
    INSERT INTO daily_digests (date, digest) VALUES (?, ?)
    ON CONFLICT(date) DO UPDATE SET digest = excluded.digest, created_at = datetime('now')
  `).run(date, digest);
}

export function deleteDigest(date) {
  db.prepare('DELETE FROM daily_digests WHERE date = ?').run(date);
}

export function setDigestWithDraft(date, digest, draft, matchContext = null) {
  db.prepare(`
    INSERT INTO daily_digests (date, digest, draft, match_context) VALUES (?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET digest = excluded.digest, draft = excluded.draft, match_context = COALESCE(excluded.match_context, match_context), created_at = datetime('now')
  `).run(date, digest, draft, matchContext);
}

export function updateDigestOnly(date, digest) {
  db.prepare('UPDATE daily_digests SET digest = ? WHERE date = ?').run(digest, date);
}

export function updateDraftOnly(date, draft) {
  db.prepare('UPDATE daily_digests SET draft = ? WHERE date = ?').run(draft, date);
}

export function getDraftForDate(date) {
  const row = db.prepare('SELECT date, digest, draft, hidden_avatars FROM daily_digests WHERE date = ?').get(date);
  if (!row) return null;
  return { date: row.date, digest: row.digest, draft: row.draft || row.digest, hidden_avatars: row.hidden_avatars || null };
}

export function updateHiddenAvatars(date, hiddenAvatarsJson) {
  db.prepare('UPDATE daily_digests SET hidden_avatars = ? WHERE date = ?').run(hiddenAvatarsJson, date);
}

export function getMatchContext(date) {
  const row = db.prepare('SELECT match_context FROM daily_digests WHERE date = ?').get(date);
  return row?.match_context || null;
}

export function getRecentDigests(limit = 7) {
  return db.prepare('SELECT * FROM daily_digests ORDER BY date DESC LIMIT ?').all(limit);
}

export function getDigestsByDateRange(startDate, endDate) {
  return db.prepare('SELECT * FROM daily_digests WHERE date >= ? AND date <= ? ORDER BY date ASC').all(startDate, endDate);
}

// ── Weekly digests ──────────────────────────────────

export function getWeeklyDigest(weekStart) {
  return db.prepare('SELECT * FROM weekly_digests WHERE week_start = ?').get(weekStart);
}

export function setWeeklyDigest(weekStart, weekEnd, digest) {
  db.prepare(`
    INSERT INTO weekly_digests (week_start, week_end, digest) VALUES (?, ?, ?)
    ON CONFLICT(week_start) DO UPDATE SET digest = excluded.digest, week_end = excluded.week_end, created_at = datetime('now')
  `).run(weekStart, weekEnd, digest);
}

export function deleteWeeklyDigest(weekStart) {
  db.prepare('DELETE FROM weekly_digests WHERE week_start = ?').run(weekStart);
}

const WEEKLY_COLS_NO_BLOB = 'week_start, week_end, digest, created_at, clips, stats, draft, digest_json, published, cover_position';

export function getRecentWeeklyDigests(limit = 4, includeUnpublished = false) {
  if (includeUnpublished) {
    return db.prepare(`SELECT ${WEEKLY_COLS_NO_BLOB} FROM weekly_digests ORDER BY week_start DESC LIMIT ?`).all(limit);
  }
  return db.prepare(`SELECT ${WEEKLY_COLS_NO_BLOB} FROM weekly_digests WHERE published = 1 ORDER BY week_start DESC LIMIT ?`).all(limit);
}

export function toggleWeeklyPublished(weekStart) {
  db.prepare('UPDATE weekly_digests SET published = CASE WHEN published = 1 THEN 0 ELSE 1 END WHERE week_start = ?').run(weekStart);
  return db.prepare('SELECT published FROM weekly_digests WHERE week_start = ?').get(weekStart);
}

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row?.value ?? null;
}

export function setSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, value);
}

export function getToken() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'w3c_jwt'").get();
  return row?.value || null;
}

export function setToken(token) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('w3c_jwt', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(token);
}

// ── Events (replay system) ──────────────────────────────

export function insertEvent(type, payload) {
  const stmt = db.prepare(`
    INSERT INTO events (type, timestamp, payload) VALUES (?, ?, ?)
  `);
  return stmt.run(type, new Date().toISOString(), JSON.stringify(payload));
}

export function getEvents({ from, to, types = null, limit = 50000 } = {}) {
  let sql = 'SELECT * FROM events WHERE timestamp >= ? AND timestamp <= ?';
  const params = [from, to];

  if (types && types.length > 0) {
    sql += ` AND type IN (${types.map(() => '?').join(',')})`;
    params.push(...types);
  }

  sql += ' ORDER BY timestamp ASC LIMIT ?';
  params.push(limit);

  return db.prepare(sql).all(params);
}

export function getEventsSummary() {
  const range = db.prepare(`
    SELECT MIN(timestamp) as earliest, MAX(timestamp) as latest, COUNT(*) as total
    FROM events
  `).get();

  const perDay = db.prepare(`
    SELECT DATE(timestamp) as day, type, COUNT(*) as count
    FROM events
    GROUP BY day, type
    ORDER BY day DESC
    LIMIT 500
  `).all();

  // Group by day
  const days = {};
  for (const row of perDay) {
    if (!days[row.day]) days[row.day] = { date: row.day, total: 0, byType: {} };
    days[row.day].byType[row.type] = row.count;
    days[row.day].total += row.count;
  }

  return {
    earliest: range.earliest,
    latest: range.latest,
    totalEvents: range.total,
    days: Object.values(days),
  };
}

export function deleteOldEvents(daysToKeep = 14) {
  const result = db.prepare(`
    DELETE FROM events WHERE timestamp < datetime('now', '-' || ? || ' days')
  `).run(daysToKeep);
  return result.changes;
}

// ── Clips ──────────────────────────────────────────

export function insertClips(clips) {
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO clips (clip_id, twitch_login, title, url, embed_url, thumbnail_url, creator_name, view_count, duration, created_at, game_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const featureStmt = db.prepare(`UPDATE clips SET featured = 1, featured_at = datetime('now') WHERE clip_id = ?`);
  const tx = db.transaction((rows) => {
    let inserted = 0;
    for (const c of rows) {
      const r = insertStmt.run(c.clip_id, c.twitch_login, c.title, c.url, c.embed_url, c.thumbnail_url, c.creator_name || '', c.view_count || 0, c.duration || 0, c.created_at, c.game_id || '');
      if (r.changes > 0) {
        inserted++;
        if (c._autoFeature) {
          featureStmt.run(c.clip_id);
        }
      }
    }
    return inserted;
  });
  return tx(clips);
}

export function getClips({ limit = 20, offset = 0, streamer = null, tag = null, since = null, player = null, includeHidden = false } = {}) {
  let sql = `SELECT * FROM clips WHERE game_id = '12924'`;
  const params = [];

  if (!includeHidden) {
    sql += ' AND hidden = 0 AND featured = 1';
  }

  if (streamer) {
    sql += ' AND twitch_login = ?';
    params.push(streamer);
  }
  if (tag) {
    sql += ' AND tag = ?';
    params.push(tag);
  }
  if (since) {
    sql += ' AND created_at >= ?';
    params.push(since);
  }
  if (player) {
    sql += ' AND player_tag LIKE ?';
    params.push(`%${player}%`);
  }

  sql += ' ORDER BY featured DESC, featured_at DESC NULLS LAST, view_count DESC, created_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  return db.prepare(sql).all(...params);
}

export function getClipById(clipId) {
  return db.prepare('SELECT * FROM clips WHERE clip_id = ?').get(clipId);
}

export function getFeaturedClips(limit = 10) {
  return db.prepare('SELECT * FROM clips WHERE featured = 1 AND hidden = 0 ORDER BY featured_at DESC LIMIT ?').all(limit);
}

export function updateClipCuration(clipId, { featured, tag, hidden, playerTag }) {
  const sets = [];
  const params = [];

  if (featured !== undefined) {
    sets.push('featured = ?');
    params.push(featured ? 1 : 0);
    if (featured) {
      sets.push("featured_at = datetime('now')");
    }
  }
  if (tag !== undefined) {
    sets.push('tag = ?');
    params.push(tag);
  }
  if (hidden !== undefined) {
    sets.push('hidden = ?');
    params.push(hidden ? 1 : 0);
  }
  if (playerTag !== undefined) {
    sets.push('player_tag = ?');
    params.push(playerTag);
  }

  if (sets.length === 0) return;
  params.push(clipId);
  db.prepare(`UPDATE clips SET ${sets.join(', ')} WHERE clip_id = ?`).run(...params);
}

export function getStreamers(activeOnly = true) {
  if (activeOnly) {
    return db.prepare('SELECT * FROM streamers WHERE active = 1 ORDER BY display_name').all();
  }
  return db.prepare('SELECT * FROM streamers ORDER BY display_name').all();
}

export function upsertStreamer({ twitch_login, twitch_id, display_name, battle_tag, active, auto_feature }) {
  // INSERT uses safe defaults; ON CONFLICT preserves existing values unless explicitly provided
  const activeVal = active !== undefined ? (active ? 1 : 0) : 1;
  const autoFeatureVal = auto_feature !== undefined ? (auto_feature ? 1 : 0) : 0;
  const hasActive = active !== undefined;
  const hasAutoFeature = auto_feature !== undefined;

  db.prepare(`
    INSERT INTO streamers (twitch_login, twitch_id, display_name, battle_tag, active, auto_feature)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(twitch_login) DO UPDATE SET
      twitch_id = COALESCE(excluded.twitch_id, twitch_id),
      display_name = COALESCE(excluded.display_name, display_name),
      battle_tag = COALESCE(excluded.battle_tag, battle_tag),
      active = CASE WHEN ? THEN excluded.active ELSE active END,
      auto_feature = CASE WHEN ? THEN excluded.auto_feature ELSE auto_feature END
  `).run(twitch_login, twitch_id || null, display_name || twitch_login, battle_tag || null, activeVal, autoFeatureVal, hasActive ? 1 : 0, hasAutoFeature ? 1 : 0);
}

export function getAutoFeatureStreamers() {
  return db.prepare('SELECT * FROM streamers WHERE active = 1 AND auto_feature = 1').all();
}

export function deactivateStreamer(login) {
  db.prepare('UPDATE streamers SET active = 0 WHERE twitch_login = ?').run(login);
}

export function getClipFetchLog(login, date) {
  return db.prepare('SELECT * FROM clip_fetch_log WHERE twitch_login = ? AND fetched_date = ?').get(login, date);
}

export function insertClipFetchLog(login, date, clipCount) {
  db.prepare(`
    INSERT OR REPLACE INTO clip_fetch_log (twitch_login, fetched_date, clip_count)
    VALUES (?, ?, ?)
  `).run(login, date, clipCount);
}

// ── Clip queries for digests ────────────────────────

export function getClipsByDateRange(startDate, endDate) {
  return db.prepare(`
    SELECT * FROM clips
    WHERE game_id = '12924' AND hidden = 0
      AND created_at >= ? AND created_at < ?
    ORDER BY view_count DESC
  `).all(startDate + 'T00:00:00Z', endDate + 'T23:59:59Z');
}

export function updateClip4v4Status(clipId, is4v4, matchId) {
  db.prepare(`
    UPDATE clips SET is_4v4 = ?, match_id = ? WHERE clip_id = ?
  `).run(is4v4 ? 1 : 0, matchId || null, clipId);
}

export function updateDigestClips(date, clipsJson) {
  db.prepare('UPDATE daily_digests SET clips = ? WHERE date = ?').run(clipsJson, date);
}

// ── Daily player stats (for weekly aggregation) ─────

export function saveDailyPlayerStats(date, playerStatsMap) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO daily_player_stats (date, battle_tag, name, race, wins, losses, mmr_change, current_mmr, form, win_streak, loss_streak)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const [tag, stats] of playerStatsMap) {
      stmt.run(date, tag, stats.name, stats.race ?? null, stats.wins, stats.losses,
        Math.round(stats.mmrChange * 100) / 100, stats.currentMmr, stats.form || '',
        stats.winStreak || 0, stats.lossStreak || 0);
    }
  });
  tx();
}

export function getDailyPlayerStatsForDate(date) {
  return db.prepare('SELECT * FROM daily_player_stats WHERE date = ?').all(date);
}

export function hasDailyPlayerStats(date) {
  const row = db.prepare('SELECT COUNT(*) as count FROM daily_player_stats WHERE date = ?').get(date);
  return row.count > 0;
}

export function getDailyPlayerStatsRange(startDate, endDate) {
  return db.prepare('SELECT * FROM daily_player_stats WHERE date >= ? AND date <= ?').all(startDate, endDate);
}

// ── Daily matches (for weekly upset detection) ──────

export function saveDailyMatches(date, matches) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO daily_matches (match_id, date, map_name, team1_avg_mmr, team2_avg_mmr, team1_races, team2_races, team1_won, team1_tags, team2_tags, team1_mmrs, team2_mmrs)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const m of matches) {
      stmt.run(m.match_id, date, m.map_name || null,
        m.team1_avg_mmr, m.team2_avg_mmr,
        m.team1_races, m.team2_races,
        m.team1_won ? 1 : 0, m.team1_tags, m.team2_tags,
        m.team1_mmrs || null, m.team2_mmrs || null);
    }
  });
  tx();
}

export function getDailyMatchesRange(startDate, endDate) {
  return db.prepare('SELECT * FROM daily_matches WHERE date >= ? AND date <= ?').all(startDate, endDate);
}

export function getDailyMatchesMissingMmrs(startDate, endDate) {
  return db.prepare('SELECT match_id FROM daily_matches WHERE date >= ? AND date <= ? AND team1_mmrs IS NULL').all(startDate, endDate);
}

export function updateDailyMatchMmrs(matchId, team1Mmrs, team2Mmrs) {
  db.prepare('UPDATE daily_matches SET team1_mmrs = ?, team2_mmrs = ? WHERE match_id = ?').run(team1Mmrs, team2Mmrs, matchId);
}

// ── New player detection (for weekly NEW_BLOOD) ─────

export function getNewPlayersForWeek(weekStart, weekEnd) {
  return db.prepare(`
    SELECT dps.battle_tag, dps.name, MAX(dps.current_mmr) as max_mmr,
           SUM(dps.wins + dps.losses) as total_games, SUM(dps.wins) as total_wins
    FROM daily_player_stats dps
    WHERE dps.date >= ? AND dps.date <= ?
      AND dps.battle_tag NOT IN (
        SELECT DISTINCT battle_tag FROM daily_player_stats WHERE date < ?
      )
    GROUP BY dps.battle_tag
    ORDER BY max_mmr DESC
  `).all(weekStart, weekEnd, weekStart);
}

/**
 * Accounts whose current run of play started within the window: first ever
 * seen on or after since, or back after more than gapDays without a
 * game. The ladder's "Fresh" filter (new and returning accounts, which is
 * where smurfs and reactivated alts show up).
 */
export const FRESH_SQL = `
  WITH recent AS (
    SELECT battle_tag, MIN(date) AS first_recent, MAX(current_mmr) AS max_mmr,
           SUM(wins + losses) AS games
    FROM daily_player_stats WHERE date >= ? GROUP BY battle_tag
  ),
  prev AS (
    SELECT battle_tag, MAX(date) AS prev_date
    FROM daily_player_stats WHERE date < ? GROUP BY battle_tag
  )
  SELECT r.battle_tag, r.first_recent, p.prev_date, r.max_mmr, r.games
  FROM recent r LEFT JOIN prev p ON p.battle_tag = r.battle_tag
  WHERE p.prev_date IS NULL OR julianday(r.first_recent) - julianday(p.prev_date) > ?
  ORDER BY r.max_mmr DESC
`;

export function getFreshPlayers(since, gapDays) {
  return db.prepare(FRESH_SQL).all(since, since, gapDays);
}

export function getFirstAppearanceDate(battleTag) {
  const row = db.prepare('SELECT MIN(date) as first_date FROM daily_player_stats WHERE battle_tag = ?').get(battleTag);
  return row?.first_date || null;
}

export function getLastActiveDateBefore(battleTag, beforeDate) {
  const row = db.prepare('SELECT MAX(date) as last_date FROM daily_player_stats WHERE battle_tag = ? AND date < ?').get(battleTag, beforeDate);
  return row?.last_date || null;
}

export function getWeeklyCoverImage(weekStart) {
  const row = db.prepare('SELECT cover_image FROM weekly_digests WHERE week_start = ?').get(weekStart);
  return row?.cover_image || null;
}

export function setWeeklyCoverImage(weekStart, imageBuffer) {
  db.prepare('UPDATE weekly_digests SET cover_image = ? WHERE week_start = ?').run(imageBuffer, weekStart);
}

export function updateWeeklyCoverPosition(weekStart, position) {
  db.prepare('UPDATE weekly_digests SET cover_position = ? WHERE week_start = ?').run(position, weekStart);
}

export function getWeeklyDraftForWeek(weekStart) {
  const row = db.prepare('SELECT week_start, digest, draft FROM weekly_digests WHERE week_start = ?').get(weekStart);
  if (!row) return null;
  return { weekStart: row.week_start, digest: row.digest, draft: row.draft || row.digest };
}

export function updateWeeklyDraftOnly(weekStart, draft) {
  db.prepare('UPDATE weekly_digests SET draft = ? WHERE week_start = ?').run(draft, weekStart);
}

export function updateWeeklyStats(weekStart, stats) {
  // Merge, because something else on the relay maintains totalMessages here
  // and a blind overwrite would drop whatever the caller did not send.
  const row = db.prepare('SELECT stats FROM weekly_digests WHERE week_start = ?').get(weekStart);
  let existing = {};
  if (row?.stats) {
    try { existing = JSON.parse(row.stats) || {}; } catch { existing = {}; }
  }
  const merged = JSON.stringify({ ...existing, ...stats });
  db.prepare('UPDATE weekly_digests SET stats = ? WHERE week_start = ?').run(merged, weekStart);
}

export function updateWeeklyDigestOnly(weekStart, digest) {
  db.prepare('UPDATE weekly_digests SET digest = ? WHERE week_start = ?').run(digest, weekStart);
}

export function setWeeklyDigestFull(weekStart, weekEnd, digest, clipsJson, statsJson, digestJson = null) {
  db.prepare(`
    INSERT INTO weekly_digests (week_start, week_end, digest, clips, stats, digest_json, published) VALUES (?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT(week_start) DO UPDATE SET
      digest = excluded.digest,
      week_end = excluded.week_end,
      clips = excluded.clips,
      stats = excluded.stats,
      digest_json = excluded.digest_json,
      created_at = datetime('now')
  `).run(weekStart, weekEnd, digest, clipsJson || null, statsJson || null, digestJson || null);
}

export function updateWeeklyDigestJson(weekStart, digestJson) {
  db.prepare('UPDATE weekly_digests SET digest_json = ? WHERE week_start = ?').run(digestJson, weekStart);
}

export function updateWeeklyClips(weekStart, clipsJson) {
  db.prepare('UPDATE weekly_digests SET clips = ? WHERE week_start = ?').run(clipsJson, weekStart);
}

// ── Match player scores (per-match detail stats) ─────

export function saveMatchPlayerScores(date, matchId, scores) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO match_player_scores
      (match_id, battle_tag, date, heroes_killed, items_obtained, mercs_hired, exp_gained,
       units_produced, units_killed, largest_army, gold_collected, lumber_collected, gold_upkeep_lost, duration_seconds, heroes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const s of scores) {
      stmt.run(matchId, s.battleTag, date,
        s.heroesKilled || 0, s.itemsObtained || 0, s.mercsHired || 0, s.expGained || 0,
        s.unitsProduced || 0, s.unitsKilled || 0, s.largestArmy || 0,
        s.goldCollected || 0, s.lumberCollected || 0, s.goldUpkeepLost || 0,
        s.durationSeconds || 0,
        s.heroes ? JSON.stringify(s.heroes) : null);
    }
  });
  tx();
}

export function hasMatchScores(matchId) {
  const row = db.prepare('SELECT COUNT(*) as count FROM match_player_scores WHERE match_id = ?').get(matchId);
  return row.count > 0;
}

/**
 * The stored score lines for a handful of matches, in the order they were
 * saved (W3C's playerScores order), so an MVP tie resolves the same way the
 * match page resolves it from the live response.
 */
export function getMatchPlayerScoresByIds(matchIds) {
  if (!matchIds.length) return [];
  const marks = matchIds.map(() => '?').join(',');
  return db.prepare(`
    SELECT match_id, battle_tag, heroes_killed, exp_gained, gold_collected, units_killed, largest_army
    FROM match_player_scores WHERE match_id IN (${marks}) ORDER BY rowid
  `).all(...matchIds);
}

export function getMatchPlayerScoresRange(startDate, endDate) {
  return db.prepare('SELECT * FROM match_player_scores WHERE date >= ? AND date <= ?').all(startDate, endDate);
}

export function getMatchIdsForDateRange(startDate, endDate) {
  return db.prepare('SELECT match_id FROM daily_matches WHERE date >= ? AND date <= ?').all(startDate, endDate).map(r => r.match_id);
}

// ── Cover Generations ─────────────────────────────────────────────

export function saveCoverGeneration(weekStart, headline, scene, style, fullPrompt, imageBuffer) {
  const result = db.prepare(`
    INSERT INTO cover_generations (week_start, headline, scene, style, full_prompt, image)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(weekStart, headline || null, scene || null, style || null, fullPrompt || null, imageBuffer);
  return result.lastInsertRowid;
}

export function getCoverGenerations(weekStart) {
  return db.prepare(`
    SELECT id, week_start, headline, scene, style, full_prompt, created_at
    FROM cover_generations WHERE week_start = ? ORDER BY created_at DESC
  `).all(weekStart);
}

export function getAllCoverGenerations(limit = 50) {
  return db.prepare(`
    SELECT id, week_start, headline, scene, style, full_prompt, created_at
    FROM cover_generations ORDER BY created_at DESC LIMIT ?
  `).all(limit);
}

export function getCoverGenerationImage(id) {
  const row = db.prepare('SELECT image FROM cover_generations WHERE id = ?').get(id);
  return row?.image || null;
}

export function deleteCoverGeneration(id) {
  db.prepare('DELETE FROM cover_generations WHERE id = ?').run(id);
}

// ── Full-text message search ──────────────────────────

const SEARCH_COLUMNS = 'id, user_name, clan_tag, message, sent_at, battle_tag, received_at, translation';

/**
 * One WHERE clause for every message search. Filters compose with AND:
 *   q            substring of the message text; fields='all' also matches
 *                user_name / battle_tag (legacy public search)
 *   player       playerMatch='contains' (default, admin search): substring of
 *                user_name / battle_tag. playerMatch='prefix' (public search):
 *                exact battle_tag when the value has a '#', else a name /
 *                tag prefix
 *   sinceHours   lookback from now
 *   after/before received_at bounds (sqlite "YYYY-MM-DD HH:MM:SS", exclusive)
 */
// `terms` (from chatQuery.parseChatQuery) search through the FTS index once
// it is complete, and fall back to LIKE (substring, phrases verbatim) while
// the backfill runs. `nameTerm`: one plain word that may also be an author's
// name prefix (the single search field's "kodo" finds kodo's lines too).
function buildMessageFilter({ q = null, fields = 'all', player = null, playerMatch = 'contains', sinceHours = null, before = null, after = null, terms = null, nameTerm = null } = {}) {
  const clauses = ['deleted = 0'];
  const params = [];
  if (terms?.length) {
    const pos = terms.filter((t) => !t.neg);
    const neg = terms.filter((t) => t.neg);
    const parts = [];
    const partParams = [];
    if (ftsReady) {
      const match = ftsMatch(terms);
      const negOnly = negativeMatch(terms);
      if (match) {
        parts.push('id IN (SELECT msg_id FROM messages_fts WHERE messages_fts MATCH ?)');
        partParams.push(match);
      } else if (negOnly) {
        parts.push('id NOT IN (SELECT msg_id FROM messages_fts WHERE messages_fts MATCH ?)');
        partParams.push(negOnly);
      }
    } else {
      for (const t of pos) {
        parts.push('message LIKE ?');
        partParams.push(`%${t.text}%`);
      }
      for (const t of neg) {
        parts.push('message NOT LIKE ?');
        partParams.push(`%${t.text}%`);
      }
    }
    if (parts.length) {
      const textClause = parts.join(' AND ');
      if (nameTerm && pos.length === 1 && !neg.length) {
        clauses.push(`((${textClause}) OR user_name LIKE ? OR battle_tag LIKE ?)`);
        params.push(...partParams, `${nameTerm}%`, `${nameTerm}%`);
      } else {
        clauses.push(`(${textClause})`);
        params.push(...partParams);
      }
    }
  }
  if (q) {
    const like = `%${q}%`;
    if (fields === 'message') {
      clauses.push('(message LIKE ?)');
      params.push(like);
    } else {
      clauses.push('(message LIKE ? OR user_name LIKE ? OR battle_tag LIKE ?)');
      params.push(like, like, like);
    }
  }
  if (player) {
    if (playerMatch === 'prefix' && player.includes('#')) {
      clauses.push('battle_tag = ? COLLATE NOCASE');
      params.push(player);
    } else {
      const like = playerMatch === 'prefix' ? `${player}%` : `%${player}%`;
      clauses.push('(user_name LIKE ? OR battle_tag LIKE ?)');
      params.push(like, like);
    }
  }
  if (sinceHours) {
    clauses.push(`received_at >= datetime('now', '-' || ? || ' hours')`);
    params.push(sinceHours);
  }
  if (after) {
    clauses.push('received_at > ?');
    params.push(after);
  }
  if (before) {
    clauses.push('received_at < ?');
    params.push(before);
  }
  return { where: `WHERE ${clauses.join(' AND ')}`, params };
}

// Newest first, paged. `filters` as for buildMessageFilter.
export function queryMessages(filters, limit = 50, offset = 0) {
  const { where, params } = buildMessageFilter(filters);
  return db.prepare(`
    SELECT ${SEARCH_COLUMNS}
    FROM messages
    ${where}
    ORDER BY received_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, Math.min(limit, 200), offset);
}

export function countMessages(filters) {
  const { where, params } = buildMessageFilter(filters);
  return db.prepare(`SELECT COUNT(*) AS n FROM messages ${where}`).get(...params).n;
}

// The newest line by `player` (battleTag exact, or user_name) that contains
// `text`, case-insensitive. LIKE wildcards in the text are escaped.
export function locateMessage(text, player) {
  const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const byTag = player.includes('#');
  return db.prepare(`
    SELECT id, received_at
    FROM messages
    WHERE deleted = 0
      AND message LIKE ? ESCAPE '\\'
      AND ${byTag ? 'battle_tag = ? COLLATE NOCASE' : 'user_name = ? COLLATE NOCASE'}
    ORDER BY received_at DESC
    LIMIT 1
  `).get(like, player) || null;
}

// fields: 'all' matches message + user_name + battle_tag (legacy public chat
// search); 'message' matches message text only (admin search has a separate
// player mode)
export function searchMessages(query, limit = 50, offset = 0, sinceHours = null, fields = 'all') {
  return queryMessages({ q: query, fields, sinceHours }, limit, offset);
}

export function countSearchMessages(query, sinceHours = null, fields = 'all') {
  return countMessages({ q: query, fields, sinceHours });
}

export function searchMessagesByPlayer(playerQuery, limit = 50, offset = 0, sinceHours = null) {
  return queryMessages({ player: playerQuery, sinceHours }, limit, offset);
}

export function countMessagesByPlayer(playerQuery, sinceHours = null) {
  return countMessages({ player: playerQuery, sinceHours });
}

export function getMessagesAroundTime(receivedAt, minutesPadding = 3, limit = 60) {
  // Center-out: spend half the row budget on each side of the anchor.
  // A single ASC query with LIMIT can exhaust the budget before reaching
  // the anchor timestamp in a busy window, dropping the clicked message.
  const half = Math.max(5, Math.floor(limit / 2));
  const before = db.prepare(`
    SELECT id, user_name, message, sent_at, battle_tag, received_at
    FROM messages
    WHERE deleted = 0
      AND received_at <= ?
      AND received_at >= datetime(?, '-' || ? || ' minutes')
    ORDER BY received_at DESC
    LIMIT ?
  `).all(receivedAt, receivedAt, minutesPadding, half);
  const after = db.prepare(`
    SELECT id, user_name, message, sent_at, battle_tag, received_at
    FROM messages
    WHERE deleted = 0
      AND received_at > ?
      AND received_at <= datetime(?, '+' || ? || ' minutes')
    ORDER BY received_at ASC
    LIMIT ?
  `).all(receivedAt, receivedAt, minutesPadding, half);
  return [...before.reverse(), ...after];
}

// ── Replays ──────────────────────────────────────────

export function insertReplay({ filename, filePath, fileSize, fileHash, w3cMatchId = null }) {
  // Production DB schema has `id INT` (not AUTOINCREMENT), so we must assign manually
  const nextId = (db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next FROM replays').get()).next;
  db.prepare(`
    INSERT INTO replays (id, filename, file_path, file_size, file_hash, w3c_match_id, uploaded_at, parse_status)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'), 'pending')
  `).run(nextId, filename, filePath, fileSize, fileHash || null, w3cMatchId || null);
  return nextId;
}

export function getReplayByFileHash(hash) {
  return db.prepare('SELECT * FROM replays WHERE file_hash = ?').get(hash);
}

export function getReplayByW3cMatchId(w3cMatchId) {
  return db.prepare('SELECT * FROM replays WHERE w3c_match_id = ?').get(w3cMatchId);
}

export function getExistingW3cMatchIds(matchIds) {
  if (!matchIds.length) return new Set();
  const placeholders = matchIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT w3c_match_id FROM replays WHERE w3c_match_id IN (${placeholders})`).all(...matchIds);
  return new Set(rows.map(r => r.w3c_match_id));
}

// How many fingerprinted replays each of these players has. Tags with none
// are absent from the map. Chunked to stay under SQLite's parameter limit.
export function getFingerprintCounts(battleTags) {
  const counts = new Map();
  for (let i = 0; i < battleTags.length; i += 500) {
    const chunk = battleTags.slice(i, i + 500);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT battle_tag, COUNT(*) AS n FROM player_fingerprints
      WHERE battle_tag IN (${placeholders}) GROUP BY battle_tag
    `).all(...chunk);
    for (const r of rows) counts.set(r.battle_tag, r.n);
  }
  return counts;
}

export function insertReplayWithW3c({ filename, filePath, fileSize, w3cMatchId }) {
  // Explicitly set id/uploaded_at/parse_status because production DB schema
  // predates the AUTOINCREMENT and DEFAULT constraints
  const nextId = (db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next FROM replays').get()).next;
  const result = db.prepare(`
    INSERT INTO replays (id, filename, file_path, file_size, w3c_match_id, uploaded_at, parse_status)
    VALUES (?, ?, ?, ?, ?, datetime('now'), 'pending')
  `).run(nextId, filename, filePath, fileSize, w3cMatchId);
  return nextId;
}

export function updateReplayParsed(id, { gameName, gameDuration, mapName, matchType, matchDate, rawParsed }) {
  db.prepare(`
    UPDATE replays SET
      game_name = ?, game_duration = ?, map_name = ?, match_type = ?,
      match_date = ?, parse_status = 'parsed', raw_parsed = ?
    WHERE id = ?
  `).run(gameName, gameDuration, mapName, matchType, matchDate, rawParsed, id);
}

export function updateReplayError(id, errorMessage) {
  db.prepare(`
    UPDATE replays SET parse_status = 'error', parse_error = ? WHERE id = ?
  `).run(errorMessage, id);
}

export function getReplay(id) {
  return db.prepare('SELECT * FROM replays WHERE id = ?').get(id);
}

export function listReplays(limit = 50, offset = 0) {
  return db.prepare(`
    SELECT id, filename, file_size, uploaded_at, game_name, game_duration,
           map_name, match_type, w3c_match_id, match_date, parse_status, parse_error
    FROM replays ORDER BY uploaded_at DESC LIMIT ? OFFSET ?
  `).all(limit, offset);
}

export function getReplayCount() {
  return db.prepare('SELECT COUNT(*) as count FROM replays').get().count;
}

export function deleteReplay(id) {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM player_fingerprints WHERE replay_id = ?').run(id);
    db.prepare('DELETE FROM replay_player_actions WHERE replay_id = ?').run(id);
    db.prepare('DELETE FROM replay_chat WHERE replay_id = ?').run(id);
    db.prepare('DELETE FROM replay_players WHERE replay_id = ?').run(id);
    db.prepare('DELETE FROM replays WHERE id = ?').run(id);
  });
  tx();
}

export function insertReplayPlayers(replayId, players) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO replay_players (replay_id, player_id, player_name, team_id, race, apm, battle_tag)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const p of players) {
      stmt.run(replayId, p.playerId, p.playerName, p.teamId, p.race, p.apm, p.battleTag || null);
    }
  });
  tx();
}

export function getReplayPlayers(replayId) {
  return db.prepare('SELECT * FROM replay_players WHERE replay_id = ? ORDER BY team_id, player_id').all(replayId);
}

export function insertReplayChat(replayId, messages) {
  const stmt = db.prepare(`
    INSERT INTO replay_chat (replay_id, player_id, player_name, message, time_ms, mode)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const m of messages) {
      stmt.run(replayId, m.playerId, m.playerName, m.message, m.timeMs, m.mode || 'All');
    }
  });
  tx();
}

export function getReplayChat(replayId) {
  return db.prepare('SELECT * FROM replay_chat WHERE replay_id = ? ORDER BY time_ms ASC').all(replayId);
}

const playstyleJson = (race, seq, ctx) => {
  const p = classifyGame(race, seq, ctx);
  if (!p) return '';
  return JSON.stringify(ctx?.side ? { ...p, side: ctx.side } : p);
};

/**
 * Each player's own start, the enemy starts and their side (inside or
 * outside), from the start gold mines ({ playerId: { mx, my } }) and the
 * teams in replay_players. Players with no start get no context, and
 * classifyGame then ignores building positions.
 */
function startContexts(replayId, spawns) {
  const teams = new Map(db.prepare('SELECT player_id, team_id FROM replay_players WHERE replay_id = ?').all(replayId).map((r) => [r.player_id, r.team_id]));
  const starts = Object.entries(spawns)
    .filter(([id, s]) => s?.mx != null && teams.has(Number(id)))
    .map(([id, s]) => ({ id: Number(id), team: teams.get(Number(id)), xy: [s.mx, s.my] }));
  const sides = spawnSides(starts);
  const out = {};
  for (const p of starts) {
    out[p.id] = { home: p.xy, enemies: starts.filter((q) => q.team !== p.team).map((q) => q.xy), side: sides[p.id] };
  }
  return out;
}

function saveBuildTimings(replayId, playerId, seq, units, heroes, spawn, ctx) {
  const race = db.prepare('SELECT race FROM replay_players WHERE replay_id = ? AND player_id = ?').get(replayId, playerId)?.race;
  db.prepare(`
    INSERT OR REPLACE INTO replay_player_builds (replay_id, player_id, timings, units, first_hero, playstyle, spawn) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(replayId, playerId, JSON.stringify(buildTimings(seq)), JSON.stringify(units || {}), firstHeroId(heroes) || '', playstyleJson(race, seq, ctx), spawn ? JSON.stringify(spawn) : null);
}

/** Replays at parser version 2+ (their click logs carry build orders) with no
 *  build timings yet, after a cursor. Reads only the replays table. */
export function getReplayIdsNeedingBuilds(afterId, limit) {
  return db.prepare(`
    SELECT r.id FROM replays r
    WHERE r.id > ? AND r.parser_version >= 2
      AND NOT EXISTS (SELECT 1 FROM replay_player_builds b WHERE b.replay_id = r.id)
    ORDER BY r.id LIMIT ?
  `).all(afterId, limit).map((r) => r.id);
}

/** The opening of each player's click log and their units, for a few replays. */
export function getActionHeadsForReplays(replayIds) {
  if (replayIds.length === 0) return [];
  return db.prepare(`
    SELECT replay_id, player_id, units_summary,
           substr(full_action_sequence, 1, ${SEQUENCE_HEAD_CHARS}) AS full_action_sequence
    FROM replay_player_actions WHERE replay_id IN (${replayIds.map(() => '?').join(',')})
  `).all(...replayIds);
}

/** @param {Array<{replayId: number, playerId: number, timings: object, units: string}>} rows */
export function setBuildTimings(rows) {
  const stmt = db.prepare('INSERT OR REPLACE INTO replay_player_builds (replay_id, player_id, timings, units) VALUES (?, ?, ?, ?)');
  db.transaction(() => { for (const r of rows) stmt.run(r.replayId, r.playerId, JSON.stringify(r.timings), r.units || '{}'); })();
}

/** A player's per-game build timings and units, newest first. */
export function getPlayerBuildRows(battleTag, limit = 100) {
  return db.prepare(`
    SELECT b.timings, b.units, r.match_date
    FROM replay_player_builds b
    JOIN replay_players rp ON rp.replay_id = b.replay_id AND rp.player_id = b.player_id
    JOIN replays r ON r.id = b.replay_id
    WHERE rp.battle_tag = ?
    ORDER BY b.replay_id DESC LIMIT ?
  `).all(battleTag, limit);
}

/** Builds rows whose first hero is not read yet, as replay ids after a cursor. */
export function getReplayIdsNeedingFirstHero(afterId, limit) {
  return db.prepare(`
    SELECT DISTINCT replay_id AS id FROM replay_player_builds
    WHERE replay_id > ? AND first_hero IS NULL ORDER BY replay_id LIMIT ?
  `).all(afterId, limit).map((r) => r.id);
}

/** The stored heroes of every player in a few replays (a small column, read by key). */
export function getHeroesForReplays(replayIds) {
  if (replayIds.length === 0) return [];
  return db.prepare(`
    SELECT replay_id, player_id, heroes FROM replay_player_actions
    WHERE replay_id IN (${replayIds.map(() => '?').join(',')})
  `).all(...replayIds);
}

/** @param {Array<{replayId: number, playerId: number, hero: string}>} rows */
export function setFirstHeroes(rows) {
  const stmt = db.prepare('UPDATE replay_player_builds SET first_hero = ? WHERE replay_id = ? AND player_id = ?');
  db.transaction(() => { for (const r of rows) stmt.run(r.hero || '', r.replayId, r.playerId); })();
}

/** Builds rows whose playstyle is not read yet, as replay ids after a cursor. */
/** Replays with build rows after a cursor, for reclassifying every game when the playstyle rules change. */
export function getReplayIdsNeedingPlaystyle(afterId, limit) {
  return db.prepare(`
    SELECT DISTINCT replay_id AS id FROM replay_player_builds
    WHERE replay_id > ? ORDER BY replay_id LIMIT ?
  `).all(afterId, limit).map((r) => r.id);
}

/** Path and stance for each player in a few replays, from the click-log heads. */
export function fillPlaystyles(replayIds) {
  if (replayIds.length === 0) return 0;
  const marks = replayIds.map(() => '?').join(',');
  const heads = db.prepare(`
    SELECT a.replay_id, a.player_id, rp.race, b.spawn,
           substr(a.full_action_sequence, 1, ${SEQUENCE_HEAD_CHARS}) AS seq
    FROM replay_player_actions a
    LEFT JOIN replay_players rp ON rp.replay_id = a.replay_id AND rp.player_id = a.player_id
    LEFT JOIN replay_player_builds b ON b.replay_id = a.replay_id AND b.player_id = a.player_id
    WHERE a.replay_id IN (${marks})
  `).all(...replayIds);
  const spawns = {};
  for (const h of heads) {
    let sp = null;
    try { sp = h.spawn ? JSON.parse(h.spawn) : null; } catch { /* unreadable spawn */ }
    (spawns[h.replay_id] ||= {})[h.player_id] = sp;
  }
  const ctxs = {};
  for (const id of Object.keys(spawns)) ctxs[id] = startContexts(Number(id), spawns[id]);
  const stmt = db.prepare('UPDATE replay_player_builds SET playstyle = ? WHERE replay_id = ? AND player_id = ?');
  db.transaction(() => {
    for (const h of heads) {
      let seq = null;
      try { seq = JSON.parse(sequenceHead(h.seq)); } catch { /* unreadable log */ }
      stmt.run(playstyleJson(h.race, seq, ctxs[h.replay_id]?.[h.player_id]), h.replay_id, h.player_id);
    }
    // Rows with no click log at all: mark read so the backfill moves on
    db.prepare(`UPDATE replay_player_builds SET playstyle = '' WHERE playstyle IS NULL AND replay_id IN (${marks})`).run(...replayIds);
  })();
  return heads.length;
}

/** A player's per-game playstyle, race and map, newest first. */
export function getPlayerPlaystyleRows(battleTag, limit = 60) {
  return db.prepare(`
    SELECT b.replay_id, b.playstyle, rp.race, r.map_name
    FROM replay_player_builds b
    JOIN replay_players rp ON rp.replay_id = b.replay_id AND rp.player_id = b.player_id
    JOIN replays r ON r.id = b.replay_id
    WHERE rp.battle_tag = ? AND b.playstyle IS NOT NULL AND b.playstyle != ''
    ORDER BY b.replay_id DESC LIMIT ?
  `).all(battleTag, limit);
}

/** Games by race, stance and path over every stored game: the triangle's race averages. */
export function getRacePlaystyleCells() {
  return db.prepare(`
    SELECT rp.race, json_extract(b.playstyle, '$.stance') AS stance, json_extract(b.playstyle, '$.path') AS path, count(*) AS games
    FROM replay_player_builds b
    JOIN replay_players rp ON rp.replay_id = b.replay_id AND rp.player_id = b.player_id
    WHERE b.playstyle IS NOT NULL AND b.playstyle != '' AND rp.race IS NOT NULL
    GROUP BY 1, 2, 3
  `).all();
}

/** Every game's first hero and units, for how common each opener is within its race. */
export function getAllFirstHeroes() {
  return db.prepare("SELECT first_hero, units FROM replay_player_builds WHERE first_hero IS NOT NULL AND first_hero != ''").all();
}

/** Every game's units, for how common each unit is within its race. */
export function getAllBuildUnits() {
  return db.prepare('SELECT units FROM replay_player_builds WHERE units IS NOT NULL').all();
}

function saveGroupTransitions(replayId, playerId, seq) {
  db.prepare(`
    INSERT OR REPLACE INTO replay_group_transitions (replay_id, player_id, transitions) VALUES (?, ?, ?)
  `).run(replayId, playerId, JSON.stringify(groupTransitionCounts(seq)));
}

export function insertReplayPlayerActions(replayId, actions) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO replay_player_actions
      (replay_id, player_id, assigngroup, rightclick, basic, buildtrain, ability, item,
       select_count, removeunit, subgroup, selecthotkey, esc, timed_segments, group_hotkeys,
       heroes, units_summary, buildings_summary, early_game_sequence, full_action_sequence,
       group_compositions, parser_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    const ctxs = startContexts(replayId, Object.fromEntries(actions.map((a) => [a.playerId, a.spawn])));
    for (const a of actions) {
      stmt.run(
        replayId, a.playerId,
        a.assigngroup, a.rightclick, a.basic, a.buildtrain, a.ability, a.item,
        a.selectCount, a.removeunit, a.subgroup, a.selecthotkey, a.esc,
        JSON.stringify(a.timedSegments),
        JSON.stringify(a.groupHotkeys),
        JSON.stringify(a.heroes),
        JSON.stringify(a.unitsSummary),
        JSON.stringify(a.buildingsSummary),
        JSON.stringify(a.earlyGameSequence),
        JSON.stringify(a.fullActionSequence || []),
        JSON.stringify(a.groupCompositions || {}),
        PARSER_VERSION
      );
      saveGroupTransitions(replayId, a.playerId, a.fullActionSequence);
      saveBuildTimings(replayId, a.playerId, a.fullActionSequence, a.unitsSummary, a.heroes, a.spawn, ctxs[a.playerId]);
    }
    stampReplayVersion(replayId);
  });
  tx();
}

export function getReplayPlayerActions(replayId) {
  return db.prepare('SELECT * FROM replay_player_actions WHERE replay_id = ? ORDER BY player_id').all(replayId);
}

export function getReplaysNeedingActionSequences() {
  return db.prepare(`
    SELECT DISTINCT r.id, r.file_path FROM replays r
    JOIN replay_player_actions rpa ON rpa.replay_id = r.id
    WHERE r.parse_status = 'parsed'
      AND (rpa.full_action_sequence IS NULL OR rpa.full_action_sequence = '[]')
  `).all();
}

/** Parsed replays with a file on disk below the current parser standard, newest first.
 *  Reads only the replays table (see the parser_version migration). */
export function getReplaysBelowParserVersion() {
  return db.prepare(`
    SELECT id, file_path FROM replays
    WHERE parse_status = 'parsed' AND file_path IS NOT NULL AND file_path != ''
      AND (parser_version IS NULL OR parser_version < ?)
    ORDER BY id DESC
  `).all(PARSER_VERSION);
}

function stampReplayVersion(replayId) {
  db.prepare('UPDATE replays SET parser_version = ? WHERE id = ?').run(PARSER_VERSION, replayId);
}

/** How many games and players are at each parser standard (NULL reported as 0). */
export function getParserCoverage() {
  const byVersion = db.prepare(`
    SELECT COALESCE(parser_version, 0) AS version, COUNT(*) AS replays
    FROM replays WHERE parse_status = 'parsed' GROUP BY 1 ORDER BY 1
  `).all();
  const goldPlayers = db.prepare(`
    SELECT COUNT(DISTINCT rp.battle_tag) AS n FROM replay_players rp
    JOIN replays r ON r.id = rp.replay_id
    WHERE r.parser_version >= ? AND rp.battle_tag IS NOT NULL
  `).get(PARSER_VERSION).n;
  const allPlayers = db.prepare(`SELECT COUNT(DISTINCT battle_tag) AS n FROM replay_players WHERE battle_tag IS NOT NULL`).get().n;
  return { currentVersion: PARSER_VERSION, byVersion, playersWithGoldGame: goldPlayers, playersTotal: allPlayers };
}

export function updatePlayerActionSequence(replayId, playerId, fullActionSequence) {
  db.prepare(`
    UPDATE replay_player_actions SET full_action_sequence = ?, parser_version = ? WHERE replay_id = ? AND player_id = ?
  `).run(JSON.stringify(fullActionSequence), PARSER_VERSION, replayId, playerId);
  saveGroupTransitions(replayId, playerId, fullActionSequence);
  stampReplayVersion(replayId);
}

// Backfill all sequence-derived columns for a single player row
export function updatePlayerActionData(replayId, playerId, data) {
  db.prepare(`
    UPDATE replay_player_actions SET
      full_action_sequence = ?,
      group_hotkeys        = ?,
      group_compositions   = ?,
      timed_segments       = ?,
      early_game_sequence  = ?,
      parser_version       = ?
    WHERE replay_id = ? AND player_id = ?
  `).run(
    JSON.stringify(data.fullActionSequence  || []),
    JSON.stringify(data.groupHotkeys        || {}),
    JSON.stringify(data.groupCompositions   || {}),
    JSON.stringify(data.timedSegments       || []),
    JSON.stringify(data.earlyGameSequence   || []),
    PARSER_VERSION,
    replayId, playerId
  );
  saveGroupTransitions(replayId, playerId, data.fullActionSequence);
  stampReplayVersion(replayId);
}

// Find all players (by battle_tag) that have zero non-NULL full_action_sequence rows
export function getPlayersWithoutSequences() {
  return db.prepare(`
    SELECT DISTINCT pf.battle_tag
    FROM player_fingerprints pf
    WHERE pf.battle_tag IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM replay_player_actions rpa
        JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
        WHERE rp.battle_tag = pf.battle_tag
          AND octet_length(rpa.full_action_sequence) > 2
      )
  `).all().map(r => r.battle_tag);
}

// For a set of battle_tags, return each replay that contains at least one of them,
// together with the full list of uncovered players in that replay.
// Returns [{replayId, w3cMatchId, players: [battleTag, ...]}]
export function getReplayMatchesForPlayers(battleTags) {
  if (battleTags.length === 0) return [];
  const placeholders = battleTags.map(() => '?').join(',');
  // Find replay_ids that have at least one of the uncovered players
  const replayRows = db.prepare(`
    SELECT DISTINCT rp.replay_id, r.w3c_match_id
    FROM replay_players rp
    JOIN replays r ON r.id = rp.replay_id
    WHERE rp.battle_tag IN (${placeholders})
      AND r.w3c_match_id IS NOT NULL
    ORDER BY rp.replay_id DESC
  `).all(...battleTags);

  if (replayRows.length === 0) return [];

  // For each replay, find which of the uncovered players are in it
  const tagSet = new Set(battleTags);
  const replayIds = replayRows.map(r => r.replay_id);
  const idPlaceholders = replayIds.map(() => '?').join(',');
  const playerRows = db.prepare(`
    SELECT rp.replay_id, rp.battle_tag
    FROM replay_players rp
    WHERE rp.replay_id IN (${idPlaceholders})
      AND rp.battle_tag IS NOT NULL
  `).all(...replayIds);

  const replayMap = new Map(replayRows.map(r => [r.replay_id, { replayId: r.replay_id, w3cMatchId: r.w3c_match_id, players: [] }]));
  for (const row of playerRows) {
    if (tagSet.has(row.battle_tag)) {
      replayMap.get(row.replay_id)?.players.push(row.battle_tag);
    }
  }
  return [...replayMap.values()].filter(m => m.players.length > 0);
}

export function getActionSequencesForExport() {
  return db.prepare(`
    SELECT rpa.replay_id, rpa.player_id, rpa.full_action_sequence,
           rp.battle_tag, rp.player_name, rp.race
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    WHERE octet_length(rpa.full_action_sequence) > 2
      AND rp.battle_tag IS NOT NULL
    ORDER BY rp.battle_tag, rpa.replay_id
  `).all();
}

export function getPlayerActionDataForReplay(battleTag, replayId) {
  return db.prepare(`
    SELECT rpa.timed_segments, rpa.full_action_sequence, rpa.group_hotkeys,
           rpa.esc, rpa.subgroup, rpa.removeunit, rpa.basic,
           rpa.rightclick, rpa.ability, rpa.buildtrain, rpa.item,
           rpa.select_count, rpa.assigngroup, rpa.selecthotkey,
           rpa.group_compositions, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.battle_tag = ? AND r.id = ?
  `).all(battleTag, replayId);
}

// Lightweight variant for gallery: fetches at most `limit` rows, preferring rows
// with full_action_sequence first (for transition computation on the first row only).
export function getPlayerActionDataTop(battleTag, limit = 10) {
  return db.prepare(`
    SELECT rpa.group_hotkeys, rpa.group_compositions, rgt.transitions AS group_transitions,
           rpa.full_action_sequence, rpa.removeunit, rpa.basic, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    LEFT JOIN replay_group_transitions rgt ON rgt.replay_id = rpa.replay_id AND rgt.player_id = rpa.player_id
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.battle_tag = ?
    ORDER BY (CASE WHEN octet_length(rpa.full_action_sequence) > 2 THEN 1 ELSE 0 END) DESC,
             rpa.replay_id DESC
    LIMIT ?
  `).all(battleTag, limit);
}

/**
 * What the gallery glyph needs for one player, from the 10 latest replays,
 * preferring ones with switch counts: group hotkey and composition columns and
 * the stored counts. No click sequences are read.
 */
export function getPlayerGalleryActions(battleTag) {
  return db.prepare(`
    SELECT rpa.group_hotkeys, rpa.group_compositions, rgt.transitions AS group_transitions
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    LEFT JOIN replay_group_transitions rgt ON rgt.replay_id = rpa.replay_id AND rgt.player_id = rpa.player_id
    WHERE rp.battle_tag = ?
    ORDER BY (CASE WHEN octet_length(rgt.transitions) > 2 THEN 1 ELSE 0 END) DESC,
             rpa.replay_id DESC
    LIMIT 10
  `).all(battleTag);
}

// Enough of a sequence for the switch counts (1,000 actions) with room to spare
const SEQUENCE_HEAD_CHARS = 200000;

/** The opening of a click sequence as a JSON array, closed after the last whole action. */
export function sequenceHead(text) {
  if (!text || text.length < SEQUENCE_HEAD_CHARS) return text;
  const end = text.lastIndexOf('},');
  return end > 0 ? `${text.slice(0, end + 1)}]` : '[]';
}

/** Action rows with a click sequence but no stored switch counts, after a cursor. */
export function getActionRowsNeedingTransitions(afterId, limit) {
  return db.prepare(`
    SELECT rpa.id, rpa.replay_id, rpa.player_id,
           substr(rpa.full_action_sequence, 1, ${SEQUENCE_HEAD_CHARS}) AS full_action_sequence
    FROM replay_player_actions rpa
    LEFT JOIN replay_group_transitions rgt ON rgt.replay_id = rpa.replay_id AND rgt.player_id = rpa.player_id
    WHERE rpa.id > ? AND rgt.replay_id IS NULL AND octet_length(rpa.full_action_sequence) > 2
    ORDER BY rpa.id LIMIT ?
  `).all(afterId, limit);
}

/** @param {Array<{replayId: number, playerId: number, json: string}>} rows */
export function setGroupTransitions(rows) {
  const stmt = db.prepare('INSERT OR REPLACE INTO replay_group_transitions (replay_id, player_id, transitions) VALUES (?, ?, ?)');
  db.transaction(() => { for (const r of rows) stmt.run(r.replayId, r.playerId, r.json); })();
}

export function getPlayerActionData(battleTag) {
  // Fetch newest rows first (replay_id DESC uses the existing PK index - fast).
  // Callers that need sequence-rich rows first should sort in JS after fetching.
  return db.prepare(`
    SELECT rpa.timed_segments, rpa.full_action_sequence, rpa.group_hotkeys,
           rpa.esc, rpa.subgroup, rpa.removeunit, rpa.basic,
           rpa.rightclick, rpa.ability, rpa.buildtrain, rpa.item,
           rpa.select_count, rpa.assigngroup, rpa.selecthotkey,
           rpa.group_compositions, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.battle_tag = ?
    ORDER BY rpa.replay_id DESC
  `).all(battleTag);
}

/**
 * getPlayerActionDataTop for a bare player name (uploads without a battle
 * tag). The limit is in the query: reading every row's click sequence and
 * keeping 300 afterwards is what stalled the relay on a name lookup.
 */
export function getPlayerActionDataTopByName(playerName, limit = 300) {
  return db.prepare(`
    SELECT rpa.group_hotkeys, rpa.group_compositions, rgt.transitions AS group_transitions,
           rpa.full_action_sequence, rpa.removeunit, rpa.basic, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    LEFT JOIN replay_group_transitions rgt ON rgt.replay_id = rpa.replay_id AND rgt.player_id = rpa.player_id
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.player_name = ? OR rp.player_name LIKE ? || '#%'
    ORDER BY (CASE WHEN octet_length(rpa.full_action_sequence) > 2 THEN 1 ELSE 0 END) DESC,
             rpa.replay_id DESC
    LIMIT ?
  `).all(playerName, playerName, limit);
}

export function getPlayerActionDataByName(playerName, replayId = null) {
  // Match exact name OR name with battle tag suffix (e.g., "Klotervan" matches "Klotervan#2162")
  // Optionally filter by replayId if provided
  if (replayId !== null) {
    return db.prepare(`
      SELECT rpa.timed_segments, rpa.full_action_sequence, rpa.group_hotkeys,
             rpa.esc, rpa.subgroup, rpa.removeunit, rpa.basic,
             rpa.rightclick, rpa.ability, rpa.buildtrain, rpa.item,
             rpa.select_count, rpa.assigngroup, rpa.selecthotkey,
             rpa.group_compositions, rpa.heroes, r.game_duration
      FROM replay_player_actions rpa
      JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
      JOIN replays r ON r.id = rpa.replay_id
      WHERE (rp.player_name = ? OR rp.player_name LIKE ? || '#%')
        AND rpa.replay_id = ?
    `).all(playerName, playerName, replayId);
  }
  return db.prepare(`
    SELECT rpa.timed_segments, rpa.full_action_sequence, rpa.group_hotkeys,
           rpa.esc, rpa.subgroup, rpa.removeunit, rpa.basic,
           rpa.rightclick, rpa.ability, rpa.buildtrain, rpa.item,
           rpa.select_count, rpa.assigngroup, rpa.selecthotkey,
           rpa.group_compositions, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.player_name = ? OR rp.player_name LIKE ? || '#%'
  `).all(playerName, playerName);
}

export function getPlayerActionDataByReplayIds(battleTag, replayIds) {
  if (!replayIds || replayIds.length === 0) return [];
  const placeholders = replayIds.map(() => '?').join(',');
  const playerName = battleTag.split('#')[0];
  return db.prepare(`
    SELECT rpa.replay_id, r.match_date,
           rpa.timed_segments, rpa.full_action_sequence, rpa.group_hotkeys,
           rpa.esc, rpa.subgroup, rpa.removeunit, rpa.basic,
           rpa.rightclick, rpa.ability, rpa.buildtrain, rpa.item,
           rpa.select_count, rpa.assigngroup, rpa.selecthotkey,
           rpa.group_compositions, r.game_duration
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE (rp.battle_tag = ? OR rp.player_name = ? OR rp.player_name LIKE ? || '#%')
      AND r.id IN (${placeholders})
  `).all(battleTag, playerName, playerName, ...replayIds);
}

// ── Player Fingerprints ─────────────────────────────

export function insertPlayerFingerprints(replayId, fingerprints) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO player_fingerprints
      (replay_id, player_id, battle_tag, player_name, race, vector,
       action_seg, apm_seg, hotkey_seg, tempo_seg, intensity_seg, transitions_seg, rhythm_seg)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const fp of fingerprints) {
      stmt.run(
        replayId, fp.playerId, fp.battleTag || null, fp.playerName, fp.race || null,
        JSON.stringify(fp.vector), JSON.stringify(fp.segments.action),
        JSON.stringify(fp.segments.apm), JSON.stringify(fp.segments.hotkey),
        JSON.stringify(fp.segments.tempo || []),
        JSON.stringify(fp.segments.intensity || []),
        JSON.stringify(fp.segments.transitions || []),
        JSON.stringify(fp.segments.rhythm || [])
      );
    }
  });
  tx();
}

/**
 * A cheap fingerprint of a player's fingerprints: the count and newest row
 * id. Any import adds or replaces a row (new id) and any delete changes the
 * count, so a cached profile is still good while this is unchanged. Indexed,
 * reads no blobs.
 */
export function getPlayerFingerprintStamp(battleTag) {
  const row = db.prepare('SELECT COUNT(*) AS n, MAX(id) AS maxId FROM player_fingerprints WHERE battle_tag = ?').get(battleTag);
  return { n: row?.n || 0, maxId: row?.maxId || 0 };
}

/**
 * Heroes, units trained and buildings made for a player's latest replays:
 * small columns, no click sequences.
 */
export function getPlayerHeroRows(battleTag, limit = 300) {
  return db.prepare(`
    SELECT rpa.replay_id, rpa.heroes, rpa.units_summary, rpa.buildings_summary, r.map_name
    FROM replay_player_actions rpa
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    LEFT JOIN replays r ON r.id = rpa.replay_id
    WHERE rp.battle_tag = ?
    ORDER BY rpa.replay_id DESC
    LIMIT ?
  `).all(battleTag, limit);
}

export function getPlayerFingerprints(battleTag) {
  return db.prepare(`
    SELECT pf.*, r.map_name, r.match_date, r.uploaded_at, r.game_duration
    FROM player_fingerprints pf
    JOIN replays r ON r.id = pf.replay_id
    WHERE pf.battle_tag = ?
    ORDER BY COALESCE(r.match_date, r.uploaded_at) DESC
  `).all(battleTag);
}

export function getPlayerFingerprintsByName(playerName) {
  return db.prepare(`
    SELECT pf.*, r.map_name, r.match_date, r.uploaded_at, r.game_duration
    FROM player_fingerprints pf
    JOIN replays r ON r.id = pf.replay_id
    WHERE pf.player_name = ? OR pf.player_name LIKE ? || '#%'
    ORDER BY COALESCE(r.match_date, r.uploaded_at) DESC
  `).all(playerName, playerName);
}

export function getPlayerFingerprintsFiltered(battleTag, { minDuration = 0, race = null, after = null, replayIds = null } = {}) {
  const playerName = battleTag.split('#')[0];
  // Match by battle_tag OR player_name - replays imported without a full battleTag only have player_name set
  const conditions = ['(pf.battle_tag = ? OR pf.player_name = ? OR pf.player_name LIKE ? || \'#%\')'];
  const params = [battleTag, playerName, playerName];
  if (minDuration > 0) { conditions.push('r.game_duration >= ?'); params.push(minDuration); }
  if (race) { conditions.push('pf.race = ?'); params.push(race); }
  if (after) { conditions.push('COALESCE(r.match_date, r.uploaded_at) >= ?'); params.push(after); }
  if (replayIds?.length) {
    conditions.push(`pf.replay_id IN (${replayIds.map(() => '?').join(',')})`);
    params.push(...replayIds);
  }
  if (conditions.length === 1) return getPlayerFingerprints(battleTag);
  return db.prepare(`
    SELECT pf.*, r.map_name, r.match_date, r.uploaded_at, r.game_duration
    FROM player_fingerprints pf
    JOIN replays r ON r.id = pf.replay_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY COALESCE(r.match_date, r.uploaded_at) DESC
  `).all(...params);
}


export function getPlayerActionDataTopFiltered(battleTag, limit = 10, { race = null, after = null } = {}) {
  const conditions = ['rp.battle_tag = ?'];
  const params = [battleTag];
  if (race) { conditions.push('rp.race = ?'); params.push(race); }
  if (after) { conditions.push('COALESCE(r.match_date, r.uploaded_at) >= ?'); params.push(after); }
  params.push(limit);
  return db.prepare(`
    SELECT rpa.group_hotkeys, rpa.group_compositions, rgt.transitions AS group_transitions,
           rpa.full_action_sequence, rpa.removeunit, rpa.basic, rpa.heroes, r.game_duration
    FROM replay_player_actions rpa
    LEFT JOIN replay_group_transitions rgt ON rgt.replay_id = rpa.replay_id AND rgt.player_id = rpa.player_id
    JOIN replay_players rp ON rp.replay_id = rpa.replay_id AND rp.player_id = rpa.player_id
    JOIN replays r ON r.id = rpa.replay_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY (CASE WHEN octet_length(rpa.full_action_sequence) > 2 THEN 1 ELSE 0 END) DESC,
             rpa.replay_id DESC
    LIMIT ?
  `).all(...params);
}

export function getAllAveragedFingerprints() {
  return db.prepare(`
    SELECT pf.battle_tag, pf.player_name, pf.race,
           COUNT(*) as replay_count,
           GROUP_CONCAT(pf.vector, '|||') as vectors,
           GROUP_CONCAT(pf.action_seg, '|||') as action_segs,
           GROUP_CONCAT(pf.apm_seg, '|||') as apm_segs,
           GROUP_CONCAT(pf.hotkey_seg, '|||') as hotkey_segs,
           GROUP_CONCAT(COALESCE(pf.tempo_seg, '[]'), '|||') as tempo_segs,
           GROUP_CONCAT(COALESCE(pf.intensity_seg, '[]'), '|||') as intensity_segs,
           GROUP_CONCAT(COALESCE(pf.transitions_seg, '[]'), '|||') as transitions_segs,
           GROUP_CONCAT(COALESCE(pf.rhythm_seg, '[]'), '|||') as rhythm_segs
    FROM player_fingerprints pf
    JOIN replays r ON r.id = pf.replay_id
    WHERE pf.battle_tag IS NOT NULL
      -- Ladder 4v4 only. Uploaded custom maps (Hero Siege and the like) and
      -- 1v1/2v2 games are played nothing like a 4v4 and would skew the average.
      AND r.match_type = '4on4'
    GROUP BY pf.battle_tag
  `).all();
}

export function getFingerprintCount() {
  const players = db.prepare('SELECT COUNT(DISTINCT battle_tag) as count FROM player_fingerprints WHERE battle_tag IS NOT NULL').get();
  const total = db.prepare('SELECT COUNT(*) as count FROM player_fingerprints').get();
  return { totalPlayers: players.count, totalFingerprints: total.count };
}

export function getIndexedPlayers() {
  return db.prepare(`
    SELECT battle_tag, player_name, race, COUNT(*) as replay_count
    FROM player_fingerprints
    WHERE battle_tag IS NOT NULL
    GROUP BY battle_tag
    ORDER BY replay_count DESC
  `).all();
}

export function getReplaysWithoutFingerprints() {
  return db.prepare(`
    SELECT r.id FROM replays r
    WHERE r.parse_status = 'parsed'
      AND r.id NOT IN (SELECT DISTINCT replay_id FROM player_fingerprints)
  `).all();
}

export function deleteReplayFingerprints(replayId) {
  db.prepare('DELETE FROM player_fingerprints WHERE replay_id = ?').run(replayId);
}

export function deleteAllFingerprints() {
  const result = db.prepare('DELETE FROM player_fingerprints').run();
  return result.changes;
}

export function getAllReplayIds() {
  return db.prepare("SELECT id FROM replays WHERE parse_status = 'parsed'").all();
}

// ── Feedback issues ──────────────────────────────────

export function searchMessagesByKeywords(keywords, sinceHours = 24) {
  const conditions = keywords.map(() => 'LOWER(message) LIKE ?').join(' OR ');
  const params = keywords.map(k => `%${k.toLowerCase()}%`);
  return db.prepare(`
    SELECT id, battle_tag, user_name, clan_tag, message, sent_at, received_at
    FROM messages
    WHERE deleted = 0 AND received_at > datetime('now', '-' || ? || ' hours')
      AND (${conditions})
    ORDER BY received_at ASC
  `).all(sinceHours, ...params);
}

export function getMatchBlurb(matchId) {
  const row = db.prepare('SELECT blurb, finalized, end_time_ms, rivals, blurb_parts FROM match_blurbs WHERE match_id = ?').get(matchId);
  if (!row) return null;
  return {
    ...row,
    rivals: row.rivals ? (() => { try { return JSON.parse(row.rivals); } catch { return []; } })() : [],
    blurb_parts: row.blurb_parts ? (() => { try { return JSON.parse(row.blurb_parts); } catch { return null; } })() : null,
  };
}

export function setMatchBlurb(matchId, blurb, { finalized = 1, endTimeMs = null, rivals = null, parts = null } = {}) {
  db.prepare(`
    INSERT INTO match_blurbs (match_id, blurb, finalized, end_time_ms, rivals, blurb_parts) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(match_id) DO UPDATE SET
      blurb = excluded.blurb,
      finalized = excluded.finalized,
      end_time_ms = COALESCE(excluded.end_time_ms, end_time_ms),
      rivals = COALESCE(excluded.rivals, rivals),
      blurb_parts = excluded.blurb_parts
  `).run(matchId, blurb, finalized ? 1 : 0, endTimeMs, rivals ? JSON.stringify(rivals) : null, parts ? JSON.stringify(parts) : null);
}

// How many lounge messages these players sent after a moment in time -
// the "did anyone react to this game?" check for blurb phase 2
export function countMessagesByTagsSince(battleTags, sinceMs) {
  if (!battleTags.length || !sinceMs) return 0;
  const since = new Date(sinceMs).toISOString().replace('T', ' ').slice(0, 19);
  const placeholders = battleTags.map(() => '?').join(',');
  return db.prepare(`
    SELECT COUNT(*) AS n FROM messages
    WHERE deleted = 0 AND battle_tag IN (${placeholders}) AND received_at > ?
  `).get(...battleTags, since)?.n ?? 0;
}

// Recent messages from a set of players - fuel for blurb trash-talk callbacks
export function getRecentMessagesByTags(battleTags, hours = 12, limit = 30) {
  if (!battleTags.length) return [];
  const placeholders = battleTags.map(() => '?').join(',');
  return db.prepare(`
    SELECT user_name, message, received_at
    FROM messages
    WHERE deleted = 0
      AND battle_tag IN (${placeholders})
      AND received_at >= datetime('now', '-' || ? || ' hours')
    ORDER BY received_at DESC
    LIMIT ?
  `).all(...battleTags, hours, limit);
}

// Messages from a set of players within an absolute time window - used by
// blurb fact sheet so historical matches aren't blocked by the rolling-hours cutoff.
export function getMessagesByTagsInWindow(battleTags, sinceMs, untilMs, limit = 20) {
  if (!battleTags.length) return [];
  const since = new Date(sinceMs).toISOString().replace('T', ' ').slice(0, 19);
  const until = new Date(untilMs).toISOString().replace('T', ' ').slice(0, 19);
  const placeholders = battleTags.map(() => '?').join(',');
  return db.prepare(`
    SELECT user_name, message, received_at
    FROM messages
    WHERE deleted = 0
      AND battle_tag IN (${placeholders})
      AND received_at >= ?
      AND received_at <= ?
    ORDER BY received_at DESC
    LIMIT ?
  `).all(...battleTags, since, until, limit);
}

export function getPlayerAvgApm(battleTag, replayIds = null) {
  if (replayIds?.length) {
    const placeholders = replayIds.map(() => '?').join(',');
    const playerName = battleTag.split('#')[0];
    const row = db.prepare(`
      SELECT ROUND(AVG(rp.apm)) as avg_apm
      FROM replay_players rp
      WHERE (rp.battle_tag = ? OR rp.player_name = ? OR rp.player_name LIKE ? || '#%')
        AND rp.replay_id IN (${placeholders})
    `).get(battleTag, playerName, playerName, ...replayIds);
    return row?.avg_apm ?? null;
  }
  const row = db.prepare(`
    SELECT ROUND(AVG(apm)) as avg_apm FROM replay_players WHERE battle_tag = ?
  `).get(battleTag);
  return row?.avg_apm ?? null;
}

export function getPlayerMessages(battleTag, limit = 10) {
  return db.prepare(`
    SELECT user_name, message, received_at
    FROM messages
    WHERE deleted = 0 AND battle_tag = ?
    ORDER BY received_at DESC
    LIMIT ?
  `).all(battleTag, limit);
}

/** Every account's lobby messages, oldest first, for the chat-style index. */
export function getLobbyMessagesByTag() {
  const out = new Map();
  // Stored English translations of non-Latin lines, keyed by the text, so the
  // chat comparison can show them under the quotes
  out.translations = new Map();
  for (const r of db.prepare(`
    SELECT battle_tag, message, translation FROM messages
    WHERE deleted = 0 AND battle_tag IS NOT NULL
    ORDER BY received_at, rowid
  `).iterate()) {
    const m = r.message?.trim();
    if (!m) continue;
    if (!out.has(r.battle_tag)) out.set(r.battle_tag, []);
    out.get(r.battle_tag).push(m);
    if (r.translation) out.translations.set(m, r.translation);
  }
  return out;
}

export function getMessagesInTimeRange(from, to) {
  return db.prepare(`
    SELECT id, battle_tag, user_name, clan_tag, message, sent_at, received_at
    FROM messages
    WHERE deleted = 0 AND received_at >= ? AND received_at <= ?
    ORDER BY received_at ASC
  `).all(from, to);
}

export function insertFeedbackIssue(record) {
  return db.prepare(`
    INSERT INTO feedback_issues (trigger_msg_ids, github_issue_number, github_issue_url, ai_type, ai_title, ai_priority, actionable)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    JSON.stringify(record.triggerMsgIds),
    record.githubIssueNumber || null,
    record.githubIssueUrl || null,
    record.aiType || null,
    record.aiTitle || null,
    record.aiPriority || null,
    record.actionable ? 1 : 0
  );
}

export function getFeedbackIssueTriggerIds(sinceHours = 48) {
  const rows = db.prepare(`
    SELECT trigger_msg_ids FROM feedback_issues
    WHERE created_at > datetime('now', '-' || ? || ' hours')
  `).all(sinceHours);
  const ids = new Set();
  for (const row of rows) {
    for (const id of JSON.parse(row.trigger_msg_ids)) {
      ids.add(id);
    }
  }
  return ids;
}

export function getRecentFeedbackIssues(limit = 20) {
  return db.prepare(`
    SELECT * FROM feedback_issues ORDER BY created_at DESC LIMIT ?
  `).all(limit);
}

// ── Style Thumbnails ──────────────────────────────────

export function saveStyleThumbnail(styleId, prompt, imageBuffer) {
  db.prepare(`
    INSERT INTO style_thumbnails (style_id, image, prompt) VALUES (?, ?, ?)
    ON CONFLICT(style_id) DO UPDATE SET image = excluded.image, prompt = excluded.prompt, created_at = datetime('now')
  `).run(styleId, imageBuffer, prompt);
}

export function getStyleThumbnail(styleId) {
  const row = db.prepare('SELECT image FROM style_thumbnails WHERE style_id = ?').get(styleId);
  return row?.image || null;
}

// ── Blog posts ──────────────────────────────────────

export function getBlogPosts(includeUnpublished = false) {
  if (includeUnpublished) {
    return db.prepare('SELECT slug, title, description, date, tags, published, cover_image, created_at, updated_at FROM blog_posts ORDER BY created_at DESC').all();
  }
  return db.prepare('SELECT slug, title, description, date, tags, published, cover_image, created_at, updated_at FROM blog_posts WHERE published = 1 ORDER BY created_at DESC').all();
}

export function getBlogPost(slug, includeUnpublished = false) {
  if (includeUnpublished) {
    return db.prepare('SELECT * FROM blog_posts WHERE slug = ?').get(slug);
  }
  return db.prepare('SELECT * FROM blog_posts WHERE slug = ? AND published = 1').get(slug);
}

export function createBlogPost({ slug, title, description, date, tags, content, published, coverImage }) {
  db.prepare(`
    INSERT INTO blog_posts (slug, title, description, date, tags, content, published, cover_image)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(slug, title, description || '', date, JSON.stringify(tags || []), content || '', published ? 1 : 0, coverImage || null);
}

export function updateBlogPost(slug, fields) {
  const sets = [];
  const params = [];
  for (const [key, value] of Object.entries(fields)) {
    if (['title', 'description', 'date', 'content'].includes(key)) {
      sets.push(`${key} = ?`);
      params.push(value);
    } else if (key === 'coverImage') {
      sets.push('cover_image = ?');
      params.push(value);
    } else if (key === 'tags') {
      sets.push('tags = ?');
      params.push(JSON.stringify(value));
    } else if (key === 'published') {
      sets.push('published = ?');
      params.push(value ? 1 : 0);
    }
  }
  if (sets.length === 0) return;
  sets.push("updated_at = datetime('now')");
  params.push(slug);
  db.prepare(`UPDATE blog_posts SET ${sets.join(', ')} WHERE slug = ?`).run(...params);
}

export function toggleBlogPostPublished(slug) {
  db.prepare('UPDATE blog_posts SET published = 1 - published, updated_at = datetime(\'now\') WHERE slug = ?').run(slug);
  return db.prepare('SELECT published FROM blog_posts WHERE slug = ?').get(slug);
}

export function deleteBlogPost(slug) {
  db.prepare('DELETE FROM blog_posts WHERE slug = ?').run(slug);
}

// ── Validation pairs (known smurf-main) ────────────

const sortedPair = (a, b) => (a < b ? [a, b] : [b, a]);

/**
 * One verdict per pair: setting any label replaces the previous one.
 * @param {'same'|'different'|'unsure'|'watch'|null} label - null removes it
 * @param {string} [notes] - kept for 'watch'
 */
export function setPairLabel(tagA, tagB, label, notes = '') {
  const [a, b] = sortedPair(tagA, tagB);
  db.prepare('DELETE FROM pair_labels WHERE tag_a = ? AND tag_b = ?').run(a, b);
  db.prepare('DELETE FROM pair_unsure WHERE tag_a = ? AND tag_b = ?').run(a, b);
  db.prepare('DELETE FROM pair_watch WHERE tag_a = ? AND tag_b = ?').run(a, b);
  if (label === null) return;
  if (label === 'unsure') {
    db.prepare('INSERT INTO pair_unsure (tag_a, tag_b) VALUES (?, ?)').run(a, b);
    return;
  }
  if (label === 'watch') {
    db.prepare('INSERT INTO pair_watch (tag_a, tag_b, notes) VALUES (?, ?, ?)').run(a, b, notes || '');
    return;
  }
  db.prepare(`
    INSERT INTO pair_labels (tag_a, tag_b, label) VALUES (?, ?, ?)
    ON CONFLICT(tag_a, tag_b) DO UPDATE SET label = excluded.label, labelled_at = datetime('now')
  `).run(a, b, label);
}

/**
 * @returns {Map<string, 'same'|'different'|'unsure'|'watch'>} keyed "tagA|tagB"
 * in sorted order. 'unsure' and 'watch' are not verdicts: evals must skip them.
 */
export function getPairLabels() {
  const out = new Map();
  for (const r of db.prepare('SELECT tag_a, tag_b FROM pair_watch').all()) out.set(`${r.tag_a}|${r.tag_b}`, 'watch');
  for (const r of db.prepare('SELECT tag_a, tag_b FROM pair_unsure').all()) out.set(`${r.tag_a}|${r.tag_b}`, 'unsure');
  for (const r of db.prepare('SELECT tag_a, tag_b, label FROM pair_labels').all()) out.set(`${r.tag_a}|${r.tag_b}`, r.label);
  return out;
}

/** Watched pairs, newest first: [{ tag_a, tag_b, notes, labelled_at }] */
export function getWatchedPairs() {
  return db.prepare('SELECT tag_a, tag_b, notes, labelled_at FROM pair_watch ORDER BY labelled_at DESC').all();
}

export function pairLabelKey(tagA, tagB) {
  return sortedPair(tagA, tagB).join('|');
}

/**
 * Every account in the same public group as this one: pairs chain, so
 * AlanHarper-kazM and kazM-olobor put olobor on AlanHarper's profile too.
 * Private pairs neither show nor link a group. Case-insensitive, since tags
 * arrive however the URL spelled them. The table is a few hundred rows.
 * @returns {{ group: string[] }} the other accounts, in confirmation order
 */
export function getLinkedAccounts(battleTag) {
  const rows = db.prepare('SELECT tag_main, tag_smurf FROM validation_pairs WHERE public = 1 ORDER BY created_at').all();
  const me = battleTag.toLowerCase();
  const seen = new Map([[me, battleTag]]);
  const queue = [me];
  while (queue.length) {
    const cur = queue.shift();
    for (const r of rows) {
      const a = r.tag_main.toLowerCase();
      const b = r.tag_smurf.toLowerCase();
      const other = a === cur ? r.tag_smurf : b === cur ? r.tag_main : null;
      if (other && !seen.has(other.toLowerCase())) {
        seen.set(other.toLowerCase(), other);
        queue.push(other.toLowerCase());
      }
    }
  }
  seen.delete(me);
  return { group: [...seen.values()] };
}

export function getValidationPairs() {
  return db.prepare('SELECT * FROM validation_pairs ORDER BY created_at DESC').all();
}

export function insertValidationPair(tagMain, tagSmurf, notes = '') {
  return db.prepare(`
    INSERT INTO validation_pairs (tag_main, tag_smurf, notes) VALUES (?, ?, ?)
  `).run(tagMain, tagSmurf, notes);
}

export function deleteValidationPair(id) {
  return db.prepare('DELETE FROM validation_pairs WHERE id = ?').run(id);
}

export function setValidationPairPublic(id, isPublic) {
  return db.prepare('UPDATE validation_pairs SET public = ? WHERE id = ?').run(isPublic ? 1 : 0, id);
}

export function updateValidationPairNotes(id, notes) {
  return db.prepare('UPDATE validation_pairs SET notes = ? WHERE id = ?').run(notes, id);
}

export function getPlayerLatestMmr(battleTag) {
  const row = db.prepare(`
    SELECT current_mmr FROM daily_player_stats
    WHERE battle_tag = ? AND current_mmr > 0
    ORDER BY date DESC LIMIT 1
  `).get(battleTag);
  return row?.current_mmr || null;
}

export function getPlayerMostPlayedRace(battleTag) {
  const rows = db.prepare(`
    SELECT race, COUNT(*) as n FROM replay_players
    WHERE battle_tag = ? AND race IS NOT NULL AND race != ''
    GROUP BY race ORDER BY n DESC
  `).all(battleTag);
  if (!rows || rows.length === 0) return null;
  // W3C sometimes stores 'Random' explicitly
  if (rows[0].race === 'Random') return 'Random';
  // Look at resolved races only
  const resolved = rows.filter(r => r.race !== 'Random');
  if (resolved.length === 0) return 'Random';
  const total = resolved.reduce((s, r) => s + r.n, 0);
  // No single race >= 50% → player picks random
  return resolved[0].n / total >= 0.5 ? resolved[0].race : 'Random';
}

export function getPlayerActivityDates(battleTag) {
  const row = db.prepare(`
    SELECT MIN(date) as first_date, MAX(date) as last_date
    FROM daily_player_stats WHERE battle_tag = ?
  `).get(battleTag);
  return { first: row?.first_date || null, last: row?.last_date || null };
}

export function getSharedReplayCount(tagA, tagB) {
  const row = db.prepare(`
    SELECT COUNT(DISTINCT a.replay_id) as n
    FROM replay_players a
    JOIN replay_players b ON a.replay_id = b.replay_id
    JOIN replays r ON r.id = a.replay_id
    WHERE a.battle_tag = ? AND b.battle_tag = ? AND r.match_type = '4on4'
  `).get(tagA, tagB);
  return row?.n || 0;
}

/**
 * Every account that has been in a ladder 4v4 with this one. Two accounts in
 * the same ladder game are different people.
 */
export function getMetTags(battleTag) {
  return db.prepare(`
    SELECT DISTINCT b.battle_tag AS tag
    FROM replay_players a
    JOIN replay_players b ON a.replay_id = b.replay_id
    JOIN replays r ON r.id = a.replay_id
    WHERE a.battle_tag = ? AND b.battle_tag IS NOT NULL AND b.battle_tag != a.battle_tag
      AND r.match_type = '4on4'
  `).all(battleTag).map(row => row.tag);
}

// ── Player countries (side evidence for identify) ──────

export function getPlayerCountries(battleTags) {
  const out = new Map();
  if (battleTags.length === 0) return out;
  const stmt = db.prepare('SELECT battle_tag, country FROM player_countries WHERE battle_tag = ?');
  for (const tag of battleTags) {
    const row = stmt.get(tag);
    if (row) out.set(tag, row.country);
  }
  return out;
}

export function upsertPlayerCountries(rows) {
  const stmt = db.prepare(`
    INSERT INTO player_countries (battle_tag, country, fetched_at) VALUES (?, ?, ?)
    ON CONFLICT(battle_tag) DO UPDATE SET country = excluded.country, fetched_at = excluded.fetched_at
  `);
  const now = Date.now();
  db.transaction(() => { for (const { battleTag, country } of rows) stmt.run(battleTag, country, now); })();
}

export function insertGameCountries(rows) {
  if (rows.length === 0) return 0;
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO player_game_countries (battle_tag, match_id, played_at, country) VALUES (?, ?, ?, ?)
  `);
  let added = 0;
  db.transaction(() => {
    for (const r of rows) added += stmt.run(r.battleTag, r.matchId, r.playedAt, r.country).changes;
  })();
  return added;
}

/**
 * Games recorded per connection country for each account.
 * @returns {Map<string, {total: number, counts: Record<string, number>}>}
 */
export function getGameCountries(battleTags) {
  const out = new Map();
  const stmt = db.prepare('SELECT country, COUNT(*) AS n FROM player_game_countries WHERE battle_tag = ? GROUP BY country');
  for (const tag of battleTags) {
    const rows = stmt.all(tag);
    if (rows.length === 0) continue;
    const counts = {};
    let total = 0;
    for (const { country, n } of rows) { counts[country] = n; total += n; }
    out.set(tag, { total, counts });
  }
  return out;
}

/** Accounts with at least `minGames` recorded connection countries. */
export function getTagsWithGameCountries(minGames) {
  return new Set(db.prepare(
    'SELECT battle_tag FROM player_game_countries GROUP BY battle_tag HAVING COUNT(*) >= ?'
  ).all(minGames).map(r => r.battle_tag));
}

/** How many stored accounts fly each flag: [{ country, n }]. */
export function getCountryCounts() {
  return db.prepare('SELECT country, COUNT(*) AS n FROM player_countries WHERE country IS NOT NULL GROUP BY country').all();
}

// ── Import priority queue ─────────────────────────────

// Asking again for a player already queued moves them back to the front.
export function enqueueImportPriority(battleTag) {
  db.prepare(`
    INSERT INTO import_priority_queue (battle_tag) VALUES (?)
    ON CONFLICT(battle_tag) DO UPDATE SET requested_at = strftime('%s', 'now'), attempts = 0
  `).run(battleTag);
}

// Newest request first: whoever just asked is the one still looking at the
// page. One player is tried per cycle, so oldest-first made a fresh request
// wait behind every stale one.
export function getPriorityQueueHead(n = 1) {
  return db.prepare(`
    SELECT battle_tag, attempts FROM import_priority_queue
    ORDER BY requested_at DESC, rowid DESC LIMIT ?
  `).all(n);
}

export function incrementPriorityAttempts(battleTag) {
  db.prepare(`UPDATE import_priority_queue SET attempts = attempts + 1 WHERE battle_tag = ?`).run(battleTag);
}

export function removeFromPriorityQueue(battleTag) {
  db.prepare(`DELETE FROM import_priority_queue WHERE battle_tag = ?`).run(battleTag);
}

// ── Picked quotes (/news) ───────────────────────────────────────

function pickedQuoteRow(r) {
  const parse = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
  return {
    id: r.quote_id, weekStart: r.week_start, at: r.said_at, name: r.name, tag: r.tag,
    text: r.text, laughs: r.laughs, context: parse(r.context), lines: parse(r.lines),
    featured: !!r.featured, pickedAt: r.picked_at,
  };
}

export function listPickedQuotes(limit = 60) {
  return db.prepare(`
    SELECT * FROM picked_quotes
    ORDER BY week_start DESC, featured DESC, laughs DESC, said_at DESC
    LIMIT ?
  `).all(limit).map(pickedQuoteRow);
}

export function pickQuote(q) {
  db.prepare(`
    INSERT INTO picked_quotes (quote_id, week_start, said_at, name, tag, text, laughs, context, lines)
    VALUES (@id, @weekStart, @at, @name, @tag, @text, @laughs, @context, @lines)
    ON CONFLICT(quote_id) DO UPDATE SET
      text = excluded.text, context = excluded.context, lines = excluded.lines, laughs = excluded.laughs
  `).run({
    id: q.id, weekStart: q.weekStart, at: q.at, name: q.name, text: q.text,
    tag: q.tag || null, laughs: q.laughs || 0, context: JSON.stringify(q.context || []),
    lines: JSON.stringify(q.lines || []),
  });
}

export function unpickQuote(id) {
  return db.prepare('DELETE FROM picked_quotes WHERE quote_id = ?').run(id).changes;
}

/** One featured quote per week: featuring one clears the rest of its week. */
export function featureQuote(id) {
  const row = db.prepare('SELECT week_start FROM picked_quotes WHERE quote_id = ?').get(id);
  if (!row) return 0;
  db.transaction(() => {
    db.prepare('UPDATE picked_quotes SET featured = 0 WHERE week_start = ?').run(row.week_start);
    db.prepare('UPDATE picked_quotes SET featured = 1 WHERE quote_id = ?').run(id);
  })();
  return 1;
}

// ── Smurf screen ─────────────────────────────────────

/**
 * Every account seen on the ladder since a date, with its latest name and the
 * first and last day it played in that window. One scan, for the daily smurf
 * screen (name lookup for chat, and when each candidate stopped playing).
 */
export function getPlayerSpans(sinceDate) {
  return db.prepare(`
    SELECT battle_tag, MAX(name) AS name, MIN(date) AS first_date, MAX(date) AS last_date
    FROM daily_player_stats WHERE date >= ? GROUP BY battle_tag
  `).all(sinceDate);
}

/** Lobby chat since an ISO time, oldest first, for the daily smurf screen. */
export function getChatSince(sinceIso) {
  return db.prepare(`
    SELECT id, battle_tag, user_name, message, sent_at FROM messages
    WHERE sent_at >= ? AND deleted = 0 ORDER BY sent_at
  `).all(sinceIso);
}


// ── Replay stories ──────────────────────────────────
export function getReplayStory(matchId) {
  return db.prepare('SELECT match_id, status, story, error, updated_at FROM replay_stories WHERE match_id = ?').get(matchId) || null;
}

export function setReplayStoryStatus(matchId, status, { story = null, error = null, requested = null } = {}) {
  db.prepare(`
    INSERT INTO replay_stories (match_id, status, story, error, requested, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(match_id) DO UPDATE SET
      status = excluded.status,
      story = COALESCE(excluded.story, replay_stories.story),
      error = excluded.error,
      requested = MAX(replay_stories.requested, excluded.requested),
      updated_at = excluded.updated_at
  `).run(matchId, status, story, error, requested ? 1 : 0);
}

export function getQueuedReplayStories(limit = 20) {
  return db.prepare(`SELECT match_id, requested FROM replay_stories WHERE status = 'queued' ORDER BY requested DESC, updated_at ASC LIMIT ?`).all(limit);
}

export function requeueRunningStories() {
  return db.prepare(`UPDATE replay_stories SET status = 'queued' WHERE status = 'running'`).run().changes;
}

// Lounge chat from a match's players in a time window, oldest first. Uses the sent_at index (ISO strings
// compare in time order), then filters by battle tag, so it stays cheap on the large messages table.
export function getLoungeAround(battleTags, sinceIso, untilIso, limit = 80) {
  if (!battleTags.length) return [];
  const placeholders = battleTags.map(() => '?').join(',');
  return db.prepare(`
    SELECT battle_tag, user_name, message, sent_at FROM messages
    WHERE sent_at >= ? AND sent_at <= ? AND deleted = 0 AND battle_tag IN (${placeholders})
    ORDER BY sent_at ASC LIMIT ?
  `).all(sinceIso, untilIso, ...battleTags, limit);
}
