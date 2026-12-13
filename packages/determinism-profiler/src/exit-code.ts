import type { Report } from './types.js';

export type FailOn = 'values' | 'any' | 'never';

/**
 * 0: nothing that --fail-on counts moved. 1: something did. 2: a step failed in every run, so the answer
 * is "couldn't check", never a pass. --fail-on values (the default) ignores minor differences: a new row
 * order, last-digit float noise, a value that only follows the clock. --fail-on any counts those too.
 */
export function exitCode(report: Report, failOn: FailOn): number {
  if (failOn === 'never') return 0;
  if (report.steps.some((s) => s.verdict === 'failed')) return 2;
  const counts = (s: Report['steps'][number]) =>
    !s.judgment && s.verdict !== 'same' && s.verdict !== 'skipped' && (failOn === 'any' || !s.minor);
  return report.steps.some(counts) ? 1 : 0;
}
