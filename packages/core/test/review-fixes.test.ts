import { describe, it, expect } from 'vitest';
import { candidatesForPair, buildReceipt, describePattern, describeEmptyKeys, type Plan } from '../src';
import { setup } from './helpers';

const run = async (a: string, b: string) => {
  const { db, profiles } = await setup({ 'left.csv': a, 'right.csv': b });
  const pr = await candidatesForPair(db, profiles[0], profiles[1]);
  return { db, profiles, pr };
};
const lines = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('\n');

describe('found in the 2026-12-13 adversarial review', () => {
  it('joins IDs that went through pandas as floats (5000.0) to the same IDs as integers', async () => {
    const { pr } = await run('id,x\n' + lines(300, (i) => `${5000 + i * 7}.0,${i}`), 'cust_id,name\n' + lines(300, (i) => `${5000 + i * 7},n${i}`));
    expect(pr.reliable).toBe(true);
    expect(pr.best[0].left).toMatchObject({ column: 'id', transforms: [{ op: 'cast', to: 'integer' }] });
    expect(pr.best[0].features.containLeft).toBe(1);
  });

  it("doesn't invent a pattern from random drops", async () => {
    let seed = 97;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const cat = (k: number) => 'v' + Math.floor(rnd() * k);
    const left = 'pid,city,brand,cat,region,store\n' + lines(1000, (i) => `P${10000 + i},${cat(90)},${cat(60)},${cat(40)},${cat(80)},${cat(100)}`);
    const drop = new Set<number>(); while (drop.size < 30) drop.add(Math.floor(rnd() * 1000));
    const right = 'pid,v\n' + lines(1000, (i) => (drop.has(i) ? '' : `P${10000 + i},${i}`)).split('\n').filter(Boolean).join('\n');
    const { db, profiles, pr } = await run(left, right);
    const top = pr.best[0];
    const r = await buildReceipt(db, profiles, { join: { op: 'join_on', how: 'left', left: top.left, right: top.right } });
    expect(r.unmatchedLeft).toBe(30);
    expect(r.patternsLeft.map(describePattern)).toEqual([]);
  });

  it('names one value that covers every unmatched row, even in a column with hundreds of values', async () => {
    // Like Census population files: state total rows carry COUNTY = 000, in a column with 3,000+ county codes.
    const left = 'STATE,COUNTY,pop\n' + lines(400, (i) => `${String(1 + (i % 20)).padStart(2, '0')},${String(1 + i * 2).padStart(4, "0")},${i}`) + '\n' + lines(20, (i) => `${String(1 + i).padStart(2, '0')},0000,${i}`);
    const right = 'state_fips,county_fips,rate\n' + lines(400, (i) => `${String(1 + (i % 20)).padStart(2, '0')},${String(1 + i * 2).padStart(4, "0")},${i}`);
    const { db, profiles } = await setup({ 'left.csv': left, 'right.csv': right });
    const plan: Plan = { join: { op: 'join_on', how: 'left', left: { table: 'left', column: 'STATE', transforms: [] }, right: { table: 'right', column: 'state_fips', transforms: [] }, also: [{ left: { table: 'left', column: 'COUNTY', transforms: [] }, right: { table: 'right', column: 'county_fips', transforms: [] } }] } };
    const r = await buildReceipt(db, profiles, plan);
    expect(r.unmatchedLeft).toBe(20);
    expect(r.patternsLeft.map(describePattern)).toContain('All 20 unmatched rows have COUNTY = 0000 (0000 is 5% of the file).');
  });

  it('says when unmatched rows have an empty key', async () => {
    const left = 'order_id,customer_id,amt\n' + lines(500, (i) => `${i},${i % 5 === 0 ? '' : 'C' + (1000 + (i % 200))},${i}`);
    const right = 'customer_id,seg\n' + lines(200, (i) => `C${1000 + i},s${i % 4}`);
    const { db, profiles } = await setup({ 'left.csv': left, 'right.csv': right });
    const plan: Plan = { join: { op: 'join_on', how: 'left', left: { table: 'left', column: 'customer_id', transforms: [] }, right: { table: 'right', column: 'customer_id', transforms: [] } } };
    const r = await buildReceipt(db, profiles, plan);
    expect(r.unmatchedLeft).toBe(100);
    expect(r.emptyKeysLeft).toBe(100);
    expect(describeEmptyKeys(r.emptyKeysLeft, r.unmatchedLeft, 'left.csv', 'customer_id')).toBe('All 100 have no customer_id at all, so they had nothing to match on.');
    expect(describeEmptyKeys(40, 100, 'left.csv', 'customer_id')).toBe('40 of the 100 have no customer_id at all, so they had nothing to match on.');
  });
});
