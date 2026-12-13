import type { Cause, Finding } from '../types.js';

/** Which random generator a call draws from, so the right seed (and only that seed) quiets it. */
type Rng = 'np' | 'py' | 'torch';

interface Ctx { np: boolean; py: boolean; torch: boolean; line: string; receiver: string }

interface Rule {
  cause: Cause;
  kind: Finding['kind'];
  re: RegExp;
  /** Return false to drop a match (e.g. it passes a seed). `call` is the text from the match to its closing paren. */
  keep?: (call: string, ctx: Ctx) => boolean;
  /** What to call it in the finding, when the matched text isn't the best name (fix lines read it). */
  name?: (m: RegExpExecArray, ctx: Ctx) => string;
}

const hasSeedArg = (call: string) => /\brandom_state\s*=\s*(?!None\b)/.test(call) || /\bseed\s*=\s*(?!None\b)/.test(call) || /\bgenerator\s*=/.test(call);

/** pandas' .sample() and scikit-learn/scipy with random_state=None draw from numpy's global generator. */
const sampleRng = (ctx: Ctx): Rng | 'none' =>
  /torch|distributions/.test(ctx.line) ? 'torch' : /spark|sdf\b|\bpl_|polars|\bpl\./i.test(ctx.receiver + ' ' + ctx.line) ? 'none' : 'np';

const RULES: Rule[] = [
  { cause: 'timestamp', kind: 'definite', re: /\b(?:datetime\.)?(?:datetime|date)\.(?:now|today|utcnow)\s*\(|\btime\.(?:time|time_ns|perf_counter|monotonic)\s*\(|\b(?:pd\.)?Timestamp\.(?:now|today|utcnow)\s*\(|\bTimestamp\(\s*['"](?:now|today)['"]|\bpd\.to_datetime\(\s*['"](?:now|today)['"]/ },
  { cause: 'random', kind: 'definite', re: /\b(?:np|numpy)\.random\.(?:rand|randn|randint|random|random_sample|choice|shuffle|permutation|normal|uniform|binomial|poisson|exponential|beta|gamma|integers)\s*\(/, keep: (_c, x) => !x.np },
  { cause: 'random', kind: 'definite', re: /(?<![\w.])random\.(?:random|randint|randrange|choice|choices|shuffle|sample|uniform|gauss)\s*\(/, keep: (_c, x) => !x.py },
  { cause: 'random', kind: 'definite', re: /\btorch\.(?:rand|randn|randint|randperm|normal|multinomial|bernoulli)\s*\(/, keep: (_c, x) => !x.torch },
  { cause: 'random', kind: 'definite', re: /\bdefault_rng\s*\(\s*\)/ },
  { cause: 'random', kind: 'definite', re: /\buuid\.uuid4\s*\(/ },
  // .sample() on a DataFrame (numpy's global generator), a Spark or polars frame (their own seed= argument),
  // or a torch distribution (torch's generator). random.sample() is the stdlib rule above.
  { cause: 'unseeded_sample', kind: 'definite', re: /(?<!\brandom)\.sample\s*\(/,
    keep: (c, x) => { const g = sampleRng(x); return !hasSeedArg(c) && !(g === 'np' && x.np) && !(g === 'torch' && x.torch); },
    name: (_m, x) => { const g = sampleRng(x); return g === 'torch' ? 'torch.sample' : g === 'none' ? `${x.receiver || 'frame'}.sample` : 'sample'; } },
  { cause: 'unseeded_sample', kind: 'definite', re: /\btrain_test_split\s*\(/, keep: (c, x) => !hasSeedArg(c) && !x.np },
  { cause: 'unseeded_sample', kind: 'definite', re: /(?<![\w.])shuffle\s*\(/, keep: (c, x) => !hasSeedArg(c) && !x.np },
  { cause: 'unseeded_sample', kind: 'definite', re: /\b(?:KFold|StratifiedKFold|ShuffleSplit)\s*\(/, keep: (c, x) => !hasSeedArg(c) && !x.np && /\bshuffle\s*=\s*True/.test(c) },
  // scipy resamplers and distributions fall back to numpy's global generator too.
  { cause: 'unseeded_sample', kind: 'definite', re: /\bstats\.(?:bootstrap|permutation_test|monte_carlo_test)\s*\(|\.rvs\s*\(/, keep: (c, x) => !hasSeedArg(c) && !x.np,
    name: (m) => (/rvs/.test(m[0]) ? 'rvs' : m[0].replace(/\s*\($/, '')) },
  { cause: 'unseeded_model', kind: 'definite', re: /\b(?:RandomForest\w*|ExtraTrees\w*|KMeans|MiniBatchKMeans|GradientBoosting\w*|HistGradientBoosting\w*|IsolationForest|TSNE|SGD\w*|MLP\w*|DecisionTree\w*|XGB\w*|LGBM\w*)\s*\(/, keep: (c, x) => !hasSeedArg(c) && !x.np && !/\bshuffle\s*=\s*False/.test(c) },
  { cause: 'ties', kind: 'candidate', re: /\.sort_values\s*\([^)]*\)\s*\.head\s*\(|\.nlargest\s*\(|\.nsmallest\s*\(/,
    name: (m) => m[0].replace(/\s+/g, ' ').replace(/\s*\($/, '').replace(/^\./, '') },
  { cause: 'set_order', kind: 'candidate', re: /(?<!sorted\(|len\(|sorted\(\s|len\(\s)\b(?:list|tuple)\s*\(\s*set\s*\(|\bfor\s+\w+\s+in\s+set\s*\(|['"]\s*\.join\s*\(\s*set\s*\(/ },
  { cause: 'ai_step', kind: 'judgment', re: /\.chat\.completions\.create\s*\(|\.messages\.create\s*\(|\bgenerate_content\s*\(|\bollama\.(?:chat|generate)\s*\(|\blitellm\.completion\s*\(|\.responses\.create\s*\(/ },
];

const NP_SEED = /\b(?:np|numpy)\.random\.seed\s*\(/;
const PY_SEED = /(?<![\w.])random\.seed\s*\(/;
const TORCH_SEED = /\btorch\.manual_seed\s*\(/;
const ALL_SEED = /\bset_seed\s*\(|\bseed_everything\s*\(/;
const STDLIB_DRAWS = ['random', 'randint', 'randrange', 'choice', 'choices', 'shuffle', 'sample', 'uniform', 'gauss'];

/** Text from `start` to the paren that closes the first '(' at or after it (across lines). */
function callText(src: string, start: number): string {
  const open = src.indexOf('(', start);
  if (open < 0) return src.slice(start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

/**
 * Blank out comments and string contents so patterns don't match inside them, keeping offsets.
 * f-strings keep their {expressions}: f"{datetime.now()}" is code, not text.
 */
function codeOnly(src: string): string {
  return src.replace(/([rRbBuUfF]{0,2})("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*)/g, (m, prefix: string, body: string) => {
    if (body.startsWith('#')) return ' '.repeat(m.length);
    // keep the strings 'now'/'today' (Timestamp('now')), blank the rest
    if (/^['"](now|today)['"]$/.test(body)) return m;
    const q = body.startsWith('"""') || body.startsWith("'''") ? 3 : 1;
    const inner = body.slice(q, -q);
    let kept: string;
    if (/f/i.test(prefix)) {
      // Left to right: {{ and }} are literal braces, any other { opens an expression (nested {} inside it
      // count too). Code inside expressions is kept, everything else blanked; lengths never change.
      const out: string[] = [];
      let depth = 0;
      for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (depth === 0 && (ch === '{' || ch === '}') && inner[i + 1] === ch) { out.push('  '); i++; continue; }
        if (ch === '{') { depth++; out.push(ch); continue; }
        if (ch === '}' && depth > 0) { depth--; out.push(ch); continue; }
        out.push(depth > 0 || ch === '\n' ? ch : ' ');
      }
      kept = out.join('');
    } else kept = inner.replace(/[^\n]/g, ' ');
    return prefix + body.slice(0, q) + kept + body.slice(-q);
  });
}

export interface PyState {
  /** Seeds seen so far in run order, one per generator: a numpy seed doesn't quiet Python's own random. */
  np: boolean;
  py: boolean;
  torch: boolean;
  /** Names imported from the stdlib random module (from random import shuffle), drawn without a prefix. */
  pyNames: string[];
}

export const newPyState = (): PyState => ({ np: false, py: false, torch: false, pyNames: [] });

/** Checks one notebook code cell. `cell` is the 1-based code-cell number. */
export function checkCell(src: string, file: string, cell: number, step: string, state: PyState): Finding[] {
  const code = codeOnly(src);
  const out: Finding[] = [];
  const lines = code.split('\n');
  const lineAt = (i: number) => code.slice(0, i).split('\n').length;
  // from random import shuffle, sample as pick
  for (const m of code.matchAll(/\bfrom[ \t]+random[ \t]+import[ \t]+\(?([\w \t,]+)/g)) {
    for (const part of m[1].split(',')) {
      const [orig, alias] = part.trim().split(/\s+as\s+/);
      if (STDLIB_DRAWS.includes(orig)) state.pyNames.push(alias ?? orig);
    }
  }
  // A seed call counts from its position on, per generator.
  const at = (re: RegExp) => { const m = re.exec(code); return m ? m.index : -1; };
  const seeds = { np: at(NP_SEED), py: at(PY_SEED), torch: at(TORCH_SEED), all: at(ALL_SEED) };
  const before = (k: number, i: number) => k >= 0 && k < i;
  const rules = [...RULES];
  if (state.pyNames.length) {
    const names = state.pyNames.map((n) => n.replace(/\W/g, '')).join('|');
    rules.push({ cause: 'random', kind: 'definite', re: new RegExp(`(?<![\\w.])(?:${names})\\s*\\(`), keep: (_c, x) => !x.py,
      name: (m) => `random.${state.pyNames.find((n) => m[0].startsWith(n)) ?? 'random'}` });
  }
  for (const rule of rules) {
    const re = new RegExp(rule.re.source, 'g');
    for (let m; (m = re.exec(code)); ) {
      // A bare shuffle() imported from random is the stdlib rule's, not scikit-learn's.
      if (rule.re.source.startsWith('(?<![\\w.])shuffle') && state.pyNames.includes('shuffle')) continue;
      const line = lines[lineAt(m.index) - 1] ?? '';
      const ctx: Ctx = {
        np: state.np || before(seeds.np, m.index) || before(seeds.all, m.index),
        py: state.py || before(seeds.py, m.index) || before(seeds.all, m.index),
        torch: state.torch || before(seeds.torch, m.index) || before(seeds.all, m.index),
        line,
        receiver: /(\w+)\s*$/.exec(code.slice(Math.max(0, m.index - 40), m.index))?.[1] ?? '',
      };
      if (rule.keep && !rule.keep(callText(code, m.index), ctx)) continue;
      const kw = (rule.name ? rule.name(m as RegExpExecArray, ctx) : m[0].replace(/\s*\($/, '').replace(/^[.\s'"]+/, '')).slice(0, 60);
      out.push({ file, line: lineAt(m.index), cell, cause: rule.cause, keyword: kw, kind: rule.kind, step, status: 'pending' });
    }
  }
  if (seeds.np >= 0 || seeds.all >= 0) state.np = true;
  if (seeds.py >= 0 || seeds.all >= 0) state.py = true;
  if (seeds.torch >= 0 || seeds.all >= 0) state.torch = true;
  // One finding per cause per line is enough.
  const seen = new Set<string>();
  return out.filter((f) => { const k = `${f.line}:${f.cause}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
