// Ladder "Form": the trend over a player's most recent games.

export const FORM_GAMES = 30;

/**
 * MMR gained or lost across the last `n` games, read off a least-squares
 * line rather than last-minus-first, so one lucky or unlucky final game
 * does not swing it. points: [{ t, mmr }] oldest first. null under 5 games.
 */
export function formTrend(points, n = FORM_GAMES) {
  const ys = (points || []).slice(-n).map((p) => p.mmr);
  const k = ys.length;
  if (k < 5) return null;
  const xMean = (k - 1) / 2;
  const yMean = ys.reduce((a, b) => a + b, 0) / k;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - xMean) * (y - yMean);
    den += (x - xMean) ** 2;
  });
  return Math.round((num / den) * (k - 1));
}

/** Centered rolling mean (window w, shrinking at the ends) for drawing. */
export function smoothSeries(values, w = 5) {
  const h = Math.floor(w / 2);
  return values.map((_, i) => {
    const s = values.slice(Math.max(0, i - h), i + h + 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
}
