import React, { useCallback, useEffect, useMemo, useState } from "react";
import styled from "styled-components";
import { Link } from "react-router-dom";
import PeonLoader from "../../components/PeonLoader";
import { CountryFlag } from "../../components/ui";
import useAdmin from "../../lib/useAdmin";
import { RELAY_URL } from "../../lib/relay";

// The Identify page with the account and its candidates side by side: glyphs,
// group rows and the verdict, which settle most of these at a glance
const compareHref = (tag, others) =>
  `/truesight?tab=identify&q=${encodeURIComponent(tag)}${others.map((o) => `&c=${encodeURIComponent(o)}`).join("")}`;
const playerHref = (tag) => `/player/${encodeURIComponent(tag)}`;
const nameOf = (tag) => tag.split("#")[0];

const fmtDay = (d) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" }) : "-");
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const VERDICT = {
  confident: { label: "Strong", color: "var(--green)" },
  possible: { label: "Possible", color: "var(--amber)" },
  no_match: { label: "Weak", color: "var(--grey-light)" },
};
const LABEL_TEXT = { same: "Same player", different: "Different", unsure: "Not sure", watch: "Watching" };

function sourceText(a) {
  const parts = [];
  if (a.sources.includes("new")) parts.push(`New, first 4v4 ${fmtDay(a.firstRecent)}`);
  if (a.sources.includes("returning")) parts.push(`Back ${fmtDay(a.firstRecent)} after ${daysBetween(a.prevDate, a.firstRecent)} days`);
  if (a.sources.includes("chat")) parts.push("Named in chat");
  return parts.join(" · ");
}

/** How the candidate's play lines up in time with the screened account. */
function timing(a, c) {
  if (!a.firstRecent || !c.lastPlayed) return null;
  const gap = daysBetween(c.lastPlayed, a.firstRecent);
  if (gap > 0 && gap <= 30) return { text: `stopped ${gap}d before`, hot: true };
  if (gap > 30) return { text: `last played ${fmtDay(c.lastPlayed)}`, hot: false };
  return { text: "still playing", hot: false };
}

/**
 * The daily smurf screen: new and returning accounts, and accounts named in
 * smurf talk in chat, each with its five closest accounts by playstyle.
 * Admin only, since it names accounts nobody has checked. A verdict is an
 * ordinary pair label, so it shows up in Confirmed / Watching like any other.
 */
export default function NewAccountsView() {
  const { adminKey, isAdmin } = useAdmin();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [showChecked, setShowChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!adminKey) return;
    fetch(`${RELAY_URL}/api/fingerprints/screen`, { headers: { "x-api-key": adminKey.trim() } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 401 ? "admin key rejected" : `HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(e.message));
  }, [adminKey]);

  useEffect(() => {
    load();
    window.addEventListener("pair-labelled", load);
    return () => window.removeEventListener("pair-labelled", load);
  }, [load]);

  const call = async (tagA, tagB, label) => {
    const res = await fetch(`${RELAY_URL}/api/fingerprints/pair-label`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": adminKey.trim() },
      body: JSON.stringify({ tagA, tagB, label, notes: label === "same" ? "confirmed from the daily screen" : undefined }),
    }).catch(() => null);
    if (!res?.ok) { setError(res?.status === 401 ? "Admin key rejected" : "Couldn't save"); return; }
    window.dispatchEvent(new Event("pair-labelled"));
  };

  const dismiss = async (a) => {
    for (const c of a.candidates) if (!c.label) await call(a.tag, c.tag, "unsure");
  };

  const runNow = async () => {
    setBusy(true);
    await fetch(`${RELAY_URL}/api/fingerprints/screen/run`, { method: "POST", headers: { "x-api-key": adminKey.trim() } }).catch(() => null);
    setBusy(false);
    setData((d) => (d ? { ...d, running: true } : d));
  };

  const { open, checked, waiting } = useMemo(() => {
    const out = { open: [], checked: [], waiting: [] };
    for (const a of data?.accounts || []) {
      if (!a.candidates.length) out.waiting.push(a);
      else if (a.candidates.every((c) => c.label)) out.checked.push(a);
      else out.open.push(a);
    }
    return out;
  }, [data]);

  if (!isAdmin) return <Note>The screen names accounts nobody has checked, so it needs the admin key.</Note>;
  if (error && !data) return <Note>The screen needs the relay update ({error}).</Note>;
  if (!data) return <PeonLoader />;

  return (
    <Wrap>
      <Meta>
        {data.builtAt ? <>Built {new Date(data.builtAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</> : "Not built yet"}
        {" · "}{open.length} to check · {checked.length} checked · {waiting.length} waiting on replays · {data.chat?.length || 0} chat threads
        {" · "}runs daily at 05:00 UTC
        <button type="button" className="pv-btn" disabled={busy || data.running} onClick={runNow}>
          {data.running ? "Running..." : "Run now"}
        </button>
      </Meta>
      {error && <p className="pair-verdict-error">{error}</p>}

      <H>Accounts</H>
      {open.length === 0 && <Note>Nothing to check.</Note>}
      {open.map((a) => <AccountCard key={a.tag} a={a} onCall={call} onDismiss={dismiss} />)}

      {checked.length > 0 && (
        <button type="button" className="pv-btn" onClick={() => setShowChecked((v) => !v)}>
          {showChecked ? "Hide" : "Show"} {checked.length} checked
        </button>
      )}
      {showChecked && checked.map((a) => <AccountCard key={a.tag} a={a} onCall={call} />)}

      {waiting.length > 0 && (
        <Waiting>
          <strong>Waiting on replays</strong> (need 3, queued for import):{" "}
          {waiting.map((a, i) => (
            <React.Fragment key={a.tag}>
              {i > 0 && ", "}
              <Link to={playerHref(a.tag)}>{nameOf(a.tag)}</Link>
              <span className="dim"> ({a.replays}{a.sources.includes("chat") ? ", chat" : ""})</span>
            </React.Fragment>
          ))}
        </Waiting>
      )}

      <H>Chat, last {data.chatHours || 36} hours</H>
      {(data.chat || []).length === 0 && <Note>No smurf talk.</Note>}
      {[...(data.chat || [])].reverse().map((t) => (
        <Thread key={t.start}>
          <ThreadHead>
            {new Date(t.start).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
            {t.named.length > 0 && <> · names {t.named.map((tag) => <Link key={tag} to={compareHref(tag, [])}>{nameOf(tag)}</Link>).reduce((x, y) => [x, ", ", y])}</>}
          </ThreadHead>
          {t.lines.map((l, i) => (
            <Line key={i} $flagged={l.flagged}>
              <Link to={playerHref(l.tag)}>{l.user}</Link>: {l.message}
            </Line>
          ))}
        </Thread>
      ))}
    </Wrap>
  );
}

function AccountCard({ a, onCall, onDismiss }) {
  const unlabelled = a.candidates.filter((c) => !c.label).map((c) => c.tag);
  return (
    <Card id={`screen-${a.tag}`}>
      <CardHead>
        <div>
          <Name to={playerHref(a.tag)}>{nameOf(a.tag)}</Name>
          <span className="dim">#{a.tag.split("#")[1]}</span>
          {a.connection && <> <CountryFlag name={a.connection.country} /></>}
          <Sub>
            {sourceText(a)}
            {a.maxMmr ? ` · ${a.maxMmr} MMR` : ""}
            {a.games ? ` · ${a.games} games` : ""}
            {` · ${a.replays} replays`}
          </Sub>
        </div>
        <Actions>
          <Link className="pv-btn same" to={compareHref(a.tag, unlabelled.length ? unlabelled : a.candidates.map((c) => c.tag))}>
            Compare fingerprints
          </Link>
          {onDismiss && unlabelled.length > 0 && (
            <button type="button" className="pv-btn" onClick={() => onDismiss(a)} title="Marks every unchecked candidate Not sure">Nothing here</button>
          )}
        </Actions>
      </CardHead>
      <Table>
        <tbody>
          {a.candidates.map((c) => {
            const v = VERDICT[c.verdict] || VERDICT.no_match;
            const t = timing(a, c);
            const sameCountry = a.connection && c.connection && a.connection.country === c.connection.country;
            return (
              <tr key={c.tag} className={c.label ? "done" : ""}>
                <td><Link to={playerHref(c.tag)}>{nameOf(c.tag)}</Link><span className="dim">#{c.tag.split("#")[1]}</span></td>
                <td style={{ color: v.color }}>{v.label}</td>
                <td className="num">{c.percentile != null ? `p${Math.round(c.percentile)}` : `${Math.round(c.similarity * 100)}%`}</td>
                <td className="num">{c.replays} reps</td>
                <td className={t?.hot ? "hot" : "dim"}>{t?.text || ""}</td>
                <td>{c.connection && <CountryFlag name={c.connection.country} />}{sameCountry && <span className="hot"> same</span>}</td>
                <td className="act">
                  <Link className="pv-btn" to={compareHref(a.tag, [c.tag])}>Compare</Link>
                  {c.label ? (
                    <>
                      <span className="dim">{LABEL_TEXT[c.label] || c.label}</span>
                      <button type="button" className="pv-btn" onClick={() => onCall(a.tag, c.tag, null)}>Undo</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="pv-btn same" onClick={() => onCall(a.tag, c.tag, "same")}>Same</button>
                      <button type="button" className="pv-btn" onClick={() => onCall(a.tag, c.tag, "watch")}>Watch</button>
                      <button type="button" className="pv-btn different" onClick={() => onCall(a.tag, c.tag, "different")}>Different</button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </Card>
  );
}

const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  .dim { color: var(--grey-light); }
  .hot { color: var(--amber); }
`;

const Meta = styled.div`
  font: var(--text-xxs) var(--font-mono);
  color: var(--grey-light);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
`;

const H = styled.h3`
  font: var(--text-xxs) var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--grey-light);
  margin: var(--space-4) 0 0;
`;

const Note = styled.p`
  font: var(--text-xs) var(--font-mono);
  color: var(--grey-light);
`;

const Card = styled.div`
  border: 1px solid var(--grey-mid);
  border-radius: var(--radius-md);
  padding: var(--space-3) var(--space-4);
  background: var(--surface-1);
`;

const CardHead = styled.div`
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin-bottom: var(--space-2);
`;

const Name = styled(Link)`
  font-family: var(--font-display);
  font-size: var(--text-base);
  color: var(--gold);
`;

const Sub = styled.div`
  font: var(--text-xxs) var(--font-mono);
  color: var(--grey-light);
  margin-top: var(--space-1);
`;

const Actions = styled.div`
  display: flex;
  gap: var(--space-2);
  align-items: flex-start;
`;

const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  font: var(--text-xs) var(--font-mono);
  td { padding: var(--space-1) var(--space-2) var(--space-1) 0; white-space: nowrap; }
  td:first-child a { font-family: var(--font-display); color: #fff; }
  td.num { text-align: right; }
  td.act { display: flex; gap: var(--space-1); align-items: center; justify-content: flex-end; }
  tr.done { opacity: 0.55; }
  @media (max-width: 760px) {
    tr { display: flex; flex-wrap: wrap; gap: 0 var(--space-2); padding: var(--space-1) 0; border-top: 1px solid var(--grey-dark); }
    td.act { width: 100%; justify-content: flex-start; }
  }
`;

const Waiting = styled.p`
  font: var(--text-xxs) var(--font-mono);
  color: var(--grey-light);
  line-height: 1.8;
  a { color: var(--gold); }
`;

const Thread = styled.div`
  border-left: 2px solid var(--grey-mid);
  padding-left: var(--space-3);
`;

const ThreadHead = styled.div`
  font: var(--text-xxs) var(--font-mono);
  color: var(--grey-light);
  margin-bottom: var(--space-1);
  a { color: var(--gold); }
`;

const Line = styled.div`
  font-family: var(--font-body);
  font-size: var(--text-xs);
  line-height: 1.5;
  color: ${(p) => (p.$flagged ? "#fff" : "var(--grey-light)")};
  a { color: ${(p) => (p.$flagged ? "var(--gold)" : "var(--grey-light)")}; }
`;
