# Join Receipt

**Catch the join that runs fine and is still wrong.**

Your merge didn't throw an error. The row count looked close enough. But one file had county code `01001` and the other had `1001`, and a fifth of your rows quietly fell out. Or you joined a daily file to a yearly one, and every total tripled. Nothing warned you. Join Receipt is the check you run before you trust the result.

Drop in two files. It finds the column that joins them and writes a receipt:

![A receipt for joining counties.csv to unemployment_2024.csv: 208 of 216 rows matched after zero-padding the county codes, and all 8 that didn't are in Alaska](../../docs/screens/receipt-hero.png)

- **What matched and what didn't,** in rows, on both sides, before and after any cleanup it applied.
- **What the rows that didn't match have in common.** "All 8 unmatched rows have state = AK." It names the pattern, and you decide whether that's the reason.
- **Whether the join counts anything twice.** If one file has several rows per key, it says by how much and offers to roll that file up first.
- **The fix, ready to keep.** SQL, pandas code and a small decision file, so the same join runs the same way next month.

Here's the sample data in this repo. A plain `pd.merge` matches 177 of 216 counties and says nothing about the rest. Join Receipt finds the missing leading zeros and gets to 208. Then it tells you the last 8 are all Alaska, because Alaska isn't in the unemployment file at all.

It all runs in your browser, on DuckDB, with no account. Your files stay there unless you turn on the optional AI helper. Even then, it shows you exactly what it would send first. Free and MIT licensed.

On 20 pairs of real Census and BLS files, it picked the right key every time. The misses along the way, and what we changed, are in the [accuracy section](#accuracy).

## Run it

Try it at [join-receipt.pettigrewlab.com](https://join-receipt.pettigrewlab.com). To run it on your own machine:

```bash
npm install
npm run dev          # http://localhost:3067, click "Try the sample data"
npm test             # the unit tests, against real DuckDB
npm run accuracy     # scores the labelled join set, writes fixtures/join-receipt/accuracy.json
npm run accuracy:real  # the same on real Census and BLS files, writes accuracy-real.json
```

To check the AI path against a real model on your own machine (Ollama by default, nothing leaves it): `JR_LIVE_MODEL=<ollama model> npx vitest run packages/core/test/ai-live.test.ts`.

`npm run e2e` runs the browser tests against the production build (port 3077): the sample flow, an edit un-approving a join, Excel with a two-column key, bad files, keyboard use, and an axe accessibility scan in light and dark, at 1280px and 390px, in Chrome, Safari (desktop and iPhone) and Firefox. They also fail if the page makes any request off its own origin.

To also run the generated pandas code inside the tests, point `JR_PYTHON` at a Python that has pandas: `JR_PYTHON=/path/to/python npm test`.

## What's in a receipt

- **The story in a line, first.** "Without cleanup, 177 of 216 counties.csv rows match. After zero-padding to 5, 208 do. The other 8 are all Alaska rows (state = AK)." Every number in it is also on the receipt below.
- **Matched and didn't match**, as row counts on each side, with the match rate before and after any cleanup. Rows with an empty key are counted on their own, since they can never match.
- **What the unmatched rows have in common.** For each column it compares how often a value shows up among the unmatched rows with how often it shows up in the whole file. A value gets a sentence only when it's at least 3 rows, at least 3 times as common among the drops, and unlikely to be chance once you allow for how many values were checked: "All 8 unmatched rows have state = AK, which is Alaska (AK is 4% of the file)." A yes/no column, or one with hundreds of values, only counts when one value explains nearly all of the drops. It names codes it can be sure of (state FIPS and postal codes, county 000 as a state total, Census summary levels) and states the pattern, never a cause.
- **What to do about it,** when one value explains most of the drops: "After a left join, these 8 rows keep empty unemployment_2024.csv columns. If you don't need the Alaska rows, filter them out of counties.csv first."
- **Fan-out.** If the right side has more than one row per key, the join multiplies rows and your sums go wrong. It says by how much (measured against matched rows, so drops can't hide it) and offers to roll that side up first, with a sum or first-value choice per column. Joins that multiply rows are listed after the ones that don't.
- **Cleanup with before and after rows.** Padding, case, trimming, reading floats like `5000.0` as whole numbers, dates written two ways, state and country name/code lookups, date rounding. It also warns when a case or space cleanup merges keys that were different, and counts values a cast couldn't convert.
- **A key score from 0 to 100,** for how sure it is that this is the right key (not how clean the join is), labelled as a heuristic, not a probability, with the reason in one line and the parts it adds up from.

## How it's built

- `packages/core` is the engine. It's plain TypeScript, never imports DuckDB, and talks to a three-method `Db` interface. Every number on screen comes from a SQL query it builds.
- `packages/core-node` runs the core on `@duckdb/node-api` for tests, fixtures and a future CLI.
- `packages/join-receipt` is the web app: Vite, React and DuckDB-Wasm in a worker. CSV, JSON and Parquet readers are built into the Wasm bundle and extension auto-install is turned off, so the page never downloads DuckDB code from the internet. Loading CSV, Excel, JSON, NDJSON and Parquet files made no request outside localhost.
- A join is described with a small closed grammar (`trim`, `lower`, `upper`, `lpad`, `crosswalk`, `cast`, `date_trunc`, `join_on`, `aggregate`). Rules, people and models all use the same grammar, and the same SQL builder produces both the receipt queries and the SQL you download, so the numbers you see come from the expressions you take home.
- Keys are always compared as text. DuckDB will otherwise cast `'01001'` to the number 1001 and "match" codes that pandas won't, which makes the receipt and the exported code disagree. That one came from the design review.

Decision records are in [docs/adr](../../docs/adr). The design, the plan and the review that changed it are in [docs/specs](../../docs/specs), [docs/plans](../../docs/plans) and [docs/reviews](../../docs/reviews).

## AI drafts (optional, off by default)

If you turn it on, a model can suggest cleanups the rules missed. You bring your own key (Anthropic) or point it at a local model (anything OpenAI-compatible, including Ollama). Before anything is sent you see the exact request, and by default sample values are masked (`01001` goes out as `99999`; public state and country codes stay as they are). The model can only answer in the grammar above. Anything else is rejected and shown as rejected. Every valid suggestion is run and scored on your data before you see it, and if you keep one, `mapping.yml` records the model and a hash of the prompt.

Checked against a real model: qwen3 30B on a local Ollama, in the app and in `ai-live.test.ts`. On 30 unpadded county codes it sent back three fixes. One took the match rate from 0% to 100%, and the other two did nothing (0%). The scoring is what tells them apart, which is the point. The Anthropic path is covered by request-shape tests but hasn't been run against the live API yet.

On localhost, Ollama answers the page as is. From a deployed copy it only answers pages it trusts, so start it with `OLLAMA_ORIGINS=<that page's origin> ollama serve`.

## Accuracy

`npm run accuracy` runs the engine on 41 labelled file pairs in 8 families: clean joins, unpadded FIPS codes, case and whitespace drift, name vs code lookups, decoys built to beat the scorer (row-number IDs on both sides, a shared state column, overlapping ID ranges), grain mismatches, planted drops, and pairs with no real key.

Current result: **41 of 41** (36 of 36 keyed pairs ranked first, 5 of 5 "no reliable join" correctly called). Two seeds the scorer was never tuned on also score 41 of 41.

Read that number for what it is. The first run scored 94.4%, and the two misses led to classifier fixes. The set is synthetic, and the same person wrote the generator and the scorer. It shows the engine does what it's designed to do. It doesn't prove it works on your data.

### On real files

`npm run accuracy:real` runs 20 pairs built from ten public files nobody here made: Census code lists (counties, states, places), Census population estimates (counties and states), the Census 2024 Gazetteer (counties and metro areas), the Census ZCTA to county relationship file, the OMB metro area delineation workbook, and the BLS 2024 county unemployment workbook. The sources are in [fixtures/join-receipt/real/pairs.json](../../fixtures/join-receipt/real/pairs.json). The expected key for each pair was written down from how the publisher documents the file, before the engine ran on it.

Current result: **20 of 20**. It got there in two rounds, and the misses are the part worth knowing.

The first six pairs scored **3 of 6** on their first run. All three misses were the same mistake. It joined a state abbreviation (`AL`) through a lookup table when the same file had the FIPS code (`01`) sitting right there, because "STATE" = "STATE" looked like a better name match. Now a lookup key is dropped when a direct column matches at least as many values. That run also turned up two load bugs: the Census CSV is Latin-1 ("Doña Ana County"), which DuckDB won't read, and the code lists are pipe-delimited, which the pandas export didn't handle. Both are fixed.

The next 14 pairs were labelled before the engine saw them, and the whole set scored **17 of 20** on its first run. Every miss had the same cause. The Census state population file puts the U.S., 4 regions and 9 divisions beside the 52 states, and all 14 of those rows use state code `00`. So the code column "isn't unique", the join looked like it would multiply rows, and a right key scored too low to be trusted. The NAME column had the same problem: 14 of its 66 values aren't states, so it wasn't recognised as state names at all. Now a column that's unique except for one shared value (in up to a quarter of the rows) counts as nearly unique, and the receipt says so: "unique except for 14 rows that share 00". A column named like a state name counts as one when three quarters of its values are states.

One label was wrong, and it was mine. I'd written "no key" for the Gazetteer against the state population file, forgetting the tool has a state lookup built in. The engine joined postal code to state name through it and matched 3,222 of 3,222. The label is corrected in its own commit with a note, and the first run's 17 counts it as a hit it didn't deserve.

What the receipts say on these files is the better test:

- BLS against Census population: the key is state × county FIPS. "All 78 unmatched rows have State FIPS Code = 72." That's Puerto Rico, which BLS covers and the population estimates don't.
- BLS against the 2020 code list: "All 9 unmatched rows have State FIPS Code = 09." That's Connecticut, which swapped its counties for planning regions after 2020.
- The metro area delineation against county population: "All 71 unmatched rows have FIPS State Code = 72." Puerto Rico again, from the other side.
- The county population file still mixes 51 state total rows in with the counties. Those show up as left over, but nothing explains them, because the flag that marks them (`SUMLEV`) has two values and the PRD keeps columns under three out of the explanations.

Twenty pairs, all U.S. government geography, is still a narrow set. It's the number to quote, with that said next to it.

### On a public benchmark (Valentine)

`npm run accuracy:valentine` runs 154 pairs from the Valentine schema-matching benchmark (ICDE 2021): every Joinable pair from ChEMBL, Canadian open data and TPC-DI (48 each), plus the 10 NYC Open Data pairs in the Valentine repo. It downloads about 600 MB once into `~/.cache/data-tools/valentine` and never commits any of it. Licences are in [fixtures/join-receipt/valentine/SOURCES.md](../../fixtures/join-receipt/valentine/SOURCES.md).

Read this number apart from the 20-pair real set, because it's an easier test. Valentine makes each pair by splitting one table in two, so the key always matches value for value. Nothing has lost a leading zero, and nothing has codes on one side and names on the other. What it does test is column names that have been mangled (`assay_id` against `assays_ASI`), partial overlap, and tables with a lot of columns.

The expected keys came from Valentine's own ground truth, by a rule written down before the engine ran (in `label.ts`). The key is a matched column that identifies a row in the first table. When no matched column does (every OpenData pair and 6 of the NYC pairs), any matched column counts, so those labels are lenient.

| | First run | Now |
|---|---|---|
| Proposed with confidence, and right | 37 of 154 | 76 of 154 |
| Best guess right, confident or not | 113 of 154 | 113 of 154 |

The first run is kept in `valentine/first-run-2026-11-14.json`. Three things explain the misses:

- **Held back on a right key (39 pairs, fixed).** Half the rows overlap by design, and the engine wanted 60% of keys found before it would propose one. A key that's unique on one side is a lookup, and a lookup often covers only part of the other file, so it now counts from 30% found, with at least 20 values matching. TPC-DI went from 24 to 48 of 48, and ChEMBL from 13 to 26. The synthetic set and the real set didn't move.
- **No real key to find (OpenData, 0 of 48).** The shared column is Fiscal year, which repeats on both sides, so joining on it multiplies rows. The engine says it can't find a key it trusts. I think that's the right answer, and the lenient label scores it as a miss.
- **IDs renamed past recognition (22 ChEMBL pairs, open).** `assay_id` runs 1, 2, 3 on both sides. Once the target column is renamed to something like `ASI`, nothing says it's an ID, so it's read as a plain number and never tried as a key.

## How big a file

Measured on a MacBook, from drop to receipt:

| Two CSVs | Chrome | Safari | Firefox |
|---|---|---|---|
| 500,000 and 400,000 rows (30 MB) | 2.9 to 3.9 s | 4.7 s | 23 s |
| 2.5 million and 2 million rows (100 MB) | 8.5 to 9.5 s | 10.2 s | 90 s |

In Chrome an edit recalculates in 0.6 seconds on the smaller pair and 2.4 on the bigger one. Firefox gets there, but it's several times slower on big files. Everything stays in the browser tab, so the ceiling is the tab's memory, not a server. `JR_BIG=<folder> npx playwright test e2e/big-files.e2e.ts` reruns it on your own pair.

## Limits right now

- CSV, TSV, Excel (.xlsx), Parquet and JSON/NDJSON. Excel files are read from the first sheet with a table in it, skipping title rows above the header and footnotes below the data. The exported scripts read a CSV copy of that table (you download it with them), because reading the .xlsx directly in DuckDB or pandas turns years into `2024.0` and dates into serial numbers, and the keys would stop matching. The old .xls format isn't supported.
- Keys can be up to three columns, like state × county or county × year. It proposes a second column when the best single one repeats on both sides, and you can add one under "Change it". Cleanup steps apply to the first key column only.
- Joins are pairwise. Planning across many tables comes later.
- The SQL export is DuckDB SQL (it uses `TRY_CAST` and `read_csv_auto`). Postgres is planned with the dbt output.
- The sample data is synthetic, shaped like Census county files.

## License

MIT
