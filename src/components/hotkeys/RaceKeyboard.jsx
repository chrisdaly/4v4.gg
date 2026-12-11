import React, { useMemo, useState } from "react";
import {
  layout, conflictsFor, buttonKey, iconUrl, unitLabel, getCommands, data,
  STANDARD, RESEARCH, BUILD,
} from "../../lib/hotkeys/model";

// Esc always sits where ` does, so the board keeps one shape whether or not
// the card binds it
const ROWS = [["ESC", ..."1234567890"], [..."QWERTYUIOP"], [..."ASDFGHJKL"], [..."ZXCVBNM"]];
const OFFSETS = [0, 1.5, 1.75, 2.25];
const ON_BOARD = new Set(ROWS.flat());

/**
 * Every button of a race on one keyboard. Each key lists the distinct
 * commands bound to it across all the race's units; brighter = busier,
 * red = that key clashes on at least one unit. For spotting outliers once
 * the editing is done: a lone command on a key nothing else uses, a key
 * that carries far more than its neighbours.
 */
export default function RaceKeyboard({ unitIds, cmds, version, onOpen }) {
  const [picked, setPicked] = useState(null);

  const keys = useMemo(() => {
    const out = new Map();
    for (const uid of unitIds) {
      const unit = data.units[uid];
      if (!unit) continue;
      const lay = layout(cmds, uid);
      const conflicts = conflictsFor(cmds, uid);
      for (const n of [STANDARD, RESEARCH, BUILD]) {
        const owner = n === BUILD && unit.build ? data.units[unit.build] : unit;
        for (const cell of lay.cells[n]) {
          const k = buttonKey(cmds, cell, n).key.toUpperCase();
          if (!k) continue;
          if (!out.has(k)) out.set(k, { commands: new Map(), clash: false });
          const entry = out.get(k);
          const name = getCommands(owner).get(cell.id) || cell.id;
          const c = entry.commands.get(cell.key) || { id: cell.id, key: cell.key, card: n, name, units: [] };
          if (!c.units.includes(uid)) c.units.push(uid);
          entry.commands.set(cell.key, c);
          if (conflicts[n].has(cell.key) || conflicts[n].has(cell.id)) {
            entry.clash = true;
            c.clash = true;
          }
        }
      }
    }
    return out;
  }, [unitIds, cmds, version]);

  const max = Math.max(1, ...[...keys.values()].map((v) => v.commands.size));
  const extra = [...keys.keys()].filter((k) => !ON_BOARD.has(k));
  const total = [...keys.values()].reduce((s, v) => s + v.commands.size, 0);
  const sel = picked && keys.get(picked);

  const renderKey = (k) => {
    const entry = keys.get(k);
    const n = entry ? entry.commands.size : 0;
    const heat = n ? 0.05 + (n / max) * 0.33 : 0;
    const cmdsOn = entry ? [...entry.commands.values()] : [];
    return (
      <button
        key={k}
        type="button"
        className={[
          "rk-key",
          n && "is-bound",
          entry?.clash && "is-clash",
          n === 1 && "is-lone",
          picked === k && "is-picked",
        ].filter(Boolean).join(" ")}
        style={n && !entry.clash ? { background: `rgba(252, 219, 51, ${heat.toFixed(2)})` } : undefined}
        onClick={() => setPicked(picked === k ? null : k)}
        disabled={!n}
        aria-label={n ? `${k}: ${n} buttons` : `${k}: unused`}
      >
        <span className="rk-cap">{k}</span>
        {n > 0 && <span className="rk-count">{n}</span>}
        <span className="rk-icons">
          {cmdsOn.slice(0, 3).map((c) => (
            <img key={c.key} src={iconUrl(c.id, c.card, c.units[0])} alt="" />
          ))}
        </span>
      </button>
    );
  };

  return (
    <div className="rk">
      <div className="rk-board">
        <p className="hk-muted hk-small rk-lead">
          {total} buttons on {keys.size} keys. Brighter keys carry more; a dashed key has a single button on it,
          which is where outliers hide. Red keys clash on some unit.
        </p>
        {ROWS.map((row, i) => (
          <div key={i} className="rk-row" style={{ paddingLeft: `calc(${OFFSETS[i]} * var(--rk-key))` }}>
            {row.map(renderKey)}
          </div>
        ))}
        {extra.length > 0 && <div className="rk-row rk-extra">{extra.map(renderKey)}</div>}
      </div>

      <aside className="rk-side" aria-live="polite">
        {sel ? (
          <>
            <div className="rk-side-head">
              <span className="rk-side-key">{picked}</span>
              <span className="hk-label">{sel.commands.size} {sel.commands.size === 1 ? "button" : "buttons"}</span>
            </div>
            <ul className="rk-list">
              {[...sel.commands.values()]
                .sort((a, b) => Number(b.clash) - Number(a.clash) || b.units.length - a.units.length)
                .map((c) => (
                  <li key={c.key}>
                    <button type="button" onClick={() => onOpen(c.units[0], c)}>
                      <img src={iconUrl(c.id, c.card, c.units[0])} alt="" />
                      <span className="rk-list-text">
                        <span className={c.clash ? "rk-clash" : undefined}>{c.name}</span>
                        <span className="rk-units">
                          {c.units.slice(0, 3).map(unitLabel).join(", ")}
                          {c.units.length > 3 ? ` +${c.units.length - 3}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p className="hk-muted hk-small">Pick a key to see every button on it, then open one to edit it below.</p>
        )}
      </aside>
    </div>
  );
}
