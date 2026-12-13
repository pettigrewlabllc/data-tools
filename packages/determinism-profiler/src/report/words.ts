import type { Cause, Finding, Report, StepResult, Verdict } from '../types.js';

/** Every user-facing string the report uses, in one place (copy pending Joel's sign-off). */

export const VERDICT: Record<Verdict, string> = {
  same: 'same',
  order: 'same rows, different order',
  float: 'differs in the last few digits',
  values: 'different values',
  rows: 'different row count',
  error: 'failed in some runs',
  failed: 'failed in every run',
  skipped: 'nothing to compare',
};

export const CAUSE: Record<Cause, { name: string; why: string; fix: string }> = {
  timestamp: { name: 'current time', why: 'Uses the current time, so every run gets a new value.', fix: 'Pass the date in as a parameter, or pin it.' },
  random: { name: 'random numbers', why: 'Draws random numbers with no seed.', fix: 'Set a seed before the first draw.' },
  unseeded_model: { name: 'unseeded model', why: 'Trains a model that uses randomness, with no random_state.', fix: 'Pass random_state=42 or similar.' },
  unseeded_sample: { name: 'unseeded sample', why: 'Takes a random sample with no seed.', fix: 'Pass a seed: random_state= in pandas, REPEATABLE (n) in SQL.' },
  unordered_limit: { name: 'LIMIT without ORDER BY', why: "Which rows come back isn't defined.", fix: 'Add an ORDER BY on a unique column.' },
  ties: { name: 'ties', why: "Sorts or ranks on columns that can tie, and which row wins a tie isn't defined.", fix: 'Add a tiebreaker (an id column) to the ORDER BY.' },
  set_order: { name: 'set order', why: 'Depends on the order of a set or an unordered aggregate.', fix: 'Sort first: ORDER BY inside string_agg, sorted() in Python.' },
  float_order: { name: 'adding order', why: 'Adds up decimals in a different order each run, so the last digits move.', fix: 'Round before you compare, or sort before you sum.' },
  ai_step: { name: 'AI step', why: 'Asks a model for an answer.', fix: 'Once you trust its answers, pin them as a rule.' },
};

export const SECTION = {
  failed: { title: "Didn't run", lede: 'These failed with an error in every run, so there was nothing to compare. A step that never runs proves nothing, so fix these first.' },
  origin: { title: 'Where it starts', lede: "These steps changed even though their inputs didn't. Fix these first." },
  inherited: { title: 'Moved because of an earlier step', lede: "These changed because something upstream did. They'll settle once that's fixed." },
  inconclusive: { title: 'Inputs changed between runs', lede: "A source file or table was different between runs, so these can't be pinned on the code." },
  latent: { title: "Could vary, didn't this time", lede: '' },
  candidate: { title: 'Worth a look', lede: "These only matter if the columns you sort or rank by can tie. If they're unique, ignore them." },
  judgment: { title: 'AI steps', lede: "These ask a model for an answer, so they're expected to move. They aren't in the score." },
  notes: { title: 'Notes', lede: '' },
};

export function latentLede(runs: number): string {
  return `These can give a different answer, but they matched in all ${runs} runs.`;
}

export function headline(r: Report): string {
  if (r.static_only) return `Static check only, nothing was run. ${countFindings(r)}`;
  const { same, scored, percent } = r.score;
  const failed = r.steps.filter((s) => s.verdict === 'failed').length;
  const didntRun = failed ? `${failed === 1 ? "1 step didn't run" : `${failed} steps didn't run`} in any of the ${r.runs} runs, so ${failed === 1 ? "it wasn't" : "they weren't"} checked. ` : '';
  if (scored === 0) return didntRun + 'There were no steps to compare.';
  if (same === scored) return didntRun + (failed ? `Every step that ran gave the same answer in all ${r.runs} runs.` : `Every step gave the same answer in all ${r.runs} runs.`);
  const origins = r.steps.filter((s) => s.attribution === 'origin' && !s.judgment).length;
  return didntRun + `${same} of ${scored} steps gave the same answer in all ${r.runs} runs (${percent}%). ` +
    (origins ? `${origins === 1 ? 'One step starts' : `${origins} steps start`} the differences.` : "The rest moved because their inputs did.");
}

function countFindings(r: Report): string {
  const n = r.findings.filter((f) => f.kind === 'definite').length;
  return n ? `Found ${n} thing${n === 1 ? '' : 's'} that can make a run give a different answer.` : 'Found nothing that usually makes a run give a different answer.';
}

export function where(f: { file: string; line?: number; cell?: number }): string {
  if (f.cell !== undefined) return `${f.file}, cell ${f.cell}${f.line && f.line > 1 ? `, line ${f.line}` : ''}`;
  return f.line ? `${f.file}:${f.line}` : f.file;
}

export function whatMoved(s: StepResult): string {
  const parts = s.moved.map((m) => {
    const cols = m.output === 'display' || m.output.startsWith('file:') ? [] : m.columns.filter((c) => c !== '(index)' && !(c === 'value' && m.columns.length <= 2));
    const name = m.output === 'display' ? 'printed output' : m.output === 'result' ? 'result' : m.output.startsWith('file:') ? `${m.output.slice(5)} (the file it wrote)` : m.output;
    // Columns named by a hash came from data (see safe-names.ts): count them, never name them.
    const named = cols.filter((c) => !c.startsWith('#'));
    const hidden = cols.length - named.length;
    const list = [...named.slice(0, 5), ...(named.length > 5 ? ['…'] : []), ...(hidden ? [`${hidden} column${hidden === 1 ? '' : 's'} named by the data`] : [])];
    return `${name}: ${VERDICT[m.verdict]}${list.length ? ` (${list.join(', ')})` : ''}`;
  });
  return parts.join('; ') || VERDICT[s.verdict];
}

export function rowsNote(s: StepResult): string {
  const uniq = [...new Set(s.rows)];
  return uniq.length > 1 ? `rows per run: ${s.rows.join(', ')}` : '';
}

export function causeText(f: Finding): string {
  const c = CAUSE[f.cause];
  let fix = c.fix;
  if (f.cause === 'unseeded_sample') fix = f.file.endsWith('.sql') ? 'Give it a seed: REPEATABLE (n), or (bernoulli, n) in DuckDB.' : 'Pass a seed: random_state=42 or similar.';
  if (f.cause === 'ties' && !f.file.endsWith('.sql')) fix = 'Sort by a tiebreaker column too, like an id.';
  if (f.cause === 'set_order') fix = f.file.endsWith('.sql') ? 'Put an ORDER BY inside the aggregate.' : 'Use sorted() instead of list() on the set.';
  const t = tryLine(f);
  // A split is a sample to the code, but not to the person who wrote it.
  if (f.cause === 'unseeded_sample' && /train_test_split|kfold|shufflesplit/i.test(f.keyword)) {
    return `unseeded split: Splits the data at random with no seed.${t ? ` Fix: ${t}` : ` ${fix}`}`;
  }
  // When there's an exact line to write, it replaces the general advice rather than sitting beside it.
  return `${c.name}: ${c.why} ${t ? `Fix: ${t}` : fix}`;
}

/**
 * The line to write instead, built from what the check matched (its keyword). Only where the fix is
 * mechanical; a timestamp or an AI step needs a decision, not a line.
 */
export function tryLine(f: Finding): string | undefined {
  const k = f.keyword.toLowerCase();
  const sql = f.file.endsWith('.sql');
  // SQL keywords carry the user's own clause after a '|': "using sample|20 rows", "row_number|score desc".
  const [head, arg = '', arg2 = ''] = f.keyword.split('|');
  switch (f.cause) {
    case 'unseeded_sample': {
      if (sql) {
        const n = /\d+(?:\.\d+)?/.exec(arg)?.[0] ?? '10';
        if (/rows/i.test(arg)) return `USING SAMPLE reservoir(${n} ROWS) REPEATABLE (42)`;
        const method = /system|bernoulli|reservoir/i.exec(arg)?.[0]?.toLowerCase() ?? 'bernoulli';
        return head === 'tablesample' ? `TABLESAMPLE ${method}(${n}) REPEATABLE (42)` : `USING SAMPLE ${n}% (${method}, 42)`;
      }
      if (k.includes('train_test_split')) return 'train_test_split(..., random_state=42)';
      if (/kfold|shufflesplit/.test(k)) return `${f.keyword}(..., shuffle=True, random_state=42)`;
      if (k === 'shuffle') return 'shuffle(..., random_state=42)';
      if (k.startsWith('torch')) return 'torch.manual_seed(42) at the top of the notebook';
      if (k === 'rvs') return '.rvs(..., random_state=42)';
      if (k.includes('bootstrap') || k.includes('permutation_test') || k.includes('monte_carlo_test')) return `${f.keyword}(..., random_state=42)`;
      if (k !== 'sample' && k.endsWith('.sample')) return `${f.keyword}(..., seed=42)`; // Spark and polars take seed=
      return '.sample(..., random_state=42)';
    }
    case 'unseeded_model':
      return `${f.keyword}(..., random_state=42)`;
    case 'random':
      if (sql) return 'SELECT setseed(0.42); on the line before';
      if (k.includes('default_rng')) return 'np.random.default_rng(42)';
      if (k.startsWith('torch')) return 'torch.manual_seed(42) at the top of the notebook';
      if (k.startsWith('np.') || k.startsWith('numpy.')) return 'np.random.seed(42) at the top of the notebook';
      if (k.startsWith('random.')) return 'random.seed(42) at the top of the notebook';
      return undefined;
    case 'set_order':
      if (sql) return /string_agg|array_agg|list|group_concat|listagg/.test(k) ? `${f.keyword}(x, ', ' ORDER BY x)` : `${f.keyword}(x ORDER BY id)`;
      if (k.includes('join')) return "', '.join(sorted(set(...)))";
      if (k.startsWith('for')) return 'for x in sorted(set(...)):';
      return 'sorted(set(...))';
    case 'ties':
      if (sql) {
        if (head === 'row_number') return arg ? `ORDER BY ${arg}, <a unique column>` : 'add a unique column to the ORDER BY';
        if (head === 'limit') return arg ? `ORDER BY ${arg}, <a unique column> LIMIT ${arg2 || 'n'}` : undefined;
        if (/^(arg_max|arg_min|max_by|min_by|argmax|argmin)$/.test(head)) {
          const [x, y] = arg.split(/,\s*/);
          return x && y ? `${head}(${x}, (${y}, <a unique column>))` : undefined;
        }
        return undefined; // mode(): no one-line fix
      }
      if (k.startsWith('nlargest') || k.startsWith('nsmallest')) return `.${k.split(/\s/)[0]}(n, keep='all') keeps every tie, or sort by a tiebreaker first`;
      return ".sort_values([<your columns>, <a unique column>])";
    case 'unordered_limit':
      return 'ORDER BY <a unique column> LIMIT n';
    case 'float_order':
      return sql ? 'round(sum(x), 6)' : 'round(x, 6) before you compare or save it';
    default:
      return undefined;
  }
}

export function findingLine(f: Finding): string {
  return `${f.likely_for ? 'likely cause, upstream: ' : ''}${where(f)}  ${causeText(f)}`;
}

const MASK_PLURAL: Record<string, string> = { timestamp: 'timestamps', duration: 'durations', 'progress bar': 'progress bars', 'memory address': 'memory addresses' };

/** "Ignored in printed output: 1 timestamp, 2 durations." Shown on every step that had anything masked. */
export function maskLine(masked: Record<string, number> | undefined): string {
  const parts = Object.entries(masked ?? {}).map(([name, n]) =>
    name in MASK_PLURAL ? `${n} ${n === 1 ? name : MASK_PLURAL[name]}` : `${name} (${n})`);
  return parts.length ? `Ignored in printed output: ${parts.join(', ')}.` : '';
}

export const MASK_NOTE = 'Printed output is compared with timestamps, durations and progress bars masked out. Each step says what it masked. Turn this off with --no-default-masks.';

/** Shown on a minor difference: it's reported, and it doesn't fail the run under the default --fail-on. */
export const MINOR: Record<'order' | 'float' | 'clock', string> = {
  clock: "Only the clock moved here, so this doesn't fail the run. Add --fail-on any to count it.",
  float: "Only the last few digits moved, so this doesn't fail the run. Add --fail-on any to count it.",
  order: "Only the row order moved, so this doesn't fail the run. Add --fail-on any to count it.",
};

export const NO_CAUSE = "No known cause found in the code. Check what it reads that isn't a file or a table (an API, the clock, a global setting).";

/** Numbers that moved: shown with just enough digits that the runs don't all look the same. */
export function spread(values: number[]): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  let p = 4;
  while (p < 17 && Number(min.toPrecision(p)) === Number(max.toPrecision(p))) p++;
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(p))));
  return `${fmt(min)} to ${fmt(max)} across ${values.length} runs`;
}

export const MOVED_NUMBERS = {
  title: 'Numbers that moved',
  lede: 'Single values that came out different between runs, lowest to highest. Shown here only, like the rows above.',
};

/** --show-changed-rows. Terminal only: these lines carry key values, so they never reach a file. */
export const CHANGED_ROWS = {
  title: 'Changed rows',
  lede: 'Key values whose rows differ between two runs, up to 10 per step. They print here and nowhere else, so the report and traces still hold no data.',
  head: (label: string, key: string, a: number, b: number) => `${label} · keyed by ${key} · run ${a} vs run ${b}`,
  change: { only_a: (a: number) => `only in run ${a}`, only_b: (b: number) => `only in run ${b}`, changed: () => 'different values' },
  more: 'More rows differ. These are the first 10 found.',
  noKey: "No single column is unique and never empty, so there's no key to list rows by.",
  notKept: "Couldn't keep a copy of this step's output, so its rows can't be listed.",
  view: "This step is a view, so it's run again whenever it's read. A copy wouldn't match what was compared, so its rows aren't listed.",
  error: "Couldn't list this step's rows (DuckDB hit an error). The rest of the report is unaffected.",
  none: 'Nothing changed that has rows to list.',
  notSupported: '--show-changed-rows works on SQL and dbt steps. A notebook variable has no key to list rows by.',
};
