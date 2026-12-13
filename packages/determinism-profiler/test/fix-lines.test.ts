import { describe, expect, it } from 'vitest';
import { causeText, tryLine } from '../src/report/words.js';
import type { Finding } from '../src/types.js';

const f = (file: string, cause: Finding['cause'], keyword: string): Finding => ({ file, line: 1, cause, keyword, kind: 'definite', step: 's', status: 'confirmed' });

describe('fix lines', () => {
  it('builds the line to write from what was matched', () => {
    expect(tryLine(f('nb.ipynb', 'unseeded_sample', 'train_test_split'))).toBe('train_test_split(..., random_state=42)');
    expect(tryLine(f('nb.ipynb', 'unseeded_sample', 'sample'))).toBe('.sample(..., random_state=42)');
    expect(tryLine(f('nb.ipynb', 'unseeded_model', 'RandomForestRegressor'))).toBe('RandomForestRegressor(..., random_state=42)');
    expect(tryLine(f('nb.ipynb', 'set_order', 'join(set'))).toBe("', '.join(sorted(set(...)))");
    expect(tryLine(f('q.sql', 'set_order', 'string_agg'))).toBe("string_agg(x, ', ' ORDER BY x)");
    expect(tryLine(f('q.sql', 'unseeded_sample', 'using'))).toBe('USING SAMPLE 10% (bernoulli, 42)');
    expect(tryLine(f('nb.ipynb', 'timestamp', 'datetime.now'))).toBeUndefined();
  });
  it('a split is called a split, and an exact fix replaces the general advice', () => {
    expect(causeText(f('nb.ipynb', 'unseeded_sample', 'train_test_split'))).toBe('unseeded split: Splits the data at random with no seed. Fix: train_test_split(..., random_state=42)');
    expect(causeText(f('nb.ipynb', 'set_order', 'join(set'))).not.toContain('instead of list()');
  });
});

describe('fix lines echo what you wrote (round 2)', () => {
  it('SQL samples keep their own size and method', () => {
    expect(tryLine(f('q.sql', 'unseeded_sample', 'using sample|20 rows'))).toBe('USING SAMPLE reservoir(20 ROWS) REPEATABLE (42)');
    expect(tryLine(f('q.sql', 'unseeded_sample', 'using sample|50 percent (bernoulli)'))).toBe('USING SAMPLE 50% (bernoulli, 42)');
  });
  it('ties keep their own ORDER BY and only add the tiebreaker', () => {
    expect(tryLine(f('q.sql', 'ties', 'row_number|score desc'))).toBe('ORDER BY score desc, <a unique column>');
    expect(tryLine(f('q.sql', 'ties', 'limit|score desc|10'))).toBe('ORDER BY score desc, <a unique column> LIMIT 10');
    expect(tryLine(f('q.sql', 'ties', 'arg_max|order_id, items'))).toBe('arg_max(order_id, (items, <a unique column>))');
    expect(tryLine(f('nb.ipynb', 'ties', 'nlargest'))).toContain("keep='all'");
  });
  it('stdlib, torch, Spark and polars get their own seed, never random_state', () => {
    expect(tryLine(f('nb.ipynb', 'random', 'random.shuffle'))).toBe('random.seed(42) at the top of the notebook');
    expect(tryLine(f('nb.ipynb', 'unseeded_sample', 'torch.sample'))).toBe('torch.manual_seed(42) at the top of the notebook');
    expect(tryLine(f('nb.ipynb', 'unseeded_sample', 'spark_df.sample'))).toBe('spark_df.sample(..., seed=42)');
  });
});
