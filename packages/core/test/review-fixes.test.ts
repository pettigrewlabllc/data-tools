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
    expect(r.patternsLeft.map(describePattern)).toContain('All 20 unmatched rows have COUNTY = 0000, which is the code for a state total, not a county (0000 is 5% of the file).');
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

describe('the receipt headline', () => {
  const base = { leftRows: 216, matchedLeft: 208, unmatchedLeft: 8, matchRateBefore: 177 / 216, normalisations: 'zero-padding to 5', emptyKeysLeft: 0, unmatchedRight: 0, patternsRight: [],
    patternsLeft: [{ column: 'state', value: 'AK', unmatchedCount: 8, unmatchedTotal: 8, overallShare: 0.04, lift: 25 }] } as never;
  it('tells the sample story from numbers already on the receipt', async () => {
    const { describeHeadline } = await import('../src');
    expect(describeHeadline(base, 'fips', 'counties.csv')).toBe('Without cleanup, 177 of 216 counties.csv rows match. After zero-padding to 5, 208 do. The other 8 all have state = AK.');
  });
  it('reads right at every shape it can take', async () => {
    const { describeHeadline } = await import('../src');
    const h = (x: object) => describeHeadline({ ...(base as object), ...x } as never, 'customer_id', 'orders.csv');
    expect(h({ matchRateBefore: null, normalisations: '', unmatchedLeft: 0, matchedLeft: 216, patternsLeft: [] })).toBe('All 216 orders.csv rows match.');
    expect(h({ matchRateBefore: null, normalisations: '', leftRows: 1, matchedLeft: 1, unmatchedLeft: 0, patternsLeft: [] })).toBe('The one orders.csv row matches.');
    expect(h({ matchRateBefore: null, normalisations: '', leftRows: 500, matchedLeft: 400, unmatchedLeft: 100, emptyKeysLeft: 100, patternsLeft: [] })).toBe('400 of 500 orders.csv rows match. The other 100 have no customer_id at all.');
    expect(h({ matchRateBefore: null, normalisations: '', leftRows: 3195, matchedLeft: 3143, unmatchedLeft: 52, patternsLeft: [{ column: 'COUNTY', value: '000', unmatchedCount: 51, unmatchedTotal: 52, overallShare: 0.02, lift: 40 }] })).toBe('3,143 of 3,195 orders.csv rows match. 51 of the 52 that don\'t match have COUNTY = 000.');
    expect(h({ matchRateBefore: null, normalisations: '', matchedLeft: 200, unmatchedLeft: 16, patternsLeft: [] })).toBe('200 of 216 orders.csv rows match.');
    const pr = { column: 'State FIPS Code', value: '72', unmatchedCount: 78, unmatchedTotal: 78, overallShare: 0.02, lift: 40 };
    const both = { ...(base as object), matchRateBefore: null, normalisations: '', leftRows: 3195, matchedLeft: 3143, unmatchedLeft: 52, unmatchedRight: 78, patternsRight: [pr],
      patternsLeft: [{ column: 'COUNTY', value: '000', unmatchedCount: 51, unmatchedTotal: 52, overallShare: 0.02, lift: 40 }] } as never;
    expect(describeHeadline(both, 'COUNTY', 'pop.csv', 'jobs.xlsx')).toBe("3,143 of 3,195 pop.csv rows match. 51 of the 52 that don't match have COUNTY = 000. All 78 jobs.xlsx rows left over have State FIPS Code = 72.");
    expect(describeHeadline({ ...(both as object), patternsRight: [{ ...pr, unmatchedCount: 50 }] } as never, 'COUNTY', 'pop.csv', 'jobs.xlsx')).toContain('50 of the 78 jobs.xlsx rows left over have State FIPS Code = 72.');
    expect(describeHeadline({ ...(both as object), patternsRight: [{ ...pr, unmatchedCount: 20 }] } as never, 'COUNTY', 'pop.csv', 'jobs.xlsx')).not.toContain('left over');
  });
});

describe('two-value flags', () => {
  it('names a flag when one value explains every drop', async () => {
    const left = 'emp_id,active,dept\n' + lines(400, (i) => `E${2000 + i},${i < 80 ? 'N' : 'Y'},d${i % 7}`);
    const right = 'emp_id,salary\n' + lines(320, (i) => `E${2080 + i},${i}`);
    const { db, profiles } = await setup({ 'left.csv': left, 'right.csv': right });
    const r = await buildReceipt(db, profiles, { join: { op: 'join_on', how: 'left', left: { table: 'left', column: 'emp_id', transforms: [] }, right: { table: 'right', column: 'emp_id', transforms: [] } } });
    expect(r.patternsLeft.map(describePattern)).toEqual(['All 80 unmatched rows have active = N (N is 20% of the file).']);
  });
  it("stays quiet when a flag only leans one way", async () => {
    const left = 'emp_id,active\n' + lines(400, (i) => `E${2000 + i},${i % 3 === 0 ? 'N' : 'Y'}`);
    const right = 'emp_id,salary\n' + lines(320, (i) => `E${2080 + i},${i}`);
    const { db, profiles } = await setup({ 'left.csv': left, 'right.csv': right });
    const r = await buildReceipt(db, profiles, { join: { op: 'join_on', how: 'left', left: { table: 'left', column: 'emp_id', transforms: [] }, right: { table: 'right', column: 'emp_id', transforms: [] } } });
    expect(r.patternsLeft).toEqual([]);
  });
});

describe('named codes and the next step', () => {
  it('names state codes, county 000 and Census summary levels, and nothing it cannot know', async () => {
    const { codeLabel } = await import('../src');
    expect(codeLabel({ name: 'State FIPS Code', format: 'us_state_fips' } as never, '72')?.is).toBe('Puerto Rico');
    expect(codeLabel({ name: 'st', format: 'us_state_abbr' } as never, 'ak')?.noun).toBe('Alaska rows');
    expect(codeLabel({ name: 'COUNTY', format: 'integer_id' } as never, '000')?.noun).toBe('state total rows');
    expect(codeLabel({ name: 'SUMLEV', format: 'categorical' } as never, '040')?.is).toBe('the Census code for rows about states');
    expect(codeLabel({ name: 'STATE', format: 'us_state_abbr' } as never, 'GU')).toBeUndefined();
    expect(codeLabel({ name: 'store', format: 'categorical' } as never, '000')).toBeUndefined();
  });

  const pr = { column: 'state', value: 'AK', unmatchedCount: 8, unmatchedTotal: 8, overallShare: 0.04, lift: 25, label: { is: 'Alaska', noun: 'Alaska rows' } };
  const r = { leftRows: 216, matchedLeft: 208, unmatchedLeft: 8, matchRateBefore: 177 / 216, normalisations: 'zero-padding to 5', emptyKeysLeft: 0, unmatchedRight: 0, patternsRight: [], patternsLeft: [pr] } as never;

  it('uses the name in the headline', async () => {
    const { describeHeadline } = await import('../src');
    expect(describeHeadline(r, 'fips', 'counties.csv')).toBe('Without cleanup, 177 of 216 counties.csv rows match. After zero-padding to 5, 208 do. The other 8 are all Alaska rows (state = AK).');
  });

  it('suggests a next step at every shape, and only when one value explains most of the rows', async () => {
    const { describeNextStep } = await import('../src');
    expect(describeNextStep(r, 'left', 'left', 'counties.csv', 'jobs.csv')).toBe("After a left join, these 8 rows keep empty jobs.csv columns. If you don't need the Alaska rows, filter them out of counties.csv first.");
    expect(describeNextStep({ ...(r as object), unmatchedLeft: 1, patternsLeft: [{ ...pr, unmatchedCount: 1 }] } as never, 'left', 'left', 'a.csv', 'b.csv')).toBe("After a left join, this row keeps empty b.csv columns. If you don't need the Alaska rows, filter them out of a.csv first.");
    expect(describeNextStep(r, 'left', 'inner', 'counties.csv', 'jobs.csv')).toBe("An inner join drops these 8 rows. That's fine if you don't need the Alaska rows.");
    const right = { ...(r as object), unmatchedRight: 78, patternsRight: [{ column: 'State FIPS Code', value: '72', unmatchedCount: 78, unmatchedTotal: 78, overallShare: 0.02, lift: 40, label: { is: 'Puerto Rico', noun: 'Puerto Rico rows' } }] } as never;
    expect(describeNextStep(right, 'right', 'left', 'pop.csv', 'jobs.xlsx')).toBe("They won't be in the joined data. That's fine if you don't need the Puerto Rico rows from jobs.xlsx.");
    expect(describeNextStep({ ...(r as object), patternsLeft: [{ ...pr, label: undefined }] } as never, 'left', 'left', 'a.csv', 'b.csv')).toContain("If you don't need the rows with state = AK,");
    expect(describeNextStep({ ...(r as object), patternsLeft: [{ ...pr, unmatchedCount: 5 }] } as never, 'left', 'left', 'a.csv', 'b.csv')).toBeNull();
  });
});

describe('whole-number floats', () => {
  it('count as an ID only when every row has a different value, so a sparse float column stays a number', async () => {
    const { classifyColumn } = await import('../src');
    const samples = ['5000.0', '5007.0', '5014.0', '5021.0'];
    expect(classifyColumn({ name: 'id', type: 'DOUBLE', samples, distinct: 300, rows: 300, maxLen: 6, minLen: 6 })).toBe('integer_id');
    expect(classifyColumn({ name: 'cell_id', type: 'DOUBLE', samples: ['3.0', '7.0', '12.0'], distinct: 40, rows: 7500, maxLen: 4, minLen: 3 })).not.toBe('integer_id');
  });
});
