import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { createHash } from 'crypto';
import { readFileSync, mkdirSync, writeFileSync, unlinkSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { Worker, isMainThread } from 'worker_threads';
import config from '../config.js';
import {
  getPlayerFingerprints,
  getPlayerFingerprintStamp,
  getReplayIdsNeedingBuilds,
  getActionHeadsForReplays,
  setBuildTimings,
  getPlayerBuildRows,
  getReplayIdsNeedingPlaystyle,
  fillPlaystyles,
  getPlayerPlaystyleRows, getRacePlaystyleCells,
  getReplayIdsNeedingFirstHero,
  getHeroesForReplays,
  setFirstHeroes,
  getAllFirstHeroes,
  getAllBuildUnits,
  getLinkedAccounts,
  setValidationPairPublic,
  getPlayerActionDataTopByName,
  getPlayerHeroRows,
  getPlayerFingerprintsByName,
  getPlayerFingerprintsFiltered,
  getAllAveragedFingerprints,
  getFingerprintCount,
  getIndexedPlayers,
  getReplaysWithoutFingerprints,
  getReplayPlayerActions,
  getReplayPlayers,
  insertPlayerFingerprints,
  getPlayerActionDataTop,
  getPlayerActionDataTopFiltered,
  getPlayerActionDataByName,
  getPlayerActionDataForReplay,
  getPlayerActionDataByReplayIds,
  deleteReplayFingerprints,
  deleteAllFingerprints,
  getAllReplayIds,
  getValidationPairs,
  insertValidationPair,
  deleteValidationPair,
  updateValidationPairNotes,
  insertReplay,
  updateReplayParsed,
  updateReplayError,
  getReplay,
  insertReplayPlayers,
  insertReplayChat,
  getReplayChat,
  insertReplayPlayerActions,
  getReplayByFileHash,
  getReplayByW3cMatchId,
  updatePlayerActionData,
  getPlayersWithoutSequences,
  getReplayMatchesForPlayers,
  getPlayerMessages,
  getPlayerAvgApm,
  getPlayerMostPlayedRace,
  getSharedReplayCount,
  getCountryCounts,
  getPlayerCountries,
  getLobbyMessagesByTag,
  getPlayerGalleryActions,
  getActionRowsNeedingTransitions,
  setGroupTransitions,
  sequenceHead,
  setPairLabel,
  getPairLabels,
  getWatchedPairs,
  pairLabelKey,
  getPlayerSpans,
  getChatSince,
  getFreshPlayers,
} from '../db.js';
import { screenChat, buildNameIndex } from '../smurfScreen.js';
import { groupTransitionCounts } from '../groupTransitions.js';
import { buildChatIndex, chatEvidence } from '../chatStyle.js';
import {
  buildServerFingerprint,
  averageFingerprints,
  computeServerBreakdown,
  computeConfidence,
  detectPersonas,
} from '../fingerprint.js';
import { parseReplayFile } from '../replayParser.js';
import {
  identity,
  identitySimilarity,
  scorePool,
  standout,
  bestMatchStandouts,
  standoutPairs,
  rarity,
  verdictFor,
} from '../identityModel.js';
import { checkSidecar, getUmapProjection, getUmapTransform } from '../embedClient.js';
import { sideEvidence, countryShares } from '../sideEvidence.js';
import { ensureCountries, fillCountriesInBackground } from '../countries.js';
import { usualCountries, startCountryBackfill, countryBackfillStatus } from '../connectionCountries.js';
import { importPlayerMatches, importPlayerMatchesBulk, enqueueImport } from '../replayImporter.js';
import { requireApiKey } from '../middleware/auth.js';
import { createStampedCache, stampKey, firstHeroOf, buildsOf } from '../playstyleSummary.js';
import { playstyleSheet } from '../playstyleGame.js';
import { buildTimings, buildTags, unitBaseline, firstHeroId, raceOf, heroBaseline } from '../buildTags.js';

const router = Router();

function tryParse(json) {
  if (!json) return null;
  try { return JSON.parse(json); } catch { return null; }
}

function r3(v) { return v !== null && v !== undefined ? Math.round(v * 1000) / 1000 : null; }

function formatBreakdown(breakdown) {
  return {
    action: r3(breakdown.action),
    apm: r3(breakdown.apm),
    hotkey: r3(breakdown.hotkey),
    tempo: r3(breakdown.tempo),
    intensity: r3(breakdown.intensity),
    transitions: r3(breakdown.transitions),
    rhythm: r3(breakdown.rhythm),
  };
}

/**
 * Parse a DB fingerprint row into { vector, segments } format.
 */
function parseDbFingerprint(row) {
  return {
    vector: tryParse(row.vector) || [],
    segments: {
      action: tryParse(row.action_seg) || [],
      apm: tryParse(row.apm_seg) || [],
      hotkey: tryParse(row.hotkey_seg) || [],
      tempo: tryParse(row.tempo_seg) || [],
      intensity: tryParse(row.intensity_seg) || [],
      transitions: tryParse(row.transitions_seg) || [],
      rhythm: tryParse(row.rhythm_seg) || [],
    },
  };
}

/**
 * Split a grouped fingerprint row back into one fingerprint per game.
 */
function parseGames(row) {
  const vectors = row.vectors.split('|||').map(v => tryParse(v)).filter(Boolean);
  const actionSegs = row.action_segs.split('|||').map(v => tryParse(v)).filter(Boolean);
  const apmSegs = row.apm_segs.split('|||').map(v => tryParse(v)).filter(Boolean);
  const hotkeySegs = row.hotkey_segs.split('|||').map(v => tryParse(v)).filter(Boolean);
  const tempoSegs = (row.tempo_segs || '').split('|||').map(v => tryParse(v)).filter(Boolean);
  const intensitySegs = (row.intensity_segs || '').split('|||').map(v => tryParse(v)).filter(Boolean);
  const transitionsSegs = (row.transitions_segs || '').split('|||').map(v => tryParse(v)).filter(Boolean);
  const rhythmSegs = (row.rhythm_segs || '').split('|||').map(v => tryParse(v)).filter(Boolean);

  return vectors.map((vec, i) => ({
    vector: vec,
    segments: {
      action: actionSegs[i] || [],
      apm: apmSegs[i] || [],
      hotkey: hotkeySegs[i] || [],
      tempo: tempoSegs[i] || [],
      intensity: intensitySegs[i] || [],
      transitions: transitionsSegs[i] || [],
      rhythm: rhythmSegs[i] || [],
    },
  }));
}

function parseAveragedRow(row) {
  return averageFingerprints(parseGames(row));
}

/** An account's identity embedding from its per-game fingerprints, as a plain array. */
function identityEmbedding(fps) {
  const emb = identity.embed(fps.map(fp => fp.segments));
  return emb ? Array.from(emb) : null;
}

const hasSignal = (arr) => Array.isArray(arr) && arr.some(v => v);
const meanOf = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/**
 * Plain-language habits, for colouring the map and for "who is fastest" lists.
 * Sequence-derived ones average only the games that had an action sequence:
 * a game without one says nothing about the habit.
 */
function playerTraits(fps) {
  const tempo = fps.map(fp => fp.segments.tempo).filter(hasSignal);
  const rhythm = fps.map(fp => fp.segments.rhythm).filter(hasSignal);
  const usedShare = Array(10).fill(0);
  for (const fp of fps) for (let g = 0; g < 10; g++) usedShare[g] += (fp.segments.hotkey?.[g] || 0) / fps.length;
  const round = (v, d = 3) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  return {
    // actions per minute (the apm segment stores mean / 300)
    apm: Math.round((meanOf(fps.map(fp => fp.segments.apm?.[0] || 0)) || 0) * 300),
    // share of consecutive actions under 100ms apart
    fastShare: round(meanOf(tempo.map(t => (t[0] || 0) + (t[1] || 0)))),
    // control groups that carry at least 3% of group selections
    groupsUsed: usedShare.filter(v => v >= 0.03).length,
    // share of group switches that go A, B, A (1-2-1 spam)
    oscillation: round(meanOf(rhythm.map(r => r[10] || 0))),
    // share of all actions that are control-group selections
    hotkeyShare: round(meanOf(fps.map(fp => fp.segments.intensity?.[0] || 0))),
  };
}

function parsePlayerRow(row) {
  const fps = parseGames(row);
  return { fp: averageFingerprints(fps), embedding: identityEmbedding(fps), traits: playerTraits(fps) };
}

/** Similarity between two parsed players, 0 to 1. */
function matchScore(a, b) {
  return identitySimilarity(a.embedding, b.embedding) ?? 0;
}

// ── Shared Parsed Players Cache ──────────────────
// Single cache for all parsed player objects - avoids redundant JSON.parse
// across concurrent requests to /embedding-map, /suspects, /explore etc.
let parsedPlayersCache = null;
let parsedPlayersAge = 0;
// Rebuilding parses every averaged fingerprint on the main thread; the data
// changes by a few players an hour, so a stale half hour costs nothing
const PARSED_PLAYERS_TTL = 30 * 60 * 1000;

function getParsedPlayers() {
  const now = Date.now();
  if (parsedPlayersCache && (now - parsedPlayersAge) < PARSED_PLAYERS_TTL) {
    return parsedPlayersCache;
  }
  const allRows = getAllAveragedFingerprints();
  const players = allRows.map(row => {
    const { fp, embedding, traits } = parsePlayerRow(row);
    return { battleTag: row.battle_tag, playerName: row.player_name, race: row.race, replayCount: row.replay_count, fp, embedding, traits };
  }).filter(p => p.fp && p.embedding);
  parsedPlayersCache = players;
  parsedPlayersAge = now;
  return parsedPlayersCache;
}

// ── Population Calibration Cache ─────────────────
// Caches the pairwise similarity distribution across all players.
// Rebuilt on demand (invalidated every 6 hours or when rebuild is called).
// The same lifetime covers the verdict reference and the chat index. Each is
// seconds of CPU, and on a shared CPU that has used up its burst allowance
// seconds become minutes with every request waiting; the population they
// describe barely moves in six hours.

let calibrationCache = null;
let calibrationAge = 0;
const CALIBRATION_TTL = 6 * 60 * 60 * 1000;

function getCalibration() {
  const now = Date.now();
  if (calibrationCache && (now - calibrationAge) < CALIBRATION_TTL) {
    return calibrationCache;
  }

  // Copy before shuffling: the suspects cache holds index pairs into the shared
  // array, and reordering it in place relabels those pairs with the wrong tags.
  let players = getParsedPlayers().slice();
  if (players.length < 5) return null; // need enough players

  // Sample up to 200 players to keep O(n²) manageable (~20K pairs vs 1.6M)
  const MAX_SAMPLE = 200;
  const totalPlayerCount = players.length;
  if (players.length > MAX_SAMPLE) {
    // Deterministic shuffle (seeded) for reproducible calibration
    const rand = seededLCG(12345);
    for (let i = players.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [players[i], players[j]] = [players[j], players[i]];
    }
    players = players.slice(0, MAX_SAMPLE);
  }

  // Compute all pairwise similarities within sample
  const scores = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      scores.push(matchScore(players[i], players[j]));
    }
  }

  if (scores.length < 10) return null;

  scores.sort((a, b) => a - b);
  const n = scores.length;
  const mean = scores.reduce((a, b) => a + b, 0) / n;
  const variance = scores.reduce((sum, v) => sum + (v - mean) ** 2, 0) / n;
  const stddev = Math.sqrt(variance);

  calibrationCache = { mean, stddev, scores, playerCount: totalPlayerCount, sampleCount: players.length, pairCount: n };
  calibrationAge = now;
  return calibrationCache;
}

/**
 * Convert a raw similarity score to a percentile rank (0-100).
 * Uses the cached population distribution.
 */
function scoreToPercentile(rawScore, cal) {
  if (!cal) return null;
  // Binary search in sorted scores array
  const arr = cal.scores;
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < rawScore) lo = mid + 1;
    else hi = mid;
  }
  return Math.round((lo / arr.length) * 1000) / 10; // one decimal place
}

/**
 * Convert raw similarity to a z-score.
 */
function scoreToZScore(rawScore, cal) {
  if (!cal || cal.stddev === 0) return null;
  return Math.round(((rawScore - cal.mean) / cal.stddev) * 100) / 100;
}

// ── Verdict reference ────────────────────────────
// A smurf verdict is about the BEST of thousands of candidates, so it cannot be
// judged against the pairwise distribution above: with ~2,300 candidates about
// a dozen clear the pairwise 99.5th percentile by chance. The reference here is
// how far a best match stands out for a sample of accounts (identityModel.js);
// scripts/eval-identify.mjs measures the verdicts it produces.
let verdictReferenceCache = null;
let verdictReferenceAge = 0;
const VERDICT_SAMPLE = 300;
const MIN_VERDICT_REPLAYS = 3;

/** Accounts with enough games to be named as a match. */
function getVerdictPool() {
  return getParsedPlayers().filter(p => p.replayCount >= MIN_VERDICT_REPLAYS);
}

function getVerdictReference() {
  const now = Date.now();
  if (verdictReferenceCache && (now - verdictReferenceAge) < CALIBRATION_TTL) return verdictReferenceCache;

  const pool = getVerdictPool();
  if (pool.length < 50) return null; // too few accounts for a 1% tail to mean anything

  const order = pool.map((_, i) => i);
  const rand = seededLCG(54321);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  verdictReferenceCache = bestMatchStandouts(pool.map(p => p.embedding), order.slice(0, VERDICT_SAMPLE));
  verdictReferenceAge = now;
  return verdictReferenceCache;
}

// ── Lobby chat style (chatStyle.js) ──────────────
// Built from every lobby message, about five seconds, so cached like the
// verdict reference.
let chatIndexCache = null;
let chatIndexAge = 0;

function getChatIndex() {
  const now = Date.now();
  if (chatIndexCache && (now - chatIndexAge) < CALIBRATION_TTL) return chatIndexCache;
  try {
    const t = Date.now();
    chatIndexCache = buildChatIndex(getLobbyMessagesByTag());
    console.log(`[ChatStyle] indexed ${chatIndexCache.tags.length} accounts in ${Date.now() - t}ms`);
  } catch (err) {
    console.warn('[ChatStyle] build failed:', err.message);
    chatIndexCache = null;
  }
  chatIndexAge = now;
  return chatIndexCache;
}

/**
 * Build action profile (transition pairs, group usage, compositions, action counts)
 * from raw action rows. Extracted from the profile endpoint for reuse.
 */
function computeActionProfile(actionRows) {
  let transitionPairs = [];
  let groupUsage = [];
  let groupCompositions = {};
  let actionCounts = null;

  if (actionRows.length === 0) return { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds: {} };

  const allSeqs = actionRows.map(r => tryParse(r.full_action_sequence)).filter(a => a && a.length > 1);
  const groupTransitions = {};
  const groupStats = {};
  // Track rapid vs functional switches: rapid = <500ms with no real actions between
  const RAPID_MS = 500;
  const switchTiming = {}; // key -> { rapid: n, functional: n, gaps: number[] }

  for (const seq of allSeqs) {
    let lastGroup = null;
    let lastSwitchMs = null;
    let actionsBetween = 0; // non-hotkey actions since last group switch
    for (const a of seq) {
      if (a.ms < 120000) continue;
      const isHotkey = (a.id === 0x17 || a.id === 0x18 || a.id === 23 || a.id === 24) && a.g != null;
      if (isHotkey) {
        const isAssign = (a.id === 0x17 || a.id === 23);
        if (!groupStats[a.g]) groupStats[a.g] = { used: 0, assigned: 0 };
        if (isAssign) groupStats[a.g].assigned++;
        else groupStats[a.g].used++;
        if (lastGroup !== null && lastGroup !== a.g) {
          const key = `${lastGroup}->${a.g}`;
          groupTransitions[key] = (groupTransitions[key] || 0) + 1;
          // Classify as rapid tick or functional switch
          if (lastSwitchMs !== null) {
            const gap = a.ms - lastSwitchMs;
            if (!switchTiming[key]) switchTiming[key] = { rapid: 0, functional: 0, gaps: [] };
            if (gap < RAPID_MS && actionsBetween === 0) {
              switchTiming[key].rapid++;
            } else {
              switchTiming[key].functional++;
            }
            switchTiming[key].gaps.push(gap);
          }
        }
        lastGroup = a.g;
        lastSwitchMs = a.ms;
        actionsBetween = 0;
      } else {
        actionsBetween++;
      }
    }
  }

  transitionPairs = Object.entries(groupTransitions)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k, v]) => {
      const pair = { from: parseInt(k), to: parseInt(k.split('->')[1]), count: v };
      const timing = switchTiming[k];
      if (timing && (timing.rapid + timing.functional) > 0) {
        const total = timing.rapid + timing.functional;
        pair.rapidPct = Math.round((timing.rapid / total) * 100);
        pair.medianGapMs = timing.gaps.length > 0
          ? timing.gaps.sort((a, b) => a - b)[Math.floor(timing.gaps.length / 2)]
          : null;
      }
      return pair;
    });

  groupUsage = Object.entries(groupStats)
    .map(([g, s]) => ({ group: parseInt(g), used: s.used, assigned: s.assigned }))
    .sort((a, b) => (b.used + b.assigned) - (a.used + a.assigned));

  // Aggregate group compositions
  const groupUnitCounts = {};
  for (const r of actionRows) {
    const comp = tryParse(r.group_compositions);
    if (!comp) continue;
    for (const [g, units] of Object.entries(comp)) {
      if (!groupUnitCounts[g]) groupUnitCounts[g] = {};
      for (const unitId of units) {
        if (!unitId) continue;
        groupUnitCounts[g][unitId] = (groupUnitCounts[g][unitId] || 0) + 1;
      }
    }
  }
  for (const [g, counts] of Object.entries(groupUnitCounts)) {
    const sorted = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([unitId, count]) => ({ id: unitId, count }));
    if (sorted.length > 0) groupCompositions[g] = sorted;
  }

  // ── Compute high-signal metrics from action sequences ──
  let totalAssigns = 0, totalSelects = 0, totalTab = 0;
  const allGaps = [];  // inter-action intervals for rhythm

  for (const seq of allSeqs) {
    let prevMs = null;
    let prevId = null;
    for (const a of seq) {
      if (a.ms < 120000) continue;
      // Rhythm: gaps between any consecutive actions
      if (prevMs !== null) {
        const gap = a.ms - prevMs;
        if (gap > 0 && gap < 5000) allGaps.push(gap); // cap at 5s to exclude AFK
      }
      const id = a.id;
      // Count action types from sequence (more reliable than DB columns)
      if ((id === 0x17 || id === 23) && a.g != null) totalAssigns++;
      if ((id === 0x18 || id === 24) && a.g != null) totalSelects++;
      // 0x19 (SelectSubgroup/Tab) - the game auto-generates one after every
      // group select (0x18) at the same tick. Only count genuine Tab presses.
      // See w3g_actions.txt: "nearly all Select Subgroup actions are autogenerated"
      if (id === 0x19 || id === 25) {
        const autoGenerated = (prevId === 0x18 || prevId === 24) && a.ms === prevMs;
        if (!autoGenerated) totalTab++;
      }
      prevMs = a.ms;
      prevId = id;
    }
  }

  // Surround burst detection: 3+ point/unit-target ability actions (0x11 or 0x12) within 400ms
  // 0x11 = point-target move (terrain click), 0x12 = unit-target move (clicking enemy unit)
  // Both appear in M-key surrounding; real spell-cast bursts are rare at this cadence
  let surroundBursts = 0, surroundTotalClicks = 0;
  for (const seq of allSeqs) {
    const moves = seq.filter(a => a.ms >= 120000 && (a.id === 0x11 || a.id === 0x12));
    for (let i = 0; i < moves.length; i++) {
      const windowEnd = moves[i].ms + 400;
      let count = 1;
      for (let j = i + 1; j < moves.length && moves[j].ms <= windowEnd; j++) count++;
      if (count >= 3) {
        surroundBursts++;
        surroundTotalClicks += count;
        i += count - 1;
      }
    }
  }

  // Action counts (per-minute averages)
  const totals = { removeunit: 0, basic: 0, totalDuration: 0 };
  for (const r of actionRows) {
    totals.removeunit += r.removeunit || 0;
    totals.basic += r.basic || 0;
    totals.totalDuration += r.game_duration || 0;
  }
  const avgMins = totals.totalDuration > 0 ? totals.totalDuration / 60 : 1;

  // Rhythm stats
  let rhythmMeanMs = null, rhythmMedianMs = null, rhythmStdMs = null;
  if (allGaps.length > 10) {
    allGaps.sort((a, b) => a - b);
    rhythmMeanMs = Math.round(allGaps.reduce((s, g) => s + g, 0) / allGaps.length);
    rhythmMedianMs = allGaps[Math.floor(allGaps.length / 2)];
    const variance = allGaps.reduce((s, g) => s + (g - rhythmMeanMs) ** 2, 0) / allGaps.length;
    rhythmStdMs = Math.round(Math.sqrt(variance));
  }

  // Reassign ratio: what % of group actions are reassigns vs selects
  const totalGroupActions = totalAssigns + totalSelects;
  const reassignRatio = totalGroupActions > 0 ? Math.round((totalAssigns / totalGroupActions) * 100) : 0;

  actionCounts = {
    // Tier 1 signal
    assignPerMin: +(totalAssigns / avgMins).toFixed(1),
    selectPerMin: +(totalSelects / avgMins).toFixed(1),
    reassignRatio,
    tabPerMin: +(totalTab / avgMins).toFixed(1),
    rhythmMeanMs,
    rhythmMedianMs,
    rhythmStdMs,
    // Tier 2
    attackMovePerMin: +(totals.basic / avgMins).toFixed(1),
    cancelPerMin: +(totals.removeunit / avgMins).toFixed(1),
    surroundPerMin: +(surroundBursts / avgMins).toFixed(1),
    surroundAvgSize: surroundBursts > 0 ? +(surroundTotalClicks / surroundBursts).toFixed(1) : 0,
    replayCount: actionRows.length,
  };

  // Hero ability build order - extracted from stored abilityOrder sequences
  // Groups by hero ID; each entry: { mostCommon, consistency, games, medianFirstLevelMs }
  const heroBuilds = {};
  const heroBuildRaw = {}; // heroId -> { paths, firstLevelTimes }
  for (const r of actionRows) {
    const heroes = tryParse(r.heroes);
    if (!Array.isArray(heroes)) continue;
    for (const hero of heroes) {
      if (!hero?.id || !Array.isArray(hero.abilityOrder)) continue;
      const levelUps = hero.abilityOrder.filter(ao => ao.type === 'ability' && ao.value);
      if (levelUps.length === 0) continue;
      const path = levelUps.map(ao => ao.value).join('-');
      if (!heroBuildRaw[hero.id]) heroBuildRaw[hero.id] = { paths: [], firstLevelTimes: [] };
      heroBuildRaw[hero.id].paths.push(path);
      heroBuildRaw[hero.id].firstLevelTimes.push(levelUps[0].time);
    }
  }
  for (const [heroId, raw] of Object.entries(heroBuildRaw)) {
    if (raw.paths.length === 0) continue;
    const pathCounts = {};
    for (const p of raw.paths) pathCounts[p] = (pathCounts[p] || 0) + 1;
    const [topPath, topCount] = Object.entries(pathCounts).sort((a, b) => b[1] - a[1])[0];
    const sortedTimes = [...raw.firstLevelTimes].sort((a, b) => a - b);
    heroBuilds[heroId] = {
      mostCommon: topPath,
      consistency: Math.round((topCount / raw.paths.length) * 100),
      games: raw.paths.length,
      medianFirstLevelMs: sortedTimes[Math.floor(sortedTimes.length / 2)],
    };
  }

  return { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds };
}

/**
 * Bin a player's full_action_sequence into fixed time windows for timeline display.
 * Returns { bins, binSizeMs } where each bin has counts by action category.
 */
function computeActionTimeline(actionRow, binSizeMs = 5000) {
  const seq = tryParse(actionRow.full_action_sequence);
  if (!seq || seq.length === 0) return { bins: [], binSizeMs };

  const lastMs = seq[seq.length - 1]?.ms ?? 0;
  if (lastMs === 0) return { bins: [], binSizeMs };

  const numBins = Math.ceil(lastMs / binSizeMs) + 1;
  const bins = Array.from({ length: numBins }, (_, i) => ({
    t: i * binSizeMs, cmd: 0, instant: 0, hotkey: 0, assign: 0, select: 0, other: 0,
  }));

  for (const a of seq) {
    const binIdx = Math.floor(a.ms / binSizeMs);
    if (binIdx < 0 || binIdx >= numBins) continue;
    // 0x19 (Tab): nearly all are auto-generated by the game immediately after 0x18 group selects
    // at the same timestamp - not real player actions. 0x68 (ping): not counted by w3gjs APM.
    if (a.id === 0x19 || a.id === 0x68) continue;
    const b = bins[binIdx];
    // cmd: right-click move/attack (point or unit target)
    if (a.id === 0x11 || a.id === 0x12) b.cmd++;
    // instant: no-target / complex abilities (stop, hold, instant spells)
    else if (a.id === 0x10 || a.id === 0x13 || a.id === 0x14) b.instant++;
    // hotkey: select group (press number key)
    else if (a.id === 0x18) b.hotkey++;
    // assign: assign group (ctrl+number)
    else if (a.id === 0x17) b.assign++;
    // select: selection box / click select
    else if (a.id === 0x16) b.select++;
    // other: esc, menus, cancel queue
    else b.other++;
  }

  return { bins, binSizeMs };
}

// GET /api/fingerprints/explore/players - Public player directory (no auth)
router.get('/explore/players', (req, res) => {
  const players = getIndexedPlayers();
  res.json({ players });
});

// GET /api/fingerprints/profile/:battleTag - Public profile (no auth)
// Returns averaged fingerprint data only (no raw per-replay fingerprints)
// Building a profile parses up to 300 click sequences synchronously, which
// stalls every other request on the relay for tens of seconds. A built
// profile is kept until the player's fingerprints change.
const profileCache = createStampedCache(300);
const summaryCache = createStampedCache(1000);
// The control-group profile from a player's last 300 action rows: heavy (full
// click logs), so computed once per new import and shared by the full profile
// and the summary. Keyed on the stamp alone: backfills that bump buildsVersion
// must not make every profile view re-read 300 click logs
const actionProfileCache = createStampedCache(500);
function actionProfileFor(battleTag, stamp) {
  const key = stampKey(stamp);
  const hit = actionProfileCache.get(battleTag, key);
  if (hit) return hit;
  const value = computeActionProfile(getPlayerActionDataTop(battleTag, 300));
  actionProfileCache.set(battleTag, key, value);
  return value;
}

router.get('/profile/:battleTag', (req, res) => {
  const { battleTag } = req.params;
  const minDuration = parseInt(req.query.minDuration) || 0;

  const stamp = getPlayerFingerprintStamp(battleTag);
  const cacheKey = `${battleTag}|${minDuration}`;
  if (stamp.n > 0) {
    const hit = profileCache.get(cacheKey, stampKey(stamp));
    if (hit) return res.json(hit);
  }

  // Try battle_tag first, then fall back to player_name (for uploaded replays without full battleTag)
  let rows = minDuration > 0
    ? getPlayerFingerprintsFiltered(battleTag, { minDuration })
    : getPlayerFingerprints(battleTag);

  let lookupByName = false;
  const playerName = battleTag.split('#')[0];

  if (rows.length === 0 && playerName) {
    rows = getPlayerFingerprintsByName(playerName);
    lookupByName = true;
  }

  if (rows.length === 0) {
    return res.status(404).json({ error: 'No fingerprints found', battleTag });
  }

  const fingerprints = rows.map(parseDbFingerprint);
  const avgFp = averageFingerprints(fingerprints);
  const confidence = computeConfidence(fingerprints);

  // Build action profile from most-recent 300 replays (sequences-first, then by recency).
  // Using a DB-level LIMIT avoids fetching thousands of large JSON blobs.
  const { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds } = lookupByName
    ? computeActionProfile(getPlayerActionDataTopByName(playerName, 300))
    : actionProfileFor(battleTag, stamp);

  const body = {
    battleTag,
    replayCount: rows.length,
    sampleCount: actionRows.length,
    confidence,
    averaged: avgFp,
    transitionPairs,
    groupUsage,
    groupCompositions,
    actionCounts,
    heroBuilds,
  };
  // Name-matched profiles (uploads without a battle tag) have no stamp to
  // check against, so they are not cached
  if (stamp.n > 0 && !lookupByName) profileCache.set(cacheKey, stampKey(stamp), body);
  res.json(body);
});

// GET /api/fingerprints/profile/:battleTag/summary - What the profile page's
// Playstyle card needs, built only from small columns: averaged APM and
// hotkey use, the glyph from the 10 latest replays' stored group counts, and
// the hero taken first. Never reads click sequences and never imports, so it
// is safe to call on every profile load. 404 when there are no fingerprints.
router.get('/profile/:battleTag/summary', (req, res) => {
  const { battleTag } = req.params;
  const stamp = getPlayerFingerprintStamp(battleTag);
  if (stamp.n === 0) return res.status(404).json({ error: 'No fingerprints found', battleTag });

  const key = `${stampKey(stamp)}:${buildsVersion}`;
  const hit = summaryCache.get(battleTag, key);
  if (hit) return res.json(hit);

  const avgFp = averageFingerprints(getPlayerFingerprints(battleTag).map(parseDbFingerprint));
  const apmRaw = avgFp?.segments?.apm?.[0];
  // Same rows and maths as the full profile, so the card and the Mechanics tab agree. Cached until the next import
  const { transitionPairs, groupUsage, groupCompositions } = actionProfileFor(battleTag, stamp);
  const body = {
    battleTag,
    replayCount: stamp.n,
    apm: apmRaw != null ? Math.round(apmRaw * 300) : null,
    segments: { apm: avgFp?.segments?.apm || [], hotkey: avgFp?.segments?.hotkey || [] },
    transitionPairs,
    groupUsage,
    groupCompositions,
    ...(() => {
      const rows = getPlayerHeroRows(battleTag, 300);
      const playstyleRows = getPlayerPlaystyleRows(battleTag, 300);
      const stances = new Map(playstyleRows.map((r) => [r.replay_id, tryParse(r.playstyle)]).filter(([, ps]) => ps?.stance));
      const builds = buildsOf(rows, stances);
      const timedRows = getPlayerBuildRows(battleTag, 100);
      const timed = timedRows.map((r) => tryParse(r.timings) || {}).filter((t) => Object.keys(t).length > 0);
      const { tags, medians } = buildTags({
        timed,
        units: rows.map((r) => tryParse(r.units_summary) || {}),
        baseline: getUnitBaseline(),
        openers: rows.map((r) => {
          const hero = firstHeroId(tryParse(r.heroes));
          return { hero, race: raceOf(tryParse(r.units_summary), hero) };
        }),
        heroShare: getHeroBaseline(),
      });
      // The newest game with timings, as a build order for the Playstyle tab
      const last = timedRows.find((r) => Object.keys(tryParse(r.timings) || {}).length > 0);
      const lastBuild = last
        ? { date: last.match_date, order: Object.entries(tryParse(last.timings)).sort((a, b) => a[1] - b[1]).slice(0, 16) }
        : null;
      const sheet = playstyleSheet(playstyleRows.slice(0, 60).map((r) => ({
        race: r.race, replayId: r.replay_id, map: r.map_name, playstyle: tryParse(r.playstyle),
      })));
      if (sheet) {
        const base = getRaceCells();
        const races = new Set([sheet.race, ...(sheet.races || []).map((r) => r.race)]);
        sheet.raceBase = Object.fromEntries([...races].filter((r) => base[r]).map((r) => [r, base[r]]));
      }
      return { firstHero: firstHeroOf(rows), builds: builds && { ...builds, tags, timings: medians, lastBuild }, sheet };
    })(),
  };
  summaryCache.set(battleTag, key, body);
  res.json(body);
});

// GET /api/fingerprints/profile/:battleTag/replays - Lightweight replay list (public)
router.get('/profile/:battleTag/replays', (req, res) => {
  const { battleTag } = req.params;
  let rows = getPlayerFingerprints(battleTag);

  // Fallback: lookup by player_name if battle_tag lookup fails
  const playerName = battleTag.split('#')[0];
  if (rows.length === 0 && playerName) {
    rows = getPlayerFingerprintsByName(playerName);
  }

  if (rows.length === 0) {
    return res.status(404).json({ error: 'No fingerprints found', battleTag });
  }

  const replays = rows.map(r => ({
    replayId: r.replay_id,
    matchDate: r.match_date,
    uploadedAt: r.uploaded_at,
    mapName: r.map_name,
    gameDuration: r.game_duration,
    race: r.race,
    playerName: r.player_name,
  }));

  res.json({ battleTag, replays });
});

// GET /api/fingerprints/profile/:battleTag/replays/:replayId - Single-replay profile (public)
router.get('/profile/:battleTag/replays/:replayId', (req, res) => {
  const { battleTag, replayId } = req.params;
  const rid = parseInt(replayId);

  let rows = getPlayerFingerprints(battleTag);
  let lookupByName = false;
  const playerName = battleTag.split('#')[0];

  // Fallback: lookup by player_name if battle_tag lookup fails
  if (rows.length === 0 && playerName) {
    rows = getPlayerFingerprintsByName(playerName);
    lookupByName = true;
  }

  const row = rows.find(r => r.replay_id === rid);
  if (!row) {
    return res.status(404).json({ error: 'No fingerprint found for this replay', battleTag, replayId: rid });
  }

  const fp = parseDbFingerprint(row);
  // Use the actual player_name from the row for action data lookup
  const actionRows = lookupByName
    ? getPlayerActionDataByName(playerName, rid)
    : getPlayerActionDataForReplay(battleTag, rid);
  const { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds } = computeActionProfile(actionRows);

  res.json({
    battleTag,
    replayCount: 1,
    averaged: fp,
    transitionPairs,
    groupUsage,
    groupCompositions,
    actionCounts,
    heroBuilds,
    replay: {
      replayId: rid,
      matchDate: row.match_date,
      mapName: row.map_name,
      gameDuration: row.game_duration,
      race: row.race,
    },
  });
});

// GET /api/fingerprints/replay/:replayId/profiles - All player profiles for a replay (public)
router.get('/replay/:replayId/profiles', (req, res) => {
  const replayId = parseInt(req.params.replayId);
  const replay = getReplay(replayId);
  if (!replay) {
    return res.status(404).json({ error: 'Replay not found', replayId });
  }

  const players = getReplayPlayers(replayId);
  const actionRows = getReplayPlayerActions(replayId);
  if (players.length === 0 || actionRows.length === 0) {
    return res.json({ profiles: [] });
  }

  // Match players to action rows 1:1 by index. Both are ordered by player_id,
  // and some replays have duplicate player_ids (e.g. 2v2 where both slots share id=1).
  // Consuming rows in order ensures each player gets their own action data.
  const usedActionIdx = new Set();
  const profiles = [];
  for (const player of players) {
    // Find the first unused action row matching this player_id
    const idx = actionRows.findIndex((a, i) => !usedActionIdx.has(i) && a.player_id === player.player_id);
    if (idx === -1) continue;
    usedActionIdx.add(idx);
    const actionRow = actionRows[idx];

    // Build fingerprint segments from raw action data
    const parsed = {
      rightclick: actionRow.rightclick,
      ability: actionRow.ability,
      buildtrain: actionRow.buildtrain,
      item: actionRow.item,
      selecthotkey: actionRow.selecthotkey,
      assigngroup: actionRow.assigngroup,
      timed_segments: tryParse(actionRow.timed_segments),
      group_hotkeys: tryParse(actionRow.group_hotkeys),
      full_action_sequence: tryParse(actionRow.full_action_sequence),
    };
    const fp = buildServerFingerprint(parsed);

    // Build action profile (transitions, groups, compositions, action counts)
    const { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds } = computeActionProfile([actionRow]);
    const timeline = computeActionTimeline(actionRow);

    profiles.push({
      playerId: player.player_id,
      playerName: player.player_name,
      race: player.race,
      teamId: player.team_id,
      profileData: {
        replayCount: 1,
        averaged: fp,
        transitionPairs,
        groupUsage,
        groupCompositions,
        actionCounts,
        heroBuilds,
        timeline,
      },
    });
  }

  res.json({
    replay: {
      id: replay.id,
      mapName: replay.map_name,
      gameDuration: replay.game_duration,
      matchType: replay.match_type,
      matchDate: replay.match_date,
      filename: replay.filename,
    },
    profiles,
  });
});

// GET /api/fingerprints/match/:matchId - Per-game profiles looked up by W3C match ID
router.get('/match/:matchId', (req, res) => {
  const replay = getReplayByW3cMatchId(req.params.matchId);
  if (!replay) return res.status(404).json({ error: 'No replay for this match' });

  const players = getReplayPlayers(replay.id);
  const actionRows = getReplayPlayerActions(replay.id);
  if (players.length === 0 || actionRows.length === 0) {
    return res.status(404).json({ error: 'Replay has no parsed player data' });
  }

  const usedActionIdx = new Set();
  const profiles = [];
  for (const player of players) {
    const idx = actionRows.findIndex((a, i) => !usedActionIdx.has(i) && a.player_id === player.player_id);
    if (idx === -1) continue;
    usedActionIdx.add(idx);
    const actionRow = actionRows[idx];

    const parsed = {
      rightclick: actionRow.rightclick,
      ability: actionRow.ability,
      buildtrain: actionRow.buildtrain,
      item: actionRow.item,
      selecthotkey: actionRow.selecthotkey,
      assigngroup: actionRow.assigngroup,
      timed_segments: tryParse(actionRow.timed_segments),
      group_hotkeys: tryParse(actionRow.group_hotkeys),
      full_action_sequence: tryParse(actionRow.full_action_sequence),
    };
    const fp = buildServerFingerprint(parsed);
    const { transitionPairs, groupUsage, groupCompositions, actionCounts, heroBuilds } = computeActionProfile([actionRow]);
    const timeline = computeActionTimeline(actionRow);

    profiles.push({
      playerId: player.player_id,
      playerName: player.player_name,
      battleTag: player.battle_tag,
      race: player.race,
      teamId: player.team_id,
      profileData: {
        replayCount: 1,
        averaged: fp,
        transitionPairs,
        groupUsage,
        groupCompositions,
        actionCounts,
        heroBuilds,
        timeline,
      },
    });
  }

  res.json({ replayId: replay.id, profiles });
});

// GET /api/fingerprints/replay/:replayId/chat - Chat log for a replay (public)
router.get('/replay/:replayId/chat', (req, res) => {
  const replayId = parseInt(req.params.replayId);
  if (!getReplay(replayId)) return res.status(404).json({ error: 'Replay not found' });
  const messages = getReplayChat(replayId);
  res.json({ messages: messages.map(m => ({
    playerId: m.player_id,
    playerName: m.player_name,
    message: m.message,
    timeMs: m.time_ms,
    mode: m.mode,
  })) });
});

// GET /api/fingerprints/replay/:replayId/sequence?playerId=N - Raw action sequence (public)
router.get('/replay/:replayId/sequence', (req, res) => {
  const replayId = parseInt(req.params.replayId);
  if (!getReplay(replayId)) return res.status(404).json({ error: 'Replay not found' });

  const filterPlayerId = req.query.playerId != null ? parseInt(req.query.playerId) : null;
  const actionRows = getReplayPlayerActions(replayId);
  const players = getReplayPlayers(replayId);

  // Common WC3 order IDs → human-readable labels
  const ORDER_NAMES = {
    move: 'Move', smart: 'Move', ssto: 'Move',
    amov: 'Atk-Move', Amov: 'Atk-Move',
    satt: 'Attack', Aatk: 'Attack',
    stop: 'Stop', hold: 'Hold', spat: 'Patrol',
    Abun: 'Burrow', Auns: 'Unburrow',
    Abof: 'Blink',
    // Hero abilities - resolved client-side via ABILITY_NAMES map
  };

  const sequences = [];
  for (const row of actionRows) {
    if (filterPlayerId !== null && row.player_id !== filterPlayerId) continue;
    const player = players.find(p => p.player_id === row.player_id);
    const seq = tryParse(row.full_action_sequence) || [];
    sequences.push({
      playerId: row.player_id,
      playerName: player?.player_name || `Player ${row.player_id}`,
      race: player?.race,
      actions: seq.map(a => {
        const entry = { ms: a.ms, id: a.id };
        if (a.g != null) entry.group = a.g;
        // Only expose oid if it's printable ASCII (old replays may have stored non-printable bytes)
        const oid = a.oid && /^[\x20-\x7E]+$/.test(a.oid) ? a.oid : null;
        if (oid) entry.oid = oid;
        if (a.n != null) entry.n = a.n;
        // Build a readable label
        if (a.id === 0x17) entry.label = `Assign Grp ${a.g ?? ''}`;
        else if (a.id === 0x18) entry.label = `Hotkey ${a.g ?? ''}`;
        else if (a.id === 0x16) entry.label = a.n != null ? `Select (${a.n})` : 'Select';
        else if (oid) entry.label = ORDER_NAMES[oid] || oid;
        else if (a.id === 0x19) entry.label = 'Tab';
        else if (a.id === 0x61) entry.label = 'ESC';
        else if (a.id === 0x68) entry.label = 'Ping';
        else if (a.id === 0x66) entry.label = 'Skill Menu';
        else if (a.id === 0x67) entry.label = 'Build Menu';
        else if (a.id === 0x1E) entry.label = 'Cancel';
        else if (a.id === 0x10) entry.label = 'Instant';
        else if (a.id === 0x11 || a.id === 0x13) entry.label = 'Move';     // point-targeted
        else if (a.id === 0x12 || a.id === 0x14) entry.label = 'Attack';   // unit-targeted
        else entry.label = `0x${a.id.toString(16)}`;
        return entry;
      }),
    });
  }

  res.json({ sequences });
});

// GET /api/fingerprints/profile/:battleTag/personas - Detect account sharing (public)
router.get('/profile/:battleTag/personas', (req, res) => {
  const { battleTag } = req.params;

  const rows = getPlayerFingerprints(battleTag);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'No fingerprints found', battleTag });
  }

  const fingerprints = rows.map(parseDbFingerprint);
  const confidence = computeConfidence(fingerprints);

  const result = detectPersonas(fingerprints);
  if (!result) {
    return res.json({
      split: false,
      reason: fingerprints.length < 4 ? 'Too few replays' : 'No meaningful split detected',
      replayCount: rows.length,
      selfConsistency: confidence.selfConsistency,
    });
  }

  const { labels, silhouette, clusterSizes, interClusterSimilarity, interClusterBreakdown } = result;

  // Partition replay IDs by cluster
  const clusterReplayIds = [[], []];
  const clusterDates = [[], []];
  for (let i = 0; i < rows.length; i++) {
    const c = labels[i];
    clusterReplayIds[c].push(rows[i].replay_id);
    if (rows[i].match_date) clusterDates[c].push(rows[i].match_date);
  }

  // Build per-cluster averaged fingerprints
  const clusterFps = [
    fingerprints.filter((_, i) => labels[i] === 0),
    fingerprints.filter((_, i) => labels[i] === 1),
  ];
  const avgFps = clusterFps.map(fps => averageFingerprints(fps));

  // Build per-cluster action profiles
  const clusterActionRows = [
    getPlayerActionDataByReplayIds(battleTag, clusterReplayIds[0]),
    getPlayerActionDataByReplayIds(battleTag, clusterReplayIds[1]),
  ];
  const clusterProfiles = clusterActionRows.map(rows => computeActionProfile(rows));

  // Top divergences - segments where the two personas differ most
  const SEGMENT_NAMES = ['action', 'apm', 'hotkey', 'tempo', 'intensity', 'transitions', 'rhythm'];
  const topDivergences = [];
  if (interClusterBreakdown) {
    for (const seg of SEGMENT_NAMES) {
      const sim = interClusterBreakdown[seg];
      if (sim != null) {
        topDivergences.push({ segment: seg, similarity: r3(sim), divergence: r3(1 - sim) });
      }
    }
    topDivergences.sort((a, b) => b.divergence - a.divergence);
  }

  // Date ranges per cluster
  const dateRanges = clusterDates.map(dates => {
    if (dates.length === 0) return null;
    const sorted = [...dates].sort();
    return { earliest: sorted[0], latest: sorted[sorted.length - 1] };
  });

  // Build persona response objects (same shape as profile endpoint)
  const personas = [0, 1].map(c => ({
    battleTag,
    replayCount: clusterSizes[c],
    confidence: computeConfidence(clusterFps[c]),
    averaged: avgFps[c],
    ...clusterProfiles[c],
    dateRange: dateRanges[c],
  }));

  res.json({
    split: true,
    silhouette: r3(silhouette),
    clusterSizes,
    interClusterSimilarity: r3(interClusterSimilarity),
    topDivergences: topDivergences.slice(0, 5),
    personas,
  });
});

// ── Gallery Cache ──────────────────────────────────
let galleryCache = null;
let galleryAge = 0;
let galleryBuilding = false;
let galleryBuildStarted = 0;
const GALLERY_TTL = 60 * 60 * 1000; // 1 hour (expensive to compute)
// Imports mark the gallery stale every ~15 min; a build takes minutes, so
// never start one more often than this
const GALLERY_MIN_REBUILD = 6 * 60 * 60 * 1000;
// The last build, kept on the data volume so a restart serves it at once
const GALLERY_FILE = join(dirname(config.DB_PATH), 'gallery-cache.json');

// ── Switch-count backfill ──────────────────────
// Replays imported before replay_group_transitions existed get their counts
// here, a few rows at a time so the relay stays responsive. Once done the
// gallery is rebuilt from the stored counts.
const TRANSITIONS_CHUNK = 25;
const TRANSITIONS_GAP_MS = 250;
let transitionsBackfill = { running: false, done: 0, startedAt: null, finishedAt: null };

// Written when a backfill finds nothing left. Every write path stores counts
// itself (saveGroupTransitions in db.js), so once done it never needs to run
// again, and its first query walks all of replay_player_actions on the main
// thread: ~1.7 GB of reads on every boot, on top of Litestream's snapshot.
const TRANSITIONS_DONE_FILE = join(dirname(config.DB_PATH), 'transitions-backfill.done');

async function backfillGroupTransitions() {
  if (transitionsBackfill.running || existsSync(TRANSITIONS_DONE_FILE)) return;
  transitionsBackfill = { running: true, done: 0, startedAt: Date.now(), finishedAt: null };
  let cursor = 0;
  try {
    for (;;) {
      const rows = getActionRowsNeedingTransitions(cursor, TRANSITIONS_CHUNK);
      if (rows.length === 0) break;
      setGroupTransitions(rows.map(r => ({
        replayId: r.replay_id,
        playerId: r.player_id,
        json: JSON.stringify(groupTransitionCounts(tryParse(sequenceHead(r.full_action_sequence)))),
      })));
      cursor = rows[rows.length - 1].id;
      transitionsBackfill.done += rows.length;
      if (transitionsBackfill.done % 2000 < TRANSITIONS_CHUNK) {
        console.log(`[transitions] ${transitionsBackfill.done} replays done in ${Math.round((Date.now() - transitionsBackfill.startedAt) / 1000)}s`);
      }
      await new Promise(r => setTimeout(r, TRANSITIONS_GAP_MS));
    }
    console.log(`[transitions] backfill finished: ${transitionsBackfill.done} replays`);
    if (transitionsBackfill.done > 0) { galleryAge = 0; galleryBuildStarted = 0; }
    writeFileSync(TRANSITIONS_DONE_FILE, new Date().toISOString());
  } catch (err) {
    console.warn('[transitions] backfill stopped:', err.message);
  } finally {
    transitionsBackfill.running = false;
    transitionsBackfill.finishedAt = Date.now();
  }
}
// A minute after startup, once the relay has settled. Not in the suspects
// worker, which loads this module only for its scoring functions.
if (isMainThread) setTimeout(() => { backfillGroupTransitions(); }, 60 * 1000).unref?.();

// ── Build-timing backfill ──────────────────────
// Games stored since the parser fix (version 2) have build orders in their
// click logs; this reads them into replay_player_builds a few replays at a
// time, by replay id, so it never walks replay_player_actions. New imports
// write their own row (insertReplayPlayerActions).
const BUILDS_CHUNK = 3; // ~24 click-log heads per step, as the transitions backfill reads
const BUILDS_GAP_MS = 250;
const BUILDS_DONE_FILE = join(dirname(config.DB_PATH), 'builds-backfill.done');
let buildsBackfill = { running: false, done: 0, startedAt: null, finishedAt: null };
// Bumped as the backfill lands rows, so cached summaries pick up new tags
let buildsVersion = 0;

async function backfillBuildTimings() {
  if (buildsBackfill.running || existsSync(BUILDS_DONE_FILE)) return;
  buildsBackfill = { running: true, done: 0, startedAt: Date.now(), finishedAt: null };
  let cursor = 0;
  try {
    for (;;) {
      const ids = getReplayIdsNeedingBuilds(cursor, BUILDS_CHUNK);
      if (ids.length === 0) break;
      const rows = getActionHeadsForReplays(ids).map((r) => ({
        replayId: r.replay_id,
        playerId: r.player_id,
        timings: buildTimings(tryParse(sequenceHead(r.full_action_sequence))),
        units: r.units_summary,
      }));
      if (rows.length) setBuildTimings(rows);
      cursor = ids[ids.length - 1];
      buildsBackfill.done += ids.length;
      buildsVersion += 1;
      if (buildsBackfill.done % 500 < BUILDS_CHUNK) {
        console.log(`[builds] ${buildsBackfill.done} replays done in ${Math.round((Date.now() - buildsBackfill.startedAt) / 1000)}s`);
      }
      await new Promise(r => setTimeout(r, BUILDS_GAP_MS));
    }
    console.log(`[builds] backfill finished: ${buildsBackfill.done} replays`);
    writeFileSync(BUILDS_DONE_FILE, new Date().toISOString());
  } catch (err) {
    console.warn('[builds] backfill stopped:', err.message);
  } finally {
    buildsBackfill.running = false;
    buildsBackfill.finishedAt = Date.now();
  }
}
// First heroes for builds rows written before the first_hero column. Reads
// only the heroes column, by replay id, a few replays at a time.
const HEROES_DONE_FILE = join(dirname(config.DB_PATH), 'first-hero-backfill.done');
let heroesBackfillRunning = false;
async function backfillFirstHeroes() {
  if (heroesBackfillRunning || existsSync(HEROES_DONE_FILE)) return;
  heroesBackfillRunning = true;
  let cursor = 0;
  let done = 0;
  try {
    for (;;) {
      const ids = getReplayIdsNeedingFirstHero(cursor, 10);
      if (ids.length === 0) break;
      setFirstHeroes(getHeroesForReplays(ids).map((r) => ({
        replayId: r.replay_id, playerId: r.player_id, hero: firstHeroId(tryParse(r.heroes)),
      })));
      cursor = ids[ids.length - 1];
      done += ids.length;
      await new Promise(r => setTimeout(r, BUILDS_GAP_MS));
    }
    console.log(`[builds] first heroes filled for ${done} replays`);
    heroBaselineCache.at = 0;
    buildsVersion += 1;
    writeFileSync(HEROES_DONE_FILE, new Date().toISOString());
  } catch (err) {
    console.warn('[builds] first-hero backfill stopped:', err.message);
  } finally {
    heroesBackfillRunning = false;
  }
}

// Path and stance for every game, rerun whenever the rules change (bump the
// version in the done-file name). Reads click-log heads by replay id, a few
// replays at a time, like the build-timing backfill.
const PLAYSTYLE_RULES_VERSION = 4;
const PLAYSTYLE_DONE_FILE = join(dirname(config.DB_PATH), `playstyle-backfill-v${PLAYSTYLE_RULES_VERSION}.done`);
let playstyleBackfillRunning = false;
async function backfillPlaystyles() {
  if (playstyleBackfillRunning || existsSync(PLAYSTYLE_DONE_FILE)) return;
  playstyleBackfillRunning = true;
  let cursor = 0;
  let done = 0;
  const startedAt = Date.now();
  try {
    for (;;) {
      const ids = getReplayIdsNeedingPlaystyle(cursor, BUILDS_CHUNK);
      if (ids.length === 0) break;
      fillPlaystyles(ids);
      cursor = ids[ids.length - 1];
      done += ids.length;
      buildsVersion += 1;
      if (done % 500 < BUILDS_CHUNK) console.log(`[builds] playstyle: ${done} replays in ${Math.round((Date.now() - startedAt) / 1000)}s`);
      await new Promise(r => setTimeout(r, BUILDS_GAP_MS));
    }
    console.log(`[builds] playstyle backfill finished: ${done} replays`);
    writeFileSync(PLAYSTYLE_DONE_FILE, new Date().toISOString());
  } catch (err) {
    console.warn('[builds] playstyle backfill stopped:', err.message);
  } finally {
    playstyleBackfillRunning = false;
  }
}

if (isMainThread) {
  setTimeout(async () => { await backfillBuildTimings(); await backfillFirstHeroes(); await backfillPlaystyles(); }, 3 * 60 * 1000).unref?.();
}

// How common each unit is within its race, for the "unusual unit" tag.
// Every game's units from the small builds table; rebuilt every few hours.
const BASELINE_TTL = 6 * 60 * 60 * 1000;
let unitBaselineCache = { at: 0, share: {} };
function getUnitBaseline() {
  if (Date.now() - unitBaselineCache.at > BASELINE_TTL) {
    unitBaselineCache = { at: Date.now(), share: unitBaseline(getAllBuildUnits().map((r) => tryParse(r.units) || {})) };
  }
  return unitBaselineCache.share;
}

// Every race's games by stance and path, for the triangle's race average.
// Random is every race together: a Random player's games span them all.
let raceCellsCache = { at: 0, cells: {} };
function getRaceCells() {
  if (Date.now() - raceCellsCache.at > BASELINE_TTL) {
    const cells = {};
    for (const r of getRacePlaystyleCells()) {
      if (!r.stance || !r.path) continue;
      for (const race of new Set([r.race, 'Random'])) {
        (cells[race] ||= []).push({ stance: r.stance, path: r.path, games: r.games });
      }
    }
    raceCellsCache = { at: Date.now(), cells };
  }
  return raceCellsCache.cells;
}

// How common each first hero is within its race, for the "off meta" tag
let heroBaselineCache = { at: 0, share: {} };
function getHeroBaseline() {
  if (Date.now() - heroBaselineCache.at > BASELINE_TTL) {
    heroBaselineCache = {
      at: Date.now(),
      share: heroBaseline(getAllFirstHeroes().map((r) => ({ hero: r.first_hero, race: raceOf(tryParse(r.units), r.first_hero) }))),
    };
  }
  return heroBaselineCache.share;
}

function loadGalleryFromDisk() {
  try {
    const saved = JSON.parse(readFileSync(GALLERY_FILE, 'utf8'));
    if (Array.isArray(saved?.players)) {
      galleryCache = { players: saved.players };
      galleryAge = saved.builtAt || 0;
      galleryBuildStarted = saved.builtAt || 0;
      console.log(`[gallery] loaded ${saved.players.length} players from ${GALLERY_FILE}`);
    }
  } catch { /* no saved gallery yet */ }
}

// Fetch W3C 4v4 ladder for MMR lookup
async function fetchLadderMmr() {
  const W3C_API = 'https://website-backend.w3champions.com/api';
  const mmrMap = new Map();
  try {
    // Get current season (10s timeout)
    const sRes = await fetch(`${W3C_API}/ladder/seasons`, { signal: AbortSignal.timeout(10000) });
    if (!sRes.ok) return mmrMap;
    const seasons = await sRes.json();
    const season = seasons?.[0]?.id || 21;

    // Fetch all leagues (0-6) for 4v4 mode in parallel (10s timeout each)
    const leagues = [0, 1, 2, 3, 4, 5, 6];
    const leagueResults = await Promise.all(leagues.map(async (league) => {
      try {
        const url = `${W3C_API}/ladder/${league}?gateway=20&season=${season}&gameMode=4&pageSize=200`;
        const lRes = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!lRes.ok) return [];
        return await lRes.json();
      } catch (e) {
        return [];
      }
    }));

    for (const data of leagueResults) {
      for (const entry of (data || [])) {
        const tag = entry.player?.playerIds?.[0]?.battleTag;
        if (tag && entry.player?.mmr) {
          mmrMap.set(tag.toLowerCase(), entry.player.mmr);
        }
      }
    }
  } catch (e) {
    console.error('Failed to fetch ladder MMR:', e.message);
  }
  return mmrMap;
}

// Fetch the most recent match info for a player across seasons (for inactive players).
// Tries seasons in parallel and returns the highest season with any 4v4 data.
async function fetchPlayerSeasonTimeline(battleTag, season) {
  const W3C_API = 'https://website-backend.w3champions.com/api';
  const races = [0, 1, 2, 4, 8];
  const raceResults = await Promise.all(races.map(async (race) => {
    try {
      const url = `${W3C_API}/players/${encodeURIComponent(battleTag)}/mmr-rp-timeline?season=${season}&gateWay=20&gameMode=4&race=${race}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const data = await res.json();
      return data?.mmrRpAtDates || [];
    } catch { return []; }
  }));
  const all = raceResults.flat();
  if (all.length === 0) return null;
  // Sort descending, deduplicate by day, return last MMR
  all.sort((a, b) => new Date(b.date) - new Date(a.date));
  const daySet = new Set();
  const matchDays = [];
  for (const entry of all) {
    const day = entry.date.slice(0, 10);
    if (!daySet.has(day)) { daySet.add(day); matchDays.push(day); }
  }
  return { lastPlayed: all[0].date, mmr: all[0].mmr, matchDays };
}

async function fetchPlayerRecentInfo(battleTag) {
  let currentSeason = 25;
  try {
    const res = await fetch('https://website-backend.w3champions.com/api/ladder/seasons', { signal: AbortSignal.timeout(4000) });
    if (res.ok) { const s = await res.json(); if (s?.[0]?.id) currentSeason = s[0].id; }
  } catch { /* use default */ }
  const seasons = Array.from({ length: 9 }, (_, i) => currentSeason - i);
  const results = await Promise.all(seasons.map(async (season) => {
    try {
      const tl = await fetchPlayerSeasonTimeline(battleTag, season);
      if (!tl) return null;
      return { season, lastPlayed: tl.lastPlayed, mmr: tl.mmr, matchDays: tl.matchDays };
    } catch (_e) { return null; }
  }));
  const seasonActivity = results.filter(r => r != null);
  const mostRecent = seasonActivity[0] || null;
  return {
    lastPlayed: mostRecent?.lastPlayed || null,
    season: mostRecent?.season || null,
    mmr: mostRecent?.mmr || null,
    seasonActivity,
  };
}


// Lightweight alternative to computeActionProfile for gallery builds.
// Derives groupUsage and groupCompositions from pre-aggregated columns only -
// skips full_action_sequence iteration which is O(millions of actions) across
// all players and makes the gallery build take 10+ minutes.
function computeActionProfileLight(actionRows) {
  const groupStats = {};
  const groupUnitCounts = {};
  const groupTransitions = {};

  for (const row of actionRows) {
    const hk = tryParse(row.group_hotkeys);
    if (hk) {
      for (const [g, stats] of Object.entries(hk)) {
        const gi = parseInt(g);
        if (!groupStats[gi]) groupStats[gi] = { used: 0, assigned: 0 };
        groupStats[gi].used += stats.used || 0;
        groupStats[gi].assigned += stats.assigned || 0;
      }
    }
    const gc = tryParse(row.group_compositions);
    if (gc) {
      for (const [g, units] of Object.entries(gc)) {
        if (!Array.isArray(units)) continue;
        if (!groupUnitCounts[g]) groupUnitCounts[g] = {};
        for (const unitId of units) {
          if (!unitId) continue;
          groupUnitCounts[g][unitId] = (groupUnitCounts[g][unitId] || 0) + 1;
        }
      }
    }
  }

  // Control-group switches per replay: the stored counts where they exist
  // (replay_group_transitions), else worked out from the click sequence
  for (const row of actionRows) {
    let counts = row.group_transitions ? tryParse(row.group_transitions) : null;
    if (!counts && row.full_action_sequence && row.full_action_sequence !== '[]') {
      counts = groupTransitionCounts(tryParse(row.full_action_sequence));
    }
    if (!counts) continue;
    for (const [key, n] of Object.entries(counts)) groupTransitions[key] = (groupTransitions[key] || 0) + n;
  }

  const transitionPairs = Object.entries(groupTransitions)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k, v]) => ({ from: parseInt(k), to: parseInt(k.split('->')[1]), count: v }));

  const groupUsage = Object.entries(groupStats)
    .map(([g, s]) => ({ group: parseInt(g), used: s.used, assigned: s.assigned }))
    .filter(g => g.used + g.assigned > 0)
    .sort((a, b) => a.group - b.group);

  const groupCompositions = {};
  for (const [g, counts] of Object.entries(groupUnitCounts)) {
    const sorted = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([unitId, count]) => ({ id: unitId, count }));
    if (sorted.length > 0) groupCompositions[g] = sorted;
  }

  const totalAssigns = groupUsage.reduce((s, g) => s + g.assigned, 0);
  const totalGroup = groupUsage.reduce((s, g) => s + g.used + g.assigned, 0);
  const reassignRatio = totalGroup > 0 ? Math.min(100, Math.round((totalAssigns / totalGroup) * 100)) : null;

  const topPair = transitionPairs[0] || null;
  const dominantLoop = topPair ? `${topPair.from}↔${topPair.to}` : null;

  return { transitionPairs, groupUsage, groupCompositions, reassignRatio, dominantLoop };
}

// Loading every player's fingerprints takes ~30s of solid CPU, which froze
// the relay (and the request that started the build), so the gallery is built
// in the worker like the suspects list.
async function buildGalleryCache() {
  if (galleryBuilding) return;
  galleryBuilding = true;
  galleryBuildStarted = Date.now();
  try {
    console.log('[gallery] Building cache in worker...');
    const players = await runInWorker('gallery');
    galleryCache = { players };
    galleryAge = Date.now();
    console.log(`[gallery] Cache built: ${players.length} players in ${Math.round((Date.now() - galleryBuildStarted) / 1000)}s`);
    try {
      writeFileSync(GALLERY_FILE, JSON.stringify({ builtAt: galleryAge, players }));
    } catch (err) {
      console.warn('[gallery] could not save:', err.message);
    }
  } finally {
    galleryBuilding = false;
  }
}

/** Gallery rows for every player with 2+ replays. Runs in the worker. */
export async function computeGallerySnapshot() {
  const t0 = Date.now();
    // Use the no-embedding query - gallery never uses embeddings, and the
    // embedding GROUP_CONCAT pulls 300MB+ blocking the event loop for 20s.
    const allRows = getAllAveragedFingerprints();
    const allParsed = allRows.map(row => ({
      battleTag: row.battle_tag,
      playerName: row.player_name,
      race: row.race,
      replayCount: row.replay_count,
      fp: parseAveragedRow(row),
    })).filter(p => p.fp);
    console.log(`[gallery] loaded ${allParsed.length} players (no-embedding query)`);
    if (allParsed.length === 0) return [];

    const mmrMap = await fetchLadderMmr();
    console.log(`[gallery] fetchLadderMmr returned ${mmrMap.size} entries`);

    const players = [];
    for (const p of allParsed) {
      if (p.replayCount < 2) continue;

      const fp = p.fp;

      // Extract metrics from fingerprint segments
      const apmSeg = fp.segments.apm || []; // [meanNorm, stdNorm, burstiness]
      const meanApm = Math.round((apmSeg[0] || 0) * 300); // denormalize

      const actionSeg = fp.segments.action || []; // [rc, ability, build, item, selecthk, assigngrp]
      const totalAction = actionSeg.reduce((a, b) => a + b, 0) || 1;
      const selectPct = Math.round(((actionSeg[4] || 0) / totalAction) * 100);
      const abilityPct = Math.round(((actionSeg[1] || 0) / totalAction) * 100);
      const rightclickPct = Math.round(((actionSeg[0] || 0) / totalAction) * 100);

      const hotkeySeg = fp.segments.hotkey || []; // [used0-9, assigned0-9]
      let activeGroups = 0;
      for (let i = 0; i < 10; i++) {
        if ((hotkeySeg[i] || 0) > 0.02 || (hotkeySeg[i + 10] || 0) > 0.02) activeGroups++;
      }

      // Check if buildings are on hotkeys (assign activity on groups 6-9 suggests buildings)
      const buildingsOnHotkey = [6, 7, 8, 9].some(g => (hotkeySeg[g + 10] || 0) > 0.05);

      const buildPct = Math.round(((actionSeg[2] || 0) / totalAction) * 100);
      const assignPct = Math.round(((actionSeg[5] || 0) / totalAction) * 100);

      const sortedHk = [...hotkeySeg.slice(0, 10)].sort((a, b) => b - a);
      const topGroupPct = Math.round((sortedHk[0] || 0) * 100);

      const r2 = v => Math.round(v * 100) / 100;

      // Extract tempo and intensity for visualization
      const tempoSeg = fp.segments.tempo || [];
      const intensitySeg = fp.segments.intensity || [];

      // Derive action profile from pre-aggregated columns - avoids iterating
      // full_action_sequence (can be millions of actions across 2500+ players).
      const actionRows = getPlayerGalleryActions(p.battleTag);
      const { transitionPairs, groupUsage, groupCompositions } = computeActionProfileLight(actionRows);

      // Lookup MMR from W3C ladder
      const mmr = mmrMap.get(p.battleTag.toLowerCase()) || 0;

      players.push({
        battleTag: p.battleTag,
        race: p.race,
        replayCount: p.replayCount,
        mmr,
        glyph: {
          hotkey: hotkeySeg.slice(0, 10).map(r2),
          apm: r2(apmSeg[0] || 0),
          action: actionSeg.slice(0, 6).map(r2),
        },
        segments: {
          action: actionSeg.slice(0, 6).map(r2),
          apm: apmSeg.slice(0, 3).map(r2),
          hotkey: hotkeySeg.slice(0, 20).map(r2),
          tempo: tempoSeg.slice(0, 7).map(r2),
          intensity: intensitySeg.slice(0, 2).map(r2),
        },
        transitionPairs,
        groupUsage,
        groupCompositions,
        metrics: {
          meanApm,
          activeGroups,
          selectPct,
          abilityPct,
          rightclickPct,
          buildPct,
          assignPct,
          topGroupPct,
          buildingsOnHotkey,
        },
      });

      if (players.length % 500 === 0) {
        console.log(`[gallery] ${players.length} players built in ${Math.round((Date.now() - t0) / 1000)}s`);
      }
    }
    return players;
}

// GET /api/fingerprints/gallery - Public gallery of player extremes (no auth)
// Stale-while-revalidate: serve cached data immediately, rebuild in background when stale.
router.get('/gallery', async (req, res) => {
  if (!galleryCache) loadGalleryFromDisk();
  const now = Date.now();
  const isStale = !galleryCache || (now - galleryAge) >= GALLERY_TTL;
  const tooSoon = galleryCache && (now - galleryBuildStarted) < GALLERY_MIN_REBUILD;

  if (isStale && !tooSoon) {
    // Kick off rebuild without awaiting - caller gets whatever is cached (possibly empty)
    buildGalleryCache().catch(e => console.error('[gallery] build error:', e.message));
  }

  res.json(galleryCache || { players: [] });
});

// ── Rate limiters for public endpoints ──────────────
const searchW3cLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  message: { error: 'Too many search requests, try again in a minute' },
});

const importLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3,
  standardHeaders: true,
  message: { error: 'Too many import requests, try again in a minute' },
});

// ── Multer for public .w3g uploads ──────────────
const REPLAY_DIR = config.REPLAY_DIR.startsWith('/') ? config.REPLAY_DIR : join(process.cwd(), config.REPLAY_DIR);
mkdirSync(REPLAY_DIR, { recursive: true });

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, REPLAY_DIR),
  filename: (_req, file, cb) => {
    const ts = Date.now();
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}-${safe}`);
  },
});

const uploadMulter = multer({
  storage: uploadStorage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.originalname.toLowerCase().endsWith('.w3g')) cb(null, true);
    else cb(new Error('Only .w3g replay files are accepted'));
  },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3,
  standardHeaders: true,
  message: { error: 'Too many upload requests, try again in a minute' },
});

/**
 * Compute fingerprints for all players in a parsed replay.
 */
function computeFingerprints(actions, players) {
  return actions.map(a => {
    const fp = buildServerFingerprint({
      rightclick: a.rightclick, ability: a.ability,
      buildtrain: a.buildtrain, item: a.item,
      selecthotkey: a.selecthotkey, assigngroup: a.assigngroup,
      timed_segments: a.timedSegments,
      group_hotkeys: a.groupHotkeys,
      full_action_sequence: a.fullActionSequence,
    });
    const player = players.find(p => p.playerId === a.playerId);
    return {
      playerId: a.playerId,
      battleTag: player?.battleTag || null,
      playerName: player?.playerName || '',
      race: player?.race || null,
      ...fp,
    };
  });
}

// POST /api/fingerprints/upload - Public replay upload (rate-limited; API key bypasses limit)
router.post('/upload', (req, res, next) => {
  const key = req.headers['x-api-key'];
  if (key && key === process.env.ADMIN_API_KEY) return next(); // admin bypass
  uploadLimiter(req, res, next);
}, (req, res, next) => {
  uploadMulter.single('replay')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
      return res.status(400).json({ error: err.message });
    }
    next();
  });
}, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No replay file provided' });
  }

  const { originalname, path: filePath, size } = req.file;

  // SHA-256 dedup
  const fileBuffer = readFileSync(filePath);
  const fileHash = createHash('sha256').update(fileBuffer).digest('hex');

  const existing = getReplayByFileHash(fileHash);
  if (existing) {
    const players = getReplayPlayers(existing.id);
    return res.json({
      ok: true,
      duplicate: true,
      replay: {
        id: existing.id,
        mapName: existing.map_name,
        gameDuration: existing.game_duration,
        matchType: existing.match_type,
        playerCount: players.length,
      },
      players: players.map(p => ({ playerName: p.player_name, race: p.race, battleTag: p.battle_tag })),
    });
  }

  const w3cMatchId = req.body?.w3cMatchId || null;
  const hintBattleTag = req.body?.battleTag || null;
  const replayId = insertReplay({ filename: originalname, filePath, fileSize: size, fileHash, w3cMatchId });

  try {
    const parsed = await parseReplayFile(filePath);

    updateReplayParsed(replayId, {
      gameName: parsed.metadata.gameName,
      gameDuration: parsed.metadata.gameDuration,
      mapName: parsed.metadata.mapName,
      matchType: parsed.metadata.matchType,
      matchDate: parsed.metadata.matchDate,
      rawParsed: JSON.stringify(parsed),
    });

    // W3C replays carry the full battleTag as the player name ("Chainlink#21653").
    // Trust it only on admin uploads: on the public route a doctored replay
    // could attach someone else's games to a real account. Without a tag,
    // identify can't find the player at all.
    const isAdmin = !!process.env.ADMIN_API_KEY && req.headers['x-api-key'] === process.env.ADMIN_API_KEY;
    const playersWithTags = parsed.players.map(p => {
      if (isAdmin && p.playerName.includes('#')) return { ...p, battleTag: p.playerName };
      if (hintBattleTag) {
        const hintName = hintBattleTag.split('#')[0].toLowerCase();
        if (p.playerName.toLowerCase() === hintName) return { ...p, battleTag: hintBattleTag };
      }
      return p;
    });

    insertReplayPlayers(replayId, playersWithTags);
    insertReplayChat(replayId, parsed.chat);
    insertReplayPlayerActions(replayId, parsed.actions);

    // Compute and store fingerprints (use enriched player list for battle tag matching)
    try {
      const fingerprints = computeFingerprints(parsed.actions, playersWithTags);
      if (fingerprints.length > 0) insertPlayerFingerprints(replayId, fingerprints);
    } catch (fpErr) {
      console.error(`[Fingerprint] Error for ${originalname}:`, fpErr.message);
    }

    // Invalidate caches
    parsedPlayersCache = null;
    galleryAge = 0; // mark stale, keep old data serving

    const replay = getReplay(replayId);
    const players = getReplayPlayers(replayId);

    res.json({
      ok: true,
      replay: {
        id: replay.id,
        mapName: replay.map_name,
        gameDuration: replay.game_duration,
        matchType: replay.match_type,
        playerCount: players.length,
      },
      players: players.map(p => ({ playerName: p.player_name, race: p.race, battleTag: p.battle_tag })),
    });
  } catch (err) {
    console.error(`[Upload] Parse error for ${originalname}:`, err.message);
    updateReplayError(replayId, err.message);
    res.status(422).json({
      ok: false,
      error: 'Failed to parse replay',
      detail: err.message,
      replayId,
    });
  }
});

const W3C_API = 'https://website-backend.w3champions.com/api';

// GET /api/fingerprints/search-w3c?q=BAKA - Proxy W3C ladder search (public)
router.get('/search-w3c', searchW3cLimiter, async (req, res) => {
  const q = (req.query.q || '').trim();
  if (q.length < 2) {
    return res.json({ players: [] });
  }

  // Resolve current season
  let season = 24;
  try {
    const sRes = await fetch(`${W3C_API}/ladder/seasons`);
    if (sRes.ok) {
      const seasons = await sRes.json();
      if (seasons?.length > 0) season = seasons[0].id;
    }
  } catch { /* use default */ }

  try {
    const url = `${W3C_API}/ladder/search?searchFor=${encodeURIComponent(q)}&season=${season}&gateway=20&gameMode=4`;
    const apiRes = await fetch(url);
    if (!apiRes.ok) {
      return res.json({ players: [] });
    }
    const data = await apiRes.json();

    // Map W3C ladder entries to simplified player objects
    const RACE_MAP = { 0: 'Random', 1: 'Human', 2: 'Orc', 4: 'Night Elf', 8: 'Undead' };
    const players = (Array.isArray(data) ? data : []).slice(0, 10).map(entry => {
      const id = entry.player?.playerIds?.[0];
      return {
        battleTag: id?.battleTag || entry.player?.name || '',
        name: id?.name || entry.player?.name?.split('#')[0] || '',
        mmr: entry.player?.mmr ?? null,
        games: entry.player?.games ?? 0,
        race: RACE_MAP[entry.race] || 'Random',
        league: entry.league ?? null,
      };
    }).filter(p => p.battleTag);

    res.json({ players });
  } catch (err) {
    console.error('[search-w3c] Error:', err.message);
    res.json({ players: [] });
  }
});

// ── Import jobs ─────────────────────────────────
// An import walks up to 10 matches with a 3s pause before each, plus replay
// downloads, so it can outlive the proxy's patience for a silent connection.
// The POST therefore starts the work and returns at once; the page polls
// /import/status. Jobs live in memory: a restart loses them, and the status
// endpoint reports that as 'none' so the page can say so.
const IMPORT_JOB_TTL_MS = 10 * 60 * 1000;
const importJobs = new Map(); // lowercased battleTag -> { status, result?, error?, finishedAt? }

const jobKey = (battleTag) => battleTag.trim().toLowerCase();

function pruneImportJobs() {
  const cutoff = Date.now() - IMPORT_JOB_TTL_MS;
  for (const [key, job] of importJobs) {
    if (job.finishedAt && job.finishedAt < cutoff) importJobs.delete(key);
  }
}

function startImportJob(battleTag) {
  const job = { status: 'running' };
  importJobs.set(jobKey(battleTag), job);
  importPlayerMatches(battleTag, 3)
    .then((result) => {
      // Invalidate caches so new data shows up immediately
      parsedPlayersCache = null;
      galleryAge = 0; // mark stale, keep old data serving
      // If rate limited, queue the tag so the drip retries it next available slot
      if (result.rateLimited) {
        enqueueImport(battleTag);
        result.queued = true;
      }
      job.status = 'done';
      job.result = result;
    })
    .catch((err) => {
      console.error('[import] Error:', err.message);
      job.status = 'error';
      job.error = err.message;
    })
    .finally(() => {
      job.finishedAt = Date.now();
    });
  return job;
}

const publicJob = ({ status, result, error }) => ({ status, result, error });

// POST /api/fingerprints/import - Start importing replays for a player (public, rate-limited)
// Returns 202 straight away; poll GET /import/status for the outcome.
router.post('/import', importLimiter, (req, res) => {
  const { battleTag } = req.body;
  if (!battleTag || typeof battleTag !== 'string') {
    return res.status(400).json({ error: 'battleTag is required' });
  }
  pruneImportJobs();
  // A second request for a player whose import is still running joins it
  // rather than starting a duplicate walk over the same matches.
  const existing = importJobs.get(jobKey(battleTag));
  const job = existing?.status === 'running' ? existing : startImportJob(battleTag);
  res.status(202).json(publicJob(job));
});

// GET /api/fingerprints/import/status?battleTag= - Outcome of the latest import for a player
router.get('/import/status', (req, res) => {
  const { battleTag } = req.query;
  if (!battleTag || typeof battleTag !== 'string') {
    return res.status(400).json({ error: 'battleTag is required' });
  }
  pruneImportJobs();
  const job = importJobs.get(jobKey(battleTag));
  res.set('Cache-Control', 'no-store');
  res.json(job ? publicJob(job) : { status: 'none' });
});

// POST /api/fingerprints/import-bulk - Import all recent matches for a player (admin, rate-limited)
router.post('/import-bulk', requireApiKey, async (req, res) => {
  const { battleTag, daysBack = 7, maxImports = 50 } = req.body;
  if (!battleTag || typeof battleTag !== 'string') {
    return res.status(400).json({ error: 'battleTag is required' });
  }
  try {
    const result = await importPlayerMatchesBulk(battleTag, { daysBack, maxImports });
    parsedPlayersCache = null;
    galleryAge = 0;
    res.json(result);
  } catch (err) {
    console.error('[import-bulk] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/fingerprints/players - List all indexed players
router.get('/players', requireApiKey, (req, res) => {
  const players = getIndexedPlayers();
  const dbStats = getFingerprintCount();
  res.json({ players, ...dbStats });
});

// POST /api/fingerprints/backfill - Backfill handcrafted fingerprints
router.post('/backfill', requireApiKey, (req, res) => {
  const missing = getReplaysWithoutFingerprints();

  let processed = 0;
  let errors = 0;

  for (const { id: replayId } of missing) {
    try {
      const actions = getReplayPlayerActions(replayId);
      const players = getReplayPlayers(replayId);

      const fingerprints = actions.map(a => {
        const fp = buildServerFingerprint({
          rightclick: a.rightclick, ability: a.ability,
          buildtrain: a.buildtrain, item: a.item,
          selecthotkey: a.selecthotkey, assigngroup: a.assigngroup,
          timed_segments: tryParse(a.timed_segments),
          group_hotkeys: tryParse(a.group_hotkeys),
          full_action_sequence: tryParse(a.full_action_sequence),
        });
        const player = players.find(p => p.player_id === a.player_id);
        return {
          playerId: a.player_id,
          battleTag: player?.battle_tag || null,
          playerName: player?.player_name || '',
          race: player?.race || null,
          ...fp,
        };
      });

      if (fingerprints.length > 0) {
        insertPlayerFingerprints(replayId, fingerprints);
        processed++;
      }
    } catch (err) {
      console.error(`[Fingerprint Backfill] Error for replay ${replayId}:`, err.message);
      errors++;
    }
  }

  const dbStats = getFingerprintCount();
  res.json({ ok: true, replaysProcessed: processed, errors, missing: missing.length, dbStats });
});

// POST /api/fingerprints/rebuild - Delete all fingerprints and recompute from action data
router.post('/rebuild', requireApiKey, (req, res) => {
  calibrationCache = null; // invalidate calibration
  verdictReferenceCache = null;
  parsedPlayersCache = null; // invalidate shared cache
  suspectsAge = 0; // stale: rebuilt in the worker, old list served meanwhile
  pcaCache = null;
  umapCache = null;
  galleryAge = 0; // mark stale, keep old data serving
  const deleted = deleteAllFingerprints();
  const allReplays = getAllReplayIds();

  let processed = 0, errors = 0;
  for (const { id: replayId } of allReplays) {
    try {
      const actions = getReplayPlayerActions(replayId);
      const players = getReplayPlayers(replayId);

      const fingerprints = actions.map(a => {
        const fp = buildServerFingerprint({
          rightclick: a.rightclick, ability: a.ability,
          buildtrain: a.buildtrain, item: a.item,
          selecthotkey: a.selecthotkey, assigngroup: a.assigngroup,
          timed_segments: tryParse(a.timed_segments),
          group_hotkeys: tryParse(a.group_hotkeys),
          full_action_sequence: tryParse(a.full_action_sequence),
        });
        const player = players.find(p => p.player_id === a.player_id);
        return {
          playerId: a.player_id, battleTag: player?.battle_tag || null,
          playerName: player?.player_name || '', race: player?.race || null,
          ...fp,
        };
      });

      if (fingerprints.length > 0) {
        insertPlayerFingerprints(replayId, fingerprints);
        processed++;
      }
    } catch (err) {
      console.error(`[Rebuild] Error for replay ${replayId}:`, err.message);
      errors++;
    }
  }

  const dbStats = getFingerprintCount();
  res.json({ ok: true, deleted, replaysProcessed: processed, errors, total: allReplays.length, dbStats });
});

// Which replays to re-download so every fingerprinted player gets an action
// sequence. Finding who lacks one reads replay_player_actions, whose rows hold
// the sequence blobs, so it runs in buildWorker.js, never on the main thread.
// Greedy set cover: one 4v4 replay can fix up to 8 players at once.
export function computeBackfillPlan() {
  const uncovered = getPlayersWithoutSequences();
  const replayMatches = getReplayMatchesForPlayers(uncovered);
  const remaining = new Set(uncovered);
  const selected = [];
  const available = [...replayMatches];
  while (remaining.size > 0 && available.length > 0) {
    let bestIdx = -1, bestCount = 0;
    for (let i = 0; i < available.length; i++) {
      const count = available[i].players.filter(p => remaining.has(p)).length;
      if (count > bestCount) { bestCount = count; bestIdx = i; }
    }
    if (bestIdx === -1 || bestCount === 0) break;
    const pick = available.splice(bestIdx, 1)[0];
    selected.push(pick);
    for (const p of pick.players) remaining.delete(p);
  }
  return { uncoveredCount: uncovered.length, selected, uncoverableTags: [...remaining] };
}

const backfillState = { phase: 'idle', startedAt: null, plan: null, error: null };

// POST /api/fingerprints/backfill-sequences - Re-download replays to populate
// missing full_action_sequence. Answers at once; progress at GET
// /api/fingerprints/backfill-sequences.
router.post('/backfill-sequences', requireApiKey, (req, res) => {
  if (backfillState.phase === 'planning' || backfillState.phase === 'downloading') {
    return res.status(409).json({ error: 'already running', ...backfillState });
  }
  Object.assign(backfillState, { phase: 'planning', startedAt: new Date().toISOString(), plan: null, error: null });
  res.status(202).json(backfillState);
  // Phase 1: re-download replays already in DB (set cover)
  // Phase 2: search W3C API for a fresh replay for each uncoverable player
  (async () => {
    const plan = await runInWorker('backfillPlan');
    backfillState.plan = {
      uncoveredPlayers: plan.uncoveredCount,
      replaysToDownload: plan.selected.length,
      notCoverable: plan.uncoverableTags.length,
    };
    backfillState.phase = 'downloading';
    await sequenceBackfill(plan.selected);
    if (plan.uncoverableTags.length > 0) await backfillViaSearch(plan.uncoverableTags);
    backfillState.phase = 'done';
  })().catch(err => {
    console.error('[Backfill]', err.message);
    Object.assign(backfillState, { phase: 'failed', error: err.message });
  });
});

router.get('/backfill-sequences', requireApiKey, (req, res) => res.json(backfillState));

const W3C_REPLAY_API = 'https://website-backend.w3champions.com/api/replays';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function sequenceBackfill(selected) {
  let done = 0, failed = 0;
  for (const match of selected) {
    await sleep(3000);
    try {
      const res = await fetch(`${W3C_REPLAY_API}/${encodeURIComponent(match.w3cMatchId)}`);
      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get('Retry-After') || '0', 10);
        console.log(`[Backfill] 429 rate limited - aborting (${done} done, ${failed} failed). Retry-After: ${retryAfter}s`);
        galleryAge = 0; // mark stale, keep old data serving
        return;
      }
      if (!res.ok) {
        console.log(`[Backfill] ${match.w3cMatchId} HTTP ${res.status} - skipping`);
        failed++;
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const tmpPath = join(REPLAY_DIR, `backfill-${Date.now()}.w3g`);
      writeFileSync(tmpPath, buf);
      try {
        const parsed = await parseReplayFile(tmpPath);
        for (const action of parsed.actions) {
          updatePlayerActionData(match.replayId, action.playerId, action);
        }
        done++;
        console.log(`[Backfill] ${match.w3cMatchId} - updated ${parsed.actions.length} players (${done}/${selected.length})`);
      } finally {
        try { unlinkSync(tmpPath); } catch {}
      }
    } catch (err) {
      console.error(`[Backfill] ${match.w3cMatchId}:`, err.message);
      failed++;
    }
  }
  // Expire gallery so it rebuilds with fresh sequence data
  galleryAge = 0; // mark stale, keep old data serving
  console.log(`[Backfill] Done - ${done} succeeded, ${failed} failed`);
}

// Phase 2: for players with no usable replay in DB, search W3C API for a fresh one.
// Uses importPlayerMatches() which handles download → parse → fingerprint → embed.
async function backfillViaSearch(battleTags) {
  let done = 0, noReplay = 0, failed = 0;
  console.log(`[Backfill-Search] Starting phase 2 - ${battleTags.length} players to search`);
  for (const battleTag of battleTags) {
    await sleep(3000);
    try {
      const result = await importPlayerMatches(battleTag, 1);
      if (result.rateLimited) {
        console.log(`[Backfill-Search] 429 rate limited - aborting (${done} done, ${failed} failed)`);
        galleryAge = 0; // mark stale, keep old data serving
        return;
      }
      if (result.imported > 0) {
        done++;
        console.log(`[Backfill-Search] ${battleTag} - imported (${done}/${battleTags.length})`);
      } else if (result.noReplay > 0 || result.discovered === 0) {
        noReplay++;
      } else {
        failed++;
      }
    } catch (err) {
      console.error(`[Backfill-Search] ${battleTag}:`, err.message);
      failed++;
    }
  }
  galleryAge = 0; // mark stale, keep old data serving
  console.log(`[Backfill-Search] Done - ${done} imported, ${noReplay} no replay, ${failed} failed`);
}

// Seeded LCG PRNG for deterministic PCA
function seededLCG(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) & 0xFFFFFFFF;
    return (s >>> 0) / 0xFFFFFFFF;
  };
}

// ── Embedding map caches ────────────────────────
let umapCache = null;
let umapAge = 0;
const UMAP_TTL = 45 * 60 * 1000; // 45 min

let pcaCache = null;
let pcaAge = 0;
const PCA_TTL = 45 * 60 * 1000; // 45 min

// ── Extracted embedding-map computation (for coalescing) ──
async function computeEmbeddingMapResult(method) {
  const allPlayers = getParsedPlayers();
  const players = allPlayers.filter(p => p.embedding && p.embedding.length > 0);

  if (players.length < 3) {
    return { players: [], pca: null, projection: { method } };
  }

  const dim = players[0].embedding.length;
  const n = players.length;

  // Build a lookup from battleTag → fp for glyph data
  const fpLookup = {};
  for (const p of allPlayers) {
    if (p.fp) fpLookup[p.battleTag] = p.fp;
  }

  const r2 = v => Math.round(v * 100) / 100;

  function buildGlyph(battleTag) {
    const fp = fpLookup[battleTag];
    return fp ? {
      hotkey: fp.segments.hotkey.slice(0, 10).map(r2),
      apm: r2(fp.segments.apm[0] || 0),
      action: fp.segments.action.slice(0, 6).map(r2),
    } : null;
  }

  // ── UMAP path ──
  if (method === 'umap') {
    const now = Date.now();
    if (umapCache && (now - umapAge) < UMAP_TTL && umapCache.playerCount === n) {
      return umapCache.data;
    }

    const embeddings = players.map(p => p.embedding);
    const result = await getUmapProjection(embeddings);
    if (!result || !result.points) {
      throw new Error('UMAP sidecar unavailable or failed');
    }

    const points = players.map((p, i) => ({
      battleTag: p.battleTag,
      race: p.race,
      replayCount: p.replayCount,
      x: result.points[i].x,
      y: result.points[i].y,
      glyph: buildGlyph(p.battleTag),
      traits: p.traits,
    }));

    const responseData = {
      players: points,
      pca: null,
      projection: { method: 'umap', playerCount: n, supportsTransform: true },
    };

    umapCache = { data: responseData, playerCount: n };
    umapAge = now;
    return responseData;
  }

  // ── PCA path (default) ──
  const now2 = Date.now();
  if (pcaCache && (now2 - pcaAge) < PCA_TTL && pcaCache.playerCount === n) {
    return pcaCache.data;
  }

  // Center the data (subtract mean per dimension)
  const mean = new Array(dim).fill(0);
  for (const p of players) {
    for (let d = 0; d < dim; d++) mean[d] += p.embedding[d];
  }
  for (let d = 0; d < dim; d++) mean[d] /= n;

  const centered = players.map(p =>
    p.embedding.map((v, d) => v - mean[d])
  );

  // Power iteration to find top 2 principal components (seeded for determinism)
  function powerIteration(data, numComponents) {
    const rand = seededLCG(42);
    const components = [];
    const residual = data.map(row => [...row]);

    for (let c = 0; c < numComponents; c++) {
      let vec = new Array(dim).fill(0).map(() => rand() - 0.5);
      let norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
      vec = vec.map(v => v / norm);

      for (let iter = 0; iter < 100; iter++) {
        const proj = residual.map(row => row.reduce((s, v, d) => s + v * vec[d], 0));
        const newVec = new Array(dim).fill(0);
        for (let i = 0; i < n; i++) {
          for (let d = 0; d < dim; d++) {
            newVec[d] += residual[i][d] * proj[i];
          }
        }
        norm = Math.sqrt(newVec.reduce((s, v) => s + v * v, 0)) || 1;
        vec = newVec.map(v => v / norm);
      }

      components.push(vec);

      const scores = residual.map(row => row.reduce((s, v, d) => s + v * vec[d], 0));
      for (let i = 0; i < n; i++) {
        for (let d = 0; d < dim; d++) {
          residual[i][d] -= scores[i] * vec[d];
        }
      }
    }

    return components;
  }

  const pcs = powerIteration(centered, 2);

  const points = players.map((p, i) => {
    const x = centered[i].reduce((s, v, d) => s + v * pcs[0][d], 0);
    const y = centered[i].reduce((s, v, d) => s + v * pcs[1][d], 0);
    return {
      battleTag: p.battleTag,
      race: p.race,
      replayCount: p.replayCount,
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      glyph: buildGlyph(p.battleTag),
      traits: p.traits,
    };
  });

  const totalVar = centered.reduce((s, row) => s + row.reduce((ss, v) => ss + v * v, 0), 0);
  const pc1Var = points.reduce((s, p) => s + p.x * p.x, 0);
  const pc2Var = points.reduce((s, p) => s + p.y * p.y, 0);

  const r6 = v => Math.round(v * 1e6) / 1e6;

  const SEGMENT_NAMES = ['action', 'apm', 'hotkey', 'tempo', 'intensity', 'transitions', 'rhythm'];
  const SEGMENT_LABELS = {
    action: 'Actions',
    apm: 'APM',
    hotkey: 'Hotkeys',
    tempo: 'Tempo',
    intensity: 'Intensity',
    transitions: 'Switching',
    rhythm: 'Rhythm',
  };

  function pearson(xs_, ys_) {
    const n_ = xs_.length;
    if (n_ < 3) return 0;
    const mx = xs_.reduce((a, b) => a + b, 0) / n_;
    const my = ys_.reduce((a, b) => a + b, 0) / n_;
    let num = 0, dx2 = 0, dy2 = 0;
    for (let i = 0; i < n_; i++) {
      const dx = xs_[i] - mx;
      const dy = ys_[i] - my;
      num += dx * dy;
      dx2 += dx * dx;
      dy2 += dy * dy;
    }
    const denom = Math.sqrt(dx2 * dy2);
    return denom > 0 ? num / denom : 0;
  }

  const axisCorrelations = { pc1: [], pc2: [] };
  const pcXs = points.map(p => p.x);
  const pcYs = points.map(p => p.y);

  for (const seg of SEGMENT_NAMES) {
    const segMeans = points.map(p => {
      const fp = fpLookup[p.battleTag];
      if (!fp?.segments?.[seg]) return 0;
      const arr = fp.segments[seg];
      return arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    });
    const corrX = pearson(pcXs, segMeans);
    const corrY = pearson(pcYs, segMeans);
    axisCorrelations.pc1.push({ segment: seg, label: SEGMENT_LABELS[seg], r: r3(corrX) });
    axisCorrelations.pc2.push({ segment: seg, label: SEGMENT_LABELS[seg], r: r3(corrY) });
  }

  axisCorrelations.pc1.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  axisCorrelations.pc2.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));

  const responseData = {
    players: points,
    pca: {
      varianceExplained: [
        Math.round((pc1Var / totalVar) * 1000) / 10,
        Math.round((pc2Var / totalVar) * 1000) / 10,
      ],
      playerCount: n,
      mean: mean.map(r6),
      components: pcs.map(pc => pc.map(r6)),
      axisCorrelations,
    },
    projection: { method: 'pca' },
  };

  pcaCache = { data: responseData, playerCount: n };
  pcaAge = Date.now();
  return responseData;
}

// ── Request coalescing for embedding-map ──
let embeddingMapInflight = null; // { method, promise }

// GET /api/fingerprints/embedding-map - 2D projection of all player embeddings (no auth)
// ?method=pca (default) or ?method=umap
router.get('/embedding-map', async (req, res) => {
  const method = (req.query.method || 'pca').toLowerCase();

  // Coalesce: if same computation is already in-flight, share the result
  if (embeddingMapInflight?.method === method) {
    try {
      return res.json(await embeddingMapInflight.promise);
    } catch (err) {
      return res.status(503).json({ error: err.message });
    }
  }

  const promise = computeEmbeddingMapResult(method);
  embeddingMapInflight = { method, promise };
  try {
    const result = await promise;
    res.json(result);
  } catch (err) {
    res.status(503).json({ error: err.message });
  } finally {
    embeddingMapInflight = null;
  }
});

// ── Suspects ────────────────────────────────────────
// Building the list takes about a minute of solid CPU (every account's
// fingerprints parsed, all pairs scored, the chat index). On the main thread
// that froze the relay and failed health checks, so it runs in a worker
// (buildWorker.js) and the last list keeps being served while a new one
// builds. Only the very first request after a boot waits.
let suspectsCache = null;
let suspectsAge = 0;
let suspectsBuild = null; // Promise while a worker is running

/** Runs one build ('suspects' or 'gallery') in buildWorker.js and returns its result. */
function runInWorker(job, args = null) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../buildWorker.js', import.meta.url), { workerData: { job, args } });
    worker.once('message', msg => (msg.error ? reject(new Error(msg.error)) : resolve(msg.data)));
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error(`${job} worker exited with code ${code}`)));
  });
}

// The last list, kept on the data volume like the gallery, so a restart
// serves it at once instead of rebuilding during Litestream's snapshot
const SUSPECTS_FILE = join(dirname(config.DB_PATH), 'suspects-cache.json');

function loadSuspectsFromDisk() {
  try {
    const saved = JSON.parse(readFileSync(SUSPECTS_FILE, 'utf8'));
    if (saved?.data?.scoredPairs) {
      suspectsCache = saved.data;
      suspectsAge = saved.builtAt || 0;
      console.log(`[Suspects] loaded list from ${SUSPECTS_FILE}, built ${new Date(suspectsAge).toISOString()}`);
    }
  } catch { /* none saved yet */ }
}

function buildSuspectsInWorker() {
  if (suspectsBuild) return suspectsBuild;
  const t0 = Date.now();
  suspectsBuild = runInWorker('suspects').then(data => {
    suspectsCache = data;
    suspectsAge = Date.now();
    console.log(`[Suspects] built in worker in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    try { writeFileSync(SUSPECTS_FILE, JSON.stringify({ builtAt: suspectsAge, data })); }
    catch (err) { console.warn('[Suspects] could not save list:', err.message); }
    return data;
  }).catch(err => {
    console.error('[Suspects] worker build failed:', err.message);
    return suspectsCache;
  }).finally(() => {
    suspectsBuild = null;
  });
  return suspectsBuild;
}

/** Latest suspects list; refreshes in the background once it is 6 hours old
 *  (CALIBRATION_TTL). Labels are read per request, so labelling needs no rebuild. */
async function getSuspectsData() {
  if (!suspectsCache) return buildSuspectsInWorker();
  if (Date.now() - suspectsAge >= CALIBRATION_TTL) buildSuspectsInWorker();
  return suspectsCache;
}

/**
 * Scores every pair. Runs in the suspects worker; returns only what the
 * /suspects route reads, so the copy back to the main thread stays small.
 */
export function computeSuspectsSnapshot() {
  const players = getVerdictPool();
  if (players.length < 5) return null;

  // Each account nominates its five closest by playstyle, the same top five
  // Identify judges. Every pair is then judged two ways, as in Identify: how
  // far it stands out on clicks, and side evidence (a shared country flown by
  // under 5% of accounts). Ordered by verdict, pairs backed by both ahead of
  // pairs backed by one, then by click stand-out.
  const tags = players.map(p => p.battleTag);
  const reference = getVerdictReference();
  const shareOf = countryShares(getCountryCounts());
  const usual = usualCountries(tags);
  const profile = getPlayerCountries(tags);
  const countryOf = (tag) => usual.get(tag)?.country || profile.get(tag) || null;
  // Each chatter's closest account by lobby chat style
  const chatIndex = getChatIndex();
  const bestChat = new Map((chatIndex?.tags || []).map(t => [t, chatIndex.ranked(t)[0]?.tag]));

  const scoredPairs = standoutPairs(players.map(p => p.embedding), 5).map(p => {
    const a = tags[p.i], b = tags[p.j];
    const clickRarity = rarity(p.standout, reference);
    const clickVerdict = verdictFor(clickRarity);
    const cA = countryOf(a), cB = countryOf(b);
    // Shared ladder games are checked when the list is served (only for the
    // pairs shown), so this is "would support if they never met"
    const ev = sideEvidence({ queryCountry: cA, candidateCountry: cB, countryShare: shareOf(cA), sharedLadderGames: 0 });
    const chat = {
      indexed: !!(chatIndex?.has(a) && chatIndex?.has(b)),
      supports: bestChat.get(a) === b || bestChat.get(b) === a,
      similarity: chatIndex?.similarity(a, b) ?? null,
    };
    const sideCount = (ev.supports ? 1 : 0) + (chat.supports ? 1 : 0);
    const verdict = clickVerdict === 'no_match' && sideCount > 0 ? 'possible' : clickVerdict;
    // Order: verdict first, then by how many lines of side evidence back it
    const rank = (verdict === 'confident' ? 6 : verdict === 'possible' ? 3 : 0)
      + (clickVerdict !== 'no_match' ? sideCount : Math.max(0, sideCount - 1));
    return {
      ...p, clickRarity, clickVerdict, evidence: ev, chat, verdict, rank,
      connectionA: usual.get(a) || null, connectionB: usual.get(b) || null,
    };
  });
  scoredPairs.sort((x, y) => (y.rank - x.rank) || (y.standout - x.standout));

  const cal = getCalibration();
  return {
    players: players.map(p => ({ battleTag: p.battleTag, race: p.race, replayCount: p.replayCount, fp: p.fp })),
    scoredPairs: scoredPairs.slice(0, 2000),
    calibration: cal ? { mean: cal.mean, stddev: cal.stddev, scores: cal.scores } : null,
  };
}

// ── Smurf screen ────────────────────────────────────
// Once a day: accounts that started (or came back after three months) in the
// last two weeks, and accounts named in smurf talk in chat, each with its
// closest accounts by playstyle. Chris works through it on the Smurfs page;
// a verdict there is an ordinary pair label. Built in the worker, like the
// suspects list, and kept on the volume so a restart serves the last one.
const SCREEN_FILE = join(dirname(config.DB_PATH), 'smurf-screen.json');
const SCREEN_WINDOW_DAYS = 14;
const SCREEN_GAP_DAYS = 90;
const SCREEN_MIN_GAMES = 5;
const SCREEN_CHAT_HOURS = 36; // a day and a half, so nothing falls between runs
const SCREEN_MAX_IMPORTS = 40; // accounts queued for replays per run
let screenCache = null;
let screenBuild = null;

const dayIso = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Builds the screen. Runs in the worker: parses every fingerprint and scores
 * each screened account against the whole pool.
 */
export function computeScreenSnapshot() {
  const now = Date.now();
  const spans = getPlayerSpans(dayIso(now - 365 * 86400000));
  const spanOf = new Map(spans.map(s => [s.battle_tag, s]));

  const chat = screenChat(getChatSince(new Date(now - SCREEN_CHAT_HOURS * 3600000).toISOString()), buildNameIndex(spans));

  const screened = new Map();
  for (const r of getFreshPlayers(dayIso(now - SCREEN_WINDOW_DAYS * 86400000), SCREEN_GAP_DAYS)) {
    if (r.games < SCREEN_MIN_GAMES) continue;
    screened.set(r.battle_tag, {
      tag: r.battle_tag, sources: [r.prev_date ? 'returning' : 'new'],
      firstRecent: r.first_recent, prevDate: r.prev_date || null, maxMmr: r.max_mmr, games: r.games,
    });
  }
  for (const thread of chat) {
    for (const tag of thread.named) {
      const e = screened.get(tag);
      if (e) { if (!e.sources.includes('chat')) e.sources.push('chat'); continue; }
      screened.set(tag, { tag, sources: ['chat'], firstRecent: null, prevDate: null, maxMmr: null, games: null });
    }
  }

  const lookup = new Map(getParsedPlayers().map(p => [p.battleTag, p]));
  const pool = getVerdictPool();
  const poolEmb = pool.map(p => p.embedding);
  const poolIndex = new Map(pool.map((p, i) => [p.battleTag, i]));
  const reference = getVerdictReference();
  const cal = getCalibration();

  const accounts = [];
  for (const acc of screened.values()) {
    const me = lookup.get(acc.tag);
    acc.replays = me?.replayCount || 0;
    acc.race = me?.race ?? null;
    acc.candidates = [];
    if (!me || me.replayCount < MIN_VERDICT_REPLAYS) { accounts.push(acc); continue; }
    const skip = poolIndex.has(acc.tag) ? new Set([poolIndex.get(acc.tag)]) : null;
    const { scores, order } = scorePool(me.embedding, poolEmb, skip);
    for (const i of order) {
      if (acc.candidates.length >= 5) break;
      const c = pool[i];
      // In the same game means two people, however alike they play
      if (getSharedReplayCount(acc.tag, c.battleTag) > 0) continue;
      const r = rarity(standout(i, scores, poolEmb, skip), reference);
      const span = spanOf.get(c.battleTag);
      acc.candidates.push({
        tag: c.battleTag, race: c.race, replays: c.replayCount,
        similarity: r3(scores[i]),
        percentile: cal ? scoreToPercentile(scores[i], cal) : null,
        rarity: r, verdict: verdictFor(r),
        firstPlayed: span?.first_date || null, lastPlayed: span?.last_date || null,
      });
    }
    accounts.push(acc);
  }

  const usual = usualCountries([...new Set(accounts.flatMap(a => [a.tag, ...a.candidates.map(c => c.tag)]))]);
  const rank = { confident: 2, possible: 1, no_match: 0 };
  for (const a of accounts) {
    a.connection = usual.get(a.tag) || null;
    for (const c of a.candidates) c.connection = usual.get(c.tag) || null;
    a.best = a.candidates[0] ? Math.max(...a.candidates.map(c => rank[c.verdict] || 0)) : -1;
  }
  // Strongest match first; accounts still waiting on replays last
  accounts.sort((x, y) => (y.best - x.best) || ((x.candidates[0]?.rarity ?? 1) - (y.candidates[0]?.rarity ?? 1)) || ((y.maxMmr || 0) - (x.maxMmr || 0)));

  return { builtAt: now, windowDays: SCREEN_WINDOW_DAYS, chatHours: SCREEN_CHAT_HOURS, accounts, chat };
}

function loadScreenFromDisk() {
  try { screenCache = JSON.parse(readFileSync(SCREEN_FILE, 'utf8')); } catch { /* none yet */ }
}

/** Runs the screen in the worker, saves it, and queues replays for accounts short of them. */
function runSmurfScreen() {
  if (screenBuild) return screenBuild;
  const t0 = Date.now();
  screenBuild = runInWorker('screen').then(data => {
    screenCache = data;
    try { writeFileSync(SCREEN_FILE, JSON.stringify(data)); } catch (err) { console.warn('[Screen] could not save:', err.message); }
    const short = data.accounts.filter(a => a.replays < MIN_VERDICT_REPLAYS).slice(0, SCREEN_MAX_IMPORTS);
    for (const a of short) enqueueImport(a.tag);
    console.log(`[Screen] ${data.accounts.length} accounts, ${data.chat.length} chat threads, ${short.length} queued for replays, in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    return data;
  }).catch(err => {
    console.error('[Screen] worker failed:', err.message);
    return screenCache;
  }).finally(() => { screenBuild = null; });
  return screenBuild;
}

/** Daily at 05:00 UTC, the quietest hour on the ladder. */
export function startSmurfScreen() {
  loadScreenFromDisk();
  let lastRun = screenCache ? dayIso(screenCache.builtAt) : '';
  // None saved yet: build one once Litestream's post-restart snapshot is done
  if (!screenCache) setTimeout(runSmurfScreen, 20 * 60 * 1000).unref?.();
  setInterval(() => {
    const now = new Date();
    const today = dayIso(now.getTime());
    if (now.getUTCHours() === 5 && today !== lastRun) { lastRun = today; runSmurfScreen(); }
  }, 60 * 1000).unref?.();
}

// GET /api/fingerprints/screen - Admin: the daily smurf screen, with Chris's
// labels applied per pair. Admin-only: it names accounts nobody has checked.
router.get('/screen', requireApiKey, (req, res) => {
  if (!screenCache) return res.json({ builtAt: null, accounts: [], chat: [] });
  const labels = getPairLabels();
  const accounts = screenCache.accounts.map(a => ({
    ...a,
    candidates: a.candidates.map(c => ({ ...c, label: labels.get(pairLabelKey(a.tag, c.tag)) || null })),
  }));
  res.json({ ...screenCache, accounts, running: !!screenBuild });
});

// POST /api/fingerprints/screen/run - Admin: build the screen now
router.post('/screen/run', requireApiKey, (req, res) => {
  const already = !!screenBuild;
  runSmurfScreen();
  res.json({ ok: true, already });
});

// POST /api/fingerprints/backfill-connection-countries - Record per-game
// connection countries for indexed accounts that lack a history (admin).
// One W3C request every 1.5s; GET the same path for progress.
router.post('/backfill-connection-countries', requireApiKey, (req, res) => {
  const seasons = Math.min(Math.max(parseInt(req.query.seasons) || 2, 1), 4);
  res.json(startCountryBackfill(getVerdictPool().map(p => p.battleTag), { seasons }));
});

router.get('/backfill-connection-countries', requireApiKey, (req, res) => {
  res.json(countryBackfillStatus());
});

// GET /api/fingerprints/identify/:battleTag - Smurf verdict for one account
// Returns the top similar account with a confidence verdict.
// The verdict compares the top match with other accounts' best matches (see
// getBestMatchCalibration), not with random pairs:
//   confident  → at most 1% of accounts have a best match that stands out this much
//   possible   → at most 5%
//   no_match   → more common than that, or too few accounts to calibrate
router.get('/identify/:battleTag', requireApiKey, async (req, res) => {
  const { battleTag } = req.params;
  const filterRace = req.query.race || null;
  const filterAfter = req.query.after || null;
  const filterReplayIds = req.query.replayIds
    ? req.query.replayIds.split(',').map(Number).filter(n => n > 0)
    : null;
  const hasFilter = !!(filterRace || filterAfter || filterReplayIds?.length);

  const allPlayers = getParsedPlayers();
  const cal = getCalibration();
  const reference = getVerdictReference();

  const suspect = allPlayers.find(p => p.battleTag === battleTag);
  if (!suspect) {
    return res.status(404).json({ error: 'Player not indexed', battleTag });
  }

  // Re-compute fingerprint from filtered data when filters are active
  let suspectFp = suspect.fp;
  let suspectEmbedding = suspect.embedding;
  let suspectReplayCount = suspect.replayCount;
  const suspectTotalCount = suspect.replayCount;

  if (hasFilter) {
    const filteredRows = getPlayerFingerprintsFiltered(battleTag, { race: filterRace, after: filterAfter, replayIds: filterReplayIds });
    suspectReplayCount = filteredRows.length;
    if (suspectReplayCount < 1) {
      return res.json({
        battleTag, verdict: 'insufficient_data',
        reason: `Only ${suspectReplayCount} filtered replay(s) - need at least 1`,
        replayCount: suspectReplayCount,
        totalReplayCount: suspectTotalCount,
        filters: { race: filterRace, after: filterAfter, replayIds: filterReplayIds },
        topMatches: [],
      });
    }
    suspectFp = averageFingerprints(filteredRows.map(parseDbFingerprint));
    suspectEmbedding = identityEmbedding(filteredRows.map(parseDbFingerprint));
  } else if (suspect.replayCount < 3) {
    return res.json({
      battleTag, verdict: 'insufficient_data',
      reason: `Only ${suspect.replayCount} replay(s) indexed - need at least 3 for a reliable fingerprint`,
      replayCount: suspect.replayCount,
      topMatches: [],
    });
  }

  const pool = getVerdictPool().filter(p => p.battleTag !== battleTag);
  const poolEmbeddings = pool.map(p => p.embedding);
  const { scores, order } = scorePool(suspectEmbedding, poolEmbeddings);

  const similar = order.slice(0, 5).map(i => {
    const p = pool[i];
    const similarity = scores[i];
    return {
      battleTag: p.battleTag,
      playerName: p.playerName,
      race: p.race,
      replayCount: p.replayCount,
      similarity: r3(similarity),
      percentile: cal ? scoreToPercentile(similarity, cal) : null,
      zScore: cal ? scoreToZScore(similarity, cal) : null,
      // Share of accounts whose own best match stands out at least this much
      rarity: rarity(standout(i, scores, poolEmbeddings), reference),
      breakdown: formatBreakdown(computeServerBreakdown(suspectFp, p.fp)),
    };
  });

  const top = similar[0];
  const clickVerdict = verdictFor(top?.rarity ?? null);

  // Side evidence: country and ladder games in common. Clicks rank the
  // candidates; this is what can say one of them is real (sideEvidence.js).
  const countries = await ensureCountries([battleTag, ...similar.map(s => s.battleTag)]);
  fillCountriesInBackground(getVerdictPool().map(p => p.battleTag));
  const shareOf = countryShares(getCountryCounts());
  // Usual connection country across recorded games where there is a history,
  // else the profile's, which is only the latest game (connectionCountries.js)
  const usual = usualCountries([battleTag, ...similar.map(s => s.battleTag)]);
  const countryOf = (tag) => usual.get(tag)?.country || countries.get(tag) || null;
  const queryCountry = countryOf(battleTag);
  const chatIndex = getChatIndex();
  for (const s of similar) {
    s.sharedReplays = getSharedReplayCount(battleTag, s.battleTag);
    s.connection = usual.get(s.battleTag) || null;
    s.evidence = sideEvidence({
      queryCountry,
      candidateCountry: countryOf(s.battleTag),
      countryShare: shareOf(queryCountry),
      sharedLadderGames: s.sharedReplays,
    });
    // Lobby chat: does this candidate write more like the query than any
    // other chatter? Accounts that met in a ladder game are ruled out anyway.
    const chat = chatEvidence(chatIndex, battleTag, s.battleTag);
    s.chat = { ...chat, supports: chat.supports && !s.evidence.ruledOut };
  }
  const sideMatches = similar.filter(s => s.evidence.supports || s.chat.supports).map(s => s.battleTag);
  // Side evidence can raise "no match" to "possible". It never lowers a click verdict.
  const verdict = clickVerdict === 'no_match' && sideMatches.length > 0 ? 'possible' : clickVerdict;

  // Enrich query player with glyph + APM (filtered if filters active)
  let queryGlyph = null;
  let queryReassignRatio = null;
  let queryDominantLoop = null;
  const queryActionRows = filterReplayIds?.length
    ? getPlayerActionDataByReplayIds(battleTag, filterReplayIds)
    : hasFilter
      ? getPlayerActionDataTopFiltered(battleTag, 10, { race: filterRace, after: filterAfter })
      : getPlayerActionDataTop(battleTag, 10);
  if (queryActionRows.length > 0) {
    const { transitionPairs, groupUsage, groupCompositions, reassignRatio, dominantLoop } = computeActionProfileLight(queryActionRows);
    queryGlyph = { transitionPairs, groupUsage, groupCompositions };
    queryReassignRatio = reassignRatio;
    queryDominantLoop = dominantLoop;
  }
  const queryApm = getPlayerAvgApm(battleTag, filterReplayIds?.length ? filterReplayIds : null);
  const queryApmSeg = suspect.fp?.segments?.apm || [];

  // Enrich top matches with glyph, APM, race, shared replays
  const mmrMap = await fetchLadderMmr();
  for (const s of similar) {
    s.race = getPlayerMostPlayedRace(s.battleTag);
    const actionRows = getPlayerActionDataTop(s.battleTag, 10);
    if (actionRows.length > 0) {
      const { transitionPairs, groupUsage, groupCompositions, reassignRatio, dominantLoop } = computeActionProfileLight(actionRows);
      s.glyph = { transitionPairs, groupUsage, groupCompositions };
      s.reassignRatio = reassignRatio;
      s.dominantLoop = dominantLoop;
    }
    s.apm = getPlayerAvgApm(s.battleTag);
    const sPlayer = allPlayers.find(p => p.battleTag === s.battleTag);
    if (sPlayer) {
      const apmSeg = sPlayer.fp?.segments?.apm || [];
      s.variability = apmSeg[1] != null ? Math.round(apmSeg[1] * 100) : null;
      s.burstiness = apmSeg[2] != null ? +apmSeg[2].toFixed(2) : null;
      s.actionDist = sPlayer.fp?.segments?.action || null;
    }
    const msgs = getPlayerMessages(s.battleTag, 8);
    s.recentChat = msgs.map(m => ({ message: m.message, receivedAt: m.received_at }));
  }

  // Fetch season history for all players (ranked + unranked) - needed for lastSeen + timeline
  const allTags = [battleTag, ...similar.map(s => s.battleTag)];
  const enrichmentResults = await Promise.all(allTags.map(async tag => ({
    tag, info: await fetchPlayerRecentInfo(tag),
  })));
  const enrichmentMap = new Map(enrichmentResults.map(({ tag, info }) => [tag, info]));

  // Apply MMR + lastSeen to candidates (ladder MMR takes priority for ranked players)
  const queryLadderMmr = mmrMap.get(battleTag.toLowerCase()) || null;
  for (const s of similar) {
    const ladderMmr = mmrMap.get(s.battleTag.toLowerCase()) || null;
    const enriched = enrichmentMap.get(s.battleTag);
    s.mmr = ladderMmr ?? enriched?.mmr ?? null;
    s.lastSeen = enriched?.lastPlayed || null;
    s.lastSeasonActive = enriched?.season || null;
    s.seasonActivity = enriched?.seasonActivity || [];
  }

  // Played-together matrix across all 4 players (query + top 3 candidates)
  const topTags = [battleTag, ...similar.slice(0, 5).map(s => s.battleTag)];
  const matrix = {};
  for (let i = 0; i < topTags.length; i++) {
    for (let j = i + 1; j < topTags.length; j++) {
      const key = `${topTags[i]}|${topTags[j]}`;
      matrix[key] = getSharedReplayCount(topTags[i], topTags[j]);
    }
  }

  const queryEnriched = enrichmentMap.get(battleTag);
  res.json({
    battleTag,
    verdict,
    // What the verdict rests on: the click scorer alone, or side evidence
    clickVerdict,
    sideMatches,
    queryCountry,
    queryConnection: usual.get(battleTag) || null,
    // Lobby messages on file for the query (chat evidence needs 20+)
    queryChatMessages: chatIndex?.messageCount.get(battleTag) ?? 0,
    // Share of accounts whose best match is at least as strong as this one's
    topMatchRarity: top?.rarity ?? null,
    filters: hasFilter ? { race: filterRace, after: filterAfter, replayIds: filterReplayIds } : null,
    query: {
      replayCount: suspectReplayCount,
      totalReplayCount: suspectTotalCount,
      glyph: queryGlyph,
      apm: queryApm,
      race: getPlayerMostPlayedRace(battleTag),
      mmr: queryLadderMmr ?? queryEnriched?.mmr ?? null,
      lastSeen: queryEnriched?.lastPlayed || null,
      lastSeasonActive: queryEnriched?.season || null,
      seasonActivity: queryEnriched?.seasonActivity || [],
      reassignRatio: queryReassignRatio,
      dominantLoop: queryDominantLoop,
      variability: queryApmSeg[1] != null ? Math.round(queryApmSeg[1] * 100) : null,
      burstiness: queryApmSeg[2] != null ? +queryApmSeg[2].toFixed(2) : null,
      actionDist: suspectFp?.segments?.action || null,
    },
    similar,
    matrix,
    calibration: cal ? { mean: r3(cal.mean), stddev: r3(cal.stddev), playerCount: allPlayers.length } : null,
  });

  // Background: pull 1 replay for any player (query or candidate) missing glyph arc data
  const queryNeedsSequence = !queryGlyph || queryGlyph.transitionPairs.length === 0;
  const candidatesNeedSequence = similar.filter(s => !s.glyph || s.glyph.transitionPairs.length === 0);
  const tagsToFetch = [
    ...(queryNeedsSequence ? [battleTag] : []),
    ...candidatesNeedSequence.map(s => s.battleTag),
  ];
  const newTags = tagsToFetch.filter(t => !sequenceFetchingTags.has(t));
  if (newTags.length > 0) {
    newTags.forEach(t => sequenceFetchingTags.add(t));
    setImmediate(async () => {
      try {
        // Players already in DB (old parse, no sequence) → re-download one existing replay each
        const replayMatches = getReplayMatchesForPlayers(newTags);
        const coveredTags = new Set(replayMatches.flatMap(m => m.players));
        const needNewDownload = newTags.filter(t => !coveredTags.has(t));

        if (replayMatches.length > 0) {
          // Pick the most recent replay covering each uncovered tag (replayMatches is desc by id)
          const selected = [];
          const seen = new Set();
          for (const match of replayMatches) {
            const fresh = match.players.filter(p => !seen.has(p));
            if (fresh.length > 0) {
              selected.push(match);
              for (const p of fresh) seen.add(p);
            }
          }
          console.log(`[identify-backfill] re-parsing ${selected.length} existing replays for ${coveredTags.size} players`);
          await sequenceBackfill(selected);
          for (const tag of coveredTags) sequenceFetchingTags.delete(tag);
        }

        // Players with no replay in DB → search W3C for a new one
        for (const tag of needNewDownload) {
          try {
            const result = await importPlayerMatches(tag, 1);
            console.log(`[identify-backfill] ${tag}: imported=${result.imported} rateLimited=${result.rateLimited}`);
            if (result.rateLimited) break;
          } catch (e) {
            console.error(`[identify-backfill] ${tag}: ${e.message}`);
          } finally {
            sequenceFetchingTags.delete(tag);
          }
        }
      } catch (e) {
        console.error('[identify-backfill]', e.message);
        for (const tag of newTags) sequenceFetchingTags.delete(tag);
      }
    });
  }
});

// ── Request coalescing for suspects ──
const sequenceFetchingTags = new Set(); // dedup concurrent identify-triggered backfills

// GET /api/fingerprints/suspects - Top similar player pairs (public, no auth)
// GET /api/fingerprints/activity/:battleTag - last-known MMR and the days
// played in each of the last nine seasons (W3C's MMR timeline), for comparing
// two accounts' activity. About 45 W3C calls, so cached for an hour.
const activityCache = new Map();
router.get('/activity/:battleTag', async (req, res) => {
  const tag = req.params.battleTag;
  const hit = activityCache.get(tag);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return res.json(hit.data);
  try {
    const data = await fetchPlayerRecentInfo(tag);
    if (activityCache.size > 500) activityCache.delete(activityCache.keys().next().value);
    activityCache.set(tag, { at: Date.now(), data });
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: 'W3C unavailable' });
  }
});

async function cachedActivity(tag) {
  const hit = activityCache.get(tag);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.data;
  const data = await fetchPlayerRecentInfo(tag);
  if (activityCache.size > 500) activityCache.delete(activityCache.keys().next().value);
  activityCache.set(tag, { at: Date.now(), data });
  return data;
}

// GET /api/fingerprints/shared-games?a=&b= - 4v4 games both accounts played
// in. One person can't play two accounts in one game, so any shared game is
// strong evidence of two people. Only days both accounts played can hold one,
// so each season pages the quieter account's history back to the earliest
// shared day and no further.
const sharedGamesCache = new Map();
router.get('/shared-games', async (req, res) => {
  const { a, b } = req.query;
  if (!a || !b || a === b) return res.status(400).json({ error: 'a and b required' });
  const key = [a, b].sort().join('|');
  const hit = sharedGamesCache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return res.json(hit.data);
  try {
    const [actA, actB] = await Promise.all([cachedActivity(a), cachedActivity(b)]);
    const daysOf = (act, s) => new Set(act.seasonActivity.find(x => x.season === s)?.matchDays || []);
    const games = [];
    const seasonsChecked = [];
    let truncated = false;
    for (const { season } of actA.seasonActivity) {
      const dA = daysOf(actA, season), dB = daysOf(actB, season);
      const shared = [...dA].filter(d => dB.has(d));
      if (!shared.length) continue;
      seasonsChecked.push(season);
      const [who, other] = dA.size <= dB.size ? [a, b] : [b, a];
      // A day early: the timeline's day and the match's end time can sit
      // either side of midnight
      const earliest = new Date(Date.parse(shared.sort()[0]) - 86400000).toISOString().slice(0, 10);
      let done = false;
      for (let offset = 0; offset < 1000 && !done; offset += 100) {
        if (offset > 0) await sleep(300);
        const r = await fetch(`${W3C_API}/matches/search?playerId=${encodeURIComponent(who)}&offset=${offset}&gameMode=4&season=${season}&gateway=20&pageSize=100`,
          { signal: AbortSignal.timeout(8000) });
        if (!r.ok) { truncated = true; break; }
        const matches = (await r.json()).matches || [];
        for (const m of matches) {
          if ((m.endTime || '').slice(0, 10) < earliest) { done = true; break; }
          const teamOf = tag => (m.teams || []).findIndex(t => (t.players || []).some(p => p.battleTag === tag));
          const tw = teamOf(who), to = teamOf(other);
          if (to >= 0) games.push({ matchId: m.id, endTime: m.endTime, season, sameTeam: tw === to });
        }
        if (matches.length < 100) done = true;
        if (!done && offset + 100 >= 1000) truncated = true;
      }
    }
    const data = { games, seasonsChecked, truncated };
    if (sharedGamesCache.size > 500) sharedGamesCache.delete(sharedGamesCache.keys().next().value);
    sharedGamesCache.set(key, { at: Date.now(), data });
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: 'W3C unavailable' });
  }
});

// GET /api/fingerprints/chat-compare?a=&b= - examples of how two accounts'
// lobby chat matches: shared distinctive words with a message from each.
router.get('/chat-compare', (req, res) => {
  const a = String(req.query.a || ''), b = String(req.query.b || '');
  if (!a || !b) return res.status(400).json({ error: 'a and b required' });
  const out = getChatIndex()?.explain(a, b);
  res.json(out || { indexed: false });
});

router.get('/suspects', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);

  const data = await getSuspectsData();
  if (!data) {
    return res.json({ pairs: [], playerCount: 0 });
  }

  const { players, scoredPairs, calibration: cal } = data;

  // Two accounts that have appeared in the same game are different people,
  // however alike they play, so they are not suspects.
  const labels = getPairLabels();
  const pairs = [];
  for (const p of scoredPairs) {
    if (pairs.length >= limit) break;
    const pA = players[p.i], pB = players[p.j];
    if (getSharedReplayCount(pA.battleTag, pB.battleTag) > 0) continue;
    const breakdown = computeServerBreakdown(pA.fp, pB.fp);
    pairs.push({
      tagA: pA.battleTag,
      tagB: pB.battleTag,
      raceA: pA.race,
      raceB: pB.race,
      replaysA: pA.replayCount,
      replaysB: pB.replayCount,
      similarity: r3(p.similarity),
      percentile: cal ? scoreToPercentile(p.similarity, cal) : null,
      // Share of accounts whose own best match stands out at least this much
      rarity: p.clickRarity,
      verdict: p.verdict,
      clickVerdict: p.clickVerdict,
      evidence: p.evidence,
      chat: p.chat,
      connectionA: p.connectionA,
      connectionB: p.connectionB,
      // Chris's verdict on this pair, if given: 'same' or 'different'
      label: labels.get(pairLabelKey(pA.battleTag, pB.battleTag)) || null,
      breakdown: formatBreakdown(breakdown),
    });
  }

  res.json({
    pairs,
    playerCount: players.length,
    totalPairs: scoredPairs.length,
    calibration: cal ? { mean: r3(cal.mean), stddev: r3(cal.stddev) } : null,
  });
});

// GET /api/fingerprints/embeddings/:battleTag - Per-replay raw embeddings (no auth)
// ?project=umap - return pre-projected 2D coords via sidecar (no raw embeddings)
router.get('/embeddings/:battleTag', async (req, res) => {
  const { battleTag } = req.params;
  const projectMethod = req.query.project;
  const rows = getPlayerFingerprints(battleTag);

  if (rows.length === 0) {
    return res.status(404).json({ error: 'No fingerprints found', battleTag });
  }

  const replays = [];
  const embeddings = [];
  for (const row of rows) {
    const emb = identityEmbedding([parseDbFingerprint(row)]);
    if (!emb) continue;
    replays.push({
      replayId: row.replay_id,
      matchDate: row.match_date,
      mapName: row.map_name,
      gameDuration: row.game_duration,
      embedding: emb,
    });
    embeddings.push(emb);
  }

  if (projectMethod === 'umap') {
    if (embeddings.length === 0) {
      return res.json({ battleTag, replays: [] });
    }
    const result = await getUmapTransform(embeddings);
    if (!result || !result.points) {
      return res.status(503).json({ error: 'UMAP transform unavailable - fit model first' });
    }
    const projected = replays.map((r, i) => ({
      replayId: r.replayId,
      matchDate: r.matchDate,
      mapName: r.mapName,
      gameDuration: r.gameDuration,
      x: result.points[i].x,
      y: result.points[i].y,
    }));
    return res.json({ battleTag, replays: projected, projected: 'umap' });
  }

  res.json({ battleTag, replays });
});

// GET /api/fingerprints/stats
router.get('/stats', requireApiKey, async (req, res) => {
  const dbStats = getFingerprintCount();
  const missing = getReplaysWithoutFingerprints();
  const sidecarUp = await checkSidecar();
  const cal = getCalibration();
  res.json({
    ...dbStats,
    replaysWithoutFingerprints: missing.length,
    embedSidecar: sidecarUp ? 'available' : 'unavailable',
    calibration: cal ? {
      mean: r3(cal.mean),
      stddev: r3(cal.stddev),
      playerCount: cal.playerCount,
      pairCount: cal.pairCount,
    } : null,
  });
});

// ── Validation pairs (known smurf-main ground truth) ──────────────

// GET /api/fingerprints/validation - Public list with live-computed similarity
// GET /api/fingerprints/accounts/:battleTag - The confirmed pairs this
// account is in, for the profile banner. Only pairs Chris confirmed AND
// marked public on the Smurfs page; the rest are for training and stay private.
router.get('/accounts/:battleTag', (req, res) => {
  res.json(getLinkedAccounts(req.params.battleTag));
});

// GET /api/fingerprints/watchlist - pairs on watch, with how alike they play
// now (re-scored on every call, so a pair's score moves as replays arrive)
router.get('/watchlist', (req, res) => {
  const rows = getWatchedPairs();
  if (rows.length === 0) return res.json({ pairs: [] });
  const lookup = {};
  for (const p of getParsedPlayers()) lookup[p.battleTag] = p;
  const cal = getCalibration();
  const usual = usualCountries(rows.flatMap(r => [r.tag_a, r.tag_b]));
  res.json({
    pairs: rows.map((r) => {
      const pA = lookup[r.tag_a];
      const pB = lookup[r.tag_b];
      const similarity = pA && pB ? matchScore(pA, pB) : null;
      return {
        tagA: r.tag_a, tagB: r.tag_b, notes: r.notes, watchedAt: r.labelled_at,
        similarity: similarity == null ? null : r3(similarity),
        percentile: similarity != null && cal ? scoreToPercentile(similarity, cal) : null,
        replaysA: pA?.replayCount || 0, replaysB: pB?.replayCount || 0,
        raceA: pA?.race || null, raceB: pB?.race || null,
        connectionA: usual.get(r.tag_a) || null, connectionB: usual.get(r.tag_b) || null,
        sharedReplays: getSharedReplayCount(r.tag_a, r.tag_b),
      };
    }),
  });
});

router.get('/validation', (req, res) => {
  const pairs = getValidationPairs();
  if (pairs.length === 0) {
    return res.json({ pairs: [], summary: { total: 0, indexed: 0, aboveP90: 0, aboveP95: 0, aboveP99: 0, meanPercentile: 0 } });
  }

  const allPlayers = getParsedPlayers();
  const playerLookup = {};
  for (const p of allPlayers) {
    playerLookup[p.battleTag] = p;
  }

  const cal = getCalibration();
  const enriched = [];
  // Where each account usually connects from, as on the suspects list
  const usual = usualCountries(pairs.flatMap(p => [p.tag_main, p.tag_smurf]));

  for (const pair of pairs) {
    const pMain = playerLookup[pair.tag_main];
    const pSmurf = playerLookup[pair.tag_smurf];
    const connections = { connectionMain: usual.get(pair.tag_main) || null, connectionSmurf: usual.get(pair.tag_smurf) || null };

    if (!pMain || !pSmurf) {
      enriched.push({
        id: pair.id, tagMain: pair.tag_main, tagSmurf: pair.tag_smurf,
        notes: pair.notes, createdAt: pair.created_at, public: Boolean(pair.public),
        similarity: null, percentile: null,
        breakdown: null, replaysMain: pMain?.replayCount || 0, replaysSmurf: pSmurf?.replayCount || 0,
        raceMain: pMain?.race || null, raceSmurf: pSmurf?.race || null,
        missing: true, ...connections,
      });
      continue;
    }

    const similarity = matchScore(pMain, pSmurf);
    const breakdown = computeServerBreakdown(pMain.fp, pSmurf.fp);
    const percentile = cal ? scoreToPercentile(similarity, cal) : null;

    enriched.push({
      id: pair.id, tagMain: pair.tag_main, tagSmurf: pair.tag_smurf,
      notes: pair.notes, createdAt: pair.created_at, public: Boolean(pair.public),
      similarity: r3(similarity), percentile,
      breakdown: formatBreakdown(breakdown),
      replaysMain: pMain.replayCount, replaysSmurf: pSmurf.replayCount,
      raceMain: pMain.race, raceSmurf: pSmurf.race,
      missing: false, ...connections,
    });
  }

  // Summary stats
  const indexed = enriched.filter(p => !p.missing);
  const withPercentile = indexed.filter(p => p.percentile != null);
  const summary = {
    total: enriched.length,
    indexed: indexed.length,
    aboveP90: withPercentile.filter(p => p.percentile >= 90).length,
    aboveP95: withPercentile.filter(p => p.percentile >= 95).length,
    aboveP99: withPercentile.filter(p => p.percentile >= 99).length,
    meanPercentile: withPercentile.length > 0
      ? Math.round((withPercentile.reduce((s, p) => s + p.percentile, 0) / withPercentile.length) * 10) / 10
      : 0,
  };

  res.json({ pairs: enriched, summary });
});

// POST /api/fingerprints/pair-label - Admin: mark a suspect pair as the same
// player, different players, unsure (only hides it from review) or watch
// (on the watchlist until called; notes kept)
// ({tagA, tagB, label: 'same'|'different'|'unsure'|'watch'|null, notes?}).
// 'same' also adds a confirmed pair, so it shows on the Confirmed tab.
router.post('/pair-label', requireApiKey, (req, res) => {
  const { tagA, tagB, label, notes } = req.body || {};
  if (!tagA || !tagB || tagA === tagB) return res.status(400).json({ error: 'tagA and tagB required' });
  if (![ 'same', 'different', 'unsure', 'watch', null ].includes(label ?? null)) return res.status(400).json({ error: "label must be 'same', 'different', 'unsure', 'watch' or null" });
  setPairLabel(tagA, tagB, label ?? null, typeof notes === 'string' ? notes.slice(0, 500) : '');
  if (label === 'same') {
    const known = getValidationPairs().some(v =>
      (v.tag_main === tagA && v.tag_smurf === tagB) || (v.tag_main === tagB && v.tag_smurf === tagA));
    if (!known) insertValidationPair(tagA, tagB, (typeof notes === 'string' && notes.trim()) || 'confirmed from the suspects list');
  }
  res.json({ ok: true, label: label ?? null });
});

// GET /api/fingerprints/pair-labels - every labelled pair
router.get('/pair-labels', (req, res) => {
  res.json({ labels: [...getPairLabels()].map(([key, label]) => { const [tagA, tagB] = key.split('|'); return { tagA, tagB, label }; }) });
});

// POST /api/fingerprints/validation - Admin: add pair
router.post('/validation', requireApiKey, (req, res) => {
  const { tagMain, tagSmurf, notes } = req.body;
  if (!tagMain || !tagSmurf) {
    return res.status(400).json({ error: 'tagMain and tagSmurf are required' });
  }
  try {
    const result = insertValidationPair(tagMain, tagSmurf, notes || '');
    res.json({ ok: true, id: Number(result.lastInsertRowid) });
  } catch (err) {
    if (err.message?.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Pair already exists' });
    }
    throw err;
  }
});

// DELETE /api/fingerprints/validation/:id - Admin: remove pair
router.delete('/validation/:id', requireApiKey, (req, res) => {
  const id = parseInt(req.params.id);
  deleteValidationPair(id);
  res.json({ ok: true });
});

// PATCH /api/fingerprints/validation/:id - Admin: update notes
router.patch('/validation/:id', requireApiKey, (req, res) => {
  const id = parseInt(req.params.id);
  const { notes, public: isPublic } = req.body || {};
  if (notes === undefined && isPublic === undefined) {
    return res.status(400).json({ error: 'notes or public is required' });
  }
  if (notes !== undefined) updateValidationPairNotes(id, notes);
  if (isPublic !== undefined) setValidationPairPublic(id, Boolean(isPublic));
  res.json({ ok: true });
});

export async function warmCaches() {
  // getParsedPlayers() and getCalibration() are synchronous better-sqlite3
  // calls that block the event loop for 30-40s when the DB is large - long
  // enough to fail the Fly.io health check and crash the machine.
  // Those stay lazy. The suspects list is served from its saved copy; only
  // with none saved does it build, in a worker, after Litestream's
  // post-restart snapshot has had a head start.
  loadSuspectsFromDisk();
  if (!suspectsCache) setTimeout(() => { buildSuspectsInWorker(); }, 5 * 60 * 1000).unref?.();
}

export default router;
