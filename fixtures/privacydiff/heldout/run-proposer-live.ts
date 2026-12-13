/**
 * One live run of the full proposer (draftWithModel: NOTICE_PROMPT, the app's own request, then proposeLines) on the
 * adversarial dev notices n1-n5, through local Ollama. Dev set only: never the held-out sentences.
 * Writes proposer-live-dev.json next to this file and prints what the model added, suggested and had rejected.
 * Run: npx tsx fixtures/privacydiff/heldout/run-proposer-live.ts [--model NAME]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { draftWithModel, type ModelConfig } from '@data-tools/core';
import { HERE } from './lib';

const args = process.argv.slice(2);
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'qwen3:30b-a3b-instruct-2507-q4_K_M';
const cfg: ModelConfig = { kind: 'openai-compatible', endpoint: 'http://127.0.0.1:11434/v1', model, apiKey: '' };
const out: Record<string, unknown> = { model, run: new Date().toISOString() };
for (const n of [1, 2, 3, 4, 5]) {
  const notice = readFileSync(join(HERE, '..', 'adversarial', `n${n}.txt`), 'utf8');
  const t0 = performance.now();
  try {
    const r = await draftWithModel(cfg, notice);
    const ms = Math.round(performance.now() - t0);
    out[`n${n}`] = {
      ms,
      added: r.added.map((l) => ({ category: l.category, status: l.status, quote: l.quote })),
      suggestions: r.suggestions,
      rejected: r.rejected,
    };
    console.log(`n${n} ${ms}ms added ${r.added.length}, suggested ${r.suggestions.length}, rejected ${r.rejected.length}`);
    for (const l of r.added) console.log(`  + ${l.category} ${l.status} | ${l.quote?.slice(0, 100)}`);
    for (const s of r.suggestions) console.log(`  ? ${s.category} not_collected | ${s.quote.slice(0, 100)}`);
    for (const x of r.rejected) console.log(`  - ${x.category} ${x.status} [${x.reason}] | ${x.quote.slice(0, 80)}`);
  } catch (e) { out[`n${n}`] = { error: String(e) }; console.log(`n${n} error ${String(e)}`); }
}
writeFileSync(join(HERE, 'proposer-live-dev.json'), JSON.stringify(out, null, 2) + '\n');
