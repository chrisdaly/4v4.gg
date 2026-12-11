import React from "react";
import { unitLabel } from "../../lib/hotkeys/model";
import { Tile } from "./Tile";

/** A building and its tiers (Town Hall › Keep › Castle) as one node. */
function Node({ chain, current, cmds, version }) {
  return (
    <div className="tt-node">
      <div className="tt-chain">
        {chain.map((id, i) => (
          <React.Fragment key={id}>
            {i > 0 && <span className="tt-tier" aria-hidden="true">›</span>}
            <Tile id={id} current={current} cmds={cmds} version={version} />
          </React.Fragment>
        ))}
      </div>
      <span className="tt-name">{unitLabel(chain[0])}</span>
    </div>
  );
}

/**
 * The race's tech tree: worker (or map, for neutrals) on the left, a branch
 * per building that trains something, its units to the right. Buildings that
 * only research, and forms and summons, sit in strips underneath.
 */
export default function TechTreeView({ t, root, current, cmds, version }) {
  if (!t) return null;
  return (
    <div className="tt">
      <div className="tt-main">
        <div className="tt-root">{root}</div>
        <div className="tt-branches">
          {t.rows.map((r) => (
            <div className="tt-row" key={r.building}>
              <Node chain={r.chain} current={current} cmds={cmds} version={version} />
              <span className="tt-link" aria-hidden="true" />
              <div className="tt-kids">
                {r.trains.map((id) => (
                  <Tile key={id} id={id} current={current} cmds={cmds} version={version} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      {t.support.length > 0 && (
        <div className="tt-strip">
          <span className="hk-label">{t.worker ? "Also builds" : "Shops"}</span>
          <div className="hk-tiles">
            {t.support.map((id) => <Tile key={id} id={id} current={current} cmds={cmds} version={version} />)}
          </div>
        </div>
      )}
      {t.others.length > 0 && (
        <div className="tt-strip">
          <span className="hk-label">Forms and summons</span>
          <div className="hk-tiles">
            {t.others.map((id) => <Tile key={id} id={id} current={current} cmds={cmds} version={version} />)}
          </div>
        </div>
      )}
    </div>
  );
}
