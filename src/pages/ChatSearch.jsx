import React from "react";
import { Redirect, useLocation } from "react-router-dom";

/**
 * /search - retired. Chat search lives in /chat's own search field now
 * (components/chat/ChatArchiveSearch), so this route only forwards the
 * query it was given. Old links carried ?q= / ?player= / ?since=, and the
 * links from before that ?q= with ?qmode=player and ?qsince=.
 */

/** The words an old /search URL asked for, as /chat's single field takes them */
export function queryFromSearch(search) {
  const sp = new URLSearchParams(search);
  const q = (sp.get("q") || "").trim();
  if (sp.get("qmode") === "player") return q;
  return q || (sp.get("player") || "").trim();
}

export default function ChatSearchRedirect() {
  const { search } = useLocation();
  const q = queryFromSearch(search);
  return <Redirect to={q ? `/chat?q=${encodeURIComponent(q)}` : "/chat"} />;
}
