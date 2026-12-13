/**
 * The model as a proposer, replayed from saved predictions: no model is called. Written after the held-out results
 * were read, and the checks it exercises were designed after seeing held-out errors, so its numbers are NOT a clean
 * held-out result.
 *
 * For each company the notice is rebuilt by joining its held-out sentences in file order, one per paragraph ("\n\n").
 * That is not the company's real notice: only the held-out sentences, in the order they were sampled.
 * Then, as the app does:
 *  1. draftPolicy(notice): the rules' draft for the whole notice (one line per category, not one per sentence);
 *  2. every saved model claim for that company is fed to proposeLines as a model line, with the sentence text as its
 *     quote (the saved runs have no quotes, so quote_not_in_notice cannot fire here, and the category-words check runs
 *     on the whole sentence, which is looser than on a real model quote). Polarity -> status: collects / collects_if
 *     -> collects, collects_maybe -> may, not_collected / not_collected_part -> not_collected.
 * Each policy line is scored on the held-out row its sentence came from. Suggestions are not in the policy and are
 * not scored as claims; they are counted separately below.
 * Writes runs/proposer-replay-rules-only.jsonl (step 1 alone, the fair baseline: same notice-level attribution),
 * runs/proposer-replay-qwen-r1.jsonl, runs/proposer-replay-qwen-r2.jsonl, and prints the check counts.
 * Run: npx tsx fixtures/privacydiff/heldout/run-proposer-replay.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { draftPolicy, proposeLines, REJECT_REASONS, type Policy, type PolicyLine } from '@data-tools/core';
import { HERE, loadRows, readRun, writeRun, type Prediction, type PredClaim, type Row } from './lib';

const rows = loadRows();
const companies = [...new Set(rows.map((r) => r.company))];
const STATUS: Record<string, string> = { collects: 'collects', collects_if: 'collects', collects_maybe: 'may', not_collected: 'not_collected', not_collected_part: 'not_collected' };

function toClaims(lines: PolicyLine[]): PredClaim[] {
  return lines.map((l) => {
    if (l.status === 'conflicting') return { category: l.category, polarity: 'collects', conflicting: true };
    if (l.status === 'not_collected') return { category: l.category, polarity: l.scope ? 'not_collected_part' : 'not_collected' };
    return { category: l.category, polarity: l.status === 'vague' ? 'collects_maybe' : 'collects' };
  });
}

/** Policy lines by held-out row: paragraph n of the rebuilt notice is the company's n-th row. */
function byRow(policy: Policy, cRows: Row[]): Map<string, PolicyLine[]> {
  const para = new Map(policy.sentences.map((s) => [s.id, s.paragraph]));
  const out = new Map<string, PolicyLine[]>(cRows.map((r) => [r.id, []]));
  for (const l of policy.categories) {
    for (const sid of [l.sentence, l.against?.sentence]) {
      const p = sid ? para.get(sid) : undefined;
      if (p) out.get(cRows[p - 1].id)!.push(l);
    }
  }
  return out;
}

const goldNeg = (r: Row, cat: string) => r.claims.some((g) => g.category === cat && g.polarity.startsWith('not_'));

interface Tally { model: number; added: number; suggestions: number; suggestionsRight: number; duplicates: number; rejected: Record<string, number>; rawNeg: number; rawNegInvented: number; inventedRemoved: number; inventedSuggested: number; realNegSuggested: number }

function run(method: string | null, name: string): Tally {
  const preds: Prediction[] = [];
  const saved = method ? new Map(readRun(method).map((p) => [p.id, p])) : null;
  const t: Tally = { model: 0, added: 0, suggestions: 0, suggestionsRight: 0, duplicates: 0, rejected: Object.fromEntries(REJECT_REASONS.map((r) => [r, 0])), rawNeg: 0, rawNegInvented: 0, inventedRemoved: 0, inventedSuggested: 0, realNegSuggested: 0 };
  for (const co of companies) {
    const cRows = rows.filter((r) => r.company === co);
    const notice = cRows.map((r) => r.text).join('\n\n');
    const t0 = performance.now();
    const rules = draftPolicy(notice);
    if (new Set(rules.sentences.map((s) => s.paragraph)).size !== cRows.length) throw new Error(`${co}: paragraphs do not line up with rows`);
    let policy = rules;
    if (saved) {
      const lines = cRows.flatMap((r) => (saved.get(r.id)?.claims ?? []).filter((c) => !c.below_threshold).map((c) => ({ category: c.category, status: STATUS[c.polarity], quote: r.text, row: r })));
      const res = proposeLines({ lines }, notice, rules);
      policy = res.policy;
      t.model += lines.length; t.added += res.added.length; t.suggestions += res.suggestions.length;
      for (const x of res.rejected) t.rejected[x.reason]++;
      t.duplicates += lines.length - res.added.length - res.suggestions.length - res.rejected.length;
      const para = new Map(rules.sentences.map((s) => [s.id, s.paragraph]));
      for (const s of res.suggestions) if (goldNeg(cRows[para.get(s.sentence)! - 1], s.category)) t.suggestionsRight++;
      // Raw negations: was each one real, and what did the checks do with it?
      for (const l of lines.filter((x) => x.status === 'not_collected')) {
        t.rawNeg++;
        const real = goldNeg(l.row, l.category);
        const suggested = res.suggestions.some((s) => s.category === l.category && para.get(s.sentence)! - 1 === cRows.indexOf(l.row));
        if (real) { if (suggested) t.realNegSuggested++; continue; }
        t.rawNegInvented++;
        if (suggested) t.inventedSuggested++; else t.inventedRemoved++;
      }
    }
    const latency = performance.now() - t0;
    const lines = byRow(policy, cRows);
    for (const r of cRows) {
      const claims = toClaims(lines.get(r.id)!);
      preds.push({ id: r.id, about_collection: claims.length > 0, claims, latency_ms: Math.round((latency / cRows.length) * 1000) / 1000, source: name });
    }
  }
  writeRun(name, preds);
  return t;
}

const out: Record<string, Tally> = {};
out['proposer-replay-rules-only'] = run(null, 'proposer-replay-rules-only');
out['proposer-replay-qwen-r1'] = run('qwen3-30b', 'proposer-replay-qwen-r1');
out['proposer-replay-qwen-r2'] = run('qwen3-30b-r2', 'proposer-replay-qwen-r2');
writeFileSync(join(HERE, 'proposer-replay.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
