// Dump the fields w3gjs exposes that 4v4.gg's parser currently discards.
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(new URL('../package.json', import.meta.url));
const W3GReplay = require('w3gjs').default;

const file = process.argv[2];
const out = process.argv[3];
const parser = new W3GReplay();
let elapsed = 0;
const pts = {}; // playerId -> [[ms,x,y]]
// hero ultimates by spell order id (order ids are 0x0D00xxxx numbers, not ability codes)
const ULT = { 852093: 'AHmt', 852086: 'AHav', 852094: 'AHre', 852489: 'AHpx', 852128: 'AOww', 852121: 'AOeq', 852503: 'AOvd',
  852217: 'AUan', 852221: 'AUdd', 852232: 'AUin', 852556: 'AUls', 852180: 'AEme', 852184: 'AEtq', 852183: 'AEsf', 852583: 'ANdo' };
const ults = {}; // playerId -> [[ms, abilityCode]]
// selling: an item given (0x13) to a shop. 0x19 (subgroup select) names each selected object's type, which is how shops are recognised.
const otype = {}; const gives = [];
// unit-form orders: Destroyer Form 852531; Hippogryph + Archer 852507/852508, split 852509; crow form 852155/852156;
// bear form 852138/852139. One per 2s burst per order (re-clicks).
const MORPH_ORDERS = new Set([852531, 852507, 852508, 852509, 852155, 852156, 852138, 852139]);
const morphs = {}; // playerId -> [[ms, orderId]]
const repairs = {}; // playerId -> [ms] repair orders (852024), one per 10s burst
const uses = {}; // playerId -> [[ms, slot, 'none'|'point'|'unit', x, y]] item uses (inventory slot orders 852008-852013)
const SHOP = new Set(['utom', 'ovln', 'hvlt', 'eden', 'ngme', 'nmrk', 'ntav']);
parser.on('gamedatablock', (block) => {
  if (block.id !== 0x1f && block.id !== 0x1e) return;
  elapsed += block.timeIncrement;
  for (const cmd of block.commandBlocks || []) {
    for (const a of cmd.actions || []) {
      if (Array.isArray(a.orderId) && a.orderId[2] === 0x0d && a.orderId[3] === 0 && a.orderId[0] + a.orderId[1] * 256 + 0x0d0000 === 852024) {
        const r = (repairs[cmd.playerId] ||= []);
        if (!r.length || elapsed - r[r.length - 1] > 10000) r.push(elapsed);
      }
      if (Array.isArray(a.orderId) && a.orderId[2] === 0x0d && a.orderId[3] === 0) {
        const oid = a.orderId[0] + a.orderId[1] * 256 + 0x0d0000;
        if (MORPH_ORDERS.has(oid)) {
          const r = (morphs[cmd.playerId] ||= []);
          const last = r.filter((x) => x[1] === oid).at(-1);
          if (!last || elapsed - last[0] > 2000) r.push([elapsed, oid]);
        }
      }
      if (a.id === 0x19) otype[String(a.object)] = String.fromCharCode(...a.itemId).split('').reverse().join('');
      if (a.id === 0x13 && a.unit) gives.push([cmd.playerId, elapsed, String(a.unit), String(a.item)]);
      if (a.id >= 0x10 && a.id <= 0x12 && Array.isArray(a.orderId) && a.orderId[2] === 0x0d && a.orderId[3] === 0 && a.orderId[1] === 0 && a.orderId[0] >= 0x28 && a.orderId[0] <= 0x2d) {
        const tg = a.target && Number.isFinite(a.target[0]) && Math.abs(a.target[0]) < 20000 ? a.target.map(Math.round) : [null, null];
        (uses[cmd.playerId] ||= []).push([elapsed, a.orderId[0] - 0x27, a.id === 0x10 ? 'none' : a.id === 0x11 ? 'point' : 'unit', ...tg]);
      }
      if (a.id >= 0x10 && a.id <= 0x14 && Array.isArray(a.orderId) && a.orderId[2] === 0x0d && a.orderId[3] === 0) {
        const code = ULT[a.orderId[0] + a.orderId[1] * 256 + 0x0d0000];
        const last = (ults[cmd.playerId] || []).at(-1);
        // one cast is often several orders (re-clicks); count a new cast only after 10s
        if (code && !(last && last[1] === code && elapsed - last[0] < 10000)) (ults[cmd.playerId] ||= []).push([elapsed, code]);
      }
      const t = a.target || a.targetB;
      if (t && Number.isFinite(t[0]) && Math.abs(t[0]) < 20000 && Math.abs(t[1]) < 20000 && !(t[0] === -1 && t[1] === -1)) {
        (pts[cmd.playerId] ||= []).push([elapsed, Math.round(t[0]), Math.round(t[1])]);
      }
    }
  }
});
const r = await parser.parse(readFileSync(file));
const sells = {}; // playerId -> [[ms, shopType]]
for (const [pid, ms, u] of gives) if (SHOP.has(otype[u])) (sells[pid] ||= []).push([ms, otype[u]]);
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
    ults: ults[p.id] || [],
    sells: sells[p.id] || [],
    uses: uses[p.id] || [],
    repairs: repairs[p.id] || [],
    morphs: morphs[p.id] || [],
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
