import React, { useMemo } from "react";
import {
  layout, conflictsFor, buttonKey, iconUrl, unitLabel,
  STANDARD, RESEARCH, BUILD, ROWS, COLS,
} from "../../lib/hotkeys/model";

function MiniCard({ cmds, lay, conflicts, n, unitId }) {
  const byKey = new Map(lay.cells[n].map((c) => [c.key, c]));
  const slots = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const cell = byKey.get(lay.grid[n][y][x]);
      if (!cell) {
        slots.push(<span key={`${x}${y}`} className="hk-mini-slot" />);
        continue;
      }
      const { key } = buttonKey(cmds, cell, n);
      const clash = conflicts[n].has(cell.key) || conflicts[n].has(cell.id);
      slots.push(
        <span key={`${x}${y}`} className="hk-mini-btn" title={cell.name}>
          <img src={iconUrl(cell.id, n, unitId)} alt="" loading="lazy" />
          {key && <b className={clash ? "is-clash" : undefined}>{key}</b>}
        </span>,
      );
    }
  }
  return <div className="hk-mini-card">{slots}</div>;
}

function collect(items, section, out) {
  for (const item of items) {
    if (item.id) out.push({ id: item.id, label: item.label, section });
    if (item.children) collect(item.children, section, out);
  }
}

/** Every unit in the current list as small command cards, grouped by section. */
export default function RaceOverview({ groups, cmds, version, onOpen }) {
  const sections = useMemo(() => {
    const out = [];
    for (const g of groups) {
      for (const top of g.items) {
        const units = [];
        if (top.id) units.push({ id: top.id, label: top.label });
        collect(top.children || [], top.label, units);
        if (units.length) out.push({ title: g.subheading ? `${g.subheading}: ${top.label}` : top.label, units });
      }
    }
    return out;
  }, [groups]);

  return (
    <div className="hk-overview">
      {sections.map((s, i) => (
        <section key={`${s.title}-${i}`}>
          <div className="hk-card-title">{s.title}</div>
          <div className="hk-overview-grid">
            {s.units.map(({ id }) => (
              <OverviewUnit key={id} id={id} cmds={cmds} version={version} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const OverviewUnit = React.memo(function OverviewUnit({ id, cmds, onOpen }) {
  const lay = layout(cmds, id);
  const conflicts = conflictsFor(cmds, id);
  const anyClash = conflicts.some((s) => s.size > 0);
  const cards = [STANDARD, lay.showResearch && RESEARCH, lay.showBuild && BUILD].filter((n) => n !== false);
  return (
    <button type="button" className={`hk-overview-unit${anyClash ? " has-clash" : ""}`} onClick={() => onOpen(id)}>
      <div className="hk-overview-name">
        <img src={iconUrl(id)} alt="" loading="lazy" />
        <span>{unitLabel(id)}</span>
      </div>
      <div className="hk-overview-cards">
        {cards.map((n) => (
          <MiniCard key={n} n={n} cmds={cmds} lay={lay} conflicts={conflicts} unitId={id} />
        ))}
      </div>
    </button>
  );
});
