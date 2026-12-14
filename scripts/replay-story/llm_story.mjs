// Rewrite one game's story with an LLM, from facts the rule pipeline already computed.
// The code does all the counting; the model only chooses emphasis and wording.
//   ANTHROPIC_API_KEY=... node llm_story.mjs <matchId> [model]   (DRY=1 to print the prompt only)
// Writes data.storyLlm into the fixture; the page shows it with ?story=llm.
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire('/Users/chrisdaly/Github/4v4.gg/server/package.json');
const Anthropic = require('@anthropic-ai/sdk').default;

const M = process.argv[2];
const MODEL = process.argv[3] || 'claude-opus-5-5';
const F = `../../src/lib/data/replayInsights/${M}.json`;
const ins = JSON.parse(readFileSync(F, 'utf8'));
const mock = JSON.parse(readFileSync(`out/mock-${M}.json`, 'utf8'));
const TN = { 1: 'Blue', 2: 'Red' };
const teamOf = Object.fromEntries(ins.players.map((p) => [p.name, p.team]));
const mm = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// ---- fact sheet, in the order a 4v4 player reads a game ----
const players = mock.players.map((p) => {
  const n = p.name.split('#')[0];
  return {
    name: n, team: TN[teamOf[n]], race: p.race, mmr: p.mmr, apm: p.apm,
    heroes: p.heroes.filter((h) => h.id).map((h) => `${h.id} L${h.level}`),
    heroKills: p.heroKills, unitKills: p.kills, largestArmySupply: p.largestArmy,
    goldMined: p.goldMined, woodMined: p.woodMined, upkeepLostGold: p.upkeepLost, heroXp: p.xp,
  };
});
const step = (kind, title) => ins.story.filter((s) => s.kind === kind && (!title || title.test(s.title)));
const facts = {
  game: { lengthMin: Math.round(ins.durationSec / 60), winner: 'Blue (Blue is always the winning team on this page)', map: JSON.parse(readFileSync(`out/match-${M}.json`, 'utf8')).match.mapName },
  players,
  spawnsAndLanes: step('spawns').map((s) => ({ lanes: s.lanes, laneMmr: s.laneMmr, arrangedTeams: s.ats, text: s.text })),
  openings: step('openings').map((s) => s.text),
  expansions: ins.expos.map((e) => ({ player: e.name, team: TN[e.team], at: mm(e.t), ordered: e.times.length })),
  expansionSteps: step('expos').map((s) => `${s.title}: ${s.text}`),
  // later bases: where each sat (an ally's natural is safe, the open is exposed) and Tiny Great Halls
  laterBases: step('expos', /Third|Late/).flatMap((s) => (s.list || []).map((c) => ({ player: c.name, team: TN[c.team], at: mm(c.t), base: c.label, site: c.site, risk: c.risk }))),
  openingPurchases: step('openings').flatMap((s) => s.openings.map((r) => ({
    player: r.name, fastShopAt: r.shop != null ? mm(r.shop) : undefined,
    bought: (r.items || []).map((it) => it.name), sold: (r.sold || []).map((x) => `${x.what === 'Town Portal' ? 'free Town Portal' : 'an item'} at ${mm(x.t)}`),
  }))),
  laming: step('raids').filter((s) => s.leg === undefined).map((s) => ({
    text: `${s.title}: ${s.text}`, effects: s.signs,
    kit: (s.gear || []).map((it) => `${it.name} at ${mm(it.t)}`),
    route: (s.marks || []).map((m) => `${mm(m.t)} ${m.label}${m.note ? ` (${m.note})` : ''}`),
    sold: (s.sales || []).map((x) => `${x.what === 'Town Portal' ? 'free Town Portal' : 'an item'} at the ${x.shop}, ${mm(x.t)}`),
  })),
  fights: ins.fights.map((f) => ({ minute: f.min, place: f.place, size: f.size })),
  // each fight: who came, who joined late, who was elsewhere; turning point = biggest swing in hero levels and spending
  fightSteps: step('fight').map((s) => ({
    title: s.title, lineup: s.text, note: s.note || undefined, turningPoint: !!s.decisive || undefined,
    ultimates: (s.ults || []).map((u) => `${u.name} ${u.ult} ${mm(u.t)}`),
  })),
  redCamps: step('reds').map((s) => s.text),
  heroesAndArmies: step('heroes').map((s) => s.text),
  towers: step('towers').map((s) => s.text),
  whyRuleText: step('board').map((s) => `${s.title}: ${s.text}`),
};

const SECTIONS = [
  ['spawns', 'Spawns and matchups: who faces whom in each lane, MMR gaps, arranged teams'],
  ['openings', 'Openings: notable hero openings, fast shops, TPs sold, early harass'],
  ['expansions', 'Expansion counts: who expanded, how fast, and the gap between the teams'],
  ['thirds', '3rd bases: who took one, when, and whether it was safe (on an ally\'s natural) or out in the open; Tiny Great Halls'],
  ['laming', 'Laming (raiding enemy bases): who did it, the items bought for it, and did it achieve anything? Say plainly if it did little'],
  ['skirmishes', 'Fights before the final one; name the turning point and who was missing from it and why'],
  ['lostBases', 'Bases lost or taken over by the enemy, if any'],
  ['finalFight', 'Where the final battle happened and who was missing from it'],
  ['why', 'Why the winner won: creeping and hero levels, economy, unit composition, or something else. Pick the one or two that the numbers support'],
  ['leaders', 'Standouts: largest army, most hero kills, most gold mined, highest APM. One short line each'],
];

const system = `You write short match recaps for 4v4.gg, a Warcraft III 4v4 stats site. Readers are ladder players.
Rules:
- Use only the facts given. Never invent events, numbers, units or causes. If a section has no supporting facts, return it with "text": "".
- Plain, confident sentences in the community's words (lame, creep, expo, tech, push). No hype, no em dashes, no rhetorical questions.
- 1 to 3 sentences per section. Lead with the point, then the number that backs it.
- Refer to teams as Blue and Red and to players by name.`;

const user = `Facts for one game (JSON):
${JSON.stringify(facts)}

Write these sections in this order:
${SECTIONS.map(([k, d]) => `- ${k}: ${d}`).join('\n')}

Return only JSON: {"sections":[{"key":"...","title":"short title, max 6 words","text":"..."}]}`;

if (process.env.DRY) { console.log(user); process.exit(0); } // DRY=1 prints the prompt without calling the API
const client = new Anthropic();
const res = await client.messages.create({ model: MODEL, max_tokens: 16000, system, messages: [{ role: 'user', content: user }] });
if (res.stop_reason === 'refusal') { console.error('refused'); process.exit(1); }
const raw = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
const out = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));

// reuse the rule story's map scene for each section, so the page still draws something fitting
const pick = (kind, re) => step(kind, re)[0];
const scene = {
  spawns: pick('spawns'), openings: pick('openings'), expansions: pick('expos'), thirds: pick('expos', /Third/), laming: pick('raids'),
  skirmishes: step('fight').find((s) => s.decisive && !s.sub) || step('fight').find((s) => !/^Final|^Meanwhile/.test(s.title)), lostBases: pick('expos', /Late|Third/),
  finalFight: pick('fight', /^Final/), why: pick('board'), leaders: pick('board'),
};
ins.storyLlm = out.sections.filter((s) => s.text && scene[s.key]).map((s) => ({ ...scene[s.key], title: s.title, text: s.text, llm: true }));
ins.storyLlmModel = MODEL;
writeFileSync(F, JSON.stringify(ins));
for (const s of out.sections) console.log(`\n## ${s.title}\n${s.text || '(skipped)'}`);
console.log(`\n${MODEL}: ${res.usage.input_tokens} in, ${res.usage.output_tokens} out`);
