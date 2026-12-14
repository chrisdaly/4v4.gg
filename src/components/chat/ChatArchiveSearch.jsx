import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { Button, Skeleton } from "../ui";
import ChatMessage from "./ChatMessage";
import { formatTime } from "../../lib/useChatMessages";
import { fetchAndCacheProfile, getCachedProfile } from "../../lib/profileCache";
import { RELAY_URL } from "../../lib/relay";

/**
 * The chat archive, searched: what /chat shows in place of the stream while
 * its search field holds a query. It asks the relay's GET /api/chat/search
 * (search syntax in server/src/chatQuery.js: words, "phrases", -exclude,
 * from:, before:/after:; a lone word also finds an author), lists the hits
 * newest first, opens the
 * minutes around a hit in place, and every hit's time links back into the
 * stream at that line.
 *
 * Anyone can search the last 24 hours. The wider windows (7 days, 30 days,
 * the whole archive) need the admin key, which the relay checks too.
 *
 * Props:
 *   query       the search field's text (searched once it settles)
 *   isAdmin     admin mode is on: offer the wider windows
 *   adminKey    sent as X-API-Key with a wider window
 *   onNavigate  a hit's link into the stream was followed (the panel clears
 *               its query so the stream comes back)
 */

const PAGE_SIZE = 50;
// How long the field has to sit still before a search goes out
const DEBOUNCE_MS = 350;

// Search results can put the same author hours apart back to back, so a group
// only merges lines that are actually close in time
const GROUP_GAP_MS = 5 * 60 * 1000;

// How many minutes either side a context drawer opens with
const DEFAULT_PAD = 3;
// "earlier" / "later" ask the relay for the rows nearest the drawer's edge.
// The relay caps a side at 30 rows, so this is how far it may reach across a
// quiet stretch to find them, not how much comes back.
const EXTEND_PAD = 180;

const SINCE_OPTIONS = [
  { key: "24h", label: "24h" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All time" },
];
export const PUBLIC_SINCE = "24h";
const DEFAULT_ADMIN_SINCE = "7d";
const SINCE_KEYS = new Set(SINCE_OPTIONS.map((o) => o.key));
const sinceLabel = (key) => SINCE_OPTIONS.find((o) => o.key === key)?.label || key;

// Relay timestamps are "YYYY-MM-DD HH:MM:SS" UTC
function parseTs(ts) {
  if (!ts) return null;
  const d = new Date(typeof ts === "string" && !ts.includes("T") ? `${ts.replace(" ", "T")}Z` : ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

const toIso = (ts) => parseTs(ts)?.toISOString();

// Local date, so the divider label and the key it groups by agree
function dayKey(ts) {
  const d = parseTs(ts);
  if (!d) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// "Sun, Nov 15": a context drawer's date, since its rows only carry times
function drawerDate(ts) {
  const d = parseTs(ts);
  if (!d) return "";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

function dayLabel(ts) {
  const d = parseTs(ts);
  if (!d) return "";
  const today = dayKey(new Date());
  if (dayKey(d) === today) return "Today";
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}


/* Rows come back newest first; day dividers and author groups are built in
   that order so paging just appends. A context window is one stretch of one
   day, so it asks for no dividers and marks the line it was opened from. */
export function buildResultItems(rows, { dividers = true, prefix = "hit", markId = null } = {}) {
  const items = [];
  let day = null;
  let group = null;
  rows.forEach((row, i) => {
    const ts = row.received_at || row.sent_at;
    const key = dayKey(ts);
    if (dividers && key !== day) {
      day = key;
      group = null;
      items.push({ type: "day", key: `day-${key}-${i}`, label: dayLabel(ts) });
    }
    const tag = row.battle_tag || "";
    const line = {
      id: `${prefix}-${row.id ?? i}-${i}`,
      text: row.message || "",
      sentAt: toIso(ts),
      msgId: row.id ?? null,
      receivedAt: row.received_at || null,
      // the relay's stored English for a non-Latin line; ChatMessage renders
      // it under the message
      translation: row.translation || undefined,
      highlight: markId != null && String(row.id) === String(markId),
    };
    const close = group && Math.abs((parseTs(ts) || 0) - (parseTs(group.lastTs) || 0)) <= GROUP_GAP_MS;
    if (group && group.tag === tag && close) {
      group.group.lines.push(line);
      group.lastTs = ts;
      return;
    }
    group = {
      type: "group",
      key: `${prefix}-grp-${row.id ?? i}-${i}`,
      tag,
      lastTs: ts,
      group: {
        author: { battleTag: tag, userName: row.user_name || tag.split("#")[0], clanTag: row.clan_tag || "" },
        lines: [line],
      },
    };
    items.push(group);
  });
  return items;
}


/* ── Layout ──────────────────────────────────────────── */

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: var(--space-3);
`;

const RowLabel = styled.span`
  font: var(--text-xxs) var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--grey-light);
  margin-right: var(--space-1);
`;

const Pill = styled(Button).attrs({ $pill: true, type: "button" })`
  ${(p) => p.$active && `
    border-color: var(--gold);
    color: var(--gold);
    background: var(--gold-tint-subtle);
  `}
`;

const Meta = styled.div`
  font-family: var(--font-mono);
  font-size: var(--text-xxs);
  color: var(--grey-light);
  padding: var(--space-3) 0;
  border-top: 1px solid var(--panel-border);
  margin-top: var(--space-4);
`;

const ErrorNote = styled.span`
  color: var(--red);
`;

const Results = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
`;

const DayDivider = styled.div`
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-4) 0 var(--space-2);
  font: var(--text-xxs) var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--grey-light);

  &::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--panel-border);
  }
`;

const Hit = styled.div`
  padding: var(--space-2);
  border-radius: var(--radius-sm);

  &:hover {
    background: var(--surface-2);
  }

  mark {
    background: rgba(252, 219, 51, 0.22);
    color: var(--white);
    border-radius: 2px;
  }
`;

/* The hover affordance on a hit: opens the minutes around it in place, so
   the result list never goes anywhere */
const ContextButton = styled.button`
  margin-left: var(--space-2);
  padding: 0;
  border: none;
  background: none;
  font-family: var(--font-mono);
  font-size: var(--text-xxxs);
  color: var(--gold);
  white-space: nowrap;
  cursor: pointer;
  opacity: ${(p) => (p.$open ? 1 : 0)};
  transition: opacity var(--transition);

  ${Hit}:hover &,
  &:focus-visible {
    opacity: 0.9;
  }

  &:hover {
    opacity: 1;
    text-decoration: underline;
  }
`;

const Drawer = styled.div`
  margin: var(--space-2) 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-left: 2px solid rgba(var(--gold-muted-rgb), 0.5);
  background: var(--surface-1);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
`;

const DrawerHead = styled.div`
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
  padding-bottom: var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--text-xxxs);
  color: var(--grey-light);
  text-transform: uppercase;
  letter-spacing: 0.08em;
`;

const DrawerAction = styled.button`
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--gold);
  cursor: pointer;

  &:hover:not(:disabled) {
    text-decoration: underline;
  }

  &:disabled {
    color: var(--grey-mid);
    cursor: default;
  }
`;

// The "earlier" / "later" rows at the drawer's two ends
const DrawerMore = styled(DrawerAction)`
  display: block;
  width: 100%;
  padding: var(--space-2) 0;
  font-family: var(--font-mono);
  font-size: var(--text-xxxs);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  text-align: left;
`;

// A link-styled button inside the results count line
const MetaAction = styled.button`
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--gold);
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

const DrawerLink = styled(Link)`
  font: inherit;
  color: var(--gold);
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`;

const DrawerClose = styled(DrawerAction)`
  margin-left: auto;
`;

const DrawerNote = styled.div`
  padding: var(--space-2) 0;
  font-family: var(--font-mono);
  font-size: var(--text-xxxs);
  color: var(--grey-light);
`;

const Empty = styled.div`
  padding: var(--space-8) var(--space-4);
  text-align: center;
  font-family: var(--font-mono);
  font-size: var(--text-xxs);
  color: var(--grey-light);
`;

const MoreWrap = styled.div`
  display: flex;
  justify-content: center;
  padding: var(--space-4) 0;
`;

/* Marks every search term in a line. The relay hands back the terms (words
   and phrases, operators stripped); a phrase's words may sit across any
   punctuation, the way the index matched them. */
export function termsPattern(terms) {
  const alts = (terms || [])
    .filter((t) => t && t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^\\p{L}\\p{N}]+"));
  return alts.length ? new RegExp(`(${alts.join("|")})`, "giu") : null;
}

function Highlight({ text, terms }) {
  const re = useMemo(() => termsPattern(terms), [terms]);
  if (!re) return text;
  // split() with one capture group puts the matches at the odd indexes
  return String(text).split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}

const SYNTAX_HINT = '"exact phrase"  ·  -exclude  ·  from:name  ·  before:2026-12-01  ·  after:';


// The search syntax, one quiet line under the window pills
const Hint = styled.div`
  margin: calc(-1 * var(--space-2)) 0 var(--space-3);
  font-family: var(--font-mono);
  font-size: var(--text-xxxs);
  color: var(--grey-mid);
  white-space: pre-wrap;
`;

// Fills the panel's body over the stream, which stays mounted underneath
const Wrap = styled.div`
  position: absolute;
  inset: 0;
  overflow-y: auto;
  padding: var(--space-3) var(--space-4) var(--space-6);
  z-index: 2;
`;

export default function ChatArchiveSearch({ query, isAdmin = false, adminKey = "", onNavigate }) {
  const [since, setSince] = useState(() => (isAdmin ? DEFAULT_ADMIN_SINCE : PUBLIC_SINCE));
  const [ran, setRan] = useState(null); // the search the results belong to
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  // what the relay said was wrong with the query itself (a 400)
  const [queryError, setQueryError] = useState(null);
  // the words to mark, as the relay parsed them
  const [terms, setTerms] = useState([]);
  // How many lines the same search finds in the whole archive, asked for
  // alongside a narrower window so an admin knows whether to widen it
  const [archiveTotal, setArchiveTotal] = useState(null);
  const searchSeqRef = useRef(0);
  const [profiles, setProfiles] = useState(new Map());
  // The hit whose surrounding minutes are open, and what has been fetched
  const [openHit, setOpenHit] = useState(null);
  // msgId -> { loading, rows, error, extending, extendError, ends }
  const [contexts, setContexts] = useState(new Map());

  // Leaving admin mode takes the wider windows with it
  const windowKey = isAdmin && SINCE_KEYS.has(since) ? since : PUBLIC_SINCE;
  const options = isAdmin ? SINCE_OPTIONS : SINCE_OPTIONS.filter((o) => o.key === PUBLIC_SINCE);

  const searchUrl = useCallback((q, win, offset, limit = PAGE_SIZE) => {
    // fields=all: the one field finds what was said and who said it
    const sp = new URLSearchParams({ q, fields: "all", since: win, limit: String(limit), offset: String(offset) });
    return `${RELAY_URL}/api/chat/search?${sp}`;
  }, []);

  const runSearch = useCallback(async (q, win, offset = 0) => {
    if (q.length < 2) return;
    const headers = win !== PUBLIC_SINCE && adminKey ? { "X-API-Key": adminKey } : undefined;
    const seq = offset === 0 ? ++searchSeqRef.current : searchSeqRef.current;
    if (offset === 0) {
      setRan({ q, since: win });
      setLoading(true);
      setArchiveTotal(null);
      setOpenHit(null);
    } else {
      setLoadingMore(true);
    }
    setError(false);
    setQueryError(null);

    try {
      const request = fetch(searchUrl(q, win, offset), { headers });
      // after the search itself, so the count never delays it
      if (offset === 0 && headers && win !== "all") {
        fetch(searchUrl(q, "all", 0, 1), { headers })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (seq === searchSeqRef.current && typeof d?.total === "number") setArchiveTotal(d.total);
          })
          .catch(() => { /* the count is an extra */ });
      }
      const res = await request;
      if (seq !== searchSeqRef.current) return; // a newer search took over
      if (res.status === 400) {
        const body = await res.json().catch(() => ({}));
        if (seq !== searchSeqRef.current) return;
        setResults([]);
        setTotal(null);
        setQueryError(body.error || "The relay could not read that search.");
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error(`relay said ${res.status}`);
      const data = await res.json();
      if (seq !== searchSeqRef.current) return;
      if (offset === 0) setTerms(Array.isArray(data.terms) ? data.terms : [q]);
      const page = data.results || [];
      setResults((prev) => (offset === 0 ? page : [...prev, ...page]));
      setTotal(typeof data.total === "number" ? data.total : null);
    } catch {
      if (seq !== searchSeqRef.current) return;
      // a failed page fetch should not wipe results already on screen
      if (offset === 0) {
        setResults([]);
        setTotal(null);
      }
      setError(true);
    }
    setLoading(false);
    setLoadingMore(false);
  }, [adminKey, searchUrl]);

  // Search once the field settles
  const q = (query || "").trim();
  useEffect(() => {
    if (q.length < 2) {
      ++searchSeqRef.current;
      setRan(null);
      setResults([]);
      setTotal(null);
      setLoading(false);
      return undefined;
    }
    const timer = setTimeout(() => runSearch(q, windowKey), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, windowKey, runSearch]);

  const pickSince = (key) => setSince(key);

  // Following a hit into the stream: let the panel put the stream back
  const onResultsClick = (e) => {
    const a = e.target.closest?.("a[href]");
    if (a && a.getAttribute("href")?.startsWith("/chat?")) onNavigate?.();
  };

  const items = useMemo(() => buildResultItems(results), [results]);

  // Avatars and flags for the authors on screen
  const loadProfiles = useCallback((rows) => {
    const tags = new Set(rows.map((r) => r.battle_tag).filter(Boolean));
    for (const tag of tags) {
      const cached = getCachedProfile(tag);
      if (cached) {
        setProfiles((prev) => (prev.get(tag) ? prev : new Map(prev).set(tag, cached)));
      } else {
        fetchAndCacheProfile(tag).then((p) => {
          if (p) setProfiles((prev) => new Map(prev).set(tag, p));
        });
      }
    }
  }, []);

  useEffect(() => { loadProfiles(results); }, [results, loadProfiles]);

  /* ── Context in place ──────────────────────────────────
     A hit on its own rarely says what it meant. Opening one loads the
     minutes around it under that line: the results keep their scroll, their
     paging and their place, and closing it costs one click. */

  const fetchContext = useCallback(async (receivedAt, minutes) => {
    const sp = new URLSearchParams({ received_at: receivedAt, padding: String(minutes) });
    const res = await fetch(`${RELAY_URL}/api/admin/messages/search/context?${sp}`);
    if (!res.ok) throw new Error(`relay said ${res.status}`);
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  }, []);

  const loadContext = useCallback(async (hit) => {
    const key = hit.msgId;
    if (contexts.get(key)?.rows) return;
    setContexts((prev) => new Map(prev).set(key, { loading: true, rows: null, error: false }));
    try {
      const list = await fetchContext(hit.receivedAt, DEFAULT_PAD);
      setContexts((prev) => new Map(prev).set(key, { loading: false, rows: list, error: false }));
      loadProfiles(list);
    } catch {
      setContexts((prev) => new Map(prev).set(key, { loading: false, rows: null, error: true }));
    }
  }, [contexts, fetchContext, loadProfiles]);

  const toggleContext = useCallback((line) => {
    if (openHit?.msgId === line.msgId) {
      setOpenHit(null);
      return;
    }
    const hit = { msgId: line.msgId, receivedAt: line.receivedAt };
    setOpenHit(hit);
    loadContext(hit);
  }, [openHit, loadContext]);

  // Grow the open drawer one way: fetch around its first or last row and keep
  // whatever lies beyond it. Rows already shown come back too and are dropped.
  const extendContext = useCallback(async (dir) => {
    if (!openHit) return;
    const key = openHit.msgId;
    const entry = contexts.get(key);
    if (!entry?.rows || entry.extending) return;
    const edgeRow = dir === "earlier" ? entry.rows[0] : entry.rows[entry.rows.length - 1];
    const edge = edgeRow?.received_at || openHit.receivedAt;
    const patch = (fn) => setContexts((prev) => {
      const cur = prev.get(key);
      return cur?.rows ? new Map(prev).set(key, fn(cur)) : prev;
    });
    patch((cur) => ({ ...cur, extending: dir, extendError: false }));
    try {
      const list = await fetchContext(edge, EXTEND_PAD);
      patch((cur) => {
        const have = new Set(cur.rows.map((r) => String(r.id)));
        const fresh = list.filter((r) => !have.has(String(r.id))
          && (dir === "earlier" ? r.received_at <= edge : r.received_at >= edge));
        return {
          ...cur,
          extending: null,
          rows: dir === "earlier" ? [...fresh, ...cur.rows] : [...cur.rows, ...fresh],
          ends: fresh.length ? cur.ends : { ...cur.ends, [dir]: true },
        };
      });
      loadProfiles(list);
    } catch {
      patch((cur) => ({ ...cur, extending: null, extendError: true }));
    }
  }, [openHit, contexts, fetchContext, loadProfiles]);

  const closeContext = useCallback(() => setOpenHit(null), []);

  // Esc closes the open context, the way it closes the day picker on /chat
  useEffect(() => {
    if (!openHit) return;
    const onKey = (e) => { if (e.key === "Escape") setOpenHit(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openHit]);

  // Where a line lives in the stream, carrying the words that found it
  const chatHref = useCallback((line) => {
    if (line.msgId == null || !line.receivedAt) return null;
    const hl = terms[0] ? `&hl=${encodeURIComponent(terms[0])}` : "";
    return `/chat?m=${encodeURIComponent(line.msgId)}&at=${encodeURIComponent(line.receivedAt)}${hl}`;
  }, [terms]);

  const renderContextLine = useCallback(
    (line) => <Highlight text={line.text} terms={terms} />,
    [terms]
  );

  const renderLine = useCallback((line) => (
    <>
      <Highlight text={line.text} terms={terms} />
      {line.msgId != null && line.receivedAt && (
        <ContextButton
          type="button"
          $open={openHit?.msgId === line.msgId}
          aria-expanded={openHit?.msgId === line.msgId}
          title="Show the minutes around this line, here"
          onClick={() => toggleContext(line)}
        >
          {openHit?.msgId === line.msgId ? "hide context" : "context"}
        </ContextButton>
      )}
    </>
  ), [terms, openHit, toggleContext]);

  const renderAfterLine = useCallback((line) => {
    if (!openHit || openHit.msgId !== line.msgId) return null;
    const entry = contexts.get(openHit.msgId);
    const rows = entry?.rows || [];
    const loaded = !!entry?.rows;
    const first = rows[0]?.received_at;
    const last = rows[rows.length - 1]?.received_at;
    const edgeButton = (dir, arrow) => (
      <DrawerMore
        type="button"
        disabled={!!entry.extending || !!entry.ends?.[dir]}
        onClick={() => extendContext(dir)}
      >
        {entry.extending === dir
          ? "loading..."
          : entry.ends?.[dir]
            ? `nothing ${dir} for ${EXTEND_PAD / 60} hours`
            : `${arrow} ${dir}`}
      </DrawerMore>
    );
    return (
      <Drawer data-context-drawer>
        <DrawerHead>
          <span>
            {`${drawerDate(first || line.receivedAt)} \u00b7 `}
            {rows.length > 1
              ? `${formatTime(toIso(first))} to ${formatTime(toIso(last))} \u00b7 ${rows.length} lines`
              : `around ${formatTime(line.sentAt)}`}
          </span>
          <DrawerLink
            to={chatHref(line)}
            title="Open this line in the live chat stream"
          >
            open in chat &#8599;
          </DrawerLink>
          <DrawerClose type="button" onClick={closeContext} aria-label="Close context">
            close &times;
          </DrawerClose>
        </DrawerHead>
        {entry?.loading && <DrawerNote>Loading the conversation...</DrawerNote>}
        {entry?.error && <DrawerNote>The relay did not answer. Try that again.</DrawerNote>}
        {loaded && edgeButton("earlier", "\u2191")}
        {buildResultItems(rows, { dividers: false, prefix: `ctx-${openHit.msgId}`, markId: openHit.msgId }).map((item) => (
          <ChatMessage
            key={item.key}
            variant="transcript"
            group={item.group}
            meta={{
              avatarUrl: profiles.get(item.tag)?.pic || null,
              countryCode: profiles.get(item.tag)?.country || null,
            }}
            renderLine={renderContextLine}
            timeHref={chatHref}
          />
        ))}
        {loaded && edgeButton("later", "\u2193")}
        {entry?.extendError && <DrawerNote>The relay did not answer. Try that again.</DrawerNote>}
      </Drawer>
    );
  }, [openHit, contexts, profiles, extendContext, closeContext, chatHref, renderContextLine]);


  const hasMore = results.length > 0 && (total == null ? results.length % PAGE_SIZE === 0 : results.length < total);

  const metaLine = ran && !loading && (
    <Meta data-search-meta>
      {total != null && total > results.length
        ? `${results.length} of ${total} lines`
        : `${results.length} line${results.length === 1 ? "" : "s"}`}
      {` for ${ran.q.includes('"') ? ran.q : `"${ran.q}"`}`}
      {` · ${ran.since === "all" ? "whole archive" : `last ${sinceLabel(ran.since)}`}`}
      {ran.since !== "all" && archiveTotal != null && total != null && archiveTotal > total && (
        <>
          {" \u00b7 "}
          <MetaAction type="button" onClick={() => pickSince("all")}>
            {archiveTotal - total} more in the whole archive
          </MetaAction>
        </>
      )}
      {error && <ErrorNote> &middot; the search request failed, try again</ErrorNote>}
    </Meta>
  );

  if (q.length < 2) {
    return (
      <Wrap data-archive-search>
        <Empty>Type at least two letters to search the chat.</Empty>
      </Wrap>
    );
  }

  return (
    <Wrap data-archive-search onClick={onResultsClick}>
      <Row>
        <RowLabel>Window</RowLabel>
        {options.map((opt) => (
          <Pill key={opt.key} $active={windowKey === opt.key} onClick={() => pickSince(opt.key)}>
            {opt.label}
          </Pill>
        ))}
      </Row>
      <Hint data-search-hint>{SYNTAX_HINT}</Hint>

      {metaLine}

      {loading || !ran ? (
        <Results aria-busy="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} style={{ height: 34, marginBottom: "var(--space-2)" }} />
          ))}
        </Results>
      ) : results.length === 0 ? (
        <Empty data-no-match>
          {queryError || (error
            ? "The relay did not answer. Try that again."
            : `Nothing in ${ran.since === "all" ? "the archive" : `the last ${sinceLabel(ran.since)}`}.${isAdmin && ran.since !== "all" ? " Try a wider window." : ""}`)}
        </Empty>
      ) : (
        <Results>
          {items.map((item) =>
            item.type === "day" ? (
              <DayDivider key={item.key}>{item.label}</DayDivider>
            ) : (
              <Hit key={item.key}>
                <ChatMessage
                  variant="transcript"
                  group={item.group}
                  meta={{
                    avatarUrl: profiles.get(item.tag)?.pic || null,
                    countryCode: profiles.get(item.tag)?.country || null,
                  }}
                  renderLine={renderLine}
                  renderAfterLine={renderAfterLine}
                  timeHref={chatHref}
                />
              </Hit>
            )
          )}
        </Results>
      )}

      {hasMore && (
        <MoreWrap>
          <Button $secondary type="button" disabled={loadingMore} onClick={() => runSearch(ran.q, ran.since, results.length)}>
            {loadingMore ? "Loading..." : "More"}
          </Button>
        </MoreWrap>
      )}
    </Wrap>
  );
}
