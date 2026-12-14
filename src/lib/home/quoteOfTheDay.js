import { parseDigestSections, parseMentions } from "../digestUtils";
import { relayFetch } from "../relay";

/**
 * The home page's quote from a weekly issue or a daily digest: the first
 * speaker-attributed quote in BEST_OF_CHAT, else DRAMA_QUOTES, else the
 * quotes inside DRAMA. A digest with a JSON narrative (digestJson) is read
 * the same way from its bestOfChat / drama fields.
 *
 * quoteOfTheDay(digest) -> { text, speaker, battleTag, label } | null
 *   digest   { digest: "TOPICS: ...", digestJson? } (a relay digest row)
 */

const QUOTE_RE = /"([^"]+)"/g;
const SPEAKER_RE = /^([^\s:][^:]{0,40}?):\s+(.+)$/;

// "Name: text" -> { speaker, text }; unattributed quotes are skipped
function attributed(raw) {
  const m = String(raw || "").trim().match(SPEAKER_RE);
  if (!m) return null;
  const text = m[2].trim().replace(/^["“]|["”]$/g, "");
  if (text.length < 4) return null;
  return { speaker: m[1].trim(), text };
}

function quotesIn(content) {
  return [...String(content || "").matchAll(QUOTE_RE)].map((m) => m[1]);
}

function fromJson(json, sources) {
  const narrative = json?.narrative || {};
  const pools = [];
  if (sources.includes("BEST_OF_CHAT") && narrative.bestOfChat) pools.push(quotesIn(narrative.bestOfChat));
  if (sources.includes("DRAMA") || sources.includes("DRAMA_QUOTES")) {
    for (const item of narrative.drama || []) {
      pools.push((item.quotes || []).map((q) => (q.speaker ? `${q.speaker}: ${q.text}` : q.text)));
    }
  }
  return pools.flat();
}

const DEFAULT_SOURCES = ["BEST_OF_CHAT", "DRAMA_QUOTES", "DRAMA", "HIGHLIGHTS"];

export function quoteOfTheDay(digest, { sources = DEFAULT_SOURCES } = {}) {
  if (!digest) return null;
  const text = digest.digest || "";
  const sections = text ? parseDigestSections(text) : [];
  const find = (key) => sections.find((s) => s.key === key)?.content;
  const candidates = sources.flatMap((key) => quotesIn(find(key)));
  let json = digest.digestJson;
  if (typeof json === "string") {
    try {
      json = JSON.parse(json);
    } catch {
      json = null;
    }
  }
  if (json) candidates.push(...fromJson(json, sources));
  const pick = candidates.map(attributed).find(Boolean);
  if (!pick) return null;
  const mentions = parseMentions(sections);
  // A weekly issue row carries week_start; its pick is the quote of the week.
  const label = digest.week_start ? "QUOTE OF THE WEEK" : "QUOTE OF THE DAY";
  return { ...pick, battleTag: mentions.get(pick.speaker) || null, label };
}

/**
 * The chat message a quote came from, via the relay's search: the quote's
 * text (then, if the digest paraphrased, its first four words) by the
 * speaker, anywhere in the archive. Resolves { id, receivedAt } or null.
 */
export async function findQuoteMessage(quote, fetcher = relayFetch) {
  if (!quote?.text || !quote.speaker) return null;
  const words = quote.text.split(/\s+/).filter(Boolean);
  const attempts = [quote.text];
  if (words.length > 4) attempts.push(words.slice(0, 4).join(" "));
  for (const q of attempts) {
    if (q.length < 2) continue;
    try {
      // /locate, not /search: public search only reaches back 24h, and a
      // quote can be older than that
      const sp = new URLSearchParams({ q, player: quote.battleTag || quote.speaker });
      const res = await fetcher(`/api/chat/locate?${sp.toString()}`);
      if (!res.ok) continue;
      const hit = await res.json();
      if (hit?.id != null) return { id: hit.id, receivedAt: hit.received_at || hit.receivedAt || null };
    } catch {
      // the relay is optional here; the quote still links to /chat
    }
  }
  return null;
}

/**
 * The quote an admin featured on /news (relay /api/quotes), newest week
 * first, shaped like quoteOfTheDay's result plus the chat link of the line
 * it came from. Null when no week has one.
 */
export function featuredQuote(quotes) {
  const q = (Array.isArray(quotes) ? quotes : [])
    .filter((x) => x?.featured && x.text && x.name)
    .sort((a, b) => String(b.weekStart).localeCompare(String(a.weekStart)))[0];
  if (!q) return null;
  const msgId = String(q.id || "").replace(/^q:/, "");
  return {
    text: q.text.replace(/^["“]|["”]$/g, ""),
    speaker: q.name,
    battleTag: q.tag || null,
    label: "QUOTE OF THE WEEK",
    weekStart: q.weekStart,
    href: msgId && q.at ? `/chat?m=${encodeURIComponent(msgId)}&at=${encodeURIComponent(q.at)}` : null,
  };
}
