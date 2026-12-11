import React from "react";
import { hasConflict, iconUrl, unitLabel } from "../../lib/hotkeys/model";

/**
 * A unit as an icon tile linking to its card. Name on hover, gold outline on
 * the current unit, red dot on a clash. A form that ends in a level number
 * ("Goblin Tinker (Engineering Upgrade 2)") gets that number as a badge,
 * since forms often share their base unit's icon.
 */
export const Tile = React.memo(function Tile({ id, current, cmds }) {
  const label = unitLabel(id);
  const level = label.match(/(\d+)\)$/);
  const clash = cmds && hasConflict(cmds, id);
  return (
    <a
      href={`#${id}`}
      className={`hk-tile${id === current ? " is-current" : ""}`}
      data-label={label}
      aria-label={label}
      aria-current={id === current ? "true" : undefined}
    >
      <img src={iconUrl(id)} alt="" />
      {level && <span className="hk-tile-badge">{level[1]}</span>}
      {clash && <span className="hk-tile-clash" />}
    </a>
  );
});

export default Tile;
