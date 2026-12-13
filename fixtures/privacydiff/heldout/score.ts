/**
 * Scores saved predictions (runs/<method>.jsonl) against the held-out labels. No model is needed and the output is
 * deterministic: it writes scores.md and scores.json next to this file. Run: npm run eval:heldout
 *
 * Rules fixed before any method ran on the held-out set:
 *  - A prediction counts at the method's default operating point: claims with below_threshold are left out of every
 *    metric except calibration and the precision-vs-coverage table.
 *  - Groups: collects-ish = collects | collects_maybe | collects_if; negative = not_collected | not_collected_part.
 *  - Category detection: micro P/R/F1 over (sentence, category) pairs whose polarity is collects-ish, gold vs predicted.
 *    Strict = the exact id. Lenient = also counts a predicted id that is an ancestor or descendant of the gold id
 *    (e.g. user.location for user.location.precise) as a match, one-to-one, exact matches first; the root "user"
 *    matches only itself. Both are reported; strict is the headline.
 *  - not_collected and not_collected_part are scored as separate sets of (sentence, category) pairs, plus a combined
 *    "any negative" set that ignores the full/part distinction.
 *  - Polarity accuracy: over gold claims whose category the method predicted (strict id, else a lenient relative),
 *    with any polarity; compared in 2 groups (collects-ish vs negative; "none" cannot occur on a matched pair) and
 *    in the 5 raw polarities.
 *  - Rules' conflicting lines count as collects-ish for detection, are left out of polarity, and are listed apart.
 *  - Calibration (methods that give p): every emitted claim, including below-threshold ones, is correct when gold
 *    has the same (sentence, exact category) in the same group. ECE over 10 equal-width bins.
 */
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, RUNS, loadRows, readRun, group, type Row, type Prediction, type PredClaim, type GoldClaim } from './lib';

const rows = loadRows();
const byId = new Map(rows.map((r) => [r.id, r]));
const methods = readdirSync(RUNS).filter((f) => f.endsWith('.jsonl')).map((f) => f.replace(/\.jsonl$/, '')).sort();

const r3 = (x: number) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : NaN);
const div = (a: number, b: number) => (b === 0 ? NaN : a / b);
const related = (a: string, b: string) => a === b || (a !== 'user' && b !== 'user' && (a.startsWith(b + '.') || b.startsWith(a + '.')));

interface PRF { tp: number; fp: number; fn: number }
const prf = (x: PRF) => { const p = div(x.tp, x.tp + x.fp), r = div(x.tp, x.tp + x.fn); return { p: r3(p), r: r3(r), f1: r3(div(2 * p * r, p + r)), tp: x.tp, fp: x.fp, fn: x.fn }; };

/** One-to-one matching of two category lists. Returns matched count. */
function matchCount(gold: string[], pred: string[], lenient: boolean): number {
  const g = [...new Set(gold)], p = [...new Set(pred)];
  const usedP = new Set<number>(), usedG = new Set<number>();
  let n = 0;
  g.forEach((c, i) => { const j = p.findIndex((x, k) => !usedP.has(k) && x === c); if (j >= 0) { usedP.add(j); usedG.add(i); n++; } });
  if (lenient) g.forEach((c, i) => { if (usedG.has(i)) return; const j = p.findIndex((x, k) => !usedP.has(k) && related(x, c)); if (j >= 0) { usedP.add(j); usedG.add(i); n++; } });
  return n;
}
function addSet(acc: PRF, gold: string[], pred: string[], lenient: boolean) {
  const g = new Set(gold).size, p = new Set(pred).size, m = matchCount(gold, pred, lenient);
  acc.tp += m; acc.fn += g - m; acc.fp += p - m;
}

const active = (p: Prediction) => p.claims.filter((c) => !c.below_threshold);
const isCollect = (c: { polarity: string }) => !c.polarity.startsWith('not_');

function scoreSubset(preds: Prediction[], subset: Row[]) {
  const ids = new Set(subset.map((r) => r.id));
  const ps = preds.filter((p) => ids.has(p.id));
  let aboutRight = 0;
  const det = { strict: { tp: 0, fp: 0, fn: 0 }, lenient: { tp: 0, fp: 0, fn: 0 } };
  const nc = { strict: { tp: 0, fp: 0, fn: 0 }, lenient: { tp: 0, fp: 0, fn: 0 } };
  const part = { strict: { tp: 0, fp: 0, fn: 0 }, lenient: { tp: 0, fp: 0, fn: 0 } };
  const anyNeg = { strict: { tp: 0, fp: 0, fn: 0 }, lenient: { tp: 0, fp: 0, fn: 0 } };
  let polN = 0, pol2 = 0, pol5 = 0;
  for (const p of ps) {
    const r = byId.get(p.id)!;
    if (p.about_collection === r.about_collection) aboutRight++;
    const pc = active(p);
    const sets = (pred: PredClaim[], gold: GoldClaim[], f: (c: { polarity: string; conflicting?: boolean }) => boolean, acc: { strict: PRF; lenient: PRF }) => {
      const g = gold.filter(f).map((c) => c.category), q = pred.filter(f).map((c) => c.category);
      addSet(acc.strict, g, q, false); addSet(acc.lenient, g, q, true);
    };
    sets(pc, r.claims, (c) => isCollect(c), det);
    sets(pc, r.claims, (c) => c.polarity === 'not_collected' && !c.conflicting, nc);
    sets(pc, r.claims, (c) => c.polarity === 'not_collected_part' && !c.conflicting, part);
    sets(pc, r.claims, (c) => !isCollect(c) && !c.conflicting, anyNeg);
    const pol = pc.filter((c) => !c.conflicting);
    for (const g of r.claims) {
      const m = pol.find((c) => c.category === g.category && group(c.polarity) === group(g.polarity))
        ?? pol.find((c) => c.category === g.category) ?? pol.find((c) => related(c.category, g.category));
      if (!m) continue;
      polN++;
      if (group(m.polarity) === group(g.polarity)) pol2++;
      if (m.polarity === g.polarity) pol5++;
    }
  }
  return {
    n: ps.length,
    about_acc: r3(aboutRight / ps.length),
    detect_strict: prf(det.strict), detect_lenient: prf(det.lenient),
    notcol_strict: prf(nc.strict), notcol_lenient: prf(nc.lenient),
    part_strict: prf(part.strict), part_lenient: prf(part.lenient),
    anyneg_strict: prf(anyNeg.strict), anyneg_lenient: prf(anyNeg.lenient),
    polarity: { matched: polN, acc2: r3(pol2 / polN), acc5: r3(pol5 / polN) },
  };
}

function calibration(preds: Prediction[], subset: Row[]) {
  const ids = new Set(subset.map((r) => r.id));
  const items: { p: number; ok: boolean; neg: boolean }[] = [];
  const about: { p: number; ok: boolean }[] = [];
  let goldClaims = 0, goldNeg = 0;
  for (const r of subset) { goldClaims += new Set(r.claims.map((c) => `${c.category}|${group(c.polarity)}`)).size; goldNeg += new Set(r.claims.filter((c) => !isCollect(c)).map((c) => c.category)).size; }
  for (const p of preds) {
    if (!ids.has(p.id)) continue;
    const r = byId.get(p.id)!;
    if (typeof p.p_about === 'number') about.push({ p: p.p_about, ok: r.about_collection });
    const seen = new Set<string>();
    for (const c of p.claims) {
      if (typeof c.p !== 'number' || c.conflicting) continue;
      const k = `${c.category}|${group(c.polarity)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push({ p: c.p, neg: !isCollect(c), ok: r.claims.some((g) => g.category === c.category && group(g.polarity) === group(c.polarity)) });
    }
  }
  if (!items.length) return null;
  const ece = (xs: { p: number; ok: boolean }[]) => {
    let e = 0; const bins: { lo: number; n: number; conf: number; acc: number }[] = [];
    for (let b = 0; b < 10; b++) {
      const lo = b / 10, hi = (b + 1) / 10;
      const inBin = xs.filter((x) => x.p >= lo && (b === 9 ? x.p <= hi : x.p < hi));
      if (!inBin.length) continue;
      const conf = inBin.reduce((s, x) => s + x.p, 0) / inBin.length, acc = inBin.filter((x) => x.ok).length / inBin.length;
      e += (inBin.length / xs.length) * Math.abs(conf - acc);
      bins.push({ lo, n: inBin.length, conf: r3(conf), acc: r3(acc) });
    }
    return { ece: r3(e), n: xs.length, bins };
  };
  const table = [0.5, 0.7, 0.9].map((t) => {
    const kept = items.filter((x) => x.p >= t), keptNeg = kept.filter((x) => x.neg);
    return {
      t, kept: kept.length, precision: r3(div(kept.filter((x) => x.ok).length, kept.length)),
      recall: r3(div(kept.filter((x) => x.ok).length, goldClaims)),
      neg_kept: keptNeg.length, neg_precision: r3(div(keptNeg.filter((x) => x.ok).length, keptNeg.length)), neg_recall: r3(div(keptNeg.filter((x) => x.ok).length, goldNeg)),
    };
  });
  return { claims: ece(items), about: about.length ? ece(about) : null, negatives: ece(items.filter((x) => x.neg)), table };
}

function conflicts(preds: Prediction[]) {
  const out: string[] = [];
  for (const p of preds) for (const c of p.claims) if (c.conflicting) {
    const g = byId.get(p.id)!.claims.filter((x) => x.category === c.category).map((x) => x.polarity);
    out.push(`${p.id} ${c.category} (gold: ${g.length ? g.join(', ') : 'none'})`);
  }
  return out;
}

const subsets: [string, Row[]][] = [
  ['all', rows],
  ['excl. ambiguous', rows.filter((r) => !r.ambiguous)],
  ['easy', rows.filter((r) => r.difficulty === 'easy')],
  ['hard', rows.filter((r) => r.difficulty === 'hard')],
  ['hard excl. ambiguous', rows.filter((r) => r.difficulty === 'hard' && !r.ambiguous)],
];

const result: Record<string, unknown> = {};
const md: string[] = ['# Held-out scores (generated by score.ts; do not edit)', '', `Rows: ${rows.length} (${rows.filter((r) => r.ambiguous).length} ambiguous, ${rows.filter((r) => r.difficulty === 'easy').length} easy).`, ''];
const fmt = (x: number) => (Number.isNaN(x) ? 'n/a' : x.toFixed(3));

for (const [name, subset] of subsets) {
  md.push(`## ${name} (n=${subset.length})`, '', '| method | about acc | detect P | detect R | detect F1 | detect F1 lenient | not_collected P | not_collected R | part P | part R | any-neg P (lenient) | any-neg R (lenient) | polarity acc (2) | polarity acc (5) | matched |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const m of methods) {
    const s = scoreSubset(readRun(m), subset);
    (result[m] ??= {} as Record<string, unknown>) as Record<string, unknown>;
    (result[m] as Record<string, unknown>)[name] = s;
    md.push(`| ${m} | ${fmt(s.about_acc)} | ${fmt(s.detect_strict.p)} | ${fmt(s.detect_strict.r)} | ${fmt(s.detect_strict.f1)} | ${fmt(s.detect_lenient.f1)} | ${fmt(s.notcol_strict.p)} (${s.notcol_strict.tp}/${s.notcol_strict.tp + s.notcol_strict.fp}) | ${fmt(s.notcol_strict.r)} (${s.notcol_strict.tp}/${s.notcol_strict.tp + s.notcol_strict.fn}) | ${fmt(s.part_strict.p)} (${s.part_strict.tp}/${s.part_strict.tp + s.part_strict.fp}) | ${fmt(s.part_strict.r)} | ${fmt(s.anyneg_lenient.p)} (${s.anyneg_lenient.tp}/${s.anyneg_lenient.tp + s.anyneg_lenient.fp}) | ${fmt(s.anyneg_lenient.r)} (${s.anyneg_lenient.tp}/${s.anyneg_lenient.tp + s.anyneg_lenient.fn}) | ${fmt(s.polarity.acc2)} | ${fmt(s.polarity.acc5)} | ${s.polarity.matched} |`);
  }
  md.push('');
}

md.push('## Calibration and precision vs coverage (all rows)', '');
for (const m of methods) {
  const c = calibration(readRun(m), rows);
  if (!c) continue;
  (result[m] as Record<string, unknown>).calibration = c;
  md.push(`### ${m}`, '', `Claim ECE ${fmt(c.claims.ece)} over ${c.claims.n} emitted claims; negative-claim ECE ${fmt(c.negatives.ece)} over ${c.negatives.n}${c.about ? `; about_collection ECE ${fmt(c.about.ece)}` : ''}.`, '',
    '| bin | n | mean p | accuracy |', '|---|---|---|---|', ...c.claims.bins.map((b) => `| ${b.lo.toFixed(1)} | ${b.n} | ${fmt(b.conf)} | ${fmt(b.acc)} |`), '',
    '| threshold | claims kept | precision | recall | negatives kept | negative precision | negative recall |', '|---|---|---|---|---|---|---|',
    ...c.table.map((t) => `| ${t.t} | ${t.kept} | ${fmt(t.precision)} | ${fmt(t.recall)} | ${t.neg_kept} | ${fmt(t.neg_precision)} | ${fmt(t.neg_recall)} |`), '');
}

md.push('## Latency per sentence (ms, from the saved runs)', '', '| method | mean | median | max |', '|---|---|---|---|');
for (const m of methods) {
  const l = readRun(m).map((p) => p.latency_ms).sort((a, b) => a - b);
  const lat = { mean: r3(l.reduce((s, x) => s + x, 0) / l.length), median: r3(l[Math.floor(l.length / 2)]), max: r3(l[l.length - 1]) };
  (result[m] as Record<string, unknown>).latency_ms = lat;
  md.push(`| ${m} | ${lat.mean.toFixed(1)} | ${lat.median.toFixed(1)} | ${lat.max.toFixed(1)} |`);
}
md.push('');

for (const m of methods) {
  const c = conflicts(readRun(m));
  if (c.length) md.push(`## ${m}: conflicting lines (scored apart)`, '', ...c.map((x) => `- ${x}`), '');
  const errs = readRun(m).filter((p) => p.error);
  if (errs.length) md.push(`## ${m}: ${errs.length} sentences with errors`, '', ...errs.map((p) => `- ${p.id}: ${p.error}`), '');
}

writeFileSync(join(HERE, 'scores.md'), md.join('\n'));
writeFileSync(join(HERE, 'scores.json'), JSON.stringify(result, null, 2) + '\n');
console.log(md.join('\n'));
