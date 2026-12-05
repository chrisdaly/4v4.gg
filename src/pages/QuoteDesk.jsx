import React, { useEffect, useState } from "react";
import useAdmin from "../lib/useAdmin";
import { PageLayout } from "../components/PageLayout";
import { PageHero } from "../components/ui";
import QuotePicker from "../components/news/QuotePicker";

const RELAY_URL = import.meta.env.VITE_CHAT_RELAY_URL || "https://4v4gg-chat-relay.fly.dev";

/**
 * /quote-desk (admin): pick chat quotes for the week and feature one. The
 * featured quote is the home page's quote of the week.
 */
export default function QuoteDesk() {
  const { adminKey, isAdmin } = useAdmin();
  const [quotes, setQuotes] = useState([]);
  const load = () =>
    fetch(`${RELAY_URL}/api/quotes`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { quotes: [] }))
      .then((d) => setQuotes(d.quotes || []))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);

  return (
    <PageLayout maxWidth="1200px" bare header={
      <PageHero eyebrow="Admin" title="Quote Desk" lead="Pick the week's chat quotes. The one you feature is the home page's quote of the week." />
    }>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        {isAdmin ? (
          <QuotePicker adminKey={adminKey} picked={quotes} onChange={load} />
        ) : (
          <p>Admin view only.</p>
        )}
      </div>
    </PageLayout>
  );
}
