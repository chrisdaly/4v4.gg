import React from "react";
import { HERO_IMAGES, SHORT_NAMES, getUnitImage } from "../replay-lab/PlaystyleReport";

const pct = (n, of) => `${Math.round((n / of) * 100)}%`;
const name = (id) => SHORT_NAMES[id] || id;
const heroImg = (id) => (HERO_IMAGES[id] ? `/heroes/${HERO_IMAGES[id]}.jpeg` : null);

function Icon({ src, label }) {
  return src ? <img src={src} alt={label} /> : <span className="pbd-txt">{label}</span>;
}

/**
 * What a player builds, from the relay summary's `builds`: the hero pairs
 * they run, the units in most of their games, and how often they expand.
 * `compact` is the preview card (one pair, four units); the tab shows more.
 * Spans throughout: the preview card is a button, which may hold no divs.
 */
export default function ProfileBuilds({ builds, compact = false }) {
  if (!builds || builds.of === 0) return null;
  const pairs = builds.heroPairs.slice(0, compact ? 1 : 3);
  const units = builds.units.slice(0, compact ? 4 : 6);

  return (
    <span className={`pbd${compact ? " pbd--compact" : ""}`}>
      {pairs.length > 0 && (
        <span className="pbd-row">
          <span className="ps-label ps-label--row">{compact ? "Runs" : "Hero pairs"}</span>
          <span className="pbd-items">
            {pairs.map((p) => (
              <span key={p.ids.join("+")} className="pbd-pair" title={`${p.ids.map(name).join(" + ")} in ${p.games} of ${builds.of} games`}>
                {p.ids.map((id) => <Icon key={id} src={heroImg(id)} label={name(id)} />)}
                <span className="pbd-pair-name">{p.ids.map(name).join(" + ")}</span>
                <span className="pbd-pct">{pct(p.games, builds.of)}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      {units.length > 0 && (
        <span className="pbd-row">
          <span className="ps-label ps-label--row">Army</span>
          <span className="pbd-items">
            {units.map((u) => (
              <span key={u.id} className="pbd-unit" title={`${name(u.id)} in ${u.games} of ${builds.of} games`}>
                <Icon src={getUnitImage(u.id)} label={name(u.id)} />
                <span className="pbd-pct">{pct(u.games, builds.of)}</span>
              </span>
            ))}
          </span>
        </span>
      )}
      <span className="pbd-row">
        <span className="ps-label ps-label--row">Expands</span>
        <span className="pbd-expand">
          in {pct(builds.expands, builds.of)} of games
        </span>
      </span>
    </span>
  );
}
