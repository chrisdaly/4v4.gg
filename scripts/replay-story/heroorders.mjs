// Hero train/revive orders: 0x10 actions whose orderId is a hero id. First = trained, later = revive (or spam).
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');
const W3GReplay = require('w3gjs').default;
const p = new W3GReplay(); let el = 0; const out = [];
p.on('gamedatablock', (b) => {
  if (b.id !== 0x1f && b.id !== 0x1e) return; el += b.timeIncrement;
  for (const c of b.commandBlocks || []) for (const a of c.actions || []) {
    if (a.id !== 0x10 || !Array.isArray(a.orderId)) continue;
    const id = String.fromCharCode(...a.orderId).split('').reverse().join('');
    if (/^[HOUEN][a-z]{3}$/.test(id) && /^(H|O|U|E|N)(amg|mkg|pal|blm|bla|shd|far|tch|crl|dea|lic|dre|kee|moo|dem|war|plh|brn|ngs|pbm|bst|tin|alc|fir)$/.test(id)) out.push([c.playerId, el, id]);
  }
});
const r = await p.parse(readFileSync(process.argv[2]));
const names = Object.fromEntries(r.players.map((x) => [x.id, x.name.split('#')[0]]));
const res = out.map(([pid, t, id]) => [names[pid], Math.round(t / 1000), id]);
writeFileSync(process.argv[3], JSON.stringify(res));
const mm = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const by = {}; res.forEach(([n, t, id]) => { (by[n] ||= []).push(`${mm(t)} ${id}`); });
for (const [n, l] of Object.entries(by)) console.log(n, l.join(', '));
