/**
 * Shared formatting utilities
 */

/**
 * Get map image URL from map ID/name
 * Map images stored locally in /public/maps/
 * @param {string} mapId - Map ID like "(4)Ekrezem's Maze"
 * @returns {string|null} URL path to map image
 */
/**
 * Display name from a W3C map id. The stats endpoint names maps by upload
 * id, in several shapes: "0w3c2606152308EkrezemsMazev1_1",
 * "2506221057BanditsRetreatv1_1", "DeadlockLVw3c260125135730",
 * "MountHyjalv1_25w3c26012513575149"; match endpoints send "(4)Ekrezem's
 * Maze". Strips the upload id, timestamp, version and "(4)", then splits
 * CamelCase into words ("RuinsOfAlterac" -> "Ruins of Alterac").
 */
export const cleanMapName = (raw) => {
  if (!raw || typeof raw !== "string") return "";
  const s = raw
    .trim()
    .replace(/^\(\d\)/, "")
    .replace(/^\d*w3c\d+/i, "")
    .replace(/w3c\d+$/i, "")
    .replace(/^\d{6,}/, "")
    .replace(/v\d+(_\d+)?[a-z]?$/, "")
    .trim();
  if (s.includes(" ")) return s;
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/ (Of|The|And)(?= )/g, (m) => m.toLowerCase());
};

/** Key that matches a map across upload ids and spellings */
export const mapKey = (raw) => cleanMapName(raw).replace(/[\s']/g, "").toLowerCase();

export const getMapImageUrl = (mapId) => {
  if (!mapId || typeof mapId !== "string") return null;
  // Strip parentheses prefix like "(4)", spaces, and apostrophes
  const cleanName = mapId.replace(/^\(\d\)/, "").replace(/ /g, "").replace(/'/g, "");
  return `/maps/${cleanName}.png`;
};

/**
 * Format duration from seconds to "MM:SS" format
 * @param {number} seconds - Duration in seconds
 * @returns {string|null} Formatted duration string
 */
/**
 * Game duration for display: "8m 35s", or "1h 02m" from an hour. The one
 * format every page uses ("8:35" read as a clock time next to "1h ago").
 * @param {number} seconds
 * @returns {string|null} null for 0 or missing
 */
export const formatDuration = (seconds) => {
  if (!seconds || seconds < 0) return null;
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
};

/**
 * Format a date string to relative time (e.g., "5m ago", "2h ago", "3d ago")
 * @param {string} dateString - ISO date string
 * @returns {string|null} Relative time string
 */
export const formatTimeAgo = (dateString) => {
  if (!dateString) return null;
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
};

/**
 * Calculate elapsed time from start time to now
 * @param {string} startTime - ISO date string of start time
 * @returns {string|null} Elapsed time in "MM:SS" format
 */
export const formatElapsedTime = (startTime) => {
  if (!startTime) return null;
  const start = new Date(startTime);
  const now = new Date();
  const diffMs = now - start;
  const mins = Math.floor(diffMs / 60000);
  const secs = Math.floor((diffMs % 60000) / 1000);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

/**
 * Calculate geometric mean of an array of numbers
 * Used for team MMR calculations
 * @param {number[]} arr - Array of numbers
 * @returns {number} Geometric mean (rounded)
 */
/** Mean starting MMR of everyone in the match with a rating; null if nobody has one. */
export const gameAvgMmr = (match) => {
  const rated = (match?.teams || []).flatMap((t) => t.players || []).filter((p) => p.oldMmr > 0);
  return rated.length ? Math.round(rated.reduce((sum, p) => sum + p.oldMmr, 0) / rated.length) : null;
};

export const geometricMean = (arr) => {
  const filtered = arr.filter((v) => v && v > 0);
  if (filtered.length === 0) return 0;
  const product = filtered.reduce((acc, val) => acc * val, 1);
  return Math.round(Math.pow(product, 1 / filtered.length));
};

/**
 * Calculate standard deviation of an array
 * @param {number[]} arr - Array of numbers
 * @param {number} mean - Pre-calculated mean (optional, will calculate if not provided)
 * @returns {number} Standard deviation (rounded)
 */
export const stdDev = (arr, mean) => {
  const filtered = arr.filter((v) => v && v > 0);
  if (filtered.length === 0) return 0;
  const calculatedMean = mean ?? filtered.reduce((a, b) => a + b, 0) / filtered.length;
  const squaredDiffs = filtered.map((v) => Math.pow(v - calculatedMean, 2));
  return Math.round(Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / filtered.length));
};
