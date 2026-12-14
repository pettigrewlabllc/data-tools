import { identity, type Fingerprint } from './fingerprint.js';
import type { Finding, Report, StepResult, Trace, TraceStep, Verdict } from './types.js';

const RANK: Record<Verdict, number> = { same: 0, skipped: 0, order: 1, float: 2, values: 3, rows: 4, error: 5, failed: 6 };
export const worst = (a: Verdict, b: Verdict): Verdict => (RANK[b] > RANK[a] ? b : a);

/** Verdict for one output across runs (§2 of the design spec). */
export function outputVerdict(fps: (Fingerprint | undefined)[]): { verdict: Verdict; columns: string[] } {
  if (fps.some((f) => f === undefined)) return { verdict: fps.every((f) => f === undefined) ? 'same' : 'values', columns: [] };
  const all = fps as Fingerprint[];
  if (all.every((f) => f.skipped)) return { verdict: 'skipped', columns: [] };
  const eq = (k: keyof Fingerprint) => all.every((f) => f[k] === all[0][k]);
  const orderMatters = all[0].order_matters;
  const columns = Object.keys(all[0].columns).filter((c) => !all.every((f) => f.columns[c] === all[0].columns[c]));
  if (!eq('rows')) return { verdict: 'rows', columns };
  if (eq('unordered')) return { verdict: orderMatters && !eq('ordered') ? 'order' : 'same', columns: [] };
  if (eq('rounded')) return { verdict: 'float', columns };
  return { verdict: 'values', columns };
}

/** Input ids look like "<step_id>#<output>"; the producing step is the part before '#'. */
/** The unmasked printed output, kept beside the masked one (see compareRuns). */
export const RAW = 'display (unmasked)';

export const producerOf = (inputId: string) => inputId.split('#')[0];

export function compareRuns(traces: Trace[], findings: Finding[]): Pick<Report, 'steps' | 'sources' | 'score' | 'findings'> {
  const first = traces[0];
  const byId = traces.map((t) => new Map(t.steps.map((s) => [s.step_id, s])));
  const results = new Map<string, StepResult>();

  for (const s0 of first.steps) {
    const runs = byId.map((m) => m.get(s0.step_id)).filter((s): s is TraceStep => !!s);
    const inputIds = [...new Set(runs.flatMap((r) => Object.keys(r.input_hashes)))];
    const changed = inputIds.filter((id) => !runs.every((r) => r.input_hashes[id] === runs[0].input_hashes[id]));
    // Masks only quiet a step whose inputs held still. A step fed a moving input is compared on its raw
    // printed output, so a real difference arriving from upstream (a timestamp column) is never masked away.
    const rawDisplay = changed.length > 0 && runs.some((r) => RAW in r.outputs);
    const outputOf = (r: TraceStep, name: string) => (name === 'display' && rawDisplay ? r.outputs[RAW] ?? r.outputs.display : r.outputs[name]);
    const outputNames = [...new Set(runs.flatMap((r) => Object.keys(r.outputs)))].filter((n) => n !== RAW);
    // Failing in some runs but not others (or failing differently) is itself a difference. Failing the same
    // way in every run is not "same": a step that never ran proves nothing, so it gets its own verdict.
    const errs = runs.map((r) => (r.status === 'error' ? r.error ?? 'error' : r.status === 'not_run' ? 'did not run' : ''));
    // A step that fails every run but was fed different inputs each time isn't "failed the same way": its
    // failure depends on what upstream handed it (a cast that breaks on some samples). That's a difference
    // inherited from upstream, so it's 'error', which keeps the exit code from flipping between runs.
    // The same goes one step further down: when the upstream step failed on what it was handed in every run,
    // the step after it has no input at all, so it fails the same way each time with nothing "changed". Its
    // failure still traces back to that upstream difference, so it's 'error' too, never 'failed' (which would
    // flip the exit code to 2 whenever every sampled run happened to break the cast).
    const erroredParents = errs[0] && !changed.length && errs.every((e) => e === errs[0])
      ? s0.parents.filter((p) => results.get(p)?.verdict === 'error')
      : [];
    const upstream = changed.length ? changed : erroredParents;
    let verdict: Verdict = !errs.every((e) => e === errs[0]) ? 'error' : errs[0] ? (upstream.length ? 'error' : 'failed') : 'same';
    const moved: StepResult['moved'] = [];
    if (verdict === 'same') {
      let anyHashable = outputNames.length === 0;
      for (const name of outputNames) {
        const v = outputVerdict(runs.map((r) => outputOf(r, name)));
        if (v.verdict !== 'skipped') anyHashable = true;
        if (v.verdict !== 'same' && v.verdict !== 'skipped') moved.push({ output: name, ...v, ...(runs.every((r) => (outputOf(r, name)?.rows ?? 0) <= 1) ? { single: true } : {}) });
        verdict = worst(verdict, v.verdict);
      }
      if (!anyHashable) verdict = 'skipped';
    }

    let attribution: StepResult['attribution'] = 'none';
    const from = new Set<string>();
    if (verdict !== 'same' && verdict !== 'skipped' && verdict !== 'failed' && s0.kind !== 'source') {
      if (upstream.length === 0) attribution = 'origin';
      else {
        let fromSource = false;
        // Walk back through changed inputs to the steps that started it. A producer that didn't move
        // itself (it only passed the input along) is walked through, not stopped at.
        const seen = new Set<string>();
        const walk = (id: string) => {
          const p = results.get(producerOf(id));
          if (!p || seen.has(p.step_id)) return;
          seen.add(p.step_id);
          if (p.kind === 'source') { fromSource = true; from.add(p.step_id); }
          else if (p.attribution === 'origin') from.add(p.step_id);
          else if (p.from.length) { p.from.forEach((x) => from.add(x)); if (p.attribution === 'inconclusive') fromSource = true; }
          else p.changed_inputs.forEach(walk);
        };
        upstream.forEach(walk);
        attribution = fromSource ? 'inconclusive' : 'inherited';
      }
    }
    results.set(s0.step_id, {
      step_id: s0.step_id,
      kind: s0.kind,
      label: s0.label,
      location: s0.location,
      verdict,
      attribution,
      judgment: runs.some((r) => r.judgment),
      moved,
      from: [...from],
      changed_inputs: changed,
      rows: runs.map((r) => Math.max(0, ...Object.entries(r.outputs).filter(([k, f]) => k !== RAW && !f.skipped).map(([, f]) => f.rows))),
      findings: [],
      duration_ms: runs.map((r) => r.duration_ms),
      ...(verdict === 'failed' ? { error_kind: errs[0] } : {}),
      ...(rawDisplay ? {} : maskCounts(runs)),
    });
  }

  // Findings: settle their status against what the runs showed.
  const out: Finding[] = [];
  for (const f of findings) {
    const r = results.get(f.step);
    const g = { ...f };
    if (!r) g.status = f.kind === 'candidate' ? 'candidate' : 'latent';
    else if (r.verdict === 'failed') g.status = 'not_checked';
    else if (r.attribution === 'origin') {
      const hasDefinite = r && findings.some((x) => x.step === f.step && x.kind === 'definite');
      g.status = f.kind === 'candidate' && hasDefinite ? 'candidate' : 'confirmed';
    } else if (r.attribution === 'inherited' || r.attribution === 'inconclusive') g.status = 'upstream';
    else g.status = f.kind === 'candidate' ? 'candidate' : 'latent';
    out.push(g);
    r?.findings.push(g);
  }
  for (const r of results.values()) {
    if (r.attribution === 'origin' && r.verdict === 'float') {
      const g: Finding = {
        file: r.location.file, line: r.location.line ?? 1, cell: r.location.cell, cause: 'float_order',
        keyword: 'float', kind: 'runtime', step: r.step_id, status: 'confirmed',
      };
      r.findings.push(g);
      out.push(g);
    }
  }

  // The same place can be reported twice (a function body and its call). Keep the strongest reading.
  const RANKS = { confirmed: 4, upstream: 3, latent: 2, candidate: 1, not_checked: 1, pending: 0 } as const;
  const best = new Map<string, Finding>();
  for (const f of out) {
    const k = `${f.file}|${f.cell ?? ''}|${f.line}|${f.cause}`;
    const prev = best.get(k);
    if (!prev || RANKS[f.status] > RANKS[prev.status]) best.set(k, f);
  }
  const kept = new Set(best.values());
  for (const r of results.values()) r.findings = r.findings.filter((f) => kept.has(f));
  // Likely causes upstream. An origin whose own code has no cause often reads from a step that does but
  // didn't move itself: an unseeded model built in one cell and fit in the next, or a dbt ephemeral model.
  // Walk its parents, nearest first, to the first step with a definite cause that the runs didn't confirm,
  // and name that as the likely cause instead of saying "no known cause".
  const parentsOf = new Map(first.steps.map((s) => [s.step_id, s.parents]));
  for (const r of results.values()) {
    if (r.attribution !== 'origin' || r.findings.some((f) => f.status === 'confirmed')) continue;
    const seen = new Set<string>([r.step_id]);
    let level = [...(parentsOf.get(r.step_id) ?? [])];
    let found: Finding[] = [];
    while (level.length && !found.length) {
      const next: string[] = [];
      for (const id of level) {
        if (seen.has(id)) continue;
        seen.add(id);
        const p = results.get(id);
        if (p && p.verdict !== 'same') continue; // a parent that moved is its own story
        // Only a cause that can carry hidden state forward explains a later change: an unseeded model (its
        // randomness shows up when it's fit or used), or anything in a step that isn't a step of its own (a dbt
        // ephemeral model). A clock read or a sample in a parent that matched every run can't: its value
        // didn't move.
        found.push(...out.filter((f) => f.step === id && f.kind === 'definite' && (f.status === 'latent' || f.status === 'pending') &&
          (!p || f.cause === 'unseeded_model')));
        next.push(...(parentsOf.get(id) ?? []));
      }
      level = next;
    }
    for (const f of found) {
      f.status = 'confirmed';
      f.likely_for = r.step_id;
      r.findings.push(f);
      results.get(f.step)?.findings.splice(results.get(f.step)!.findings.indexOf(f), 1);
    }
  }

  // Minor differences: reported, but they don't fail the run under the default --fail-on. A clock-only origin
  // reads the clock in its own code (never through a promoted cause) and only a single value or printed
  // output moved (start = time.time(), "took 1.2s"). A step downstream is minor only if every input that
  // moved came from a minor step AND its own change is of the same small kind. So seed = int(time.time())
  // feeding .sample() is minor at the seed and a real change at the sample, which fails the run.
  const scalarOnly = (r: StepResult) => r.moved.every((m) => m.output === 'display' || m.single);
  for (const r of results.values()) {
    if (r.attribution === 'origin') {
      if (r.verdict === 'order' || r.verdict === 'float') { r.minor = r.verdict; continue; }
      const causes = r.findings.filter((f) => f.status === 'confirmed');
      if (causes.length && causes.every((f) => f.cause === 'timestamp' && !f.likely_for) && scalarOnly(r)) r.minor = 'clock';
    } else if (r.attribution === 'inherited') {
      const producers = r.changed_inputs.map((id) => results.get(producerOf(id)));
      if (!producers.length || !producers.every((p) => p?.minor)) continue;
      if (r.verdict === 'order' || r.verdict === 'float') r.minor = r.verdict;
      else if (producers.every((p) => p?.minor === 'clock') && scalarOnly(r)) r.minor = 'clock';
    }
  }
  const all = [...results.values()];
  const steps = all.filter((r) => r.kind !== 'source');
  const sources = all.filter((r) => r.kind === 'source');
  // Steps that never ran aren't scored: they're reported on their own, above everything else.
  const scored = steps.filter((r) => !r.judgment && r.verdict !== 'skipped' && r.verdict !== 'failed');
  const same = scored.filter((r) => r.verdict === 'same').length;
  return {
    steps,
    sources,
    findings: out.filter((f) => kept.has(f)),
    // No checked steps means no score, never a reassuring 100.
    score: { same, scored: scored.length, percent: scored.length ? Math.round((1000 * same) / scored.length) / 10 : 0 },
  };
}

function maskCounts(runs: TraceStep[]): { masked?: Record<string, number> } {
  const m: Record<string, number> = {};
  for (const r of runs) for (const [k, n] of Object.entries(r.masked ?? {})) m[k] = Math.max(m[k] ?? 0, n);
  return Object.keys(m).length ? { masked: m } : {};
}
