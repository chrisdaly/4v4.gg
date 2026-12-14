import React from "react";
import { Link } from "react-router-dom";

// Rows a group shows before its "Show all" toggle
export const GROUP_ROWS = 3;

const mapImg = (name) => `/maps/${name.replace(/[\s']/g, "")}.png`;

/**
 * Win rate from the player's side, and the bar that grows from 50% toward
 * green or red. Exported for the test: the side flip on opponents matters.
 */
export function statRow({ wins, losses }) {
  const games = wins + losses;
  const pct = games > 0 ? Math.round((wins / games) * 100) : 0;
  const good = pct >= 50;
  return {
    pct,
    good,
    bar: good ? { left: "50%", width: `${(pct - 50)}%` } : { left: `${pct}%`, width: `${50 - pct}%` },
  };
}

function Row({ item, avatar, isMap }) {
  const { pct, good, bar } = statRow(item);
  const inner = (
    <>
      {isMap ? (
        <img src={mapImg(item.name)} alt="" className="spn-img" />
      ) : avatar ? (
        <img src={avatar} alt="" className="spn-img" />
      ) : (
        <span className="spn-img spn-img--letter" aria-hidden="true">{item.name[0]}</span>
      )}
      <span className="spn-name">{item.name}</span>
      <span className="spn-bar" aria-hidden="true">
        <span className="spn-bar-mid" />
        <span className={`spn-bar-fill spn-bar-fill--${good ? "win" : "loss"}`} style={bar} />
      </span>
      <span className="spn-rate">
        <span className={good ? "spn-win" : "spn-loss"}>{pct}%</span>{" "}
        <span className="spn-rec">{item.wins}-{item.losses}</span>
      </span>
    </>
  );
  return item.battleTag ? (
    <Link to={`/player/${encodeURIComponent(item.battleTag)}`} className="spn-row">{inner}</Link>
  ) : (
    <div className="spn-row">{inner}</div>
  );
}

/**
 * The Stats tab: teammates, opponents and maps, each split into the good end
 * and the bad end, every record counted from the player's side.
 * panels: [{ key, title, isMap?, groups: [{ key, label, tone, rows }] }]
 */
export default function StatsPanels({ panels, avatars, expanded, onToggle }) {
  const shown = panels.filter((p) => p.groups.some((g) => g.rows.length > 0));
  if (shown.length === 0) return null;
  return (
    <div className="spn">
      {shown.map((p) => (
        <section key={p.key} className="spn-panel" aria-label={p.title}>
          <h3 className="spn-title">{p.title}</h3>
          {p.groups.filter((g) => g.rows.length > 0).map((g) => {
            const open = expanded?.[g.key];
            const rows = open ? g.rows : g.rows.slice(0, GROUP_ROWS);
            return (
              <div key={g.key} className="spn-group">
                <span className={`spn-sub spn-sub--${g.tone}`}>{g.label}</span>
                {rows.map((item) => (
                  <Row
                    key={item.battleTag || item.name}
                    item={item}
                    isMap={p.isMap}
                    avatar={avatars?.get(item.battleTag)?.profilePicUrl}
                  />
                ))}
                {g.rows.length > GROUP_ROWS && (
                  <button type="button" className="spn-more" onClick={() => onToggle(g.key)}>
                    {open ? "Show less" : `Show all ${g.rows.length}`}
                  </button>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
