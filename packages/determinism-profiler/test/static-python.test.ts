import { describe, expect, it } from 'vitest';
import { checkCell, newPyState } from '../src/static/python.js';

const causes = (src: string, seeded = false) => checkCell(src, 'nb.ipynb', 1, 'cell-1', { ...newPyState(), np: seeded, py: seeded, torch: seeded }).map((f) => `${f.cause}@${f.line}`);

describe('Python cell checks', () => {
  it('flags unseeded samples and passes seeded ones', () => {
    expect(causes('s = df.sample(frac=0.5)')).toEqual(['unseeded_sample@1']);
    expect(causes('s = df.sample(\n  frac=0.5,\n  random_state=1)')).toEqual([]);
    expect(causes('s = df.sample(frac=0.5, random_state=None)')).toEqual(['unseeded_sample@1']);
    expect(causes('np.random.seed(0)\ns = df.sample(5)')).toEqual([]);
    expect(causes('s = df.sample(5)', true)).toEqual([]);
  });
  it('flags timestamps, unseeded random and model calls', () => {
    expect(causes("t = datetime.now()\nu = pd.Timestamp('now')\nv = time.time()")).toEqual(['timestamp@1', 'timestamp@2', 'timestamp@3']);
    expect(causes('x = np.random.rand(3)\nrng = np.random.default_rng()')).toEqual(['random@1', 'random@2']);
    expect(causes('rng = np.random.default_rng(42)')).toEqual([]);
    expect(causes("r = client.messages.create(model='m')")).toEqual(['ai_step@1']);
  });
  it('sklearn: random_state counts as a seed', () => {
    expect(causes('a, b = train_test_split(X)\nm = RandomForestClassifier()')).toEqual(['unseeded_sample@1', 'unseeded_model@2']);
    expect(causes('a, b = train_test_split(X, random_state=0)\nX = shuffle(X, random_state=0)')).toEqual([]);
  });
  it('models with randomness need random_state; KFold only when shuffling', () => {
    expect(causes('m = RandomForestRegressor(n_estimators=30)\nk = KMeans(3, random_state=0)')).toEqual(['unseeded_model@1']);
    expect(causes('cv = KFold(5)\ncv2 = KFold(5, shuffle=True)')).toEqual(['unseeded_sample@2']);
  });
  it('sets: list(set()) is a candidate, sorted(set()) is fine', () => {
    expect(causes('r = list(set(names))')).toEqual(['set_order@1']);
    expect(causes('r = sorted(set(names))\nn = len(set(names))')).toEqual([]);
  });
  it('ignores comments and strings', () => {
    expect(causes("# df.sample(5)\nlabel = 'datetime.now()'")).toEqual([]);
  });
});

describe('f-strings', () => {
  it('checks the code inside {…} and ignores the text around it', () => {
    expect(causes("print(f'{datetime.now().isoformat()} INFO total={total}')")).toEqual(['timestamp@1']);
    expect(causes("print(f'datetime.now() is just text here, {{not code}}')")).toEqual([]);
    expect(causes("print(f'took {time.perf_counter() - t0:.2f}s')")).toEqual(['timestamp@1']);
  });
});

describe('f-strings after review', () => {
  it('sees code next to escaped braces', () => {
    expect(causes('print(f"{{{datetime.now()}}}")')).toEqual(['timestamp@1']);
    expect(causes('print(f"{x:%H} {{literal}} {y!r:>10}")')).toEqual([]);
  });
});

describe('round 2: generators, imports, libraries', () => {
  const findings = (src: string) => checkCell(src, 'nb.ipynb', 1, 'cell-1', newPyState());
  it('a numpy seed does not quiet stdlib random, and the reverse', () => {
    expect(causes('np.random.seed(42)\nids = random.sample(pool, 20)')).toEqual(['random@2']);
    expect(causes('random.seed(1)\nx = np.random.rand(5)')).toEqual(['random@2']);
    expect(causes('np.random.seed(42)\nX_tr, X_te = train_test_split(X)\nm = RandomForestClassifier()')).toEqual([]);
  });
  it('knows names imported from random', () => {
    const f = findings('from random import shuffle\nshuffle(ids)');
    expect(f.map((x) => [x.cause, x.keyword])).toEqual([['random', 'random.shuffle']]);
  });
  it('catches scipy resamplers and distributions', () => {
    expect(causes('res = stats.bootstrap((a,), np.mean)\nd = norm.rvs(size=5)')).toEqual(['unseeded_sample@1', 'unseeded_sample@2']);
    expect(causes('res = stats.bootstrap((a,), np.mean, random_state=0)')).toEqual([]);
  });
  it('names the frame a .sample() was called on, so the fix fits the library', () => {
    const f = findings("sdf = spark_df.sample(0.1)\npl_df = polars_df.sample(n=5)\nnoise = torch.distributions.Normal(0, 1).sample((3,))");
    expect(f.map((x) => x.keyword)).toEqual(['spark_df.sample', 'polars_df.sample', 'torch.sample']);
  });
});
