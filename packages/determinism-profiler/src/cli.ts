#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { relative, resolve } from 'node:path';
import { EnvError, profile, writeOutputs } from './profile.js';
import { renderChangedRows, renderTerminal } from './report/terminal.js';
import { VERSION } from './version.js';
import { exitCode, type FailOn } from './exit-code.js';

const HELP = `determinism-profiler ${VERSION}

Run an analysis several times and see which steps give the same answer, and why the others don't.

Usage:
  determinism-profiler <notebook.ipynb | sql-folder | dbt-project> [options]

Options:
  --runs N           how many times to run it (default 3)
  --cells 2,4-6      notebook: profile these cells and the ones they need
  --select NAMES     SQL: these files or tables and what they read from
                     dbt: passed to dbt --select (a bare model name means +name)
  --static-only      just read the code, don't run anything
  --show-changed-rows SQL and dbt: for a changed step with a unique key, print up to 10
                     key values that differ (here only, never in the report or traces)
  --out DIR          where to write the report and traces (default ./.determinism)
  --fail-on WHEN     values (default): exit 1 when rows or values change
                     any: also when only the order, the last digits or the clock moved
                     never: always exit 0
                     A step that fails in every run always exits 2 (except with never).
  --jupyter PATH     the jupyter to use (default: the one on your PATH)
  --kernel NAME      the notebook kernel to use (default: the notebook's own)
  --sanitize FILE    notebook: more patterns to ignore in printed output (nbval's format:
                     [name], then regex: and replace: lines)
  --no-default-masks notebook: compare printed timestamps, durations and progress bars too
  --dbt PATH         the dbt to use (default: the one on your PATH)
  --duckdb-path PATH dbt: the DuckDB file, if profiles.yml can't say
  --quiet            don't print the report
  -h, --help         show this

Nothing about your data leaves your machine. The report and traces hold hashes and counts, never values.
`;

async function main(): Promise<number> {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        runs: { type: 'string' }, cells: { type: 'string' }, select: { type: 'string', multiple: true },
        'static-only': { type: 'boolean' }, 'show-changed-rows': { type: 'boolean' }, out: { type: 'string' }, 'fail-on': { type: 'string' },
        jupyter: { type: 'string' }, kernel: { type: 'string' }, sanitize: { type: 'string' }, 'no-default-masks': { type: 'boolean' }, dbt: { type: 'string' }, 'duckdb-path': { type: 'string' },
        quiet: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean' },
      },
    });
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const v = args.values;
  if (v.version) { process.stdout.write(VERSION + '\n'); return 0; }
  if (v.help || args.positionals.length !== 1) { process.stdout.write(HELP); return v.help ? 0 : 2; }
  const runs = v.runs === undefined ? 3 : Number(v.runs);
  if (!Number.isInteger(runs) || runs < 2) { process.stderr.write('--runs needs a whole number, 2 or more.\n'); return 2; }
  const failOnArg = v['fail-on'] ?? 'values';
  const failOn = (failOnArg === 'differs' ? 'any' : failOnArg) as FailOn;
  if (!['values', 'any', 'never'].includes(failOn)) { process.stderr.write('--fail-on takes values, any or never.\n'); return 2; }
  const select = v.select?.flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean);
  const tty = process.stderr.isTTY;
  try {
    const { report, traces, changedRows } = await profile(args.positionals[0], {
      runs, cells: v.cells, select, staticOnly: v['static-only'], jupyter: v.jupyter, kernel: v.kernel, sanitize: v.sanitize, defaultMasks: !v['no-default-masks'], showChangedRows: v['show-changed-rows'], dbt: v.dbt, duckdbPath: v['duckdb-path'],
      onRun: (i, n) => { if (tty && !v.quiet) process.stderr.write(`\rRunning ${i} of ${n}…`); },
    });
    if (tty && !v.quiet) process.stderr.write('\r\u001b[K');
    const out = resolve(v.out ?? '.determinism');
    writeOutputs(out, report, traces);
    if (!v.quiet) {
      process.stdout.write(renderTerminal(report, process.stdout.isTTY));
      if (changedRows) process.stdout.write(renderChangedRows(changedRows, process.stdout.isTTY));
      const rel = relative(process.cwd(), out);
      const shown = !rel ? '.' : rel.startsWith('..') ? out : rel; // a path that climbs out reads better absolute
      process.stdout.write(`Report: ${shown}/report.html (also report.md and report.json)\n`);
    }
    return exitCode(report, failOn);
  } catch (e) {
    if (tty) process.stderr.write('\r\u001b[K');
    if (e instanceof EnvError) { process.stderr.write(e.message + '\n'); return 2; }
    process.stderr.write(`Something went wrong: ${(e as Error).message}\n`);
    return 2;
  }
}

main().then((code) => process.exit(code));
