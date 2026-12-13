# Field Map

Paste a few responses from an API and the shape your app needs. Field Map maps one to the other for you: every field in your shape gets a source, the conversion it needs, and a transform you can run anywhere.

Try it at [pettigrewlab.com/tools/field-map/try](https://www.pettigrewlab.com/tools/field-map/try/) with the sample data or your own. Nothing is uploaded.

```text
What the vendor sends                               What you get
line_items[].unit_price_cents: 499             ->   items[].unit_price: 4.99
customer.first_name + customer.last_name       ->   customer.name: "Radia Perlman"
placed_at: "2025-11-14T06:06:25Z"              ->   placed_at: "2025-11-14T06:06:25.000Z"
```

On the sample orders it maps 8 of 9 fields with nothing from you, including the line items, a name split across two fields and a price stored in cents. The ninth is `price`, and the payload has three of them (list, sale and unit). It doesn't pick one by name. It shows you all three with real values and you choose.

On an API it has never seen, expect it to map a little over half the fields on its own and hand you the rest. That's the design, not a shortfall. Every field comes back in one of three states, and the page says which:

- **Mapped**: it's sure. It scored at least 60, beat the runner-up by 10 points or more, and its values pass your rules. Open the score to see why.
- **Your call**: it isn't sure, and it says why in a few words ("two close matches", "unit unclear", "too few samples"). Most come with a best guess you can take in one click. Across two cold trials on APIs it had never seen, the best guess was right 11 times out of 13.
- **Nothing fits**: no source in your samples, with the closest misses and why each one fails. It only says this when nothing comes close. When something half fits, it asks instead ("maybe nothing fits"), because a field that's there under another name (`strMeal` for a title, `symbol` for a ticker) looks a lot like a field that isn't there.

So the work left is reviewing a short list, not mapping from scratch. "Show only the ones left for you" gives you exactly that list.

You take home plain JSONata, the same mapping in Python, and a `fieldmap.yml` that records every decision. There's no service to call at runtime. It runs in your browser, and your data doesn't leave it.

## Run it

```bash
cd packages/field-map
npm install
npm run dev          # http://localhost:3096, then "Try the vendor orders"
npm test             # engine, emitters, every fixture
npm run accuracy     # scores the labelled tasks, writes fixtures/accuracy.json
npm run e2e          # browser tests against the production build (port 3097)
```

To also check the Python output against the JSONata output on every fixture, point `FM_PYTHON` at a Python that has pandas: `FM_PYTHON=/path/to/python npm test`. CI does.

## How it decides

For each target field it scores every source path out of 100 on four parts, and shows each one:

- **Name**: tokens, a short synonym list, and containment (`price` in `sale_price`). A leaf like `category.en` or `x.value` is read as its parent.
- **Type**: whether the values fit the target's type, after any cast it proposes.
- **Evidence**: what the values look like (email, URL, UUID, date, epoch time, ID) against what the field needs, weighted by how often the path is present.
- **Rules**: the share of mapped sample values that pass the target's own type, format, enum, pattern and range checks, with the same ajv the final validation uses.

It's a heuristic, not a probability, and the page says so. Under **60**, or within **10** points of the runner-up, it asks instead of picking. Both numbers were fixed before any fixture was scored. Under 25 it says nothing fits and lists the closest three with why each one fails. Between 25 and 35 it asks whether it's one of those three or nothing at all. It also asks about cents vs dollars, epoch readings outside 1990 to 2040, 20-digit IDs that a number would round, and samples too thin to confirm anything.

Every candidate, including a model's draft and your own edit, is compiled to JSONata and run on your samples before it's scored or shown.

## Accuracy

The number that matters is how it does on APIs nobody tuned it on, so the sets are reported separately.

**Cold trial 3 (the clean number).** Four public APIs it had never seen (Launch Library 2, City of Chicago food inspections, the Cleveland Museum of Art, Jolpica-F1), 56 fields, with the expected answer for every field written and committed before the tool ran, and no scorer change after. JSON Schema targets:

| Confident precision | Coverage (mapped, or correctly "nothing fits") | Questions per field | Best guess right, when offered |
|---|---|---|---|
| 100% (34 of 34) | 61% | 0.41 | 2 of 3 |

It made no confident mistakes and called nothing "nothing fits" that had a source. Example-record targets scored the same (100%, 59%). Column lists also had no confident mistakes but said "nothing fits" for two fields that had a source, so counted strictly they are 94% (34 of 36). The cost is in the questions: the first option was often a look-alike (`pad.name` for a launch's name, the qualifying time for the race time), and for three fields the right source wasn't among the options at all. The records, including the raw output, are in `docs/reviews/field-map-cold-trials/` and `fixtures/accuracy-trial3.json`.

**Cold trial 2, now a regression set** (`fixtures/tasks-trial2.ts`). TheMealDB, the Art Institute of Chicago, TVMaze and CoinGecko, 48 fields. Its first run was 92% precision (23 of 25) and 48% coverage; both confident mistakes (a search `score` taken for TVMaze's `rating`, a page link taken for a poster) were fixed afterwards. Today: 100% and 44%.

**Cold trial 1, a regression set** (`fixtures/tasks-unseen.ts`). GitHub issues, Hacker News, Open Library and PokeAPI, 44 fields. Its first run was 87% precision and 52% coverage (`fixtures/accuracy-unseen-first-run.json`). The scorer was then fixed with those results in view, and it now scores 100% and 57% (`fixtures/accuracy-unseen.json`), so treat that as a regression check, not a measurement.

**The tuned set** (`fixtures/tasks.ts`). 17 tasks, 95 fields, five public APIs and four made-up vendor payloads. The scorer was developed against it: 100% confident precision, 78% coverage with JSON Schema targets. The untuned first run was 95.8% and 74.7% (`fixtures/accuracy-first-run.json`).

Coverage dropped on the older sets on 2026-12-13, when "nothing fits" became a question whenever something came close. That traded a few automatic fields for zero wrong answers; `experiments/decision-models/` has the numbers behind the trade.

Confident precision is the promise and coverage keeps it honest: a tool can be 100% precise by asking about everything. Each accuracy file also reports `no_source_wrong` and `strict_precision_pct`, which count a wrong "nothing fits" as a wrong answer. Trial 3 has now been seen, so if the scorer changes with it in view, the next honest number is a fourth cold trial.

## What's in the grammar

`path`, `coalesce`, `concat`, `pick`, `values`, `count`, `constant` and `nested` (an order's line items, one level deep) for the source; `trim`, `lower`, `upper`, `cast`, `parse_date`, `scale` and `value_map` as transforms. At most five ops per field. Nothing else becomes a transform: a model's answer is untrusted JSON until the validator accepts it. The exact semantics both emitters meet (nulls, one-item arrays, number printing, big integers, dates without an offset) are in `docs/adr/field-map-0001-grammar-and-canonical-form.md`.

## The optional model

Off by default. Use your own key or a local model through an OpenAI-compatible endpoint (Ollama's is the default). The payload panel shows the exact request before anything is sent: names, types and profiles, with values masked by shape unless a path has 50 or fewer distinct values and isn't an email. Answers have to be in the grammar and name real paths, and they're scored like any other candidate. A model-proposed value table is marked as unchecked.

## Limits

- One level of nesting. A list inside a list is left out with a note, not an error.
- Numbered columns (`strIngredient1` to `strIngredient20`) can't be turned into a list yet.
- A timestamp with no time zone is read as UTC, and the field says so.
- No drift check, CLI or OpenAPI input yet (v1.1).
- No `each` (one row per array item) for tabular targets yet.
- Built standalone for now. A few helpers (the state and country crosswalks, the model provider) are copied from `packages/core` into `src/shared/`, each with the commit it came from. Core is on `main` now, so the next step is importing it instead.

Decisions are in `docs/adr/field-map-*.md`. The PRD, its review and the build plan are in `docs/specs`, `docs/reviews` and `docs/plans`.
