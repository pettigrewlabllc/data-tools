import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Trace } from './types.js';

/**
 * Column names are metadata a user needs ("amount moved"), but a pivot or a one-hot encoding turns data
 * values into column names (pivot_table(columns='customer') gives a column per customer). So a column
 * name may reach a trace or report only if the user's own code or a source file's header row contains
 * it. Anything else is replaced by a short hash, which still compares across runs and leaks nothing.
 */
export function allowedNames(codeTexts: string[], headerFiles: string[]): Set<string> {
  const ok = new Set<string>();
  const add = (x: string) => { const t = x.trim(); if (t) { ok.add(t); ok.add(t.toLowerCase()); } };
  for (const text of codeTexts) {
    for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) add(m[0]);
    for (const m of text.matchAll(/(['"])((?:\\.|(?!\1).){1,80})\1/g)) add(m[2]);
  }
  for (const f of headerFiles) for (const h of headerRow(f)) add(h);
  // Names the profiler itself gives columns.
  for (const n of ['value', 'index', '(index)', 'line', 'result']) add(n);
  return ok;
}

/** The first line of a CSV or TSV, split into names. Anything else (parquet, json) has no cheap header here. */
export function headerRow(file: string): string[] {
  if (!/\.(csv|tsv|txt)(\.gz)?$/i.test(file) || /\.gz$/i.test(file) || !existsSync(file)) return [];
  try {
    const fd = readFileSync(file, { encoding: 'utf8', flag: 'r' }).slice(0, 64 * 1024);
    const first = fd.split(/\r?\n/)[0] ?? '';
    const sep = file.toLowerCase().endsWith('.tsv') || (first.includes('\t') && !first.includes(',')) ? '\t' : ',';
    return first.split(sep).map((h) => h.trim().replace(/^"(.*)"$/, '$1'));
  } catch {
    return [];
  }
}

/** Every CSV/TSV under a folder (sources, seeds), for their header rows. Skips build output. */
export function dataFilesUnder(root: string, limit = 500): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    if (out.length >= limit) return;
    let entries: string[] = [];
    try { entries = readdirSync(d); } catch { return; }
    for (const e of entries) {
      if (e.startsWith('.') || ['node_modules', 'target', 'logs', 'dbt_packages', '__pycache__'].includes(e)) continue;
      const p = join(d, e);
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p);
      else if (/\.(csv|tsv)$/i.test(e)) out.push(p);
    }
  };
  walk(root);
  void relative;
  return out;
}

const tag = (name: string) => '#' + createHash('sha256').update(name).digest('hex').slice(0, 8);

/** Replaces every column name not in `allowed` with its hash, in place, across all runs. */
export function scrubColumns(traces: Trace[], allowed: Set<string>): number {
  let scrubbed = 0;
  for (const t of traces) {
    for (const s of t.steps) {
      for (const fp of Object.values(s.outputs)) {
        const next: Record<string, string> = {};
        for (const [name, digest] of Object.entries(fp.columns)) {
          if (allowed.has(name) || allowed.has(name.toLowerCase())) next[name] = digest;
          else { next[tag(name)] = digest; scrubbed++; }
        }
        fp.columns = next;
      }
    }
  }
  return scrubbed;
}

/**
 * A file path with every part that came from data replaced by a hash: to_csv(f'out/{region}.csv') writes
 * out/east.csv, and "east" is a value. A part is kept when the code or a header names it, or it's . or ..
 */
export function safePath(p: string, allowed: Set<string>): string {
  return p.split('/').map((seg) => {
    if (seg === '' || seg === '.' || seg === '..') return seg;
    const dot = seg.lastIndexOf('.');
    const stem = dot > 0 ? seg.slice(0, dot) : seg;
    const ext = dot > 0 ? seg.slice(dot) : '';
    const ok = (x: string) => allowed.has(x) || allowed.has(x.toLowerCase());
    return ok(seg) || ok(stem) ? seg : tag(stem) + ext;
  }).join('/');
}

/** Applies safePath to every place a trace carries a file path: source steps, file outputs, input ids. */
export function scrubPaths(traces: Trace[], allowed: Set<string>): void {
  const fix = (p: string) => safePath(p, allowed);
  const fixId = (id: string) => {
    if (id.startsWith('source:')) {
      const [src, rest] = id.slice(7).split('#');
      return `source:${fix(src)}${rest !== undefined ? '#' + rest : ''}`;
    }
    const i = id.indexOf('#file:');
    return i >= 0 ? id.slice(0, i) + '#file:' + fix(id.slice(i + 6)) : id;
  };
  for (const t of traces) {
    for (const s of t.steps) {
      if (s.kind === 'source') {
        s.step_id = fixId(s.step_id);
        s.label = fix(s.label);
        s.location = { ...s.location, file: fix(s.location.file) };
      }
      s.parents = s.parents.map(fixId);
      s.input_hashes = Object.fromEntries(Object.entries(s.input_hashes).map(([k, v]) => [fixId(k), v]));
      s.outputs = Object.fromEntries(Object.entries(s.outputs).map(([k, v]) => [k.startsWith('file:') ? 'file:' + fix(k.slice(5)) : k, v]));
    }
  }
}
