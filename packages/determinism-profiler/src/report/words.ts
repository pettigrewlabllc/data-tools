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
  return `${c.name}: ${c.why} ${fix}`;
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
