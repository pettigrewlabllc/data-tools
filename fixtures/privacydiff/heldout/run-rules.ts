/**
 * Method 1, rules: the deterministic drafter (draftPolicy) run on each held-out sentence alone, no notice context.
 * Status mapping: disclosed -> collects, vague -> collects_maybe, not_collected -> not_collected
 * (a scoped not_collected line, e.g. "your full card number", -> not_collected_part), conflicting -> kept with
 * conflicting: true and scored apart. about_collection = the drafter produced at least one line for the sentence.
 * Run: npx tsx fixtures/privacydiff/heldout/run-rules.ts
 */
import { draftPolicy } from '@data-tools/core';
import { loadRows, writeRun, type Prediction, type PredClaim } from './lib';

const preds: Prediction[] = [];
for (const r of loadRows()) {
  const t0 = performance.now();
  const policy = draftPolicy(r.text);
  const latency_ms = performance.now() - t0;
  const claims: PredClaim[] = policy.categories.map((l) => {
    if (l.status === 'conflicting') return { category: l.category, polarity: 'collects', conflicting: true };
    if (l.status === 'not_collected') return { category: l.category, polarity: l.scope ? 'not_collected_part' : 'not_collected' };
    return { category: l.category, polarity: l.status === 'vague' ? 'collects_maybe' : 'collects' };
  });
  preds.push({ id: r.id, about_collection: claims.length > 0, claims, latency_ms: Math.round(latency_ms * 1000) / 1000 });
}
writeRun('rules', preds);
console.log(`rules: ${preds.length} sentences`);
