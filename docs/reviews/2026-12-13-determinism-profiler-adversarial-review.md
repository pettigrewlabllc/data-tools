# Determinism Profiler: adversarial review and cold first use

**Date:** 2026-12-13 · **Build:** `profiler-review-fixes` at 4580d3d (PR #12 on #10)

Two independent passes: an adversarial review on Fable against the PRD and value statements, which ran the tool on six notebooks and SQL folders of its own, and a cold first-time user ("Priya", a Kaggle-style analyst) who read only the README and ran it on a 12-cell Chinook notebook she wrote normally.

## Does it do what we set out to?

Partly. The core idea works and lands when it hits: Priya's "oh, that's cool" was `', '.join(set(...))` caught as set order in a cell she'd never have suspected, and the reviewer reproduced the README's notebook and real MovieLens results. But a stranger's own notebook is more likely to hit a gap than the showcase path: the reviewer's notebooks got fully right blame in 2 of 6.

| | Status |
|---|---|
| V1 notebook blame | partly: right on the fixtures and MovieLens; wrong when state lives in a model object, after a `%%time` cell, or across a file path held in a variable |
| V2 dbt blame | partly: right model, cause mislabelled when it sits in an ephemeral model |
| V3 cause, file and line | partly: misses `arg_max`/`mode`-style picks; causes upstream of a blamed step land under "didn't this time" |
| V4 order / rows / values | delivered |
| V5 PR artifact | partly: Markdown fine, exit code not trustworthy |
| V6 / D1 no data values | **not**: a pivot turns values into column names, which reach report.md; the canary appears in traces via that route |

## Findings, worst first

1. **A step that fails the same way every run counts as "same", exit 0.** A notebook with a missing CSV, a SQL typo, and the repo's own real MovieLens case with a dangling `data` link all reported "Every step gave the same answer". (`compare.ts` treats identical errors as same.)
2. **Schema-qualified SQL tables are never fingerprinted.** `create table staging.x as … random()` reads as same; the fingerprint query fails and finding 1 hides it. (`shapeOf` drops the schema.)
3. **Blame slides downstream when the state is a model.** Unseeded forest built in one cell, fit in another, used in a third: the user of the model is blamed with "No known cause" and the real cause sits under "Could vary, didn't this time". Found independently by both passes. (Fitted models fingerprint by `repr`.)
4. **Missed edges make a false second origin:** `%%time` cells, `to_csv(PATH)` then `read_csv(PATH)` with the path in a variable, SQL comma joins.
5. **Pivot leak (D1):** `pivot_table(columns='customer')` puts customer names in the "columns that moved" list.
6. **A fully seeded notebook can fail CI** on `start = time.time()` or a seeded forest with `n_jobs=-1` moving in the last digits.
7. **Smaller:** report path printed as `../../../../…`; an unnamed Series shows `(None)`; set-order and sample advice is generic (says `list()` when the code used `join`, calls `train_test_split` a "sample"); quick-start paths only work from the repo root; "15 of 15 planted causes" reads as the tool grading its own homework.

## Smallest changes, biggest difference

| # | Change | Size | Moves |
|---|---|---|---|
| 1 | Errors are never "same": a "Didn't run" section, exit 2 | 1–2 h | trust in every result |
| 2 | Keep the schema in SQL targets | 2 h | V2, any staging/marts project |
| 3 | Promote a quiet upstream cause: when an origin has no cause and reads a step with a definite finding, name that as the likely cause | 3–4 h | V1, V3; fixes the model and ephemeral cases without hashing sklearn internals |
| 4 | Track fitted models (anything with fit/predict) by their learned state, not repr | 3–4 h | V1 for every notebook that ends in a model |
| 5 | Column names in "moved" only when they appear in the code or input headers; add a pivot to the canary test | 1 h | V6 |
| 6 | Specific fix lines per finding (`train_test_split(..., random_state=42)`) and the spread of a moved number (MAE 0.71 to 0.74) | 3 h | the "how much does it matter" question both passes asked |
| 7 | `--fail-on` levels; clock-only and last-digit changes don't fail CI by default | 1 h | V5 |
| 8 | `--demo`, plus "fix it and rerun: 25% to 100%" as README step two | 2 h | first-run wow |

## Distance to "wow"

The moment: a stranger runs it on their own notebook and 30 seconds later reads "cell 7, line 2, unseeded sample; cells 8, 9 and 10 moved because of it", fixes one line, reruns, and sees "Every step gave the same answer". Both passes got the first half on real data. What stands between a stranger and it: the odds of hitting findings 1, 3 or 4 on their own notebook, "No known cause" shown above the real cause, install (not on npm, needs a clone, Node 22 and Jupyter), and 10 to 50 seconds behind a bare "Running 2 of 3".

Shortest path: changes 1, 2, 3 and 4 (about a day and a half), then 8.

## Run times seen

Priya's 12-cell notebook, 3 runs: about 22 s. The README notebook: about 14 s. SQL ties: 1.6 s. Reviewer's notebooks: 10–50 s; dbt shop project: 29 s.
