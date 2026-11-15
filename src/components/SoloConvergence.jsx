import React, { useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { chartColors } from "../lib/design-tokens";
import data from "../lib/data/soloConvergence.json";

/**
 * How long a 1v1 player takes to catch up in 4v4.
 *
 * x is 4v4 games played rather than season, which is the whole point: these
 * players crossed over in different years, so seasons cannot be compared
 * against each other but experience can.
 *
 * y is the MMR difference, which is comparable across the two ladders: the
 * same rating buys the same standing in each (1800 beats 83% of both; 2200
 * beats 97% of both). Percentile is the wrong unit here because it saturates
 * at the top, where a 200-point gap between two top-1% players reads as zero.
 *
 * The cohort is a median line with its interquartile band rather than 56
 * individual lines. Drawn individually they cross each other into noise and
 * hide the three careers that are worth following.
 *
 * x is log scaled because careers run from 24 games to 19,000.
 */

const FEATURED = {
  ToD: chartColors.gold,
  Ice: chartColors.cyan,
  Grubby: chartColors.red,
};

const M = { top: 30, right: 96, bottom: 52, left: 58 };
const X_TICKS = [50, 200, 1000, 5000, 15000];

export default function SoloConvergence({ height = 400 }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(880);
  const [hover, setHover] = useState(null);

  React.useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { x, y, band, trendPath, lines } = useMemo(() => {
    const pts = data.featured.flatMap((s) => s.pts.map((p) => p[2]));
    const lo = Math.min(-200, d3.min(data.trend, (t) => t.q1), d3.min(pts));
    const hi = Math.max(d3.max(data.trend, (t) => t.q3), d3.max(pts));
    const x = d3.scaleLog().domain([22, 20000]).range([M.left, width - M.right]);
    const y = d3.scaleLinear().domain([lo, hi]).nice().range([height - M.bottom, M.top]);

    const band = d3
      .area()
      .x((t) => x(t.mid))
      .y0((t) => y(t.q1))
      .y1((t) => y(t.q3))
      .curve(d3.curveMonotoneX)(data.trend);

    const trendPath = d3
      .line()
      .x((t) => x(t.mid))
      .y((t) => y(t.median))
      .curve(d3.curveMonotoneX)(data.trend);

    const path = d3
      .line()
      .x((p) => x(Math.max(22, p[1])))
      .y((p) => y(p[2]))
      .curve(d3.curveMonotoneX);

    return { x, y, band, trendPath, lines: data.featured.map((s) => ({ ...s, d: path(s.pts) })) };
  }, [width, height]);

  return (
    <figure className="sc-figure" ref={wrapRef}>
      <figcaption className="sc-caption">
        <span className="sc-title">How long a 1v1 player takes to catch up in 4v4</span>
        <span className="sc-sub">
          Shaded band is the middle half of {data.cohort.players} crossover players. The
          same rating buys the same ladder standing in either mode, so the gap is skill.
        </span>
      </figcaption>

      <svg width={width} height={height} role="img" className="sc-svg">
        <title>
          Gap between 1v1 and 4v4 rating against career 4v4 games played. The cohort median
          falls from about +300 to about +22 as experience grows.
        </title>

        {y.ticks(6).map((t) => (
          <g key={t}>
            <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke={chartColors.grid} />
            <text x={M.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className="sc-axis">
              {t > 0 ? `+${t}` : t}
            </text>
          </g>
        ))}

        {X_TICKS.map((t) => (
          <text key={t} x={x(t)} y={height - M.bottom + 20} textAnchor="middle" className="sc-axis">
            {t >= 1000 ? `${t / 1000}k` : t}
          </text>
        ))}

        {/* Cohort: the middle half, then the median through it */}
        <path d={band} fill="#fff" fillOpacity={0.07} />
        <path
          d={trendPath}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.5}
          strokeWidth={2}
          strokeDasharray="5 4"
        />
        <text
          x={x(data.trend[data.trend.length - 1].mid) + 8}
          y={y(data.trend[data.trend.length - 1].median)}
          dy="0.32em"
          className="sc-name sc-name--cohort"
        >
          cohort
        </text>

        {/* Parity: at or below, the two ratings agree */}
        <line
          x1={M.left}
          x2={width - M.right}
          y1={y(0)}
          y2={y(0)}
          stroke={chartColors.label}
          strokeDasharray="2 5"
        />
        <text x={width - M.right + 8} y={y(0)} dy="0.32em" className="sc-rule">
          parity
        </text>

        {lines.map((l) => (
          <g
            key={l.tag}
            onMouseEnter={() => setHover(l)}
            onMouseLeave={() => setHover(null)}
            className="sc-series"
          >
            <path d={l.d} fill="none" stroke={FEATURED[l.name]} strokeWidth={2} strokeLinecap="round" />
            {l.pts.map((p, i) => (
              <circle
                key={i}
                cx={x(Math.max(22, p[1]))}
                cy={y(p[2])}
                r={4}
                fill={FEATURED[l.name]}
                stroke="#12121a"
                strokeWidth={2}
              />
            ))}
            {/* Direct labels, so identity never rests on colour alone */}
            <text
              x={x(Math.max(22, l.pts[l.pts.length - 1][1])) + 9}
              y={y(l.pts[l.pts.length - 1][2])}
              dy="0.32em"
              className="sc-name"
              fill={FEATURED[l.name]}
            >
              {l.name}
            </text>
          </g>
        ))}

        <text x={M.left} y={M.top - 13} className="sc-axis-title">
          1v1 rating minus 4v4 rating
        </text>
        <text
          x={(width - M.right + M.left) / 2}
          y={height - 8}
          textAnchor="middle"
          className="sc-axis-title"
        >
          career 4v4 games played (log scale)
        </text>
      </svg>

      <div className="sc-readout" aria-live="polite">
        {hover ? (
          <>
            <strong>{hover.name}</strong> · {hover.total.toLocaleString()} career 4v4 games ·{" "}
            {hover.parityAt
              ? `reached parity at ${hover.parityAt.toLocaleString()} games`
              : "never reached parity"}
          </>
        ) : (
          <>
            {data.dose.map((d) => `${d.label}: ${d.pct}% reach parity`).join("  ·  ")}
          </>
        )}
      </div>
    </figure>
  );
}
