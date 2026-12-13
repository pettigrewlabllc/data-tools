/**
 * Method 2, Jev-Style (local calibrated decision model) over its systemone API. Each sentence is read alone.
 *
 * Stage 1, one request: `about` noul (is the sentence about what is or is not collected); `cat`, a choice over the
 * 48 category labels plus "none of these" (single-label, so it misses list items); and 48 `mention` nouls
 * ("Does this sentence mention <label>?"), which catch list items but are noisy.
 * Candidate score = max(choice prob, mention prob). Candidates: choice prob >= 0.05 or mention prob >= 0.7, at most
 * 10, best first. (Chosen on the adversarial dev notices: the choice alone lost "name" and "phone number" from an
 * "Identifiers, such as ..." list; mention nouls alone rank junk like "profile or website link" high.)
 * Stage 2, one request: per candidate, a `polarity` choice over six answers (POLARITY below).
 * Claim: polarity = the top answer; no claim when the top answer is "not stated".
 *   p = candidate score * (summed probability of the answers in the claim's group).
 * Default operating point: p >= 0.5 (lower claims are saved with below_threshold for the coverage table).
 * about_collection = p_about >= 0.5.
 *
 * Needs `jev-style serve` on JEV_URL (default http://127.0.0.1:8765).
 * Run: npx tsx fixtures/privacydiff/heldout/run-jev.ts [--dev] [--release-name NAME]
 *   --dev reads the adversarial notices n1-n5 instead and prints, writing nothing (the only tuning set).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitSentences } from '@data-tools/core';
import { HERE, loadRows, loadCategories, writeRun, type Prediction, type PredClaim, type Polarity } from './lib';

const URL_ = process.env.JEV_URL ?? 'http://127.0.0.1:8765';
const args = process.argv.slice(2);
const DEV = args.includes('--dev');
const NAME = args.includes('--release-name') ? args[args.indexOf('--release-name') + 1] : 'jev-0.8b';

const CATS = loadCategories().filter((c) => c.id !== 'user');
const NONE = 'none of these';
const ABOUT = 'Does this sentence from a privacy notice say what personal information the company collects, may collect, or does not collect?';
const CAT_Q = 'Which kind of personal information is this sentence from a privacy notice about?';
const POLARITY: { key: Polarity | 'none'; option: string; desc: string }[] = [
  { key: 'collects', option: 'collected', desc: 'the company says it collects or receives it' },
  { key: 'collects_if', option: 'collected only if', desc: 'it is collected only when a condition is met, such as the person choosing to provide it or turning on a feature' },
  { key: 'collects_maybe', option: 'may be collected', desc: 'the sentence hedges: it may or might be collected, or it is named only in a general or vague way' },
  { key: 'not_collected', option: 'not collected', desc: 'the company says it does not collect it at all' },
  { key: 'not_collected_part', option: 'only a narrower part not collected', desc: 'the company says it does not collect or keep a narrower part of it (for example the full card number), or does not keep it after use' },
  { key: 'none', option: 'not stated', desc: 'the sentence does not say whether the company collects it' },
];

interface Answer { type: string; noul?: number; choice?: string; probabilities?: Record<string, number> }
async function ask(state: string, questions: Record<string, unknown>): Promise<Record<string, Answer>> {
  const res = await fetch(`${URL_}/v1/systemone`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state, questions }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return ((await res.json()) as { answers: Record<string, Answer> }).answers;
}

async function read(text: string): Promise<Omit<Prediction, 'id'>> {
  const t0 = performance.now();
  const crit: Record<string, null> = Object.fromEntries([...CATS.map((c) => [c.label, null]), [NONE, null]]);
  const q1: Record<string, unknown> = { about: { type: 'noul', instructions: ABOUT }, cat: { type: 'choice', instructions: CAT_Q, criteria: crit } };
  CATS.forEach((c, i) => { q1[`m${i}`] = { type: 'noul', instructions: `Does this sentence mention ${c.label}?` }; });
  const s1 = await ask(text, q1);
  const p_about = s1.about.noul!;
  const probs = s1.cat.probabilities!;
  const cands = CATS.map((c, i) => ({ ...c, pc: Math.max(probs[c.label], s1[`m${i}`].noul!), keep: probs[c.label] >= 0.05 || s1[`m${i}`].noul! >= 0.7 }))
    .filter((c) => c.keep).sort((a, b) => b.pc - a.pc).slice(0, 10);
  const claims: PredClaim[] = [];
  if (cands.length) {
    const qs: Record<string, unknown> = {};
    cands.forEach((c, i) => {
      qs[`p${i}`] = { type: 'choice', instructions: `What does this sentence from a privacy notice say about the company collecting a person's ${c.label}?`, criteria: Object.fromEntries(POLARITY.map((o) => [o.option, o.desc])) };
    });
    const s2 = await ask(text, qs);
    cands.forEach((c, i) => {
      const pp = s2[`p${i}`].probabilities!;
      const top = POLARITY.reduce((a, b) => (pp[b.option] > pp[a.option] ? b : a));
      if (top.key === 'none') return;
      const neg = top.key.startsWith('not_');
      const pGroup = POLARITY.filter((o) => o.key !== 'none' && o.key.startsWith('not_') === neg).reduce((s, o) => s + pp[o.option], 0);
      const p = c.pc * pGroup;
      claims.push({ category: c.id, polarity: top.key as Polarity, p: Math.round(p * 10000) / 10000, ...(p < 0.5 ? { below_threshold: true } : {}) });
    });
  }
  return { about_collection: p_about >= 0.5, p_about: Math.round(p_about * 10000) / 10000, claims, latency_ms: Math.round(performance.now() - t0) };
}

if (DEV) {
  for (const n of [1, 2, 3, 4, 5]) {
    const notice = readFileSync(join(HERE, '..', 'adversarial', `n${n}.txt`), 'utf8');
    for (const s of splitSentences(notice).filter((x) => x.kind !== 'heading').slice(0, 14)) {
      const r = await read(s.text);
      console.log(`n${n} ${r.latency_ms}ms about=${r.p_about} | ${s.text.slice(0, 110)}\n    ${r.claims.map((c) => `${c.category}:${c.polarity}:${c.p}${c.below_threshold ? '(low)' : ''}`).join('  ')}`);
    }
  }
} else {
  await read('Warm-up sentence: we collect your email address.');
  const preds: Prediction[] = [];
  for (const r of loadRows()) {
    try { preds.push({ id: r.id, ...(await read(r.text)) }); }
    catch (e) { preds.push({ id: r.id, about_collection: false, claims: [], latency_ms: 0, error: String(e).slice(0, 200) }); }
    process.stdout.write('.');
  }
  writeRun(NAME, preds);
  console.log(`\n${NAME}: ${preds.length} sentences`);
}
