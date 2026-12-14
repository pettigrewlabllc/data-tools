import { describe, expect, it } from 'vitest';
import { compareRuns } from '../src/compare.js';
import type { Fingerprint } from '../src/fingerprint.js';
import type { Trace, TraceStep } from '../src/types.js';

const f = (h: string, rows = 1, order_matters = false): Fingerprint => ({ rows, ordered: h, unordered: h, rounded: h, columns: {}, order_matters });
const step = (id: string, out: Fingerprint, inputs: Record<string, string> = {}, kind: TraceStep['kind'] = 'sql'): TraceStep =>
  ({ step_id: id, kind, label: id, location: { file: 'x' }, parents: Object.keys(inputs).map((k) => k.split('#')[0]), input_hashes: inputs, outputs: { o: out }, duration_ms: 1, status: 'ok' });
const trace = (run: number, steps: TraceStep[]): Trace =>
  ({ schema: 'determinism-profiler/trace@1', tool_version: 't', input: { kind: 'sql', name: 'x' }, run, started_at: '', params: {}, steps, notes: [] });

describe('attribution', () => {
  it('blames the upstream step whose inputs were identical (D4)', () => {
    const runs = [1, 2, 3].map((r) => trace(r, [
      step('a', f('same')),
      step('b', f('b' + r), { 'a#o': 'same' }),
      step('c', f('c' + r), { 'b#o': 'b' + r }),
    ]));
    const res = compareRuns(runs, []);
    const by = Object.fromEntries(res.steps.map((s) => [s.step_id, s]));
    expect(by.a.attribution).toBe('none');
    expect(by.b.attribution).toBe('origin');
    expect(by.c).toMatchObject({ attribution: 'inherited', from: ['b'] });
    expect(res.score).toEqual({ same: 1, scored: 3, percent: 33.3 });
  });
  it('a moved source makes downstream inconclusive, never blamed', () => {
    const runs = [1, 2].map((r) => trace(r, [
      step('source:d.csv', f('d' + r), {}, 'source'),
      step('b', f('b' + r), { 'source:d.csv#o': 'd' + r }),
    ]));
    const res = compareRuns(runs, []);
    expect(res.steps[0]).toMatchObject({ attribution: 'inconclusive', from: ['source:d.csv'] });
    expect(res.sources[0].verdict).toBe('values');
  });
  it('walks through a step that passed a changed input along unchanged', () => {
    const runs = [1, 2].map((r) => trace(r, [
      step('a', f('a' + r)),
      step('b', f('same'), { 'a#o': 'a' + r }),
      step('c', f('c' + r), { 'b#o': 'a' + r }),
    ]));
    const by = Object.fromEntries(compareRuns(runs, []).steps.map((s) => [s.step_id, s]));
    expect(by.b.verdict).toBe('same');
    expect(by.c).toMatchObject({ attribution: 'inherited', from: ['a'] });
  });
  it('failing in some runs but not others is a difference; failing the same way every run is "failed", never "same"', () => {
    const mk = (status: TraceStep['status'], error?: string) => ({ ...step('a', f('x')), status, error });
    expect(compareRuns([trace(1, [mk('ok')]), trace(2, [mk('error', 'Conversion Error')])], []).steps[0].verdict).toBe('error');
    expect(compareRuns([trace(1, [mk('error', 'E')]), trace(2, [mk('error', 'E')])], []).steps[0].verdict).toBe('failed');
  });
  it('confirms a finding on an origin, marks it latent on a step that matched', () => {
    const runs = [1, 2].map((r) => trace(r, [step('a', f('a' + r)), step('b', f('same'))]));
    const fs = [
      { file: 'x', line: 1, cause: 'random' as const, keyword: 'random', kind: 'definite' as const, step: 'a', status: 'pending' as const },
      { file: 'x', line: 2, cause: 'timestamp' as const, keyword: 'now', kind: 'definite' as const, step: 'b', status: 'pending' as const },
      { file: 'x', line: 3, cause: 'ties' as const, keyword: 'limit', kind: 'candidate' as const, step: 'b', status: 'pending' as const },
    ];
    expect(compareRuns(runs, fs).findings.map((x) => x.status)).toEqual(['confirmed', 'latent', 'candidate']);
  });
  it('leaves judgment steps out of the score', () => {
    const runs = [1, 2].map((r) => trace(r, [{ ...step('ai', f('a' + r)), judgment: true }, step('b', f('same'))]));
    expect(compareRuns(runs, []).score).toEqual({ same: 1, scored: 1, percent: 100 });
  });
});

describe('exit codes and minor differences', () => {
  it('a step failing in every run is "failed", unscored, and exits 2', async () => {
    const { exitCode } = await import('../src/exit-code.js');
    const mk = (r: number) => trace(r, [{ ...step('a', f('x')), status: 'error' as const, error: 'NameError' }, step('b', f('same'))]);
    const res = compareRuns([mk(1), mk(2)], []);
    expect(res.steps[0].verdict).toBe('failed');
    expect(res.score).toEqual({ same: 1, scored: 1, percent: 100 });
    const report = { ...res, steps: res.steps } as never;
    expect(exitCode(report, 'values')).toBe(2);
    expect(exitCode(report, 'never')).toBe(0);
  });
  it('nothing checked means no score, not 100', () => {
    const mk = (r: number) => trace(r, [{ ...step('a', f('x')), status: 'error' as const, error: 'E' }]);
    expect(compareRuns([mk(1), mk(2)], []).score.percent).toBe(0);
  });
  it('a clock-only origin and a float-only origin are minor: exit 0 by default, 1 with --fail-on any', async () => {
    const { exitCode } = await import('../src/exit-code.js');
    const t = (r: number) => trace(r, [
      step('clock', f('c' + r, 1)),
      { ...step('fl', f('x')), outputs: { o: { rows: 5, ordered: 'o' + r, unordered: 'u' + r, rounded: 'same', columns: {}, order_matters: false } } },
    ]);
    const findings = [{ file: 'x', line: 1, cause: 'timestamp' as const, keyword: 'now', kind: 'definite' as const, step: 'clock', status: 'pending' as const }];
    const res = compareRuns([t(1), t(2)], findings);
    expect(res.steps.map((s) => s.minor)).toEqual(['clock', 'float']);
    expect(exitCode(res as never, 'values')).toBe(0);
    expect(exitCode(res as never, 'any')).toBe(1);
  });
  it('a clock read that changes a whole table is not minor', async () => {
    const { exitCode } = await import('../src/exit-code.js');
    const t = (r: number) => trace(r, [step('stamped', f('c' + r, 500))]);
    const findings = [{ file: 'x', line: 1, cause: 'timestamp' as const, keyword: 'now', kind: 'definite' as const, step: 'stamped', status: 'pending' as const }];
    const res = compareRuns([t(1), t(2)], findings);
    expect(res.steps[0].minor).toBeUndefined();
    expect(exitCode(res as never, 'values')).toBe(1);
  });
  it('names the cause upstream when the origin has none of its own', () => {
    const t = (r: number) => trace(r, [step('build', f('same')), step('fit', f('m' + r), { 'build#o': 'same' })]);
    const findings = [{ file: 'nb', line: 1, cell: 5, cause: 'unseeded_model' as const, keyword: 'RandomForest', kind: 'definite' as const, step: 'build', status: 'pending' as const }];
    const res = compareRuns([t(1), t(2)], findings);
    const fit = res.steps.find((s) => s.step_id === 'fit')!;
    expect(fit.attribution).toBe('origin');
    expect(fit.findings.map((x) => [x.cause, x.status, x.likely_for])).toEqual([['unseeded_model', 'confirmed', 'fit']]);
  });
});

describe('round 2: minor never hides a real change, promotion needs a real carrier', () => {
  const clock = (step: string) => ({ file: 'nb', line: 1, cause: 'timestamp' as const, keyword: 'time.time', kind: 'definite' as const, step, status: 'pending' as const });
  it('seed = int(time.time()) feeding a sample: the seed is minor, the sample is a real change', async () => {
    const { exitCode } = await import('../src/exit-code.js');
    const t = (r: number) => trace(r, [step('seed', f('s' + r, 1)), step('sample', f('x' + r, 300), { 'seed#o': 's' + r })]);
    const res = compareRuns([t(1), t(2)], [clock('seed')]);
    expect(res.steps.map((s) => s.minor)).toEqual(['clock', undefined]);
    expect(exitCode(res as never, 'values')).toBe(1);
  });
  it('a clock read in a parent that matched every run is never named as the cause', () => {
    const t = (r: number) => trace(r, [step('stamp', f('same', 1)), step('boot', f('b' + r, 1), { 'stamp#o': 'same' })]);
    const res = compareRuns([t(1), t(2)], [clock('stamp')]);
    const boot = res.steps.find((s) => s.step_id === 'boot')!;
    expect(boot.findings).toEqual([]);
    expect(boot.minor).toBeUndefined();
  });
  it('a step that fails every run on different inputs is a difference, not "failed"', () => {
    const t = (r: number) => trace(r, [step('pick', f('p' + r)), { ...step('cast', f('x'), { 'pick#o': 'p' + r }), status: 'error' as const, error: 'Conversion Error' }]);
    expect(compareRuns([t(1), t(2)], []).steps.find((s) => s.step_id === 'cast')!.verdict).toBe('error');
  });
  it('the step after that cast fails the same way every run but is still inherited, not "failed" (sql-flaky)', async () => {
    // Every sampled run broke the cast, so the report step never had a table to read: no input hash, same error.
    const t = (r: number) => trace(r, [
      step('pick', f('p' + r)),
      { ...step('cast', f('x'), { 'pick#o': 'p' + r }), status: 'error' as const, error: 'Conversion Error' },
      { ...step('report', f('x')), parents: ['cast'], outputs: {}, status: 'error' as const, error: 'Catalog Error' },
    ]);
    const res = compareRuns([t(1), t(2), t(3)], []);
    const report = res.steps.find((s) => s.step_id === 'report')!;
    expect(report.verdict).toBe('error');
    expect(report.attribution).toBe('inherited');
    expect(report.from).toEqual(['pick']);
    const { exitCode } = await import('../src/exit-code.js');
    expect(exitCode({ ...res, runs: 3 } as any, 'values')).not.toBe(2);
  });
  it('a step failing the same way every run under parents that held still is still "failed"', () => {
    const t = (r: number) => trace(r, [step('load', f('l')), { ...step('bad', f('x')), parents: ['load'], outputs: {}, status: 'error' as const, error: 'Catalog Error' }]);
    expect(compareRuns([t(1), t(2)], []).steps.find((s) => s.step_id === 'bad')!.verdict).toBe('failed');
  });
});
