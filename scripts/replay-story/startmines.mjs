import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');
const W3GReplay = require('w3gjs').default;
const p = new W3GReplay(); let el = 0; const out = {};
p.on('gamedatablock', (b) => {
  if (b.id !== 0x1f && b.id !== 0x1e) return; el += b.timeIncrement;
  for (const c of b.commandBlocks || []) for (const a of c.actions || []) {
    if (a.id === 0x12 && el < 20000 && !(c.playerId in out)) out[c.playerId] = a.target;
  }
});
const r = await p.parse(readFileSync(process.argv[2]));
const names = Object.fromEntries(r.players.map((x) => [x.id, x.name.split('#')[0]]));
writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [names[k], v]))));
console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [names[k], v]))));
