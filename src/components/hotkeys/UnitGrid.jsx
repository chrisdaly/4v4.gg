import React from "react";
import { hasConflict, iconUrl } from "../../lib/hotkeys/model";

/**
 * A unit list section as icon tiles, like an in-game build menu.
 * Upgrades (Keep, Castle) follow their parent; a sub-group without its own
 * unit (a merc camp, Dragon Roost) gets a small caption above its tiles.
 */
function flatten(items, out = [], parent = null) {
  for (const item of items) {
    let entry = item;
    // a form that shares its parent's icon (Tinker's Engineering Upgrades)
    // gets a level badge so the tiles can be told apart
    if (item.id && parent && iconUrl(item.id) === iconUrl(parent.id)) {
      const n = item.label.match(/(\d+)\s*$/);
      entry = { ...item, badge: n ? n[1] : "+" };
    }
    if (item.id) out.push(entry);
    if (item.children) flatten(item.children, out, item.id ? item : parent);
  }
  return out;
}

const Tile = React.memo(function Tile({ item, current, cmds }) {
  const clash = cmds && hasConflict(cmds, item.id);
  return (
    <a
      href={`#${item.id}`}
      className={`hk-tile${item.id === current ? " is-current" : ""}`}
      data-label={item.label}
      aria-label={item.label}
    >
      <img src={iconUrl(item.id)} alt="" />
      {item.badge && <span className="hk-tile-badge">{item.badge}</span>}
      {clash && <span className="hk-tile-clash" />}
    </a>
  );
});

function Section({ item, current, cmds, version }) {
  // sub-groups: parts with no unit of their own but children
  const parts = [];
  let loose = [];
  for (const child of item.children || []) {
    if (!child.id && child.children) {
      if (loose.length) { parts.push({ items: loose }); loose = []; }
      parts.push({ label: child.label, items: flatten(child.children) });
    } else {
      loose.push(...flatten([child]));
    }
  }
  if (loose.length) parts.push({ items: loose });

  return (
    <div className="hk-section">
      <div className="hk-group-heading">{item.label}</div>
      {parts.map((p, i) => (
        <div key={i} className="hk-section-part">
          {p.label && <div className="hk-tile-caption">{p.label}</div>}
          <div className="hk-tiles">
            {p.items.map((it) => (
              <Tile key={it.id} item={it} current={current} cmds={cmds} version={version} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function UnitGrid({ groups, current, cmds, version }) {
  return groups.map((g, gi) => {
    const title = g.subheading
      ? `${g.heading}: ${g.subheading}`
      : ["Melee", "In the 4v4 pool"].includes(g.heading) ? null : g.heading;
    return (
    <div key={gi} className="hk-group">
      {title && <div className="hk-group-sub">{title}</div>}
      {g.items.map((item, i) =>
        item.id ? (
          <div key={i} className="hk-tiles">
            {flatten([item]).map((it) => (
              <Tile key={it.id} item={it} current={current} cmds={cmds} version={version} />
            ))}
          </div>
        ) : (
          <Section key={i} item={item} current={current} cmds={cmds} version={version} />
        ),
      )}
    </div>
    );
  });
}
