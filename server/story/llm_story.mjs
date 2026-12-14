// Local run of the LLM rewrite on a locally built story:
//   node --env-file=<file with ANTHROPIC_API_KEY> llm_story.mjs <storyJsonPath> [model]   (DRY=1 prints the prompt)
// On the relay the same code runs from POST /api/admin/story/:id/llm with the relay's key.
import { readFileSync, writeFileSync } from 'fs';
import { llmRewriteStory, storyPrompt } from '../src/storyLlm.js';

const [F, MODEL = 'claude-opus-5-5'] = process.argv.slice(2);
const ins = JSON.parse(readFileSync(F, 'utf8'));
if (process.env.DRY) { console.log(storyPrompt(ins)); process.exit(0); }
const r = await llmRewriteStory(ins, { model: MODEL });
ins.storyLlm = r.storyLlm; ins.storyLlmModel = r.model;
writeFileSync(F, JSON.stringify(ins));
for (const s of r.sections) console.log(`\n## ${s.title}\n${s.text || '(skipped)'}`);
console.log(`\n${r.model}: ${r.usage.input_tokens} in, ${r.usage.output_tokens} out`);
