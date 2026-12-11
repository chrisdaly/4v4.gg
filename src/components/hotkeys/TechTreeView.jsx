import React from "react";
import { unitLabel } from "../../lib/hotkeys/model";
import { Tile } from "./Tile";

// "Mercenary Camp (Sunken Ruins)" -> "Sunken Ruins camp": the icon already says merc camp
const short = (name) => name.replace(/^Mercenary Camp \((.*)\)$/, "$1 camp");

function Card({ head, title, ids, current, cmds, version }) {
  return (
    <section className={`tt-card${ids.length > 8 ? " is-wide" : ""}`}>
      <header className="tt-head">
        {head}
        <span className="tt-name">{title}</span>
      </header>
      <div className="tt-kids">
        {ids.map((id) => <Tile key={id} id={id} current={current} cmds={cmds} version={version} />)}
      </div>
    </section>
  );
}

/**
 * The race's buildings as cards that fill the width: the building and its
 * tiers (Town Hall › Keep › Castle) on top, what it trains underneath. The
 * worker sits in its town hall's card like any other unit. Buildings that
 * only research, and forms and summons, get a card each at the end.
 */
export default function TechTreeView({ t, current, cmds, version }) {
  if (!t) return null;
  const props = { current, cmds, version };
  return (
    <div className="tt">
      {t.rows.map((r) => (
        <Card
          key={r.building}
          {...props}
          title={short(unitLabel(r.chain[0]))}
          ids={r.trains}
          head={
            <span className="tt-chain">
              {r.chain.map((id, i) => (
                <React.Fragment key={id}>
                  {i > 0 && <span className="tt-tier" aria-hidden="true">›</span>}
                  <Tile id={id} {...props} />
                </React.Fragment>
              ))}
            </span>
          }
        />
      ))}
      {t.support.length > 0 && (
        <Card {...props} title={t.worker ? "Also builds" : "Shops"} ids={t.support} />
      )}
      {t.others.length > 0 && <Card {...props} title="Forms and summons" ids={t.others} />}
    </div>
  );
}
