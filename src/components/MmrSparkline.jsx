import React from "react";

/**
 * MmrSparkline - the shared MMR-over-time trend line (ladder rows, player
 * profile). Hand-rolled SVG; gold by default per the design system.
 *
 * width may be a number or "100%" - the viewBox is logical and the polyline
 * uses a non-scaling stroke, so the line stays crisp at any size.
 * maxPoints: keep only the last N points (null = all).
 * times + end: optional epoch ms per point and the right edge of the time
 *   axis (usually now). Points are then placed by time, so the line stops
 *   where the player stopped and a faint dotted tail runs to the edge.
 * smooth: draw a curve through the points instead of straight segments
 *   (pass already-smoothed values for a calmer line).
 * title: hover text.
 */
const VB_W = 100;
const VB_H = 24;

export default function MmrSparkline({ data, times = null, end = null, width = 80, height = 18, maxPoints = null, stroke = "var(--gold)", strokeWidth = 1.5, smooth = false, title = null, className }) {
  const points = maxPoints ? (data || []).slice(-maxPoints) : data || [];
  if (points.length < 2) return null;
  const ts = times ? (maxPoints ? times.slice(-maxPoints) : times) : null;
  const timed = ts && ts.length === points.length && end != null;

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const pad = 2;
  const stepX = (VB_W - pad * 2) / (points.length - 1);
  const t0 = timed ? ts[0] : 0;
  const span = timed ? Math.max(1, end - t0) : 1;
  const xAt = (i) => pad + (timed ? Math.min(1, (ts[i] - t0) / span) * (VB_W - pad * 2) : i * stepX);
  const yAt = (v) => pad + (1 - (v - min) / range) * (VB_H - pad * 2);
  const xy = points.map((v, i) => [xAt(i), yAt(v)]);
  const pts = xy.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  // Catmull-Rom through the points, as cubic Beziers
  const curve = smooth
    ? xy.reduce((d, [x, y], i) => {
        if (i === 0) return `M${x.toFixed(2)},${y.toFixed(2)}`;
        const p0 = xy[Math.max(0, i - 2)];
        const p1 = xy[i - 1];
        const p3 = xy[Math.min(xy.length - 1, i + 1)];
        const c1x = p1[0] + (x - p0[0]) / 6;
        const c1y = p1[1] + (y - p0[1]) / 6;
        const c2x = x - (p3[0] - p1[0]) / 6;
        const c2y = y - (p3[1] - p1[1]) / 6;
        return `${d} C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${x.toFixed(2)},${y.toFixed(2)}`;
      }, "")
    : null;
  const lastX = xAt(points.length - 1);
  const lastY = yAt(points[points.length - 1]);
  const tail = timed && VB_W - pad - lastX > 1;

  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      preserveAspectRatio="none"
      aria-hidden={title ? undefined : "true"}
    >
      {title && <title>{title}</title>}
      {curve ? (
        <path
          d={curve}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <polyline
          points={pts}
          fill="none"
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {tail && (
        <line
          x1={lastX}
          y1={lastY}
          x2={VB_W - pad}
          y2={lastY}
          stroke="var(--grey-mid)"
          strokeWidth={1}
          strokeDasharray="1 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
