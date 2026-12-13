# Data tools

Small tools for the parts of working with data that go wrong quietly. Each one shows its work: what it decided, why, and where it isn't sure. They run in your browser or on your own machine, and your data stays there.

## Field Map

Paste a few responses from an API and the shape your app needs. Field Map maps one to the other, shows you why for each field, and asks when the data can't tell it. You take home a JSONata transform, the same mapping in Python, and a file that records every decision.

- **Try it:** [pettigrewlab.com/tools/field-map/try](https://www.pettigrewlab.com/tools/field-map/try/), with sample data or your own. Nothing is uploaded.
- **What it fixes, and how:** [pettigrewlab.com/tools/field-map](https://www.pettigrewlab.com/tools/field-map)
- **Code, accuracy and how it decides:** [`packages/field-map`](packages/field-map)

## Coming next

Built and in review, not on `main` yet:

- **Join Receipt.** Before you join two tables, see what the join drops or counts twice, and why.
- **Determinism Profiler.** Finds the step in a pipeline that changed your answer.
- **PrivacyDiff.** Checks your data against your own privacy notice.

## How they're built

The same idea runs through all of them. Every change is written in a small, closed set of operations, so a person, a rule or a model can propose one and nothing else gets in. A local engine (SQL, or JSONata for nested JSON) runs it and checks it before you see it. What you keep is plain code and a file that records each decision, so the tool is never a runtime dependency. The plans, specs and reviews behind each tool are in [`docs`](docs).

## Licence

MIT. See [LICENSE](LICENSE).
