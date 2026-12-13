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
