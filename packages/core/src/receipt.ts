import type { Db } from './db';
import { sideRefs, type Aggregate, type AggFn, type JoinOn } from './grammar';
import type { TableProfile } from './profile';
import { ident } from './sql/quote';
import { keyExpr, transformSql } from './sql/emit';
import { formatFamily } from './formats';
import { joinParts, withCtes, type Plan } from './joinsql';
import { describeTransforms } from './score';
import { US_STATES } from './sql/crosswalks';
import type { ColumnProfile } from './profile';

export interface Pattern {
  column: string; value: string; unmatchedCount: number; unmatchedTotal: number; overallShare: number; lift: number;
  /** What a known code stands for: "Puerto Rico" for state FIPS 72, "a state total, not a county" for county 000. */
  label?: CodeLabel;
}
/** `is` completes "COUNTY = 000, which is …"; `noun` names the rows: "Alaska rows", "state total rows". */
export interface CodeLabel { is: string; noun: string }
export interface TransformSample { side: 'left' | 'right'; raw: string; transformed: string | null }
/** Rows whose key value a cast step couldn't convert (TRY_CAST gave NULL), so they can't match. */
export interface CastFailure { side: 'left' | 'right'; table: string; column: string; to: 'integer' | 'date'; rows: number; example: string }
/** Distinct raw key values that a case or space cleanup turned into the same key, on one side. */
export interface Collision { side: 'left' | 'right'; table: string; column: string; keys: number; values: number; example: [string, string]; becomes: string }

export interface Receipt {
  leftRows: number; rightRows: number; joinedRows: number; innerRows: number;
  matchedLeft: number; unmatchedLeft: number; matchedRight: number; unmatchedRight: number;
  matchRateBefore: number | null; matchRateAfter: number;
  fanout: number; maxPerKeyLeft: number; maxPerKeyRight: number; fanoutWarning: boolean;
  patternsLeft: Pattern[]; patternsRight: Pattern[];
  samples: TransformSample[];
  collisions: Collision[];
  castFailures: CastFailure[];
  /** Rows with no key at all (a blank in any key column), which can never match. */
  emptyKeysLeft: number; emptyKeysRight: number;
  normalisations: string;
  proposedAggregate: Aggregate | null;
  sql: string;
}

export const LIFT_MIN = 3;
export const PATTERN_MIN_COUNT = 3;
// Fewer distinct values than this and a column needs PATTERN_FLAG_COVERAGE to count (see below).
export const PATTERN_MIN_DISTINCT = 3;
// High enough for a state column once territories are in (57 values), which is what explains most real drops.
export const PATTERN_MAX_DISTINCT = 100;
export const FANOUT_WARN = 1.05;
// A pattern has to be unlikely by chance. Scanning hundreds of values finds some "3 of 30 unmatched rows have
// store = v36" in pure noise (2026-12-13 review: five of five random-drop seeds did). So each value's count among the
// unmatched rows is tested against what its share of the file predicts: a Chernoff bound on the binomial tail,
// multiplied by the number of values scanned (Bonferroni). Connecticut at 10 of 60 when it's 0.3% of the file passes;
// a 2% value showing up 3 or 5 times in 30, among hundreds of values scanned, doesn't.
export const PATTERN_MAX_CHANCE = 0.05;
// A column with more values than PATTERN_MAX_DISTINCT is still worth one look: a single value covering nearly every
// unmatched row (COUNTY = 000 on the Census state total rows) is the clearest explanation there is.
export const PATTERN_DOMINANT_COVERAGE = 0.8;
// The PRD (A5) kept columns with fewer than 3 values out of the explanations, which hid SUMLEV (the Census flag for
// state total rows) and active = N. A two-value column now counts when one value covers 90% of the unmatched rows and
// passes the chance test; anything less stays out, so a yes/no column can't turn noise into a pattern.
export const PATTERN_FLAG_COVERAGE = 0.9;

/** Upper bound on P(X >= k) for X ~ Binomial(n, p), k/n > p: exp(-n * KL(k/n || p)). */
export function binomialTailBound(k: number, n: number, p: number): number {
  const q = k / n;
  if (q <= p) return 1;
  if (p <= 0) return 0;
  const kl = q * Math.log(q / p) + (q < 1 ? (1 - q) * Math.log((1 - q) / (1 - p)) : 0);
  return Math.exp(-n * kl);
}

const n = (v: unknown) => Number(v ?? 0);

export async function buildReceipt(db: Db, profiles: TableProfile[], plan: Plan): Promise<Receipt> {
  const p = joinParts(plan, profiles);
  const ctes = [
    ...p.ctes,
    `LK AS (SELECT DISTINCT ${p.lk} AS k FROM L AS l WHERE ${p.lk} IS NOT NULL)`,
    `RK AS (SELECT DISTINCT ${p.rk} AS k FROM R AS r WHERE ${p.rk} IS NOT NULL)`,
  ];
  const q = (body: string) => db.query(withCtes(ctes, body));
  const [c] = await q(`SELECT
    (SELECT count(*) FROM L) AS left_rows,
    (SELECT count(*) FROM R) AS right_rows,
    (SELECT count(*) FROM L AS l WHERE ${p.lk} IN (SELECT k FROM RK)) AS matched_left,
    (SELECT count(*) FROM R AS r WHERE ${p.rk} IN (SELECT k FROM LK)) AS matched_right,
    (SELECT count(*) FROM L AS l JOIN R AS r ON ${p.lk} = ${p.rk}) AS inner_rows,
    (SELECT coalesce(max(m), 0) FROM (SELECT count(*) AS m FROM L AS l WHERE ${p.lk} IS NOT NULL GROUP BY ${p.lk})) AS max_left,
    (SELECT coalesce(max(m), 0) FROM (SELECT count(*) AS m FROM R AS r WHERE ${p.rk} IS NOT NULL GROUP BY ${p.rk})) AS max_right`);
  const leftRows = n(c.left_rows), rightRows = n(c.right_rows), matchedLeft = n(c.matched_left), innerRows = n(c.inner_rows);
  const joinedRows = plan.join.how === 'left' ? innerRows + (leftRows - matchedLeft) : innerRows;
  const fanout = matchedLeft ? innerRows / matchedLeft : 1;
  const maxPerKeyRight = n(c.max_right);

  const allRefs = [...sideRefs(plan.join, 'left'), ...sideRefs(plan.join, 'right')];
  const transformed = allRefs.some((k) => k.transforms.length > 0);
  let matchRateBefore: number | null = null;
  if (transformed) {
    const raw = joinParts({ ...plan, join: stripTransforms(plan.join) }, profiles);
    const [b] = await db.query(withCtes([...raw.ctes, `RK AS (SELECT DISTINCT ${raw.rk} AS k FROM R AS r)`], `SELECT count(*) AS m FROM L AS l WHERE ${raw.lk} IN (SELECT k FROM RK)`));
    matchRateBefore = leftRows ? n(b.m) / leftRows : 0;
  }

  const samples: TransformSample[] = [];
  for (const side of ['left', 'right'] as const) for (const ref of sideRefs(plan.join, side)) {
    if (!ref.transforms.length) continue;
    const alias = side === 'left' ? 'l' : 'r', src = side === 'left' ? 'L' : 'R', key = keyExpr(ref, alias);
    const rows = await q(`SELECT raw, k FROM (SELECT DISTINCT CAST(${alias}.${ident(ref.column)} AS VARCHAR) AS raw, ${key} AS k FROM ${src} AS ${alias} WHERE ${alias}.${ident(ref.column)} IS NOT NULL) ORDER BY (raw = k) NULLS FIRST, hash(raw), raw LIMIT 5`);
    for (const r of rows) samples.push({ side, raw: String(r.raw), transformed: r.k == null ? null : String(r.k) });
  }

  // Case and space cleanups can merge keys that were different on purpose ("ABC" and "abc" as two products).
  const collisions: Collision[] = [];
  for (const side of ['left', 'right'] as const) for (const ref of sideRefs(plan.join, side)) {
    if (!ref.transforms.some((t) => t.op === 'trim' || t.op === 'lower' || t.op === 'upper')) continue;
    const alias = side === 'left' ? 'l' : 'r', src = side === 'left' ? 'L' : 'R', key = keyExpr(ref, alias);
    const raw = `CAST(${alias}.${ident(ref.column)} AS VARCHAR)`;
    const [g] = await q(`SELECT count(*) AS keys, coalesce(sum(n), 0) AS vals, min_by(ex[1], k) AS a, min_by(ex[2], k) AS b, min(k) AS k FROM (
      SELECT k, count(*) AS n, list_sort(list(raw))[1:2] AS ex FROM (SELECT DISTINCT ${raw} AS raw, ${key} AS k FROM ${src} AS ${alias} WHERE ${raw} IS NOT NULL AND ${key} IS NOT NULL)
      GROUP BY k HAVING count(*) > 1)`);
    if (n(g.keys) > 0) {
      // Two plain columns, not a list: DuckDB-Wasm hands lists back as Arrow vectors, not arrays.
      collisions.push({ side, table: ref.table, column: ref.column, keys: n(g.keys), values: n(g.vals), example: [String(g.a), String(g.b)], becomes: String(g.k) });
    }
  }

  const emptyIn = async (side: 'left' | 'right') => {
    const alias = side === 'left' ? 'l' : 'r', src = side === 'left' ? 'L' : 'R';
    const cond = sideRefs(plan.join, side).map((k) => `${alias}.${ident(k.column)} IS NULL`).join(' OR ');
    const [e] = await q(`SELECT count(*) AS n FROM ${src} AS ${alias} WHERE ${cond}`);
    return n(e.n);
  };
  const emptyKeysLeft = await emptyIn('left'), emptyKeysRight = await emptyIn('right');

  // A cast step uses TRY_CAST, so a value it can't convert becomes NULL instead of stopping the join. Count them.
  const castFailures: CastFailure[] = [];
  for (const side of ['left', 'right'] as const) for (const ref of sideRefs(plan.join, side)) {
    const alias = side === 'left' ? 'l' : 'r', src = side === 'left' ? 'L' : 'R';
    let x = `${alias}.${ident(ref.column)}`;
    for (const t of ref.transforms) {
      const before = x;
      x = transformSql(x, t);
      if (t.op !== 'cast' || t.to === 'varchar') continue;
      const [f] = await q(`SELECT count(*) AS rows, min(CAST(${before} AS VARCHAR)) AS ex FROM ${src} AS ${alias} WHERE ${before} IS NOT NULL AND ${x} IS NULL`);
      if (n(f.rows) > 0) castFailures.push({ side, table: ref.table, column: ref.column, to: t.to, rows: n(f.rows), example: String(f.ex) });
    }
  }

  const keyCols = (side: 'left' | 'right') => sideRefs(plan.join, side).map((k) => k.column);
  // With a one-column key, the key can't explain its own drops. With several, the other parts can (State FIPS = 72).
  const patternSkip = (side: 'left' | 'right') => (plan.join.also?.length ? [] : keyCols(side));
  const patternsLeft = plan.aggregateLeft ? [] : await patterns(db, ctes, profiles, plan.join.left.table, patternSkip('left'), 'l', 'L', p.lk, 'RK', leftRows - matchedLeft);
  const unmatchedRight = rightRows - n(c.matched_right);
  const patternsRight = plan.aggregateRight ? [] : await patterns(db, ctes, profiles, plan.join.right.table, patternSkip('right'), 'r', 'R', p.rk, 'LK', unmatchedRight);

  const fanoutWarning = fanout > FANOUT_WARN || maxPerKeyRight > 1;
  const rp = profiles.find((x) => x.table === plan.join.right.table);
  const proposedAggregate = fanoutWarning && !plan.aggregateRight && rp ? proposeAggregate(rp, keyCols('right')) : null;

  return {
    leftRows, rightRows, joinedRows, innerRows,
    matchedLeft, unmatchedLeft: leftRows - matchedLeft, matchedRight: n(c.matched_right), unmatchedRight,
    matchRateBefore, matchRateAfter: leftRows ? matchedLeft / leftRows : 0,
    fanout, maxPerKeyLeft: n(c.max_left), maxPerKeyRight, fanoutWarning,
    patternsLeft, patternsRight, samples, collisions, castFailures, emptyKeysLeft, emptyKeysRight,
    normalisations: describeTransforms(allRefs.flatMap((k) => k.transforms)),
    proposedAggregate,
    sql: withCtes(p.ctes, p.select),
  };
}

function stripTransforms(j: JoinOn): JoinOn {
  const bare = <T extends { transforms: unknown[] }>(k: T): T => ({ ...k, transforms: [] });
  return { ...j, left: bare(j.left), right: bare(j.right), ...(j.also ? { also: j.also.map((x) => ({ left: bare(x.left), right: bare(x.right) })) } : {}) };
}

/** Columns whose values are over-represented among the unmatched rows (lift = unmatched share ÷ overall share). */
async function patterns(
  db: Db, ctes: string[], profiles: TableProfile[], table: string, keyCols: string[],
  alias: string, src: string, key: string, otherKeys: string, unmatchedTotal: number,
): Promise<Pattern[]> {
  if (unmatchedTotal < PATTERN_MIN_COUNT) return [];
  const prof = profiles.find((x) => x.table === table);
  if (!prof) return [];
  // Measures (rates, counts) are never the explanation for a drop, even when a value happens to repeat.
  // Two-value columns (SUMLEV, active = Y/N) are looked at too, but only count when one value explains nearly every drop.
  const cols = prof.columns.filter((c) => !keyCols.includes(c.name) && formatFamily(c.format) !== 'measure' && c.distinct >= 2);
  const total = prof.rows;
  const found: Pattern[] = [];
  const scanned: { col: typeof cols[number]; rows: Record<string, unknown>[] }[] = [];
  for (const col of cols) {
    const v = `CAST(${alias}.${ident(col.name)} AS VARCHAR)`;
    scanned.push({ col, rows: await db.query(withCtes(ctes, `SELECT ${v} AS v, count(*) FILTER (WHERE coalesce(${key} IN (SELECT k FROM ${otherKeys}), false) = false) AS u, count(*) AS c FROM ${src} AS ${alias} GROUP BY 1`)) });
  }
  // Every value that could have turned up by chance counts toward the correction: any value with at least
  // PATTERN_MIN_COUNT rows in the file, whether or not it did. A value seen once or twice never could.
  const tested = Math.max(1, scanned.reduce((a, x) => a + x.rows.filter((r) => n(r.c) >= PATTERN_MIN_COUNT).length, 0));
  for (const { col, rows } of scanned) {
    for (const r of rows) {
      const u = n(r.u), cnt = n(r.c);
      if (u < PATTERN_MIN_COUNT || r.v == null) continue;
      const coverage = u / unmatchedTotal, share = cnt / total;
      if (col.distinct > PATTERN_MAX_DISTINCT && coverage < PATTERN_DOMINANT_COVERAGE) continue;
      if (col.distinct < PATTERN_MIN_DISTINCT && coverage < PATTERN_FLAG_COVERAGE) continue;
      if (tested * binomialTailBound(u, unmatchedTotal, share) > PATTERN_MAX_CHANCE) continue;
      const lift = coverage / share;
      const label = codeLabel(col, String(r.v));
      if (lift >= LIFT_MIN) found.push({ column: col.name, value: String(r.v), unmatchedCount: u, unmatchedTotal, overallShare: share, lift, ...(label ? { label } : {}) });
    }
  }
  found.sort((a, b) => b.lift - a.lift || b.unmatchedCount - a.unmatchedCount || a.column.localeCompare(b.column));
  // When one pattern already covers every unmatched row, a second one is noise.
  if (found[0] && found[0].unmatchedCount === unmatchedTotal) return found.slice(0, 1);
  return found.slice(0, 2);
}

// Census summary levels, as they appear in the SUMLEV column of Census population files.
const SUMLEV: Record<string, string> = { '010': 'the nation', '020': 'regions', '030': 'divisions', '040': 'states', '050': 'counties' };

/** Name a code the reader may not know, from data the tool already carries. Never guesses past that. */
export function codeLabel(col: Pick<ColumnProfile, 'name' | 'format'>, value: string): CodeLabel | undefined {
  const v = value.trim();
  if (col.format === 'us_state_fips' || (/state/i.test(col.name) && /fips/i.test(col.name))) {
    const st = /^\d{1,2}$/.test(v) ? US_STATES.find((s) => s.fips === v.padStart(2, '0')) : undefined;
    if (st) return { is: st.name, noun: `${st.name} rows` };
  }
  if (col.format === 'us_state_abbr') {
    const st = US_STATES.find((s) => s.abbr === v.toUpperCase());
    if (st) return { is: st.name, noun: `${st.name} rows` };
  }
  if (/county/i.test(col.name) && /^0+$/.test(v)) return { is: 'the code for a state total, not a county', noun: 'state total rows' };
  if (/^sumlev$/i.test(col.name) && SUMLEV[v]) return { is: `the Census code for rows about ${SUMLEV[v]}`, noun: `rows about ${SUMLEV[v]}` };
  return undefined;
}

const pct = (x: number) => (x < 0.01 && x > 0 ? '<1%' : `${Math.round(x * 100)}%`);

/** "All 34 unmatched rows have state = AK (AK is 1% of the file)." States the pattern, never a cause. */
export function describePattern(pt: Pattern): string {
  const who = pt.unmatchedCount === pt.unmatchedTotal ? `All ${pt.unmatchedTotal} unmatched rows` : `${pt.unmatchedCount} of ${pt.unmatchedTotal} unmatched rows`;
  return `${who} have ${pt.column} = ${pt.value}${pt.label ? `, which is ${pt.label.is}` : ''} (${pt.value} is ${pct(pt.overallShare)} of the file).`;
}

/**
 * The receipt in one or two plain sentences, built only from numbers already on it:
 * "Without cleanup, 177 of 216 counties.csv rows match. After zero-padding to 5, 208 do. The other 8 all have state = AK."
 */
export function describeHeadline(r: Receipt, keyColumn: string, file: string, rightFile?: string): string {
  const f = (x: number) => Math.round(x).toLocaleString('en-US');
  const rows = `${file} ${r.leftRows === 1 ? 'row' : 'rows'}`;
  const parts: string[] = [];
  if (r.matchRateBefore != null && r.normalisations) {
    const before = Math.round(r.matchRateBefore * r.leftRows);
    parts.push(`Without cleanup, ${f(before)} of ${f(r.leftRows)} ${rows} match.`);
    parts.push(`After ${r.normalisations}, ${f(r.matchedLeft)} ${r.matchedLeft === 1 ? 'does' : 'do'}.`);
  } else if (r.unmatchedLeft === 0) {
    parts.push(r.leftRows === 1 ? `The one ${file} row matches.` : `All ${f(r.leftRows)} ${rows} match.`);
  } else {
    parts.push(`${f(r.matchedLeft)} of ${f(r.leftRows)} ${rows} match.`);
  }
  const u = r.unmatchedLeft;
  if (u > 0) {
    const all = r.patternsLeft.find((p) => p.unmatchedCount === u);
    const most = r.patternsLeft[0];
    const other = 'The other';
    if (r.emptyKeysLeft >= u / 2) parts.push(r.emptyKeysLeft >= u ? `${other} ${f(u)} have no ${keyColumn} at all.` : `${f(r.emptyKeysLeft)} of the other ${f(u)} have no ${keyColumn} at all.`);
    else if (all) parts.push(all.label ? `${other} ${f(u)} are all ${all.label.noun} (${all.column} = ${all.value}).` : `${other} ${f(u)} all have ${all.column} = ${all.value}.`);
    else if (most) parts.push(most.label ? `${f(most.unmatchedCount)} of the ${f(u)} that don't match are ${most.label.noun} (${most.column} = ${most.value}).` : `${f(most.unmatchedCount)} of the ${f(u)} that don't match have ${most.column} = ${most.value}.`);
  }
  // The other file's leftovers, when one value explains most of them (Puerto Rico in a file the other side lacks).
  const ru = r.unmatchedRight, rp = r.patternsRight[0];
  if (rightFile && ru > 0 && rp && rp.unmatchedCount * 2 >= ru) {
    const what = rp.label ? `are ${rp.label.noun} (${rp.column} = ${rp.value})` : `have ${rp.column} = ${rp.value}`;
    parts.push(rp.unmatchedCount === ru ? `All ${f(ru)} ${rightFile} rows left over ${what}.` : `${f(rp.unmatchedCount)} of the ${f(ru)} ${rightFile} rows left over ${what}.`);
  }
  return parts.join(' ');
}

/**
 * What to do about rows a pattern explains, when one value covers most of them. Plain, and only from the receipt:
 * "After a left join, these 8 rows keep empty unemployment.csv columns. If you don't need the Alaska rows, filter them out first."
 */
export function describeNextStep(r: Receipt, side: 'left' | 'right', how: 'left' | 'inner', lfile: string, rfile: string): string | null {
  const u = side === 'left' ? r.unmatchedLeft : r.unmatchedRight;
  const p = (side === 'left' ? r.patternsLeft : r.patternsRight)[0];
  if (!u || !p || p.unmatchedCount < 0.8 * u) return null;
  const which = p.label ? `the ${p.label.noun}` : `the rows with ${p.column} = ${p.value}`;
  if (side === 'right') return `They won't be in the joined data. That's fine if you don't need ${which} from ${rfile}.`;
  const n = u === 1 ? 'this row' : `these ${u.toLocaleString('en-US')} rows`;
  return how === 'left'
    ? `After a left join, ${n} ${u === 1 ? 'keeps' : 'keep'} empty ${rfile} columns. If you don't need ${which}, filter them out of ${lfile} first.`
    : `An inner join drops ${n}. That's fine if you don't need ${which}.`;
}

/** "All 100 have no customer_id at all, so they had nothing to match on." Follows the unmatched count. */
export function describeEmptyKeys(empty: number, unmatched: number, _file: string, column: string): string {
  const who = empty >= unmatched ? `All ${unmatched}` : `${empty} of the ${unmatched}`;
  return `${who} have no ${column} at all, so they had nothing to match on.`;
}

/** "2 l.csv zip values didn't convert to a whole number, like "n/a". Those rows have no key, so they can't match." */
export function describeCastFailure(c: CastFailure, file: string): string {
  const what = c.to === 'integer' ? 'a whole number' : 'a date';
  return `${c.rows} ${file} ${c.column} ${c.rows === 1 ? "value didn't" : "values didn't"} convert to ${what}, like "${c.example}". Those rows have no key, so they can't match.`;
}

/** "The cleanup turned 4 different l.csv code values into 2 keys, so rows that were distinct now join as one. ..." */
export function describeCollision(c: Collision, file: string): string {
  return `The cleanup turned ${c.values} different ${file} ${c.column} values into ${c.keys} ${c.keys === 1 ? 'key' : 'keys'}, so rows that were distinct now join as one. For example, "${c.example[0]}" and "${c.example[1]}" both became "${c.becomes}".`;
}

const NUMERIC = /INT|DOUBLE|DECIMAL|FLOAT|REAL/;

/** Roll the many side up to one row per key: sum numbers, keep the first (smallest) value of everything else. */
export function proposeAggregate(profile: TableProfile, keyColumns: string | string[]): Aggregate {
  const by = typeof keyColumns === 'string' ? [keyColumns] : keyColumns;
  const measures = profile.columns
    .filter((c) => !by.includes(c.name))
    .map((c) => ({ column: c.name, fn: (NUMERIC.test(c.type) && c.format !== 'integer_id' && c.format !== 'year' ? 'sum' : 'first') as AggFn }));
  return { op: 'aggregate', table: profile.table, by, measures };
}

/** A few raw key values from each side that found no match, for the AI payload and the card. */
export async function unmatchedExamples(db: Db, profiles: TableProfile[], plan: Plan, limit = 8): Promise<{ left: string[]; right: string[] }> {
  const p = joinParts(plan, profiles);
  const ctes = [
    ...p.ctes,
    `LK AS (SELECT DISTINCT ${p.lk} AS k FROM L AS l WHERE ${p.lk} IS NOT NULL)`,
    `RK AS (SELECT DISTINCT ${p.rk} AS k FROM R AS r WHERE ${p.rk} IS NOT NULL)`,
  ];
  const side = async (alias: string, src: string, cols: string[], key: string, other: string) => {
    const raw = cols.length === 1 ? `CAST(${alias}.${ident(cols[0])} AS VARCHAR)` : `concat_ws(' · ', ${cols.map((c) => `CAST(${alias}.${ident(c)} AS VARCHAR)`).join(', ')})`;
    const present = cols.map((c) => `${alias}.${ident(c)} IS NOT NULL`).join(' AND ');
    const rows = await db.query(withCtes(ctes, `SELECT v FROM (SELECT DISTINCT ${raw} AS v FROM ${src} AS ${alias} WHERE ${present} AND coalesce(${key} IN (SELECT k FROM ${other}), false) = false) ORDER BY hash(v), v LIMIT ${limit}`));
    return rows.map((r) => String(r.v));
  };
  return {
    left: await side('l', 'L', sideRefs(plan.join, 'left').map((k) => k.column), p.lk, 'RK'),
    right: await side('r', 'R', sideRefs(plan.join, 'right').map((k) => k.column), p.rk, 'LK'),
  };
}
