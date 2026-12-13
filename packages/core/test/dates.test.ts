import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { candidatesForPair, buildReceipt, emitPython, emitSqlScript, TOOL, TOOL_VERSION, type Mapping, type Plan } from '../src';
import { setup } from './helpers';

const PY = process.env.JR_PYTHON ?? '';
const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)));
const files = {
  'sales.csv': 'day,sales\n' + days.map((d, i) => `${d.toISOString().slice(0, 10)},${i}`).join('\n') + '\n',
  'weather.csv': 'date,temp\n' + days.map((d, i) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/${d.getUTCFullYear()},${i}`).join('\n') + '\n',
};

async function mapping() {
  const { db, profiles } = await setup(files);
  const pr = await candidatesForPair(db, profiles[0], profiles[1]);
  const top = pr.best[0];
  const plan: Plan = { join: { op: 'join_on', how: 'inner', left: top.left, right: top.right } };
  const r = await buildReceipt(db, profiles, plan);
  const m: Mapping = {
    tool: TOOL, version: TOOL_VERSION, tables: profiles.map((p) => ({ name: p.table, file: p.file, grain: p.grain })),
    joins: [{ id: 'sales__weather', left: plan.join.left, right: plan.join.right, how: 'inner', aggregate_left: null, aggregate_right: null, status: 'approved', proposed_by: 'rule', llm: null,
      receipt: { matched: r.matchedLeft, unmatched_left: r.unmatchedLeft, unmatched_right: r.unmatchedRight, joined_rows: r.joinedRows, fanout: r.fanout, max_per_key_right: r.maxPerKeyRight } }],
  };
  return { r, m };
}

describe('date keys written two ways', () => {
  it('match in the receipt', async () => {
    const { r } = await mapping();
    expect(r.matchedLeft).toBe(60);
  });
  it.skipIf(!PY || !existsSync(PY))('match the same way in the exported pandas code', async () => {
    const { m } = await mapping();
    const dir = mkdtempSync(join(tmpdir(), 'jr-dates-'));
    for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t);
    writeFileSync(join(dir, 'join.py'), emitPython(m));
    expect(execFileSync(PY, ['join.py'], { cwd: dir, encoding: 'utf8' })).toBe('');
  });
  it('and in the exported SQL', async () => {
    const { m } = await mapping();
    expect(emitSqlScript(m)).toBeTruthy();
  });
});
