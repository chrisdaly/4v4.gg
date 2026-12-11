import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useHistory, useLocation } from "react-router-dom";
import { PageLayout, PageHero } from "../components/PageLayout";
import { Button, Select } from "../components/ui";
import PeonLoader from "../components/PeonLoader";
import {
  data, Commands, parseKeys, serializeKeys, layout, conflictsFor, hasConflict,
  buttonKey, hotkeyFields, editHotkey, resetCommand, moveButton, tipLines,
  tipToText, textToTip, TIP_TYPES, iconUrl, unitLabel, searchUnits,
  unitsWithCommand, raceOf, keySymbol, getCommands, DEFAULT_OPTIONS,
  applyGrid, GRID_LAYOUTS, STANDARD, RESEARCH, BUILD, COLS, ROWS,
} from "../lib/hotkeys/model";
import KeyboardMap from "../components/hotkeys/KeyboardMap";
import RaceOverview from "../components/hotkeys/RaceOverview";
import { tree, neutralGroups, mapsFor, poolSize } from "../lib/hotkeys/pool";
import "../styles/pages/Hotkeys.css";

const STORAGE_KEY = "4v4gg-hotkeys";
const DEFAULT_UNIT = "hpea";
const PRESETS = [
  { file: "grid-en.txt", label: "Grid" },
  { file: "qweas.txt", label: "QWEAS" },
  { file: "qweaz-en.txt", label: "QWEAZ" },
  { file: "heroes.txt", label: "Hero abilities on QWER" },
];
const RACES = [
  { id: "human", label: "Human" },
  { id: "orc", label: "Orc" },
  { id: "undead", label: "Undead" },
  { id: "nightelf", label: "Night Elf" },
  { id: "neutral", label: "Neutral" },
];
const CARD_TITLES = { [STANDARD]: null, [RESEARCH]: "Hero abilities", [BUILD]: "Build" };
const FIELD_LABELS = {
  Hotkey: "Hotkey",
  Unhotkey: "Off-state key",
  Researchhotkey: "Learn key",
  Tip: "Tooltip",
  Untip: "Off-state tooltip",
  Researchtip: "Learn tooltip",
  Revivetip: "Revive tooltip",
  Awakentip: "Awaken tooltip",
};

function loadStored() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveStored(value) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* private mode: edits still work for this visit */
  }
}

function fetchPreset(file) {
  return fetch(`/hotkeys/presets/${file}`).then((r) => {
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r.text();
  });
}

/* ------------------------------------------------------------------ */

function UnitTree({ items, current, cmds, version, depth = 0 }) {
  return (
    <ul className={depth ? "hk-tree-sub" : "hk-tree"}>
      {items.map((item, i) => (
        <li key={item.id || `${item.label}-${i}`}>
          {item.id ? (
            <a
              href={`#${item.id}`}
              className={[
                "hk-unit-link",
                item.id === current && "is-current",
                item.nocmds && "is-empty",
              ].filter(Boolean).join(" ")}
            >
              {depth > 0 && <img src={iconUrl(item.id)} alt="" />}
              <span>{item.label}</span>
              <UnitFlags id={item.id} cmds={cmds} version={version} />
            </a>
          ) : (
            <span className={depth ? "hk-tree-label" : "hk-tree-group"}>{item.label}</span>
          )}
          {item.children && (
            <UnitTree items={item.children} current={current} cmds={cmds} version={version} depth={depth + 1} />
          )}
        </li>
      ))}
    </ul>
  );
}

const UnitFlags = React.memo(function UnitFlags({ id, cmds }) {
  if (!cmds) return null;
  return hasConflict(cmds, id) ? <span className="hk-flag-conflict" title="Hotkey conflict" /> : null;
});

function CommandCard({ n, lay, cmds, conflicts, selected, onSelect, onMove, unitId, hotKey, onHot }) {
  const [over, setOver] = useState(null);
  const byKey = new Map(lay.cells[n].map((c) => [c.key, c]));
  const rows = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const key = lay.grid[n][y][x];
      const cell = key ? byKey.get(key) : null;
      const isOver = over === `${x},${y}`;
      const dropProps = {
        onDragOver: (e) => { e.preventDefault(); setOver(`${x},${y}`); },
        onDragLeave: () => setOver(null),
        onDrop: (e) => {
          e.preventDefault();
          setOver(null);
          const from = e.dataTransfer.getData("text/x-hk");
          const [fromCard, fromKey] = from.split(":");
          if (Number(fromCard) === n && fromKey) onMove(n, fromKey, key || null, x, y);
        },
      };
      if (!cell) {
        rows.push(<div key={`${x}-${y}`} className={`hk-slot${isOver ? " is-over" : ""}`} {...dropProps} />);
        continue;
      }
      const { key: label, passive } = buttonKey(cmds, cell, n);
      const isSel = selected && selected.card === n && selected.key === cell.key;
      const clash = conflicts[n].has(cell.key) || conflicts[n].has(cell.id);
      rows.push(
        <button
          key={`${x}-${y}`}
          type="button"
          draggable
          className={[
            "hk-btn",
            isSel && "is-selected",
            isOver && "is-over",
            cell.displaced && "is-displaced",
            !cell.state && "is-off",
            hotKey && label && label.toUpperCase() === hotKey && "is-hot",
          ].filter(Boolean).join(" ")}
          onMouseEnter={() => onHot?.(label ? label.toUpperCase() : null)}
          onMouseLeave={() => onHot?.(null)}
          title={cell.state ? cell.name : `${cell.name} (off)`}
          onClick={() => onSelect({ card: n, key: cell.key, id: cell.id, state: cell.state })}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-hk", `${n}:${cell.key}`);
            e.dataTransfer.effectAllowed = "move";
          }}
          {...dropProps}
        >
          <img src={iconUrl(cell.id, n, unitId)} alt="" draggable={false} />
          {label && (
            <span className={`hk-key${clash ? " is-clash" : ""}${passive ? " is-passive" : ""}`}>{label}</span>
          )}
        </button>,
      );
    }
  }
  return (
    <div className="hk-card-wrap">
      {CARD_TITLES[n] && <div className="hk-card-title">{CARD_TITLES[n]}</div>}
      <div className="hk-card">{rows}</div>
    </div>
  );
}

function Tooltip({ tip }) {
  return (
    <div className="hk-tip">
      {tipLines(tip).map((runs, i) => (
        <div key={i}>
          {runs.map((r, j) => (
            <span key={j} style={r.color ? { color: r.color } : undefined}>{r.text}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

function TipField({ type, tip, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  return (
    <div className="hk-field">
      <div className="hk-field-head">
        <span className="hk-label">{FIELD_LABELS[type]}</span>
        {!editing && (
          <button type="button" className="hk-link" onClick={() => { setText(tipToText(tip)); setEditing(true); }}>
            edit
          </button>
        )}
      </div>
      {editing ? (
        <>
          <textarea
            className="hk-tip-edit"
            value={text}
            rows={Math.max(2, text.split("\n").length)}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          <div className="hk-tip-help">One line per level. *Q* marks the key in gold, ^text^ is a blue hint.</div>
          <div className="hk-row">
            <Button $secondary type="button" onClick={() => { const t = textToTip(text); if (t) onSave(t); setEditing(false); }}>
              Save
            </Button>
            <Button $ghost type="button" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </>
      ) : (
        <Tooltip tip={tip} />
      )}
    </div>
  );
}

function KeyBox({ symbol, onKey, autoFocus }) {
  const ref = useRef(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  return (
    <button
      ref={ref}
      type="button"
      className="hk-keybox"
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey || e.metaKey || e.key === "Tab") return;
        e.preventDefault();
        onKey(e.keyCode);
      }}
      title="Focus and press a key"
    >
      {symbol || "-"}
    </button>
  );
}

function CommandPanel({ cmds, unitId, selected, options, onChange, onClose }) {
  const id = selected.id;
  let owner = data.units[unitId];
  if (selected.card === BUILD && owner.build) owner = data.units[owner.build];
  const name = getCommands(owner).get(id) || id;
  const fields = hotkeyFields(cmds, id, owner);
  const [usedBy, setUsedBy] = useState(null);
  useEffect(() => setUsedBy(null), [id]);

  // first field to take keys: Researchhotkey on the hero card or for passives
  let focusType = "Hotkey";
  if (selected.card === STANDARD) {
    if (!fields.some((f) => f.type === "Hotkey")) focusType = "Researchhotkey";
    else if (!selected.state && fields.some((f) => f.type === "Unhotkey")) focusType = "Unhotkey";
  } else if (selected.card === RESEARCH && fields.some((f) => f.type === "Researchhotkey") && id !== "cmdcancel") {
    focusType = "Researchhotkey";
  }

  return (
    <aside className="hk-panel">
      <div className="hk-panel-head">
        <img src={iconUrl(id, selected.card, unitId)} alt="" />
        <div>
          <div className="hk-panel-name">{name}</div>
          <div className="hk-panel-id">{id}</div>
        </div>
        <button type="button" className="hk-close" onClick={onClose} aria-label="Close">×</button>
      </div>

      {fields.length === 0 && <p className="hk-muted">No hotkey for this command.</p>}
      {fields.map(({ type, keys }) => (
        <div className="hk-field" key={type}>
          <span className="hk-label">{FIELD_LABELS[type]}</span>
          <div className="hk-row">
            {keys.map((k, i) => (
              <KeyBox
                key={`${id}-${type}-${i}`}
                symbol={keySymbol(k)}
                autoFocus={type === focusType && i === 0}
                onKey={(code) => {
                  if (editHotkey(cmds, id, owner, type, i, code, options)) onChange();
                }}
              />
            ))}
          </div>
        </div>
      ))}
      {fields.length > 0 && (
        <p className="hk-muted hk-small">
          Click a box and press a key.
          {options.spiritLink && fields.length > 1 && " Linked: one press sets every field."}
        </p>
      )}

      {TIP_TYPES.map((type) => {
        const tip = cmds.get(id, type, owner);
        if (!tip) return null;
        return (
          <TipField
            key={`${id}-${type}`}
            type={type}
            tip={tip}
            onSave={(t) => { cmds.set(id, type, owner, t); onChange(); }}
          />
        );
      })}

      <div className="hk-row hk-panel-actions">
        {!id.startsWith("cmd") && (
          <Button $pill type="button" onClick={() => setUsedBy(usedBy ? null : unitsWithCommand(id))}>
            {usedBy ? "Hide units" : "Units with this"}
          </Button>
        )}
        {cmds.isChanged(id) && (
          <Button $pill type="button" onClick={() => { resetCommand(cmds, id); onChange(); }}>
            Reset to default
          </Button>
        )}
      </div>
      {usedBy && (
        <ul className="hk-usedby">
          {usedBy.map((u) => (
            <li key={u}>
              <a href={`#${u}`}><img src={iconUrl(u)} alt="" loading="lazy" />{unitLabel(u)}</a>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // portal: the themed page box uses backdrop-filter, which would trap a fixed overlay inside it
  return createPortal(
    <div className="hk-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hk-modal" role="dialog" aria-label={title}>
        <div className="hk-modal-head">
          <h2>{title}</h2>
          <button type="button" className="hk-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function ImportModal({ onLoad, onReset, onClose }) {
  const [text, setText] = useState("");
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);
  const readFile = (file) => file && file.text().then(setText);
  return (
    <Modal title="Load hotkeys" onClose={onClose}>
      <div className="hk-row hk-wrap">
        {PRESETS.map((p) => (
          <Button key={p.file} $pill type="button" onClick={() => fetchPreset(p.file).then(setText)}>
            {p.label}
          </Button>
        ))}
      </div>
      <div
        className={`hk-drop${drag ? " is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); readFile(e.dataTransfer.files[0]); }}
        onClick={() => fileRef.current?.click()}
      >
        Drop your CustomKeys.txt here, or click to pick it
        <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={(e) => readFile(e.target.files[0])} />
      </div>
      <textarea
        className="hk-textarea"
        placeholder="...or paste it here"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
      />
      <div className="hk-row hk-spread">
        <Button $ghost type="button" onClick={onReset}>Reset everything to default</Button>
        <Button $primary type="button" disabled={!text.trim()} onClick={() => onLoad(text)}>Load</Button>
      </div>
    </Modal>
  );
}

function ExportModal({ text, onClose }) {
  const [copied, setCopied] = useState(false);
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "CustomKeys.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Modal title="Save CustomKeys.txt" onClose={onClose}>
      <textarea className="hk-textarea" value={text} readOnly rows={10} />
      <div className="hk-row">
        <Button $primary type="button" onClick={download}>Download</Button>
        <Button
          $secondary
          type="button"
          onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <div className="hk-install">
        <p>Put the file in the <code>CustomKeyBindings</code> folder of your Warcraft III profile:</p>
        <ul>
          <li>Windows: <code>%userprofile%\Documents\Warcraft III\CustomKeyBindings</code></li>
          <li>Mac: <code>~/Library/Application Support/Blizzard/Warcraft III/CustomKeyBindings</code></li>
        </ul>
        <p>Then in game: Options, Input, set Preset Keybindings to Custom.</p>
      </div>
    </Modal>
  );
}

function GridModal({ onApply, onClose }) {
  const [layoutId, setLayoutId] = useState("qwerty");
  const rows = GRID_LAYOUTS[layoutId].rows;
  return (
    <Modal title="Grid every key" onClose={onClose}>
      <p className="hk-muted">
        Every button gets the key under its slot on the card, for every unit at once. Learn keys follow the hero
        abilities card. Edits you made to those keys are replaced; positions stay as they are.
      </p>
      <div className="hk-row">
        {Object.entries(GRID_LAYOUTS).map(([id, g]) => (
          <Button key={id} $pill type="button" data-active={layoutId === id} onClick={() => setLayoutId(id)}>
            {g.label}
          </Button>
        ))}
      </div>
      <div className="hk-grid-preview">
        {rows.join("").split("").map((k, i) => <span key={i}>{k}</span>)}
      </div>
      <div className="hk-row hk-spread">
        <Button $ghost type="button" onClick={onClose}>Cancel</Button>
        <Button $primary type="button" onClick={() => onApply(rows)}>Apply grid</Button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

export default function Hotkeys() {
  const location = useLocation();
  const history = useHistory();
  const cmdsRef = useRef(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState(null);
  const [options, setOptions] = useState(() => ({ ...DEFAULT_OPTIONS, ...(loadStored().options || {}) }));
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [poolOnly, setPoolOnly] = useState(true);
  const [showCampaign, setShowCampaign] = useState(false);
  const [modal, setModal] = useState(null);
  const [view, setView] = useState("editor");
  const [hotKey, setHotKey] = useState(null);
  const [kbCard, setKbCard] = useState(STANDARD);

  const hashUnit = location.hash.replace("#", "");
  const unitId = data.units[hashUnit] ? hashUnit : DEFAULT_UNIT;
  const unit = data.units[unitId];
  const [race, setRace] = useState(() => raceOf(unitId) || "human");

  useEffect(() => {
    let live = true;
    fetchPreset("default.txt")
      .then((text) => {
        if (!live) return;
        cmdsRef.current = new Commands(parseKeys(text), loadStored().list || {});
        setVersion((v) => v + 1);
      })
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, []);

  // follow the unit's race when it changes by link or search
  useEffect(() => {
    const r = raceOf(unitId);
    if (r) setRace(r);
    setSelected(null);
    setKbCard(STANDARD);
    setHotKey(null);
  }, [unitId]);

  const select = (sel) => {
    setSelected(sel);
    setKbCard(sel.card);
  };

  const cmds = cmdsRef.current;

  const changed = useCallback(() => {
    saveStored({ list: cmdsRef.current.list, options });
    setVersion((v) => v + 1);
  }, [options]);

  useEffect(() => {
    if (cmdsRef.current) saveStored({ list: cmdsRef.current.list, options });
  }, [options]);

  const lay = useMemo(() => (cmds ? layout(cmds, unitId) : null), [cmds, unitId, version]);
  const conflicts = useMemo(() => (cmds ? conflictsFor(cmds, unitId) : null), [cmds, unitId, version]);

  const groups = useMemo(() => {
    if (race === "neutral") return neutralGroups(poolOnly);
    return tree[race].filter((g) => showCampaign || g.heading !== "Campaign");
  }, [race, poolOnly, showCampaign]);

  const results = useMemo(() => searchUnits(query).slice(0, 40), [query]);

  const goTo = (id) => {
    history.push({ pathname: location.pathname, search: location.search, hash: id });
    setQuery("");
  };

  const onMove = (n, from, to, x, y) => {
    moveButton(cmds, unitId, n, lay.grid, from, to, x, y);
    changed();
  };

  const changedCount = cmds ? Object.keys(cmds.list).length : 0;
  const unitMaps = unit.race === "neutral" ? mapsFor(unitId) : [];

  return (
    <PageLayout
      maxWidth="1200px"
      header={
        <PageHero
          title="Hotkeys"
          lead="Edit your Warcraft III hotkeys and export a CustomKeys.txt. Neutrals are cut to what the current 4v4 map pool has."
          actions={
            <div className="hk-row">
              <Button $ghost type="button" onClick={() => setModal("import")}>Load</Button>
              <Button $primary type="button" disabled={!cmds} onClick={() => setModal("export")}>
                Save{changedCount ? ` (${changedCount})` : ""}
              </Button>
            </div>
          }
        />
      }
    >
      {error && <p className="hk-muted">Could not load the default hotkeys ({error}).</p>}
      {!cmds && !error && <PeonLoader />}
      {cmds && (
        <div className={`hk-layout${view === "overview" ? " is-wide" : ""}`}>
          <nav className="hk-side">
            <div className="hk-search">
              <input
                className="hk-search-input"
                placeholder="Search any unit"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && results[0]) goTo(results[0]);
                  if (e.key === "Escape") setQuery("");
                }}
              />
              {results.length > 0 && (
                <ul className="hk-results">
                  {results.map((id) => (
                    <li key={id}>
                      <a href={`#${id}`} onClick={() => setQuery("")}>
                        <img src={iconUrl(id)} alt="" loading="lazy" />
                        <span>{unitLabel(id)}</span>
                        <span className="hk-results-race">{raceOf(id)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="hk-races">
              {RACES.map((r) => (
                <Button key={r.id} $pill type="button" data-active={race === r.id} onClick={() => setRace(r.id)}>
                  {r.label}
                </Button>
              ))}
            </div>
            {race === "neutral" ? (
              <label className="hk-toggle">
                <input type="checkbox" checked={!poolOnly} onChange={(e) => setPoolOnly(!e.target.checked)} />
                Show every neutral, not just the {poolSize} pool maps
              </label>
            ) : (
              <label className="hk-toggle">
                <input type="checkbox" checked={showCampaign} onChange={(e) => setShowCampaign(e.target.checked)} />
                Show campaign units
              </label>
            )}
            {groups.map((g, i) => (
              <div key={i} className="hk-group">
                {(g.heading !== "Melee" || g.subheading) && (
                  <div className="hk-group-heading">{g.subheading || g.heading}</div>
                )}
                <UnitTree items={g.items} current={unitId} cmds={cmds} version={version} />
              </div>
            ))}
          </nav>

          <section className="hk-main">
            <div className="hk-row hk-spread hk-toolbar">
              <div className="hk-row">
                <Button $pill type="button" data-active={view === "editor"} onClick={() => setView("editor")}>
                  Editor
                </Button>
                <Button $pill type="button" data-active={view === "overview"} onClick={() => { setView("overview"); setSelected(null); }}>
                  {RACES.find((r) => r.id === race)?.label} overview
                </Button>
              </div>
              <Button $pill type="button" onClick={() => setModal("grid")}>Grid every key</Button>
            </div>

            {view === "overview" ? (
              <RaceOverview
                groups={groups}
                cmds={cmds}
                version={version}
                onOpen={(id) => { setView("editor"); goTo(id); }}
              />
            ) : (
              <>
                <div className={`hk-console hk-theme-${raceOf(unitId) || "neutral"}`}>
                  <header className="hk-unit">
                    <img src={iconUrl(unitId)} alt="" />
                    <div>
                      <h2>{unitLabel(unitId)}</h2>
                      {unitMaps.length > 0 && (
                        <div className="hk-unit-maps">
                          {unitMaps.length === poolSize ? "On every pool map" : `On ${unitMaps.join(", ")}`}
                        </div>
                      )}
                    </div>
                  </header>

                  <div className="hk-cards">
                    {[STANDARD, lay.showResearch && RESEARCH, lay.showBuild && BUILD]
                      .filter((n) => n !== false)
                      .map((n) => (
                        <CommandCard
                          key={n}
                          n={n}
                          {...{ lay, cmds, conflicts, selected, unitId, onMove }}
                          onSelect={select}
                          hotKey={kbCard === n ? hotKey : null}
                          onHot={(k) => { setKbCard(n); setHotKey(k); }}
                        />
                      ))}
                  </div>
                </div>

                <div className="hk-kb-head">
                  <span className="hk-label">Keys used</span>
                  {(lay.showResearch || lay.showBuild) && (
                    <div className="hk-row">
                      {[STANDARD, lay.showResearch && RESEARCH, lay.showBuild && BUILD]
                        .filter((n) => n !== false)
                        .map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`hk-link${kbCard === n ? " is-active" : ""}`}
                            onClick={() => setKbCard(n)}
                          >
                            {CARD_TITLES[n] || "Commands"}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <KeyboardMap
                  cmds={cmds}
                  lay={lay}
                  conflicts={conflicts}
                  card={kbCard}
                  unitId={unitId}
                  hotKey={hotKey}
                  onHot={setHotKey}
                  onPick={(cell) => select({ card: kbCard, key: cell.key, id: cell.id, state: cell.state })}
                />

                <p className="hk-muted hk-small">
                  Click a button to change its key. Drag a button to move it; dropping on another button swaps them.
                  Red keys clash with another button on the same card.
                </p>
              </>
            )}

            <details className="hk-options">
              <summary>Options</summary>
              <label className="hk-toggle">
                <input
                  type="checkbox"
                  checked={options.spiritLink}
                  onChange={(e) => setOptions({ ...options, spiritLink: e.target.checked })}
                />
                Linked keys: one press sets the hotkey, off-state and learn keys together
              </label>
              <label className="hk-toggle">
                <input
                  type="checkbox"
                  checked={options.tooltips}
                  onChange={(e) => setOptions({ ...options, tooltips: e.target.checked })}
                />
                Rewrite tooltips to show the new key
              </label>
              {options.tooltips && (
                <div className="hk-row">
                  <span className="hk-label">Key in tooltip</span>
                  <Select
                    value={options.position}
                    onChange={(e) => setOptions({ ...options, position: e.target.value })}
                  >
                    <option value="end">At the end: Attack (A)</option>
                    <option value="start">At the start: (A) Attack</option>
                  </Select>
                </div>
              )}
            </details>
          </section>

          {selected && view === "editor" && (
            <CommandPanel
              key={`${unitId}-${selected.card}-${selected.key}`}
              cmds={cmds}
              unitId={unitId}
              selected={selected}
              options={options}
              onChange={changed}
              onClose={() => setSelected(null)}
            />
          )}
        </div>
      )}

      {modal === "import" && (
        <ImportModal
          onClose={() => setModal(null)}
          onLoad={(text) => {
            cmdsRef.current = new Commands(cmds.defaults, parseKeys(text));
            setSelected(null);
            changed();
            setModal(null);
          }}
          onReset={() => {
            cmdsRef.current = new Commands(cmds.defaults, {});
            setSelected(null);
            changed();
            setModal(null);
          }}
        />
      )}
      {modal === "grid" && (
        <GridModal
          onClose={() => setModal(null)}
          onApply={(rows) => {
            applyGrid(cmds, rows, options);
            setSelected(null);
            changed();
            setModal(null);
          }}
        />
      )}
      {modal === "export" && <ExportModal text={serializeKeys(cmds.list)} onClose={() => setModal(null)} />}

      <p className="hk-credit">
        Based on the <a href="https://github.com/jcfieldsdev/warcraft3-hotkey-editor">Warcraft III Hotkey Editor</a> by
        J.C. Fields (MIT). Neutral buildings read from W3C&apos;s own map files.
      </p>
    </PageLayout>
  );
}
