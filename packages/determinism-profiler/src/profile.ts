import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { compareRuns } from './compare.js';
import { renderHtml } from './report/html.js';
import { renderMarkdown } from './report/markdown.js';
import { planDbt, runDbtOnce } from './runners/dbt.js';
import { EnvError, findJupyter, planNotebook, runNotebookOnce } from './runners/notebook.js';
import { planSql, runSqlOnce, selectSql } from './runners/sql.js';
import type { Finding, InputKind, Report, Trace, TraceStep } from './types.js';
import { VERSION } from './version.js';
import { ADDRESS_MASK, DEFAULT_MASKS, loadSanitize, type Mask } from './masks.js';
import { MASK_NOTE } from './report/words.js';
import { allowedNames, dataFilesUnder, headerRow, scrubColumns, scrubPaths } from './safe-names.js';
import { changedRows, type ChangedRowsResult, type KeepPolicy, type KeptRun } from './changed-rows.js';
import { identity, type Fingerprint } from './fingerprint.js';

function readSanitize(path: string): Mask[] {
  if (!existsSync(path)) throw new EnvError(`There's no sanitize file at ${path}.`);
  try { return loadSanitize(path); } catch (e) { throw new EnvError((e as Error).message); }
}

export { EnvError };

export interface ProfileOptions {
  runs?: number;
  cells?: string;
  select?: string[];
  staticOnly?: boolean;
  jupyter?: string;
  dbt?: string;
  kernel?: string;
  /** nbval-format file of extra masks for notebook printed output. */
  sanitize?: string;
  /** false turns off the built-in timestamp, duration and progress-bar masks. */
  defaultMasks?: boolean;
  /** SQL and dbt: list up to 10 changed key values per changed step, in the terminal only. */
  showChangedRows?: boolean;
  duckdbPath?: string;
  onRun?: (run: number, of: number, firstMs?: number) => void;
}

export function detectKind(path: string): InputKind {
  const abs = resolve(path);
  if (!existsSync(abs)) throw new EnvError(`There's nothing at ${path}.`);
  if (abs.endsWith('.ipynb')) return 'notebook';
  if (statSync(abs).isDirectory()) {
    if (existsSync(join(abs, 'dbt_project.yml'))) return 'dbt';
    const hasSql = (d: string): boolean => readdirSync(d, { withFileTypes: true }).some((e) =>
      !e.name.startsWith('.') && (e.isDirectory() ? e.name !== 'node_modules' && hasSql(join(d, e.name)) : e.name.endsWith('.sql')));
    if (hasSql(abs)) return 'sql';
  } else if (abs.endsWith('.sql')) return 'sql';
  throw new EnvError(`${path} isn't a notebook (.ipynb), a folder of .sql files, or a dbt project.`);
}

export interface ProfileResult {
  report: Report;
  traces: Trace[];
  /** --show-changed-rows only. Holds key values: print it, never write it (PRD D1). */
  changedRows?: ChangedRowsResult[] | 'not_supported';
  /** --show-changed-rows only: single numbers that moved, with their value in each run. Print, never write. */
  movedNumbers?: MovedNumber[];
}

export interface MovedNumber { step_id: string; label: string; name: string; values: number[] }

export async function profile(path: string, opts: ProfileOptions = {}): Promise<ProfileResult> {
  const kind = detectKind(path);
  const runs = opts.staticOnly ? 0 : Math.max(2, opts.runs ?? 3);
  const name = basename(resolve(path));
  const notes: string[] = [];
  let findings: Finding[] = [];
  let runOnce: (i: number) => Promise<{ steps: TraceStep[]; notes: string[]; kept?: KeptRun; values?: Map<string, number> }>;
  const runValues: Map<string, number>[] = [];
  const traces: Trace[] = [];
  // Run 1 keeps every step; later runs only steps that differ from run 1 (memory follows what changed).
  const keep: KeepPolicy | undefined = opts.showChangedRows && !opts.staticOnly && kind !== 'notebook'
    ? (id, outputs) => {
      if (!traces.length) return true;
      const base = traces[0].steps.find((s) => s.step_id === id);
      return !base || outputSig(base.outputs) !== outputSig(outputs);
    }
    : undefined;
  const params: Record<string, string | number | boolean> = { runs };
  let allowed = new Set<string>();
  let baseDir = '.';

  if (kind === 'sql') {
    const plan = planSql(path);
    findings = plan.findings;
    const include = opts.select?.length ? selectSql(plan, opts.select) : null;
    if (include) {
      notes.push(`Profiled ${include.size} of ${plan.steps.filter((s) => s.isStep).length} steps: the ones you picked and the steps they read from.`);
      findings = findings.filter((f) => include.has(f.step));
      params.select = true;
    }
    runOnce = async () => ({ ...(await runSqlOnce(plan, include, keep)), notes: [] });
    allowed = allowedNames(plan.steps.map((s) => s.statement.text), dataFilesUnder(plan.root));
    baseDir = plan.root;
  } else if (kind === 'notebook') {
    const env = opts.staticOnly ? { jupyter: '', python: findJupyterPython(opts.jupyter) } : findJupyter(opts.jupyter);
    const plan = planNotebook(path, env.python, opts.cells);
    findings = plan.findings;
    if (plan.scopeNote) notes.push(plan.scopeNote);
    if (opts.cells) params.cells = true;
    if (opts.kernel) params.kernel = opts.kernel;
    if (!opts.staticOnly) notes.push("Images and widgets in cell output aren't compared.");
    const masks = [ADDRESS_MASK, ...(opts.defaultMasks === false ? [] : DEFAULT_MASKS), ...(opts.sanitize ? readSanitize(opts.sanitize) : [])];
    if (opts.defaultMasks === false) params.default_masks = false;
    if (opts.sanitize) params.sanitize = true;
    runOnce = async () => await runNotebookOnce(plan, { jupyter: env.jupyter, kernel: opts.kernel, masks, values: !!opts.showChangedRows });
    allowed = allowedNames(plan.cells.map((c) => c.source), dataFilesUnder(plan.dir));
    baseDir = plan.dir;
  } else {
    const plan = planDbt(path, { dbt: opts.dbt, duckdbPath: opts.duckdbPath, select: opts.select, staticOnly: opts.staticOnly });
    findings = plan.findings;
    params.full_refresh = true;
    if (opts.select?.length) params.select = true;
    runOnce = (i) => runDbtOnce(plan, i, keep);
    allowed = allowedNames(modelTexts(plan.dir), dataFilesUnder(plan.dir));
    baseDir = plan.dir;
  }

  if (keep) params.show_changed_rows = true;
  const kept: KeptRun[] = [];
  let firstMs: number | undefined;
  try {
    for (let i = 1; i <= runs; i++) {
      opts.onRun?.(i, runs, firstMs);
      const started_at = new Date().toISOString();
      const t0 = Date.now();
      const r = await runOnce(i);
      if (i === 1) firstMs = Date.now() - t0;
      if (r.kept) kept[i - 1] = r.kept;
    if (r.values) runValues[i - 1] = r.values;
      for (const n of r.notes) if (!notes.includes(n)) notes.push(n);
      traces.push({ schema: 'determinism-profiler/trace@1', tool_version: VERSION, input: { kind, name }, run: i, started_at, params, steps: r.steps, notes: r.notes });
    }

    // Column names that came from data (a pivot) never reach a file. See safe-names.ts.
  // The header row of every file a run read counts as names the user's data defines (../data/orders.csv too).
  for (const t of traces) for (const st of t.steps) if (st.kind === 'source') for (const h of headerRow(resolve(baseDir, st.location.file))) { allowed.add(h); allowed.add(h.toLowerCase()); }
  scrubColumns(traces, allowed);
  scrubPaths(traces, allowed);

  const compared = runs
      ? compareRuns(traces, findings)
      : { steps: [], sources: [], findings: findings.map((f) => ({ ...f, status: f.kind === 'candidate' ? 'candidate' as const : 'latent' as const })), score: { same: 0, scored: 0, percent: 0 } };
    if (kind === 'notebook' && opts.defaultMasks !== false && compared.steps.some((s) => s.masked)) notes.push(MASK_NOTE);
    const report: Report = {
      schema: 'determinism-profiler/report@1',
      tool_version: VERSION,
      input: { kind, name },
      runs,
      generated_at: new Date().toISOString(),
      ...compared,
      notes,
      static_only: !!opts.staticOnly,
    };
    let changed: ProfileResult['changedRows'];
    if (opts.showChangedRows && !opts.staticOnly) {
      changed = kind === 'notebook' ? 'not_supported' : await changedRows(report.steps, kept, (id) => firstDiffering(traces, id));
    }
    const movedNumbers = opts.showChangedRows && runValues.length > 1 ? numbersThatMoved(report, runValues) : undefined;
  return { report, traces, ...(changed ? { changedRows: changed } : {}), ...(movedNumbers?.length ? { movedNumbers } : {}) };
  } finally {
    for (const k of kept) k?.close();
  }
}

/** Run 1 and the first run whose output for this step differs from it, as 0-based indexes. */
const outputSig = (outputs: Record<string, Fingerprint>) => JSON.stringify(Object.entries(outputs).map(([k, f]) => [k, identity(f)]).sort());

function firstDiffering(traces: Trace[], id: string): [number, number] | null {
  const sig = (t: Trace) => outputSig(t.steps.find((s) => s.step_id === id)?.outputs ?? {});
  const base = sig(traces[0]);
  const i = traces.findIndex((t) => sig(t) !== base);
  return i > 0 ? [0, i] : null;
}

function findJupyterPython(explicit?: string): string {
  try { return findJupyter(explicit).python; } catch { return 'python3'; }
}

export function writeOutputs(outDir: string, report: Report, traces: Trace[]): string[] {
  mkdirSync(outDir, { recursive: true });
  const files: [string, string][] = [
    ...traces.map((t) => [`trace-run-${t.run}.json`, JSON.stringify(t, null, 2)] as [string, string]),
    ['report.json', JSON.stringify(report, null, 2)],
    ['report.md', renderMarkdown(report)],
    ['report.html', renderHtml(report)],
  ];
  for (const [f, body] of files) writeFileSync(join(outDir, f), body);
  return files.map(([f]) => join(outDir, f));
}

/** Every .sql file under a dbt project's folders, for the names a model's columns may carry. */
function modelTexts(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || ['target', 'logs', 'dbt_packages', 'node_modules'].includes(e.name)) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(sql|yml|yaml)$/.test(e.name)) out.push(readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

/** For each step that moved, the single numbers in it that took a different value in some run. */
function numbersThatMoved(report: Report, runs: Map<string, number>[]): MovedNumber[] {
  const out: MovedNumber[] = [];
  for (const s of report.steps) {
    if (s.verdict === 'same' || s.verdict === 'failed' || s.verdict === 'skipped') continue;
    const names = new Set<string>();
    for (const m of runs) for (const k of m.keys()) if (k.startsWith(s.step_id + '#')) names.add(k.slice(s.step_id.length + 1));
    for (const name of names) {
      const values = runs.map((m) => m.get(`${s.step_id}#${name}`)).filter((v): v is number => v !== undefined);
      if (values.length > 1 && values.some((v) => v !== values[0])) out.push({ step_id: s.step_id, label: s.label, name, values });
    }
  }
  return out;
}
