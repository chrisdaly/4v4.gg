// Hall build orders with map coordinates (expansions): [playerId, ms, id, x, y]
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');
const W3GReplay = require('w3gjs').default;
const HALL = new Set(['htow', 'ogre', 'unpl', 'etol', 'ugol', 'egol']); // halls, plus haunted/entangled gold mines (undead and night elf expansions)
const p = new W3GReplay(); let el = 0; const out = [];
p.on('gamedatablock', (b) => {
  if (b.id !== 0x1f && b.id !== 0x1e) return; el += b.timeIncrement;
  for (const c of b.commandBlocks || []) for (const a of c.actions || []) {
    if ((a.id !== 0x11 && a.id !== 0x12 && a.id !== 0x13) || !Array.isArray(a.orderId) || !a.target) continue;
    const id = String.fromCharCode(...a.orderId).split('').reverse().join('');
    if (HALL.has(id)) out.push([c.playerId, el, id, Math.round(a.target[0]), Math.round(a.target[1])]);
  }
});
await p.parse(readFileSync(process.argv[2]));
writeFileSync(process.argv[3], JSON.stringify(out));
console.log(out.length);
