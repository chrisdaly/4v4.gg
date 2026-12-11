import React from "react";
import { buttonKey, iconUrl } from "../../lib/hotkeys/model";

// Esc always sits where ` does, so the board keeps one shape whether or not
// the card binds it
const ROWS = [["ESC", ..."1234567890"], [..."QWERTYUIOP"], [..."ASDFGHJKL"], [..."ZXCVBNM"]];
// stagger like a real keyboard, in key widths
const OFFSETS = [0, 1.5, 1.75, 2.25];
const ON_BOARD = new Set(ROWS.flat());

/**
 * The keys one command card uses, on a keyboard. Hovering a key lights its
 * buttons in the card and the other way round (hotKey / onHot).
 */
export default function KeyboardMap({ cmds, lay, conflicts, card, unitId, hotKey, onHot, onPick }) {
  const bound = new Map();
  for (const cell of lay.cells[card]) {
    const { key } = buttonKey(cmds, cell, card);
    if (!key) continue;
    const k = key.toUpperCase();
    if (!bound.has(k)) bound.set(k, []);
    bound.get(k).push(cell);
  }
  const clash = (cells) => cells.some((c) => conflicts[card].has(c.key) || conflicts[card].has(c.id));
  const extra = [...bound.keys()].filter((k) => !ON_BOARD.has(k));

  const renderKey = (k) => {
    const cells = bound.get(k) || [];
    const cls = [
      "hk-kb-key",
      cells.length && "is-bound",
      cells.length && clash(cells) && "is-clash",
      hotKey === k && "is-hot",
    ].filter(Boolean).join(" ");
    return (
      <button
        key={k}
        type="button"
        className={cls}
        onMouseEnter={() => onHot(cells.length ? k : null)}
        onMouseLeave={() => onHot(null)}
        onClick={() => cells[0] && onPick(cells[0])}
        title={cells.map((c) => c.name).join(", ") || undefined}
        tabIndex={cells.length ? 0 : -1}
      >
        <span className="hk-kb-cap">{k}</span>
        <span className="hk-kb-icons">
          {cells.slice(0, 2).map((c) => (
            <img key={c.key} src={iconUrl(c.id, card, unitId)} alt="" />
          ))}
        </span>
      </button>
    );
  };

  return (
    <div className="hk-kb">
      {ROWS.map((row, i) => (
        <div key={i} className="hk-kb-row" style={{ paddingLeft: `calc(${OFFSETS[i]} * var(--hk-kb-key))` }}>
          {row.map(renderKey)}
        </div>
      ))}
      {extra.length > 0 && <div className="hk-kb-row hk-kb-extra">{extra.map(renderKey)}</div>}
    </div>
  );
}
