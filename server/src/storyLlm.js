// LLM rewrite of a match story: the rule pipeline (server/story) does all the counting; the model only chooses
// emphasis and wording, from a fact sheet built out of the stored story. Used by the admin endpoint
// POST /api/admin/story/:id/llm (relay key) and by server/story/llm_story.mjs (local runs).
import Anthropic from '@anthropic-ai/sdk';

const TN = { 1: 'Blue', 2: 'Red' };
const mm = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function storyFacts(ins) {
  const step = (kind, title) => ins.story.filter((s) => s.kind === kind && (!title || title.test(s.title)));
  const race = Object.fromEntries((ins.players || []).map((p) => [p.name, p.race]));
  const players = (ins.board || []).map((p) => ({
    name: p.name, team: TN[p.team], race: race[p.name] || p.race,
    heroes: (p.heroes || []).map((h) => `${h.hero} L${h.lv}`),
    heroKills: p.heroKills, unitKills: p.kills, largestArmySupply: p.largestArmy,
    goldMined: p.goldMined, woodMined: p.woodMined, upkeepLostGold: p.upkeepLost, heroXp: p.xp, atFinalFight: p.final,
  }));
  return {
    game: { lengthMin: Math.round(ins.durationSec / 60), winner: 'Blue (Blue is always the winning team on this page)', map: ins.mapName || undefined },
    inShort: step('summary').map((s) => s.text),
    players,
    spawnsAndLanes: step('spawns').map((s) => ({ lanes: s.lanes, laneMmr: s.laneMmr, arrangedTeams: s.ats, text: s.text })),
    openings: step('openings').map((s) => s.text),
    expansions: (ins.expos || []).map((e) => ({ player: e.name, team: TN[e.team], at: mm(e.t), ordered: e.times.length })),
    expansionSteps: step('expos').map((s) => `${s.title}: ${s.text}`),
    laterBases: step('expos', /Third|Later/).flatMap((s) => (s.list || []).map((c) => ({ player: c.name, team: TN[c.team], at: mm(c.t), base: c.label, site: c.site, risk: c.risk }))),
    openingPurchases: step('openings').flatMap((s) => (s.openings || []).map((r) => ({
      player: r.name, fastShopAt: r.shop != null ? mm(r.shop) : undefined,
      bought: (r.items || []).map((it) => it.name), soldFreeTp: (r.sold || []).length > 0 || undefined,
    }))),
    laming: step('raids').filter((s) => s.leg === undefined).map((s) => ({
      text: `${s.title}: ${s.text}`, effects: s.signs,
      kit: (s.gear || []).map((it) => `${it.name} at ${mm(it.t)}`),
      route: (s.marks || []).map((m) => `${mm(m.t)} ${m.label}${m.note ? ` (${m.note})` : ''}`),
    })),
    teamwork: step('team').map((s) => s.text),
    fights: (ins.fights || []).map((f) => ({ minute: f.min, place: f.place, size: f.size })),
    fightSteps: step('fight').map((s) => ({
      title: s.title, lineup: s.text, note: s.note || undefined, turningPoint: !!s.decisive || undefined,
      ultimates: (s.ults || []).map((u) => `${u.name} ${u.ult} ${mm(u.t)}`),
    })),
    otherFights: step('fightlist').map((s) => s.text),
    hardCamps: step('reds').map((s) => s.text),
    heroesAndArmies: step('heroes').map((s) => s.text),
    towers: step('towers').map((s) => s.text),
    whyRuleText: step('board').map((s) => `${s.title}: ${s.text}`),
    leads: { heroLevelLeadPerMinute: ins.heroLead, spendLeadPerMinute: ins.lead },
  };
}

export const SECTIONS = [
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

export const SYSTEM = `You write short match recaps for 4v4.gg, a Warcraft III 4v4 stats site. Readers are ladder players.
Rules:
- Use only the facts given. Never invent events, numbers, units or causes. If a section has no supporting facts, return it with "text": "".
- Plain, confident sentences in the community's words (lame, creep, expo, tech, push). No hype, no em dashes, no rhetorical questions.
- 1 to 3 sentences per section. Lead with the point, then the number that backs it.
- Refer to teams as Blue and Red and to players by name.`;


export function storyPrompt(ins) {
  const facts = storyFacts(ins);
  return `Facts for one game (JSON):
${JSON.stringify(facts)}

Write these sections in this order:
${SECTIONS.map(([k, d]) => `- ${k}: ${d}`).join('\n')}

Return only JSON: {"sections":[{"key":"...","title":"short title, max 6 words","text":"..."}]}`;
}

// Returns { sections, storyLlm, model, usage }. storyLlm reuses the rule story's map scene for each section.
export async function llmRewriteStory(ins, { apiKey, model = 'claude-opus-5-5' } = {}) {
  const client = new Anthropic(apiKey ? { apiKey } : undefined);
  const res = await client.messages.create({ model, max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content: storyPrompt(ins) }] });
  if (res.stop_reason === 'refusal') throw new Error('refused');
  const raw = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const out = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  const step = (kind, title) => ins.story.filter((s) => s.kind === kind && (!title || title.test(s.title)));
  const pick = (kind, re) => step(kind, re)[0];
  const scene = {
    spawns: pick('spawns'), openings: pick('openings'), expansions: pick('expos'), thirds: pick('expos', /Third/), laming: pick('raids'),
    skirmishes: step('fight').find((s) => s.decisive && !s.sub) || step('fight').find((s) => !/^Final|^Meanwhile/.test(s.title)),
    lostBases: pick('expos', /Later|Third/), finalFight: pick('fight', /^Final/), why: pick('board'), leaders: pick('board'),
  };
  const storyLlm = out.sections.filter((s) => s.text && scene[s.key]).map((s) => ({ ...scene[s.key], title: s.title, text: s.text, llm: true }));
  return { sections: out.sections, storyLlm, model, usage: res.usage };
}
