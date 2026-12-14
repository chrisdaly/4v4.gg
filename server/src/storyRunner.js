// Builds the match page's replay story by running the story pipeline (server/story/run.sh, Python + Node)
// as a separate, low-priority process. One game at a time, so a slow or broken story never blocks the
// relay's request thread or competes with itself for CPU.
//
// Stories are requested two ways:
//  - the Analyze button on a match page (POST /api/matches/:id/story), which downloads the replay;
//  - optionally the replay importer, which hands over the file it already downloaded (STORY_AUTO=true),
//    so those stories cost no extra W3C downloads.
// W3C rate-limits replay downloads and the importer shares that limit, so a 429 pauses the queue.
import { execFile } from 'child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { getLoungeAround, getQueuedReplayStories, getReplayStory, requeueRunningStories, setReplayStoryStatus } from './db.js';
import { recordReplayDownload } from './replayImporter.js';
import config from './config.js';
import { llmRewriteStory } from './storyLlm.js';

const W3C_API = 'https://website-backend.w3champions.com/api';
const CODE = join(dirname(fileURLToPath(import.meta.url)), '..', 'story');
const WORK = process.env.STORY_WORK || join(process.cwd(), 'data', 'story-work');
const PENDING = join(WORK, 'pending');
const TIMEOUT_MS = 3 * 60 * 1000;
const BACKOFF_MS = 15 * 60 * 1000; // W3C's replay lockout lasts well over 10 minutes
export const STORY_AUTO = process.env.STORY_AUTO === 'true';

let running = false;
let pausedUntil = 0;

function ensureDirs() {
  for (const d of [WORK, PENDING]) if (!existsSync(d)) mkdirSync(d, { recursive: true });
}

// Queue a story. `replayPath` is a .w3g already on disk (the importer's); it is copied, because the
// importer deletes its own file straight after parsing.
export function enqueueStory(matchId, { replayPath = null, requested = false } = {}) {
  const cur = getReplayStory(matchId);
  if (cur && ['ready', 'running', 'unsupported', 'no_replay'].includes(cur.status)) return cur.status;
  ensureDirs();
  if (replayPath) {
    try { copyFileSync(replayPath, join(PENDING, `${matchId}.w3g`)); } catch { /* fall back to downloading */ }
  }
  setReplayStoryStatus(matchId, 'queued', { requested });
  setImmediate(drain);
  return 'queued';
}

export function storyQueueState() {
  return { running, pausedUntil: pausedUntil > Date.now() ? new Date(pausedUntil).toISOString() : null };
}

async function download(matchId, dest) {
  recordReplayDownload();
  const res = await fetch(`${W3C_API}/replays/${encodeURIComponent(matchId)}`);
  if (res.status === 404) return 'no_replay';
  if (res.status === 429) return 'rate_limited';
  if (!res.ok) return `http_${res.status}`;
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return 'ok';
}

function runPipeline(matchId, replay) {
  const out = join(WORK, 'out', `insights-${matchId}.json`);
  return new Promise((resolve) => {
    execFile('nice', ['-n', '10', 'bash', join(CODE, 'run.sh'), matchId], {
      cwd: WORK, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, STORY_WORK: WORK, STORY_REPLAY: replay, STORY_OUT: out },
    }, (err, _stdout, stderr) => {
      if (err) return resolve({ code: err.code ?? -1, error: String(stderr || err.message).slice(-600) });
      try { resolve({ code: 0, story: readFileSync(out, 'utf8') }); } catch (e) { resolve({ code: -1, error: String(e.message) }); }
    });
  });
}

// What the match's players said in the lounge in the 20 minutes before and after the game. "Before" can be
// about their previous game; the page says only when it was said. Commands (!...) and links are left out.
const LOUNGE_MIN = 20;
function withLounge(storyText) {
  try {
    const ins = JSON.parse(storyText);
    const tags = (ins.players || []).map((p) => p.tag).filter(Boolean);
    const start = Date.parse(ins.startTime), end = Date.parse(ins.endTime);
    if (!tags.length || !start || !end) return storyText;
    const pick = (a, b) => getLoungeAround(tags, new Date(a).toISOString(), new Date(b).toISOString())
      .filter((m) => !/^[!/]/.test(m.message) && !/https?:\/\//.test(m.message) && m.message.trim().length > 1)
      .map((m) => ({ tag: m.battle_tag, name: m.user_name, team: (ins.players.find((p) => p.tag === m.battle_tag) || {}).team, text: m.message.slice(0, 200), t: m.sent_at }));
    const before = pick(start - LOUNGE_MIN * 60000, start).slice(-8);
    const after = pick(end, end + LOUNGE_MIN * 60000).slice(0, 10);
    const steps = ins.story || [];
    if (before.length) {
      const at = Math.max(0, steps.findIndex((s) => s.kind === 'spawns')) + 1;
      steps.splice(at, 0, { kind: 'lounge', title: 'In the lounge before', t0: 0, t1: 0, text: 'What the players said in the W3C 4v4 lounge in the 20 minutes before the game (it can be about their previous game).', lines: before });
    }
    if (after.length) steps.push({ kind: 'lounge', title: 'In the lounge after', t0: ins.durationSec, t1: ins.durationSec, text: 'What they said in the lounge after the game ended.', lines: after });
    ins.lounge = { before: before.length, after: after.length };
    return JSON.stringify(ins);
  } catch {
    return storyText;
  }
}

// An LLM recap written from the finished story (Haiku, about a third of a cent per game). The rule story is
// already saved, so a failed or slow recap never blocks it; the page offers the recap only when it exists.
const RECAP_MODEL = process.env.STORY_RECAP_MODEL || 'claude-haiku-5-5';
async function addRecap(id, storyText) {
  if (!config.ANTHROPIC_API_KEY || process.env.STORY_RECAP === 'false') return;
  try {
    const ins = JSON.parse(storyText);
    const r = await llmRewriteStory(ins, { apiKey: config.ANTHROPIC_API_KEY, model: RECAP_MODEL });
    ins.storyLlm = r.storyLlm; ins.storyLlmModel = r.model;
    setReplayStoryStatus(id, 'ready', { story: JSON.stringify(ins) });
  } catch (e) {
    console.error('[story] recap failed:', id, e.message);
  }
}

// Remove this match's replay and intermediate files; the story itself lives in the database.
function cleanup(matchId) {
  for (const dir of [PENDING, join(WORK, 'replays'), join(WORK, 'out')]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (f.includes(matchId)) rmSync(join(dir, f), { force: true });
  }
}

async function drain() {
  if (running || Date.now() < pausedUntil) return;
  running = true;
  try {
    for (;;) {
      const [next] = getQueuedReplayStories(1);
      if (!next) break;
      const id = next.match_id;
      setReplayStoryStatus(id, 'running');
      let replay = join(PENDING, `${id}.w3g`);
      if (!existsSync(replay)) {
        replay = join(PENDING, `${id}.download.w3g`);
        const dl = await download(id, replay);
        if (dl === 'rate_limited') {
          setReplayStoryStatus(id, 'queued');
          pausedUntil = Date.now() + BACKOFF_MS;
          setTimeout(drain, BACKOFF_MS + 1000);
          break;
        }
        if (dl !== 'ok') { setReplayStoryStatus(id, dl === 'no_replay' ? 'no_replay' : 'failed', { error: dl }); cleanup(id); continue; }
      }
      const r = await runPipeline(id, replay);
      if (r.code === 0) {
        const story = withLounge(r.story);
        setReplayStoryStatus(id, 'ready', { story });
        await addRecap(id, story);
      }
      else if (r.code === 3) setReplayStoryStatus(id, 'unsupported', { error: 'no map data for this map' });
      else setReplayStoryStatus(id, 'failed', { error: r.error });
      cleanup(id);
    }
  } catch (e) {
    console.error('[story] queue error:', e.message);
  } finally {
    running = false;
  }
}

// On boot: anything left "running" by a restart goes back in the queue.
export function startStoryRunner() {
  ensureDirs();
  requeueRunningStories();
  setTimeout(drain, 30 * 1000); // after the relay has settled
}
