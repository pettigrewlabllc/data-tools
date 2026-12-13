# Determinism Profiler

**Your analysis gave a different answer this time. This finds the step that did it.**

Run a notebook, a folder of SQL or a dbt project three times. It points at the one step that started the difference, files everything downstream under that step instead of flagging it too, and tells you the likely cause with a file and line. Nothing about your data leaves your machine.

The short version, with the demo drawn out: [pettigrewlab.com/tools/determinism-profiler](https://www.pettigrewlab.com/tools/determinism-profiler).

Here's a four-cell notebook. Cell 2 takes half the orders at random and prints nothing. Cell 4 is the table you'd look at.

```python
orders = pd.read_csv('data/orders.csv')                               # cell 1
sample = orders.sample(frac=0.5)                                      # cell 2, prints nothing
by_region = sample.groupby('region', as_index=False)['amount'].sum()  # cell 3
by_region.sort_values('region')                                       # cell 4, the table you see
```

Compare the outputs and you'd see cell 4 change, two cells after the cause. The profiler goes straight to cell 2:

```

Determinism Profiler · analysis.ipynb · 3 runs
1 of 4 steps gave the same answer in all 3 runs (25%). One step starts the differences.

Where it starts
These steps changed even though their inputs didn't. Fix these first.
  • cell 2 (sample) · analysis.ipynb, cell 2
      sample: different values (order_id, customer, region, amount)
      analysis.ipynb, cell 2, line 2  unseeded sample: Takes a random sample with no seed. Fix: .sample(..., random_state=42)

Moved because of an earlier step
These changed because something upstream did. They'll settle once that's fixed.
  • cell 3 (by_region) · analysis.ipynb, cell 3
      from cell 2 (sample)
      by_region: different row count (region, amount)
  • cell 4 · analysis.ipynb, cell 4
      from cell 2 (sample)
      printed output: different row count
```

Make the one-line change in cell 2:

```python
sample = orders.sample(frac=0.5, random_state=42)
```

Run it again:

```
Determinism Profiler · analysis.ipynb · 3 runs
Every step gave the same answer in all 3 runs.
```

One fix, in one cell, and the other two settle.

## What it's good at

**Finding where it started.** One unseeded sample changes everything after it, and the cell that caused it usually prints nothing. The profiler only blames a step when its inputs were the same in every run and its output still changed. Everything that moved because of it is listed under it, so you fix one thing instead of chasing four.

**Telling you whether it matters.** A table that came back in a different order looks just as alarming in a diff as one with wrong numbers. It says which it was: same rows in a different order, a different row count, different values, or only the last few digits moving (that's decimals added up in a different order).

**Naming the cause before you go looking.** A sample with no seed, a tie in a ranking, a `string_agg` with no ORDER BY, `list(set(...))`, the current time. It reads your code for these first, then checks them against the runs: confirmed, or "could vary, didn't this time". Three clean runs aren't proof, and it says so.

The report holds hashes and row counts, never your data or your code, so you can paste it into a PR or a public issue.

On real public data it found a genre list that came back in a different order on every run (Chinook), and the one unseeded `.sample()` behind a whole MovieLens model: the train/test split, the predictions and the error score all moved because of that one line.

## Try it

It isn't on npm yet, so install it from this repo. You need Node 22 or newer.

```bash
git clone https://github.com/pettigrewlabllc/data-tools.git
cd data-tools/packages/determinism-profiler
npm install && npm run build && npm link
```

`npm link` puts `determinism-profiler` on your PATH. Then see it work in a few seconds, with no Python and no data of your own. It runs a small SQL analysis with a tie in a ranking, shows you the step to fix, makes the fix and runs it again:

```bash
determinism-profiler --demo
```

Then point it at your own:

```bash
determinism-profiler analysis.ipynb
determinism-profiler sql/
determinism-profiler my_dbt_project/
```

Or run it on the notebook above. It's in this repo, so run these from the repo root:

```bash
determinism-profiler fixtures/determinism-profiler/nb-sample/analysis.ipynb
determinism-profiler fixtures/determinism-profiler/sql-ties
```

![The HTML report for the dbt fixture](../../docs/screens/report-1280-light.png)

## A SQL example

This is the SQL ties fixture: a table that arrives in a different order every run, then `ROW_NUMBER()` picks the best player per team when lots of players share the top score.

```

Determinism Profiler · sql-ties · 3 runs
2 of 4 steps gave the same answer in all 3 runs (50%). One step starts the differences.

Where it starts
These steps changed even though their inputs didn't. Fix these first.
  • table top_per_team · 03_top_per_team.sql:2
      top_per_team: different values (player_id)
      03_top_per_team.sql:6  ties: Sorts or ranks on columns that can tie, and which row wins a tie isn't defined. Add a tiebreaker (an id column) to the ORDER BY.

Moved because of an earlier step
These changed because something upstream did. They'll settle once that's fixed.
  • query · 04_report.sql:1
      from table top_per_team
      result: different values (player_id)

Could vary, didn't this time
These can give a different answer, but they matched in all 3 runs.
  • 02_shuffled.sql:3
      random numbers: Draws random numbers with no seed. Set a seed before the first draw.

Same every run
  ✓ table players · 01_players.sql:1
  ✓ table arrivals · 02_shuffled.sql:2
```

The order of `arrivals` changed every run, and that's fine: a table has no defined order, so the profiler counts it as the same input. The `ROW_NUMBER` step got the same rows and still picked different winners. That's the step to fix, and the report says so instead of flagging everything downstream of it.

It writes `report.html`, `report.md` (made to paste into a PR) and `report.json`, plus one trace per run, to `./.determinism`. Exit code `0` means every step matched, `1` means at least one didn't (so it works as a CI check), and `2` means it couldn't run.

## How it decides who to blame

A step is blamed only when its inputs were identical in every run and its output still changed. If an input changed, the step is listed under the step that started it. If a data file itself was different between runs, nothing gets blamed, because that isn't the code's fault. The reasoning is in [ADR 0006](../../docs/adr/0006-attribution-rule.md).

When a step changed but its own code has no likely cause, it looks upstream. A random forest built with no `random_state` in one cell and fit in the next shows as "likely cause, upstream: cell 5", instead of sending you off to look for an API or the clock.

A step that fails in every run goes under "Didn't run", and the run exits 2. A step that never ran proves nothing, so it never counts as the same.

Notebooks need one extra trick. The cell that causes the trouble usually prints nothing (`sample = orders.sample(frac=0.5)`), so comparing cell output would blame a cell three steps later. The profiler runs a copy of your notebook with a hidden cell before and after each of yours that fingerprints the variables the cell reads and writes, and the files it opens or saves, even when the path is in a variable. A fitted model is fingerprinted by what it learned, not by how it prints. Your notebook isn't changed.

**How it's different from nbval.** nbval reruns your notebook once against the outputs saved in it and fails on any cell that doesn't match. That's a good regression check, but every cell after the first change fails too, and the cell that caused it often printed nothing. This tool runs the whole thing several times and only blames a step when its inputs matched and its output still changed, so it points at the step that started it. The `--sanitize` format is nbval's, so a sanitize file you already have works here too.

It also tells apart the kinds of change, because they don't all matter the same: same rows in a different order, a different row count, different values, or a change only in the last few digits of a decimal (adding numbers in a different order does that).

## Options

| Option | What it does |
|---|---|
| `--runs N` | How many runs (default 3) |
| `--cells 2,4-6` | Notebook: just these cells, plus the cells they need and any setup cells (imports, seeds) |
| `--select NAMES` | SQL: these files or tables and what they read from. dbt: passed to `dbt --select`, so `state:modified+` works; a bare model name means `+name` |
| `--static-only` | Read the code for the usual causes and run nothing |
| `--demo` | A small broken analysis, profiled, fixed and profiled again. No Python needed |
| `--show-changed-rows` | Which rows and numbers moved: up to 10 key values per changed SQL or dbt step, and how far a single number moved ("mae: 171.2 to 177.5 across 3 runs"). Terminal only, never in the report or traces |
| `--sanitize FILE` | Notebook: more patterns to ignore in printed output, in nbval's format (`[name]`, then `regex:` and `replace:` lines) |
| `--no-default-masks` | Notebook: compare printed timestamps, durations and progress bars too |
| `--fail-on values` | The default. Exit 1 when rows or values change. A new row order, decimals moving in the last digits, or a value that only follows the clock (`start = time.time()`) still shows on the report, marked as such, but doesn't fail the run |
| `--fail-on any` | Exit 1 on any difference, those included |
| `--fail-on never` | Always exit 0 |
| `--quiet` | Print nothing, for CI. The report files still get written, and the exit code is the same |
| `--out DIR` | Where the report goes (default `./.determinism`) |
| `--jupyter`, `--kernel`, `--dbt`, `--duckdb-path` | Point it at your tools when they aren't on your PATH |

## Printed output that changes for no reason

A log line with the time in it, "took 1.23s", a progress bar. None of that means your answer moved, so the profiler masks timestamps, durations and progress bars in a notebook's printed output before comparing it. It's never silent: every step says what it ignored ("Ignored in printed output: 1 timestamp."), and `--no-default-masks` turns it off.

Masks only quiet a step whose inputs held still. If a cell is printing a column that moved upstream, it's compared on its raw output, so a real difference never gets masked away. Masks apply to printed output only, never to the variables a cell creates.

## Which rows changed

`--show-changed-rows` answers the next question for SQL and dbt: which rows? For each step that changed and has a column that's unique in every run, it checksums ranges of that key in both runs and keeps splitting the ranges that disagree (the approach from [reladiff](https://github.com/erezsh/reladiff)'s `hashdiff_tables`), so it finds a handful of changed rows among millions without comparing them one by one. It prints up to 10 key values per step to the terminal and nowhere else. A test plants a made-up value as a key and checks it shows up on screen and in no file. With no unique column, it says so and moves on.

It also shows how far a single number moved, for a notebook variable or a one-row SQL result: "mae: 171.2 to 177.5 across 3 runs" tells you whether to care in a way "different values" can't. A sum of 100,000 decimals added in a different order reads as "499996000.000157 to 499996000.000163", which is a different conversation.

## What it needs

- Node 22 or newer.
- For notebooks: your own Jupyter (`jupyter nbconvert` and a kernel). It runs your notebook with your kernel and your packages, because that's what you're trying to check. See [ADR 0007](../../docs/adr/0007-no-bundled-python.md).
- For dbt: dbt with the **dbt-duckdb** adapter. Every run is `dbt build --full-refresh`, since otherwise runs two and three would test your incremental logic instead. Other adapters get `--static-only` for now.
- For SQL: nothing. It runs in DuckDB, fresh for every run.

## What it checks in the code

| Cause | SQL | Python |
|---|---|---|
| Current time | `now()`, `current_timestamp`, `current_date` | `datetime.now()`, `pd.Timestamp('now')`, `time.time()` |
| Random numbers | `random()`, `uuid()` with no `setseed` | `np.random.*`, `random.*` with no seed; `default_rng()` |
| Sample with no seed | `USING SAMPLE`, `TABLESAMPLE` without a seed | `.sample()` without `random_state`, `train_test_split`, `KFold(shuffle=True)` |
| Model with no seed | | random forests, k-means, gradient boosting, XGBoost and LightGBM without `random_state` |
| Set order | `string_agg`, `list`, `array_agg` with no `ORDER BY`; `first()`, `any_value()` | `list(set(...))`, `', '.join(set(...))` |
| Ties | `ROW_NUMBER() OVER (... ORDER BY ...)`, `ORDER BY ... LIMIT` | `.sort_values().head()`, `nlargest()` |
| LIMIT with no ORDER BY | yes | |
| Adding order | seen at run time, when only the last digits move | same |
| AI steps | | OpenAI, Anthropic, Gemini, Ollama, LiteLLM calls (reported apart, not scored) |

A finding is **confirmed** when its step was the one that started a difference. If the step matched in every run, it's listed under "could vary, didn't this time", which is the honest answer: DuckDB happens to return the same rows for a small `LIMIT 5` every time, but nothing promises it. Ties and unordered limits only matter when the columns can tie, so they sit in a quieter "worth a look" section unless a run proves them.

## How well it works

It runs against real public data, written the way people write analyses ([`real/`](../../fixtures/determinism-profiler/real), `npm run accuracy:real`):

- **Chinook:** a genre list built with `string_agg(DISTINCT ...)` came back in a different order every run.
- **NYC taxi, 2.96 million rows:** an unseeded `USING SAMPLE 1%`. Three runs take about a second and a half.
- **MovieLens, in a Kaggle-style notebook:** `list(set(...))` and an unseeded `.sample()` are the two places it starts. The train/test split, the random forest and the MAE all move because of the sample, and the forest's missing `random_state` shows up as "also check".
- **Pagila's Postgres dump:** three views that build actor lists with `array_agg` and `group_concat` and no ORDER BY. Nothing flagged from the 3,000 lines of DDL around them.

Real data also showed the limit of three runs. Chinook's "best customer per country" ranks on total spent, and some countries have customers who spent exactly the same. Three runs catch that tie some of the time, not every time. Same with averages over the 3 million taxi rows, which DuckDB adds in parallel: the last digits move on some runs. That's why tie warnings stay on the report as "worth a look" even when the runs matched.

Then there are 35 fixtures in [`fixtures/determinism-profiler`](../../fixtures/determinism-profiler), each with the answer it should give. They include every bug two rounds of outside review found. A model fit a cell after it was built, a seed taken from the clock, a grid search and a text vectorizer that should read as the same, data in a folder next to the notebook's, a sqlite hand-off, a pivot, a `%%time` cell, schema-named tables, a SQL PIVOT, and steps that crash on every run. `npm run accuracy` runs them all three times and writes [`accuracy.json`](../../fixtures/determinism-profiler/accuracy.json); CI fails if the numbers change.

| | |
|---|---|
| Planted causes found and confirmed | 34 of 34 |
| Fixtures where the blame landed on the right step | 35 of 35 |
| Causes reported on the clean fixtures | 0 |

A test plants made-up values in the data, in SQL and code literals, in a failing `CAST`, in a cell that raises on one and in a pivot that turns them into column names, then checks that none of them shows up in anything the profiler writes.

## Limits in this version

- A notebook cell that changes a variable it never names (a function that mutates a global) isn't seen. Calling a notebook function that reads a variable is handled.
- Images and widgets in cell output aren't compared. Log files a notebook writes aren't either: a log records the run, it isn't a result. A `.gz` file is compared by what's inside it, and a PDF or SVG without its creation date.
- Files are followed anywhere inside the project (its git root), and sqlite databases through `sqlite3.connect`. A file outside the project, or a database reached some other way, shows up as a source instead of a link.
- dbt views are re-run when read, so a random view's fingerprint can differ from what the next model saw. Tables are exact.
- Tables, views, query results and dbt models are fingerprinted inside DuckDB, so size isn't the problem: three runs over a million rows take half a second. Notebook DataFrames are hashed with pandas in your kernel.

## Develop

```bash
cd packages/determinism-profiler
npm install
python3.12 -m venv .venv && .venv/bin/pip install nbconvert ipykernel pandas numpy scipy scikit-learn matplotlib dbt-core dbt-duckdb
npm test            # unit tests, plus notebook and dbt tests when .venv has jupyter and dbt
npm run accuracy    # all fixtures, three runs each
npm run build       # dist/cli.js
```

Design: [PRD](../../docs/specs/2026-11-09-determinism-profiler-prd.md) · [value statements](../../docs/specs/2026-11-09-determinism-profiler-value.md) · [v1 design](../../docs/specs/2026-11-09-determinism-profiler-v1-design.md) · reviews of [the value](../../docs/reviews/2026-11-09-determinism-profiler-value-review.md) and [the design](../../docs/reviews/2026-11-09-determinism-profiler-spec-review.md).
