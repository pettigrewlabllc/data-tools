import { describe, expect, it } from 'vitest';
import { allowedNames, safePath } from '../src/safe-names.js';

describe('file paths built from data', () => {
  const ok = allowedNames(["DATA = Path('../data')\nfor region, g in df.groupby('region'):\n    g.to_csv(f'out/{region}.csv')\npd.read_csv(DATA / 'interim' / 'sample.csv')"], []);
  it('keeps the parts your code names and hashes the rest', () => {
    expect(safePath('../data/interim/sample.csv', ok)).toBe('../data/interim/sample.csv');
    expect(safePath('out/east.csv', ok)).toMatch(/^out\/#[0-9a-f]{8}\.csv$/);
    expect(safePath('out/east.csv', ok)).toBe(safePath('out/east.csv', ok));
  });
});
