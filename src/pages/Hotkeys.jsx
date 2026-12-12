import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useHistory, useLocation } from "react-router-dom";
import { PageLayout, PageHero } from "../components/PageLayout";
import { Button, Select, RaceIcon } from "../components/ui";
import PeonLoader from "../components/PeonLoader";
import {
  data, Commands, parseKeys, serializeKeys, layout, conflictsFor,
  buttonKey, hotkeyFields, tipLines, editHotkey, resetCommand, moveButton, iconUrl, unitLabel, searchUnits,
  raceOf, keySymbol, DEFAULT_OPTIONS,
  applyGrid, GRID_LAYOUTS, STANDARD, RESEARCH, BUILD, COLS, ROWS,
} from "../lib/hotkeys/model";
import RaceKeyboard from "../components/hotkeys/RaceKeyboard";
import {
  walkSteps, COMMON, COMMON_SET, COMMON_STEP, COMMON_NAMES, commonOwner,
} from "../lib/hotkeys/walk";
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
  { id: "general", label: "General" },
  { id: "human", label: "Human" },
  { id: "orc", label: "Orc" },
  { id: "undead", label: "Undead" },
  { id: "nightelf", label: "Night Elf" },
  { id: "neutral", label: "Neutral" },
];
const CARD_TITLES = { [STANDARD]: null, [RESEARCH]: "Hero abilities", [BUILD]: "Build" };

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

/** Off-state buttons (Back to Work) have their own icon and name. */
const cellIcon = (cell) => (!cell.state && data.icons[cell.key] ? cell.key : cell.id);
function cellName(cmds, cell) {
  if (cell.state) return cell.name;
  const line = tipLines(cmds.get(cell.id, "Untip", cell.owner))[0];
  return line ? line.map((r) => r.text).join("").replace(/\s*\(.*\)\s*$/, "") : cell.name;
}

function CommandCard({ n, lay, cmds, conflicts, selected, onSelect, onMove, unitId, hotKey, onHot, onOpen }) {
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
      // a button that trains, hires or builds a unit can take you to it
      const opens = onOpen && data.units[cell.id] && cell.id !== unitId;
      const isSel = selected && selected.card === n && selected.key === cell.key && (selected.unit || unitId) === unitId;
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
            COMMON_SET.has(cell.id) && "is-common",
            cmds.isChanged(cell.id) && "is-changed",
            clash && "has-clash",
            !cell.state && "is-off",
            // same key on another card is fine (different menu), so only this card lights up
            hotKey && label && hotKey === `${n}:${label.toUpperCase()}` && "is-hot",
          ].filter(Boolean).join(" ")}
          onMouseEnter={() => onHot?.(label ? `${n}:${label.toUpperCase()}` : null)}
          onMouseLeave={() => onHot?.(null)}
          title={COMMON_SET.has(cell.id) ? `${cell.name}: shared, set it in General` : cellName(cmds, cell)}
          onClick={() => onSelect({ card: n, key: cell.key, id: cell.id, state: cell.state, name: cellName(cmds, cell) })}
          onDoubleClick={() => opens && onOpen(cell.id)}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-hk", `${n}:${cell.key}`);
            e.dataTransfer.effectAllowed = "move";
          }}
          {...dropProps}
        >
          <img src={iconUrl(cellIcon(cell), n, unitId)} alt="" draggable={false} />
          {opens && (
            <span
              className="hk-open"
              role="link"
              aria-label={`Go to ${unitLabel(cell.id)}`}
              title={`Go to ${unitLabel(cell.id)}`}
              onClick={(e) => { e.stopPropagation(); onOpen(cell.id); }}
            >
              &#8599;
            </span>
          )}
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

/**
 * No editor to look at: with a button selected, the next key pressed is its
 * new hotkey, and Backspace puts it back to the default. Linked keys (off
 * state, learn key) follow; tooltips follow too (Options).
 */
function KeyCapture({ cmds, unitId, selected, options, onChange, levels = [] }) {
  const id = selected.id;
  let owner = data.units[unitId];
  if (selected.card === BUILD && owner.build) owner = data.units[owner.build];
  const fields = hotkeyFields(cmds, id, owner);

  // which key this button shows: Researchhotkey on the hero card or for passives
  let type = "Hotkey";
  if (selected.card === STANDARD) {
    if (!fields.some((f) => f.type === "Hotkey")) type = "Researchhotkey";
    else if (!selected.state && fields.some((f) => f.type === "Unhotkey")) type = "Unhotkey";
  } else if (selected.card === RESEARCH && fields.some((f) => f.type === "Researchhotkey") && id !== "cmdcancel") {
    type = "Researchhotkey";
  }

  // the same ability on each level of this unit (ansy -> ans1, ans2, ans3)
  const abilityName = (owner.commands || []).find(([c]) => c === id)?.[1];
  const twins = levels.map((v) => {
    const hit = (data.units[v].commands || []).find(([c, n]) => n === abilityName && c !== id);
    return hit && { id: hit[0], owner: data.units[v] };
  }).filter(Boolean);

  const handle = (e) => {
    if (e.key === "Backspace" || e.key === "Delete") {
      let any = false;
      for (const t of [{ id, owner }, ...twins]) {
        if (cmds.isChanged(t.id)) { resetCommand(cmds, t.id); any = true; }
      }
      if (any) onChange();
      return;
    }
    if (!fields.some((f) => f.type === type)) return;
    if (editHotkey(cmds, id, owner, type, 0, e.keyCode, options)) {
      for (const t of twins) {
        if (hotkeyFields(cmds, t.id, t.owner).some((f) => f.type === type)) editHotkey(cmds, t.id, t.owner, type, 0, e.keyCode, options);
      }
      onChange();
    }
  };
  const ref = useRef(handle);
  ref.current = handle;
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (["Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Shift"].includes(e.key)) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      ref.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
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
    <Modal title="Start from the grid" onClose={onClose}>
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


/** Name for a stop: "Lordaeron Summer Mercamp" rather than "Mercenary Camp (Lordaeron Summer)". */
function stopName(id) {
  if (id === COMMON_STEP) return "Every unit";
  const u = data.units[id];
  if (u?.name === "Mercenary Camp" && u.suffix) return `${u.suffix} Mercamp`;
  return unitLabel(id);
}

/** Has a button whose key or position differs from the default (shared commands aside). */
function hasChanges(cmds, unitId) {
  if (unitId === COMMON_STEP) return COMMON.some((id) => cmds.isChanged(id));
  const lay = layout(cmds, unitId);
  return [STANDARD, RESEARCH, BUILD].some((n) =>
    lay.cells[n].some((cell) => !COMMON_SET.has(cell.id) && cmds.isChanged(cell.id)));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const steps0 = (race) => walkSteps(race)[0]?.id;
const lastOf = (race) => walkSteps(race).at(-1)?.id;

/** Has at least one button with a key that is not a shared command. */
function hasOwnKeys(cmds, unitId) {
  const lay = layout(cmds, unitId);
  return [STANDARD, RESEARCH, BUILD].some((n) =>
    lay.cells[n].some((cell) => !COMMON_SET.has(cell.id) && buttonKey(cmds, cell, n).key));
}

/** The path along the top: every stop of the race, chapter by chapter. */
// a chapter longer than this folds to one chip unless you are inside it
const FOLD_AT = 10;

/** The path along the top: every stop of the race, chapter by chapter. */
function WalkPath({ steps, stopId, visited, clashing, changedStops, goTo }) {
  const here = useRef(null);
  useEffect(() => {
    here.current?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [stopId]);
  const groups = [];
  steps.forEach((st, i) => {
    if (i === 0 || steps[i - 1].chapter !== st.chapter) groups.push({ chapter: st.chapter, steps: [] });
    groups[groups.length - 1].steps.push(st);
  });

  const stepButton = (st) => (
    <button
      key={st.id}
      ref={st.id === stopId ? here : undefined}
      type="button"
      className={[
        "wk-step",
        st.id === stopId && "is-here",
        visited.has(st.id) && "is-done",
        clashing.has(st.id) && "is-clash",
        changedStops.has(st.id) && "is-changed",
      ].filter(Boolean).join(" ")}
      onClick={() => goTo(st.id)}
      title={stopName(st.id)}
    >
      <img src={iconUrl(st.id === COMMON_STEP ? "cmdmove" : st.id)} alt="" loading="lazy" />
    </button>
  );

  return (
    <nav className="wk-path" aria-label="Walk">
      {groups.map((g) => {
        const inside = g.steps.some((st) => st.id === stopId);
        const folded = g.steps.length > FOLD_AT && !inside;
        const done = g.steps.filter((st) => visited.has(st.id)).length;
        return (
          <div key={g.chapter} className={`wk-group${g.steps.length > FOLD_AT ? " is-long" : ""}${inside && g.steps.length > FOLD_AT ? " is-wide" : ""}`}>
            <span className="wk-chapter">{g.chapter}</span>
            {folded ? (
              <button
                type="button"
                className={`wk-fold${g.steps.some((st) => clashing.has(st.id)) ? " is-clash" : ""}`}
                onClick={() => goTo(g.steps[0].id)}
                title={`${g.steps.length} stops. Open ${g.chapter.toLowerCase()}`}
              >
                <img src={iconUrl(g.steps[0].id)} alt="" loading="lazy" />
                <span>{done ? `${done} / ${g.steps.length}` : g.steps.length}</span>
              </button>
            ) : (
              <div className="wk-steps">
                {g.steps.some((st) => st.tier) && (
                  <span className="wk-tiers" title="Upgrades of one building">
                    {g.steps.filter((st) => st.tier).map(stepButton)}
                  </span>
                )}
                {g.steps.filter((st) => !st.tier).map(stepButton)}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The "Every unit" stop: commands with one key for the whole game, each in
 * its real Buttonpos. Some share a slot in game because no unit has both
 * (Hero Abilities, Rally, Attack Ground all sit at 3,1), so a later one takes
 * the nearest free slot.
 */
function CommonCard({ cmds, selected, onSelect, clash }) {
  const slots = Array.from({ length: ROWS * COLS }, () => null);
  for (const id of COMMON) {
    const owner = data.units[commonOwner(id)];
    const [x, y] = (cmds.get(id, "Buttonpos", owner) || "0,0").split(",").map(Number);
    const fx = Math.min(COLS - 1, x);
    const fy = Math.min(ROWS - 1, y);
    let i = fy * COLS + fx;
    if (slots[i]) {
      const free = slots.map((c, j) => (c ? null : j)).filter((j) => j !== null);
      const dist = (j) => Math.abs((j % COLS) - fx) + 1.5 * Math.abs(Math.floor(j / COLS) - fy);
      i = free.sort((a, b) => dist(a) - dist(b))[0];
    }
    slots[i] = { id, key: keySymbol(cmds.get(id, "Hotkey", owner).split(",")[0]) };
  }
  return (
    <div className="hk-card">
      {slots.map((c, i) => (c ? (
        <button
          key={c.id}
          type="button"
          className={`hk-btn${selected?.id === c.id ? " is-selected" : ""}${cmds.isChanged(c.id) ? " is-changed" : ""}`}
          title={clash.has(c.id) ? `${COMMON_NAMES[c.id]}: clashes on ${clash.get(c.id)}` : COMMON_NAMES[c.id] || c.id}
          onClick={() => onSelect({ card: STANDARD, key: c.id, id: c.id, state: true, name: COMMON_NAMES[c.id] })}
        >
          <img src={iconUrl(c.id, STANDARD, commonOwner(c.id))} alt="" />
          {c.key && <span className={`hk-key${clash.has(c.id) ? " is-clash" : ""}`}>{c.key}</span>}
        </button>
      ) : <div key={i} className="hk-slot" />))}
    </div>
  );
}

/** One unit at a time, in build order: who, their card, and what's on it. */
function Walk(p) {
  const { commonClash, steps, stopId, step, prev, next, visited, clashing, goTo, isCommon, cmds, options } = p;
  const { lay, conflicts, cards, selected, select, onMove, unitId, hotKey, setHotKey, changed } = p;

  const formCards = isCommon ? [] : (step?.forms || []).map((id) => ({
    id, lay: layout(cmds, id), conflicts: conflictsFor(cmds, id),
  }));
  const clashCount = [p.clashCount, ...formCards.map((f) => f.conflicts.reduce((n, set) => n + set.size, 0))]
    .reduce((a, b) => a + b, 0);

  const nav = (st, dir) => st && (
    <button type="button" className={`wk-nav wk-${dir}`} onClick={() => goTo(st.id)}>
      {dir === "prev" && <span className="wk-arrow">&larr;</span>}
      {st.back && <span className="hk-muted">Back to</span>}
      <img src={iconUrl(st.id === COMMON_STEP ? "cmdmove" : st.id)} alt="" />
      <span>{stopName(st.id)}</span>
      {dir === "next" && <span className="wk-arrow">&rarr;</span>}
    </button>
  );

  return (
    <section className="wk" aria-label="Walk">
      <WalkPath steps={steps} stopId={stopId} visited={visited} clashing={clashing} changedStops={p.changedStops} goTo={goTo} />

      <div className="wk-focus">
        <div className="wk-who">
          <img className="wk-portrait" src={iconUrl(isCommon ? "cmdmove" : unitId)} alt="" />
          {/* a unit shown with its other forms or levels goes by its plain name */}
          {(() => {
            const name = isCommon ? "Every unit" : formCards.length || step?.levels?.length ? data.units[unitId].name : stopName(unitId);
            return <h2 className={name.length > 18 ? "is-long" : undefined}>{name}</h2>;
          })()}
          {/* one quiet line, always there so nothing shifts: a clash if there is
              one, otherwise a note when keys carry across levels */}
          <span className="wk-status">
            {(isCommon ? commonClash.size : clashCount) > 0 ? (
              <span className="hud-bad">{plural(isCommon ? commonClash.size : clashCount, "button")} clash</span>
            ) : step?.levels?.length > 0 ? (
              <span className="hk-muted">Keys carry to all {step.levels.length + 1} levels</span>
            ) : null}
          </span>
        </div>

        <div className="wk-main">
          <div className={`wk-cards${!isCommon && cards.length > 1 ? " has-2" : ""}`}>
            {isCommon ? (
              <div className="wk-card">
                <span className="hk-label">Commands</span>
                <CommonCard cmds={cmds} selected={selected} onSelect={select} clash={commonClash} />
              </div>
            ) : (
              <>
                {cards.map((n) => (
                  // every card the unit has, side by side, like opening each in game
                  <div className="wk-card" key={n}>
                    <span className="hk-label">
                      {CARD_TITLES[n] || (formCards.length && data.units[unitId].suffix) || "Commands"}
                    </span>
                    <CommandCard
                      n={n}
                      {...{ lay, cmds, conflicts, selected, unitId, onMove }}
                      onSelect={(sel) => select({ ...sel, unit: unitId })}
                      onOpen={goTo}
                      hotKey={hotKey}
                      onHot={setHotKey}
                    />
                  </div>
                ))}
                {formCards.map((f) => (
                  // the unit in its other form (Bear Form) keeps its own keys
                  <div className="wk-card" key={f.id}>
                    <span className="hk-label">{data.units[f.id].suffix || unitLabel(f.id)}</span>
                    <CommandCard
                      n={STANDARD}
                      lay={f.lay}
                      cmds={cmds}
                      conflicts={f.conflicts}
                      selected={selected}
                      unitId={f.id}
                      onMove={(n, from, to, x, y) => { moveButton(cmds, f.id, n, f.lay.grid, from, to, x, y); changed(); }}
                      onSelect={(sel) => select({ ...sel, unit: f.id })}
                      onOpen={goTo}
                      hotKey={hotKey}
                      onHot={setHotKey}
                    />
                  </div>
                ))}
              </>
            )}
          </div>
          <p className={`wk-hint${selected ? " is-live" : ""}`} aria-live="polite">
            {selected ? (
              <>Press a key for <strong>{selected.name || COMMON_NAMES[selected.id] || selected.id}</strong>
                <span className="hk-muted"> &middot; Backspace resets &middot; Esc cancels</span></>
            ) : (
              <span className="hk-muted">Click a button, then press a key</span>
            )}
          </p>
          {selected && (
            <KeyCapture
              key={`${selected.unit || unitId}-${selected.card}-${selected.key}`}
              cmds={cmds}
              unitId={isCommon ? unitId : selected.unit || unitId}
              levels={!isCommon && (selected.unit || unitId) === unitId ? step?.levels || [] : []}
              selected={selected}
              options={options}
              onChange={changed}
            />
          )}
        </div>
      </div>

      <div className="wk-foot">
        {nav(prev, "prev") || <span />}
        {nav(next, "next")}
      </div>
    </section>
  );
}

export default function Hotkeys() {
  const location = useLocation();
  const history = useHistory();
  const cmdsRef = useRef(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState(null);
  const [options, setOptions] = useState(() => ({ ...DEFAULT_OPTIONS, ...(loadStored().options || {}) }));
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(null);
  const [view, setView] = useState("walk");
  const [hotKey, setHotKey] = useState(null);
  const [visited, setVisited] = useState(() => new Set());
  // the unit a shared command was clicked on, so General can lead back to it
  const [cameFrom, setCameFrom] = useState(null);

  const hashUnit = location.hash.replace("#", "");
  const isCommon = hashUnit === COMMON_STEP;
  // on the shared-commands stop, read the cards of a unit that has them all
  const stopId = isCommon ? COMMON_STEP : data.units[hashUnit] ? hashUnit : DEFAULT_UNIT;
  const unitId = isCommon ? commonOwner(selected?.id) : stopId;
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

  // follow the unit's race when it changes by link, search or the keyboard view
  useEffect(() => {
    const r = stopId === COMMON_STEP ? "general" : raceOf(stopId);
    if (r) setRace(r);
    setSelected(null);
    setHotKey(null);
    setVisited((v) => (v.has(stopId) ? v : new Set(v).add(stopId)));
    if (stopId !== COMMON_STEP) setCameFrom(null);
  }, [stopId]);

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
  // stops with nothing of their own to set (Farm, Cannon Tower) are skipped
  const steps = useMemo(() => {
    const kept = cmds ? walkSteps(race).filter((st) => st.id === COMMON_STEP || hasOwnKeys(cmds, st.id)) : walkSteps(race);
    // renumber "Barracks, 2 of 4" after the skips
    return kept.map((st) => {
      const chapter = kept.filter((o) => o.chapter === st.chapter);
      return { ...st, index: chapter.indexOf(st) + 1, of: chapter.length };
    });
  }, [cmds, race]);
  const raceUnits = useMemo(() => steps.map((st) => st.id).filter((id) => data.units[id]), [steps]);
  const pos = steps.findIndex((st) => st.id === stopId);
  const step = steps[pos];
  // the walk runs General, Human, Orc, Undead, Night Elf, Neutral, end to end
  const order = RACES.map((r) => r.id);
  const raceAt = (i) => order[(i + order.length) % order.length];
  const back = isCommon && cameFrom ? { id: cameFrom, back: true } : null;
  const prev = back || (pos > 0 ? steps[pos - 1] : { id: lastOf(raceAt(order.indexOf(race) - 1)) });
  const next = pos >= 0 && pos < steps.length - 1 ? steps[pos + 1] : { id: steps0(raceAt(order.indexOf(race) + 1)) };
  // a shared key clashes when some unit, of any race, has both buttons on one card;
  // the same pass notes which races have a clash anywhere, for the race tabs
  const { commonClash, raceClash } = useMemo(() => {
    const common = new Map();
    const races = {};
    if (!cmds) return { commonClash: common, raceClash: races };
    for (const r of ["human", "orc", "undead", "nightelf", "neutral"]) {
      races[r] = new Set();
      for (const st of walkSteps(r)) {
        const uid = st.id;
        if (!data.units[uid]) continue;
        const c = conflictsFor(cmds, uid);
        if (c.some((set) => set.size)) races[r].add(uid);
        for (const id of COMMON) {
          if (!common.has(id) && c.some((set) => set.has(id))) common.set(id, unitLabel(uid));
        }
      }
    }
    return { commonClash: common, raceClash: races };
  }, [cmds, version]);
  const clashing = useMemo(() => {
    const out = new Set(raceClash[race] || []);
    if (commonClash.size) out.add(COMMON_STEP);
    return out;
  }, [raceClash, commonClash, race]);
  const changedStops = useMemo(
    () => new Set(cmds ? steps.filter((st) => hasChanges(cmds, st.id)).map((st) => st.id) : []),
    [cmds, steps, version],
  );
  // stops per race (after skipping keyless ones), for "12 / 27" on the tabs
  const raceStops = useMemo(() => Object.fromEntries(RACES.map((r) => [
    r.id, cmds ? walkSteps(r.id).filter((st) => st.id === COMMON_STEP || hasOwnKeys(cmds, st.id)).map((st) => st.id) : [],
  ])), [cmds]);
  const results = useMemo(() => searchUnits(query).slice(0, 40), [query]);

  const goTo = (id) => {
    history.push({ pathname: location.pathname, search: location.search, hash: id });
    setQuery("");
  };
  const select = (sel) => {
    // a shared command belongs to the "Every unit" stop, not to this unit
    if (!isCommon && COMMON_SET.has(sel.id)) {
      goTo(COMMON_STEP);
      setCameFrom(stopId);
      setTimeout(() => setSelected({ card: STANDARD, key: sel.id, id: sel.id, state: true, name: COMMON_NAMES[sel.id] }), 0);
      return;
    }
    setSelected(sel);
  };

  // arrows walk; a key box swallows its own presses (preventDefault)
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight" && next) { e.preventDefault(); goTo(next.id); }
      if (e.key === "ArrowLeft" && prev) { e.preventDefault(); goTo(prev.id); }
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const onMove = (n, from, to, x, y) => {
    moveButton(cmds, unitId, n, lay.grid, from, to, x, y);
    changed();
  };

  const changedCount = cmds ? Object.keys(cmds.list).length : 0;
  // the learn card only matters when learn keys can differ from cast keys
  const cards = lay
    ? [STANDARD, lay.showResearch && !options.spiritLink && RESEARCH, lay.showBuild && BUILD].filter((n) => n !== false)
    : [];
  const clashCount = conflicts ? cards.reduce((s, n) => s + conflicts[n].size, 0) : 0;

  return (
    <PageLayout
      maxWidth="1440px"
      className="hk-page"
      header={
        <PageHero title="Hotkeys" />
      }
    >
      {error && <p className="hk-muted">Could not load the default hotkeys ({error}).</p>}
      {!cmds && !error && <PeonLoader />}
      {cmds && (
        <div className="hud">
          <div className="hud-bar">
            <div className="hk-races" role="tablist" aria-label="Race">
              {RACES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={race === r.id}
                  className={`hk-race${race === r.id ? " is-active" : ""}`}
                  onClick={() => {
                    setRace(r.id);
                    goTo(steps0(r.id));
                    if (r.id === "general") setView("walk");
                  }}
                  title={r.label}
                >
                  {r.id === "neutral" || r.id === "general"
                    ? <img src={iconUrl(r.id === "neutral" ? "ntav" : "cmdmove")} alt="" />
                    : <RaceIcon race={r.id} />}
                  {(r.id === "general" ? commonClash.size > 0 : raceClash[r.id]?.size > 0) && (
                    <span className="hk-race-dot" aria-label="has clashes" />
                  )}
                  <span>{r.label}</span>
                  {r.id !== "general" && (() => {
                    const ids = raceStops[r.id] || [];
                    const seen = ids.filter((id) => visited.has(id)).length;
                    return <span className="hk-race-count">{seen ? `${seen} / ${ids.length}` : ids.length}</span>;
                  })()}
                </button>
              ))}
            </div>
            <div className="hk-row">
              <Button $pill type="button" data-active={view === "walk"} onClick={() => setView("walk")}>Walk</Button>
              <Button $pill type="button" data-active={view === "keyboard"} disabled={race === "general"} onClick={() => setView("keyboard")}>Keyboard</Button>
            </div>
            <div className="hk-search hud-search">
              <input
                className="hk-search-input"
                placeholder="Search any unit"
                aria-label="Search any unit"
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
            <div className="hk-row hud-tools">
              <details className="hud-options">
                <summary aria-label="More">More</summary>
                <div
                  className="hud-options-pop"
                  onClick={(e) => { if (e.target.closest("button")) e.currentTarget.closest("details").open = false; }}
                >
                  <div className="hk-row">
                    <span className="hk-label">Start from</span>
                    <Button $pill type="button" onClick={() => setModal("default")}>Default</Button>
                    <Button $pill type="button" onClick={() => setModal("grid")}>Grid</Button>
                  </div>
                  <Button $pill type="button" onClick={() => setModal("import")}>Load a CustomKeys.txt</Button>
                  <label className="hk-toggle">
                    <input
                      type="checkbox"
                      checked={options.spiritLink}
                      onChange={(e) => setOptions({ ...options, spiritLink: e.target.checked })}
                    />
                    Linked keys: one press sets the hotkey, off-state and learn keys together.
                    Turn off to give hero spells a separate learn key.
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
                </div>
              </details>
              <Button $primary type="button" onClick={() => setModal("export")}>
                Save{changedCount ? ` (${changedCount})` : ""}
              </Button>
            </div>
          </div>

          {view === "walk" ? (
            <Walk
              {...{ changedStops, commonClash, steps, stopId, step, prev, next, visited, clashing, goTo, isCommon, cmds, version, options }}
              {...{ lay, conflicts, cards, selected, setSelected, select, onMove, unitId, hotKey, setHotKey, clashCount, changed }}
            />
          ) : (
            <section className="hud-field" aria-label="Keyboard">
              <RaceKeyboard
                unitIds={raceUnits}
                cmds={cmds}
                version={version}
                onOpen={(uid, c) => {
                  setView("walk");
                  goTo(uid);
                  // the stop effect clears selection; select after it runs
                  setTimeout(() => select({ card: c.card, key: c.key, id: c.id, state: !c.key.endsWith("_") }), 0);
                }}
              />
            </section>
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
      {modal === "default" && (
        <Modal title="Start from the defaults" onClose={() => setModal(null)}>
          <p className="hk-muted">
            Every key and button goes back to Blizzard&apos;s defaults.
            {changedCount > 0 && ` Your ${changedCount} ${changedCount === 1 ? "change is" : "changes are"} dropped.`}
          </p>
          <div className="hk-row hk-spread">
            <Button $ghost type="button" onClick={() => setModal(null)}>Cancel</Button>
            <Button
              $primary
              type="button"
              onClick={() => {
                cmdsRef.current = new Commands(cmds.defaults, {});
                setSelected(null);
                changed();
                setModal(null);
              }}
            >
              Use defaults
            </Button>
          </div>
        </Modal>
      )}
      {modal === "export" && <ExportModal text={serializeKeys(cmds.list)} onClose={() => setModal(null)} />}

      <p className="hk-credit">
        Based on the <a href="https://github.com/jcfieldsdev/warcraft3-hotkey-editor">Warcraft III Hotkey Editor</a> by
        J.C. Fields (MIT). Neutral buildings read from W3C&apos;s own map files.
      </p>
    </PageLayout>
  );
}
