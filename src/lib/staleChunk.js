// After a deploy, a tab opened on the previous build still asks for the old
// hashed chunks (e.g. /assets/ChatSearch-Db0y2vYn.js), which no longer exist.
// The fix is a full reload onto the new index.html. Guarded so a chunk that is
// genuinely missing on the new build cannot cause a reload loop.

const KEY = "staleChunkReloadAt";
const GUARD_MS = 30_000;

export function isChunkLoadError(error) {
  const msg = String(error?.message || error || "");
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(msg);
}

// Returns true if a reload was triggered.
export function reloadForStaleChunk() {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < GUARD_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // No sessionStorage: still reload once; the loop risk is acceptable.
  }
  window.location.reload();
  return true;
}
