# Determinism Profiler: second adversarial review

**Date:** 2026-12-14 · **Build:** `profiler-small-changes` at dc9b360 (PR #24 on #22, CI green) · **Reviewer:** plan-reviewer (Fable), with round 1's probes rerun and eight new ones

**Verdict:** round 1's six bugs are fixed, and round 1's six notebooks went from 2 of 6 right to 6 of 6. But the fixes opened two worse holes. Real changes can now pass CI, and fully seeded notebooks with common libraries still fail it. Build after blockers A and B.

## Round 1 findings, rechecked

| # | Finding | Now |
|---|---|---|
| 1 | Errors counted as "same" | fixed (exit 2, "Didn't run") |
| 2 | Schema-qualified tables | fixed |
| 3 | Model blame slid downstream | fixed ("likely cause, upstream: cell 5") |
| 4 | Missed edges | partly: `%%time`, path in a variable, comma join fixed; three new misses (E) |
| 5 | Pivot leak | partly: column values fixed; file names still leak (F) |
| 6 | Seeded notebook failed CI | partly: that notebook passes; two new ones don't (B) |
| 7 | Smaller | partly: report path fixed; `mode()`/`arg_max` still unflagged; "26 of 26" still self-graded |
| 8 | `--demo` | works (about 1 s); but `npx determinism-profiler` is a 404 because the package isn't on npm |

## New breaks, worst first

- **A, blocker: real value changes pass CI as "only the clock moved".** `seed = int(time.time())` then `.sample(random_state=seed)` moved a total from 14370 to 15340 and exited 0. An unseeded `scipy.stats.bootstrap` was explained by an unrelated `date.today()` promoted from cell 1, marked minor, exit 0. (`compare.ts`: clock-minor inherits to steps whose values moved, and comes from promoted causes.)
- **B, blocker: fully seeded notebooks exit 1 with "No known cause".** Pickles that vary when nothing meaningful did: `TfidfVectorizer` (`_stop_words_id`, an address), `GridSearchCV` (fit timings, `refit_time_`), `.csv.gz` (gzip mtime), `run.log` and `savefig('x.pdf')` written files. (`_dp_pickled`, the audit-hook file hashes.)
- **C, serious: the likely cause can be the wrong one.** `np.random.seed(42)` at the top silenced a later `random.sample` (one shared "seeded" flag for numpy and stdlib), then promotion named an unrelated, matching `RandomForestClassifier`.
- **D, serious: the index isn't in the row hash.** `per_cust.nlargest(5)` held different customers each run and showed "Same every run"; the next cell was blamed.
- **E, serious: hand-offs still missed.** A file outside the notebook's folder (`../data/interim`), a sqlite table, and `CREATE TABLE … AS PIVOT` reading its source all made false origins.
- **F, serious: data still reaches files.** `to_csv(f'out/{region}.csv')` puts the region in report and trace file names; Ctrl-C leaves the child kernel running and a temp folder with `values.jsonl` and full cell outputs.
- **G, worth knowing: wrong fix lines.** `USING SAMPLE 20 ROWS` gets "10% (bernoulli, 42)"; `random.sample(ids, 10)` and `from random import shuffle` get `random_state=42` (a TypeError); tie fixes use placeholder column names.
- **H, smaller.** A cast that fails only on some samples gives exit 1 or 2 across identical invocations; real headers outside the notebook folder show as "named by the data"; pickling a 100-tree forest adds about 50% to run time.

## Smallest changes, biggest difference

| # | Change | Hours | Closes |
|---|---|---|---|
| 1 | Clock-minor only on the step that reads the clock, never inherited into moved values, never from a promoted cause | 1 | A |
| 2 | Hash models from cleaned state (drop timing and id attributes, sort sets); compare gzip decompressed; written logs and PDFs as metadata | 3–4 | B |
| 3 | Promote only along a real data edge or to a dbt ephemeral parent; separate numpy and stdlib seeds | 2–3 | C |
| 4 | Non-default index in the row hash | 1 | D |
| 5 | Files under the project root; sqlite via its audit event; PIVOT reads | 3 | E |
| 6 | File names through the allow-list; kill the child and clean up on Ctrl-C | 2 | F |
| 7 | Fix lines echo the user's own call; publish to npm or change the README command | 2 | G, the 404 |

## Distance to "wow"

Closer, not there. The demo delivers the moment in a second, and "mae: 165.7 to 169.9" answers "does it matter". But none of the reviewer's eight new stress notebooks came back fully right, and a typical Kaggle notebook (grid search, a vectorizer, a log file) hits B on its first run: "No known cause" on a notebook the user seeded is where a stranger closes the tab. Shortest path: changes 1–3 (about a day), then npm.

Unchecked by the reviewer: the 26 fixtures (not rerun), dbt beyond one project, `--sanitize`/`--cells`/`--select`, multi-GB files through the audit hook, HTML rendering.
