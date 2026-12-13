# PrivacyDiff

Your privacy notice says one thing. Your tables might say another. PrivacyDiff reads both and shows you where they disagree.

The notice gets written by legal. The pipeline gets built by the data team. Nobody compares the two until an audit or a complaint does it for them, and by then the table has been feeding a dashboard for a year.

Here's what that looks like on the sample in this repo, a made-up hiking app called Trailhead:

- The notice says *"We collect your approximate location to show you trails near you."* The trail log has latitude and longitude to five decimal places, which is about a metre. That's precise geolocation, and California treats it as sensitive personal information (Cal. Civ. Code §1798.140(ae)(1)).
- The notice says *"We do not knowingly collect personal information from children under 13."* The members table has a column called `under_13`, and four rows where it's true.
- Date of birth, ZIP code and a diagnosis column are all in the data. The notice never mentions any of them. Link the wellness table to members on `ref_code` and health data now sits next to an email address.

PrivacyDiff finds all of that from the notice text and the files, in your browser. Each finding quotes the sentence it was compared against and names the rule it relates to. It won't tell you whether you're meeting the law. That call is yours and your counsel's.

## Try it

Open **[privacydiff.vercel.app](https://privacydiff.vercel.app)** and click "Try the sample". It runs in your browser, so your notice and your files stay on your computer.

Or run it yourself:

```bash
npm install
npm run dev:privacydiff   # http://localhost:3068, click "Try the sample"
```

Paste the notice, confirm the `policy.yml` it drafts, then drop in CSV, Excel, Parquet or JSON files. Or skip the data and paste `CREATE TABLE` statements: table definitions are enough to check categories, so nothing sensitive has to be loaded at all.

## What makes it different

Most privacy-as-code tools start somewhere else. Fides asks someone to tag every field by hand. Privado and Bearer scan application code. Neither looks at the notice you already published, and neither looks at the tables where data gets combined.

PrivacyDiff starts from the promise. It turns the notice into a `policy.yml` you confirm line by line, each line pointing back at its sentence. Then it holds every column up against that file and sorts it:

- **Disclosed:** the notice names it.
- **Disclosed only vaguely:** the notice only covers it through a broad or hedged line like "we may collect identifiers." Worth tightening.
- **Not disclosed:** no sentence covers it.
- **Contradicted:** the notice says it isn't collected, or lists a weaker version (approximate location when the column is precise).

On top of that it checks combinations. Pick the tables you'd join and it shows what they bring together, which rules only fire once they're joined, and which small sets of columns narrow people down to one row in the dataset. Each finding comes with the usual options (generalise, aggregate, suppress rare values, drop, restrict, or update the notice) and recomputes when you pick one.

It's careful about what it claims. A test fails the build if any string on the page says "compliant", "violates" or "re-identified".

## Nothing leaves your machine

The files stay in the browser tab. DuckDB-Wasm does the work there. There's an optional model helper for drafting `policy.yml`, off by default, and if you turn it on it only ever sends the notice text. The panel shows you the exact request before it goes.

## How good is it

The test data is synthetic and I wrote it alongside the classifier, so read these as a ceiling, not a field result.

- Direct identifiers found: 1.0 with values, 0.964 from column names alone, on 354 labelled columns.
- "Not disclosed" findings that were right: 18 of 18, and "contradicted" 7 of 7, on 6 synthetic notices.
- On five notices an adversarial reviewer wrote the way companies actually write them, the first version got "contradicted" right 5 of 13 times and "not disclosed" 4 of 8. After the fixes it's 11 of 11 and 7 of 7. Those fixes were made while looking at those five notices, so they're not held out any more.

Then a held-out set: 166 sentences quoted from ten real companies' privacy notices, labelled before anything ran ([results](../../fixtures/privacydiff/heldout/results.md)). When it read a sentence as "we don't collect this," it was right 7 times out of 8. It gave no reading for 56 of the 166, so you confirm every line before it's used. A small local model (Jev-Style 0.8B) and a big general one (Qwen3 30B) both did worse on the "we don't collect" lines, which is why the optional model can only fill gaps.

## The rules

The rule set is a short, readable YAML file, [`rules.yml`](../core/src/privacy/rules.yml), and each rule cites its source: GDPR Art. 9 special categories, CPRA sensitive personal information, HIPAA Safe Harbor identifiers next to health data, COPPA for children under 13, and precise location joined with a direct identifier. It's marked draft until the citations have had a second read.

Not in v1 yet: the `npx privacydiff` CLI and the GitHub Action that runs the same checks on every pull request, against SQL folders and dbt projects.

Decisions: [wording rule](../../docs/adr/0005-wording-rule.md), [taxonomy](../../docs/adr/0006-fideslang-compatible-taxonomy.md), [no verdict](../../docs/adr/0007-no-verdict-stance.md), [static vs data mode](../../docs/adr/0008-static-vs-data-mode.md). Full PRD: [docs/specs/2026-11-09-privacydiff-prd.md](../../docs/specs/2026-11-09-privacydiff-prd.md).
