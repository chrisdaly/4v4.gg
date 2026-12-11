import React from "react";

/**
 * MmrRangeBar - gradient low→peak bar with a gold marker at the current MMR.
 * Shared by the player profile thermometer card and the OBS player overlay.
 *
 * detail: "full" shows low/current/peak values with sub-labels;
 *         "minimal" shows just the low/peak values under the track (overlay);
 *         "tag" pins the current value above the marker, so it reads where
 *         the player actually sits rather than always looking mid-range
 *         (profile strip);
 *         "row" is one line, low [track] peak, for table rows (ladder).
 */
export default function MmrRangeBar({ low, current, peak, detail = "full", className = "" }) {
  const range = peak - low;
  const position = range > 0 ? ((current - low) / range) * 100 : 50;
  const fmt = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : n);

  if (detail === "row") {
    return (
      <div
        className={`mrb mrb--row ${className}`}
        role="img"
        aria-label={`Season range: low ${fmt(low)}, now ${fmt(current)}, peak ${fmt(peak)}`}
        title={`Season low ${fmt(low)} · now ${fmt(current)} · peak ${fmt(peak)}`}
      >
        <span className="mrb-end">
          <span className="mrb-value">{low}</span>
          <span className="mrb-label">low</span>
        </span>
        <div className="mrb-track">
          <div className="mrb-fill" style={{ width: `${position}%` }} />
          <div className="mrb-marker" style={{ left: `${position}%` }} />
        </div>
        <span className="mrb-end high">
          <span className="mrb-value">{peak}</span>
          <span className="mrb-label">peak</span>
        </span>
      </div>
    );
  }

  if (detail === "tag") {
    // Keep the tag inside the bar's box at either end
    const tagPos = Math.min(92, Math.max(8, position));
    return (
      <div
        className={`mrb mrb--tag ${className}`}
        role="img"
        aria-label={`Season range: low ${fmt(low)}, now ${fmt(current)}, peak ${fmt(peak)}`}
      >
        <span className="mrb-tag" style={{ left: `${tagPos}%` }}>{fmt(current)}</span>
        <div className="mrb-track">
          <div className="mrb-marker" style={{ left: `${position}%` }} />
        </div>
        <div className="mrb-labels">
          <div className="mrb-group">
            <span className="mrb-value low">{fmt(low)}</span>
            <span className="mrb-label">LOW</span>
          </div>
          <div className="mrb-group">
            <span className="mrb-value high">{fmt(peak)}</span>
            <span className="mrb-label">PEAK</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`mrb ${className}`}>
      <div className="mrb-track">
        <div className="mrb-marker" style={{ left: `${position}%` }} />
      </div>
      {detail === "minimal" ? (
        <div className="mrb-labels">
          <span className="mrb-value low">{low}</span>
          <span className="mrb-value high">{peak}</span>
        </div>
      ) : (
        <div className="mrb-labels">
          <div className="mrb-group">
            <span className="mrb-value low">{low}</span>
            <span className="mrb-label">LOW</span>
          </div>
          <div className="mrb-group current">
            <span className="mrb-value">{current}</span>
            <span className="mrb-label">CURRENT</span>
          </div>
          <div className="mrb-group">
            <span className="mrb-value high">{peak}</span>
            <span className="mrb-label">PEAK</span>
          </div>
        </div>
      )}
    </div>
  );
}
