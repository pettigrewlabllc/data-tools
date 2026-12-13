/**
 * Method 4, combined, built from the saved rules and Jev runs (no model call). Defined before either ran on the
 * held-out set:
 *  combined-fill:
 *    - rules lines win wherever the rules produced a non-conflicting line for the sentence;
 *    - where the rules produced no line, Jev's claims with p >= 0.7 (Jev's probability is the abstain threshold);
 *    - a rules conflicting line is dropped and replaced by Jev's claim for that category if its p >= 0.7;
 *    - about_collection = the rules produced a line, else Jev's p_about >= 0.5.
 *  combined-union: combined-fill plus Jev claims with p >= 0.9 for categories the rules did not name
 *    (no exact or parent/child id among the rules lines).
 * Latency = rules + Jev (both run on every sentence).
 * Run: npx tsx fixtures/privacydiff/heldout/run-combined.ts [--jev RUN_NAME]
 */
import { readRun, writeRun, type Prediction, type PredClaim } from './lib';

const args = process.argv.slice(2);
const JEV = args.includes('--jev') ? args[args.indexOf('--jev') + 1] : 'jev-0.8b';
const SUFFIX = JEV === 'jev-0.8b' ? '' : `-${JEV.replace(/^jev-/, '')}`;
const ABSTAIN = 0.7, UNION = 0.9;

const rules = new Map(readRun('rules').map((p) => [p.id, p]));
const jev = new Map(readRun(JEV).map((p) => [p.id, p]));
const related = (a: string, b: string) => a === b || (a !== 'user' && b !== 'user' && (a.startsWith(b + '.') || b.startsWith(a + '.')));

function combine(id: string, union: boolean): Prediction {
  const r = rules.get(id)!, j = jev.get(id)!;
  const jc = j.claims.filter((c) => (c.p ?? 0) >= ABSTAIN).map(({ below_threshold: _b, ...c }) => c);
  const ok = r.claims.filter((c) => !c.conflicting);
  const conflicted = r.claims.filter((c) => c.conflicting).map((c) => c.category);
  let claims: PredClaim[];
  let source: string;
  if (!r.claims.length) { claims = jc; source = jc.length ? 'jev' : 'none'; }
  else {
    claims = [...ok, ...jc.filter((c) => conflicted.includes(c.category))];
    source = conflicted.length ? 'rules+jev-conflict' : 'rules';
  }
  if (union && r.claims.length) {
    const extra = j.claims.filter((c) => (c.p ?? 0) >= UNION && !r.claims.some((x) => related(x.category, c.category))).map(({ below_threshold: _b, ...c }) => c);
    if (extra.length) { claims = [...claims, ...extra]; source += '+jev-union'; }
  }
  return { id, about_collection: r.claims.length ? true : (j.p_about ?? 0) >= 0.5, p_about: j.p_about, claims, latency_ms: Math.round(r.latency_ms + j.latency_ms), source };
}

for (const union of [false, true]) {
  const name = (union ? 'combined-union' : 'combined-fill') + SUFFIX;
  const preds = [...rules.keys()].map((id) => combine(id, union));
  writeRun(name, preds);
  const by = new Map<string, number>(); for (const p of preds) by.set(p.source!, (by.get(p.source!) ?? 0) + 1);
  console.log(name, Object.fromEntries(by));
}
