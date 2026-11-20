// What Chris's pair labels imply beyond the pairs he labelled.
//
// "Same player" labels join accounts into one person: A = B and B = C means
// A = C. "Different players" carries across those groups: A = B and B != C
// means A != C. A "different" label inside one group is a contradiction, and
// every pair in that group is flagged so it can be rechecked.
//
// Pure and dependency-free: the relay uses it for the suspects list and the
// eval export, and the review page imports it to update instantly on a click.

const keyOf = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * @param {{tagA: string, tagB: string, label: string}[]} labels - explicit
 *   labels; anything other than 'same' or 'different' is ignored here
 */
export function buildLabelGraph(labels) {
  const parent = new Map();
  const find = t => {
    if (!parent.has(t)) parent.set(t, t);
    let r = t;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(t) !== r) { const n = parent.get(t); parent.set(t, r); t = n; }
    return r;
  };
  const neighbours = new Map();
  const link = (a, b) => {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!neighbours.has(x)) neighbours.set(x, []);
      neighbours.get(x).push(y);
    }
  };

  const explicit = new Map();
  for (const { tagA, tagB, label } of labels) {
    if (!tagA || !tagB || tagA === tagB) continue;
    explicit.set(keyOf(tagA, tagB), label);
  }
  const different = [];
  for (const [key, label] of explicit) {
    const [a, b] = key.split('|');
    if (label === 'same') { parent.set(find(a), find(b)); link(a, b); }
    else if (label === 'different') different.push([a, b]);
  }

  // One "different" label per pair of groups is enough to explain it
  const apart = new Map();
  const conflicted = new Set();
  for (const [a, b] of different) {
    const ra = find(a), rb = find(b);
    if (ra === rb) conflicted.add(ra);
    else if (!apart.has(keyOf(ra, rb))) apart.set(keyOf(ra, rb), [a, b]);
  }

  // Shortest chain of "same" labels from a to b, for the "because" line
  function chain(a, b) {
    const prev = new Map([[a, null]]);
    const queue = [a];
    while (queue.length) {
      const t = queue.shift();
      if (t === b) break;
      for (const n of neighbours.get(t) || []) if (!prev.has(n)) { prev.set(n, t); queue.push(n); }
    }
    if (!prev.has(b)) return null;
    const path = [];
    for (let t = b; t !== null; t = prev.get(t)) path.unshift(t);
    return path;
  }

  const groupOf = t => (parent.has(t) ? find(t) : null);
  const inConflict = (a, b) => {
    const ra = groupOf(a), rb = groupOf(b);
    return (ra !== null && conflicted.has(ra)) || (rb !== null && conflicted.has(rb));
  };

  /**
   * @returns {{label: 'same'|'different', inferred: boolean, via?: string[],
   *   conflict: boolean} | null} via is the chain of "same" accounts, or for an
   *   inferred "different" the two accounts that were labelled different
   */
  function lookup(a, b) {
    const label = explicit.get(keyOf(a, b));
    const conflict = inConflict(a, b);
    if (label === 'same' || label === 'different') return { label, inferred: false, conflict };
    const ra = groupOf(a), rb = groupOf(b);
    if (ra !== null && ra === rb) return { label: 'same', inferred: true, via: chain(a, b), conflict };
    if (ra !== null && rb !== null) {
      const why = apart.get(keyOf(ra, rb));
      if (why) return { label: 'different', inferred: true, via: why, conflict };
    }
    return null;
  }

  /** Every pair the labels settle, explicit or implied, for training and evals */
  function expand() {
    const members = new Map();
    for (const t of parent.keys()) {
      const r = find(t);
      if (!members.has(r)) members.set(r, []);
      members.get(r).push(t);
    }
    const out = [];
    for (const [r, tags] of members) {
      if (conflicted.has(r)) continue;
      for (let i = 0; i < tags.length; i++) {
        for (let j = i + 1; j < tags.length; j++) {
          const res = lookup(tags[i], tags[j]);
          out.push({ tagA: tags[i], tagB: tags[j], label: 'same', inferred: res.inferred });
        }
      }
    }
    const done = new Set();
    for (const [a, b] of different) {
      const ra = find(a), rb = find(b);
      if (ra === rb || conflicted.has(ra) || conflicted.has(rb) || done.has(keyOf(ra, rb))) continue;
      done.add(keyOf(ra, rb));
      for (const x of members.get(ra)) {
        for (const y of members.get(rb)) {
          out.push({ tagA: x, tagB: y, label: 'different', inferred: !explicit.has(keyOf(x, y)) });
        }
      }
    }
    return out;
  }

  const conflicts = [...conflicted].map(r => ({
    tags: [...parent.keys()].filter(t => find(t) === r),
    different: different.filter(([a, b]) => find(a) === r && find(b) === r),
  }));

  return { lookup, expand, conflicts };
}
