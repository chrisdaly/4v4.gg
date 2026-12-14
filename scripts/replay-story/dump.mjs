// Dump the fields w3gjs exposes that 4v4.gg's parser currently discards.
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');
const W3GReplay = require('w3gjs').default;

const file = process.argv[2];
const out = process.argv[3];
const parser = new W3GReplay();
let elapsed = 0;
const pts = {}; // playerId -> [[ms,x,y]]
parser.on('gamedatablock', (block) => {
  if (block.id !== 0x1f && block.id !== 0x1e) return;
  elapsed += block.timeIncrement;
  for (const cmd of block.commandBlocks || []) {
    for (const a of cmd.actions || []) {
      const t = a.target || a.targetB;
      if (t && Number.isFinite(t[0]) && Math.abs(t[0]) < 20000 && Math.abs(t[1]) < 20000 && !(t[0] === -1 && t[1] === -1)) {
        (pts[cmd.playerId] ||= []).push([elapsed, Math.round(t[0]), Math.round(t[1])]);
      }
    }
  }
});
const r = await parser.parse(readFileSync(file));
const res = {
  map: r.map?.file, duration: r.duration, winningTeamId: r.winningTeamId, version: r.version,
  players: r.players.map(p => ({
    id: p.id, name: p.name, team: p.teamid, race: p.raceDetected || p.race, apm: p.apm,
    timePlayed: p.currentTimePlayed, timed: p.actions.timed,
    heroes: p.heroes.map(h => ({ id: h.id, level: h.level, order: h.abilityOrder })),
    units: p.units.order, buildings: p.buildings.order, upgrades: p.upgrades.order, items: p.items.order,
    unitsSummary: p.units.summary,
    transfers: p.resourceTransfers,
    pointsCount: (pts[p.id] || []).length,
  })),
  chat: r.chat,
  leave: r.leaveEvents?.length,
  pts,
};
writeFileSync(out, JSON.stringify(res));
const s = res.players.map(p => `${p.team} ${p.name} ${p.race} apm${p.apm} played${Math.round(p.timePlayed/1000)}s units${p.units.length} bld${p.buildings.length} upg${p.upgrades.length} items${p.items.length} xfer${p.transfers.length} pts${p.pointsCount} heroes:${p.heroes.map(h=>h.id+'L'+h.level).join(',')}`);
console.log(res.map, Math.round(res.duration/1000), 'win', res.winningTeamId, 'chat', res.chat.length);
console.log(s.join('\n'));
console.log('transfers sample', JSON.stringify(res.players.flatMap(p => p.transfers.map(t => ({from: p.name, ...t}))).slice(0, 4)));
console.log('chat sample', JSON.stringify(res.chat.slice(0, 5)));
