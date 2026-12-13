# Data tools

Small tools for the parts of working with data that go wrong quietly. Each one shows its work: what it decided, why, and where it isn't sure. They run in your browser or on your own machine, and your data stays there.

## PrivacyDiff

Your privacy notice says "approximate location." Your table has GPS to the metre. PrivacyDiff reads the notice and the data and shows you where they disagree, quoting the sentence and naming the rule each finding relates to.

- **Try it:** [privacydiff.vercel.app](https://privacydiff.vercel.app). Click "Try the sample" to see what it finds. Nothing is uploaded.
- **What it fixes, and how:** [pettigrewlab.com/tools/privacydiff](https://www.pettigrewlab.com/tools/privacydiff)
- **Code, accuracy and how it decides:** [`packages/privacydiff`](packages/privacydiff)

## Field Map

Paste a few responses from an API and the shape your app needs. Field Map maps one to the other, shows you why for each field, and asks when the data can't tell it. You take home a JSONata transform, the same mapping in Python, and a file that records every decision.

- **Try it:** [pettigrewlab.com/tools/field-map/try](https://www.pettigrewlab.com/tools/field-map/try/), with sample data or your own. Nothing is uploaded.
- **What it fixes, and how:** [pettigrewlab.com/tools/field-map](https://www.pettigrewlab.com/tools/field-map)
- **Code, accuracy and how it decides:** [`packages/field-map`](packages/field-map)

## Join Receipt

Before you join two tables, see what the join costs: rows dropped, rows doubled, and why. A county code is `1001` in one file and `01001` in the other, the join still runs, and a plain `pd.merge` quietly loses 39 of 216 counties. Join Receipt finds the padding and tells you what's left over.

- **Try it:** [join-receipt.pettigrewlab.com](https://join-receipt.pettigrewlab.com), with the sample data or your own. Your files stay in your browser unless you turn on the optional AI helper.
- **What it fixes, and how:** [pettigrewlab.com/tools/join-receipt](https://www.pettigrewlab.com/tools/join-receipt)
- **Code, accuracy and how it decides:** [`packages/join-receipt`](packages/join-receipt)

## Determinism Profiler

Your analysis gave a different answer this time, and nobody changed the code. Run a notebook, a folder of SQL or a dbt project through Determinism Profiler three times. It points at the one step that started the difference and names the likely cause with a file and line, like an unseeded sample or a tie in a ranking. Nothing about your data leaves your machine.

- **Try it:** clone this repo, then in `packages/determinism-profiler` run `npm install && npm run build && npm link`, then `determinism-profiler --demo`. The demo finds a tie in a SQL ranking, fixes it and runs again.
- **What it fixes, and how:** [pettigrewlab.com/tools/determinism-profiler](https://www.pettigrewlab.com/tools/determinism-profiler)
- **Code, accuracy and how it decides:** [`packages/determinism-profiler`](packages/determinism-profiler)

## How they're built

The same idea runs through all of them. Every change is written in a small, closed set of operations, so a person, a rule or a model can propose one and nothing else gets in. A local engine (SQL, or JSONata for nested JSON) runs it and checks it before you see it. What you keep is plain code and a file that records each decision, so the tool is never a runtime dependency. The plans, specs and reviews behind each tool are in [`docs`](docs).

## Licence

MIT. See [LICENSE](LICENSE).
