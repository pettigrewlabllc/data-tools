# Field Map cold trials

Two cold trials, each run by a fresh agent that hadn't seen the scorer's fixtures, on public APIs the tool had never seen. Each wrote the expected source for every field before running the tool.

| Trial | Date | APIs | Fields | Confident precision | Coverage | Questions/field |
|---|---|---|---|---|---|---|
| 1 | 2026-12-13 | GitHub issues, Hacker News (Algolia), Open Library, PokeAPI | 44 | 87% (first run) | 52% | 0.39 |
| 2 | 2026-12-13 | TheMealDB, Art Institute of Chicago, TVMaze, CoinGecko | 48 | 92% | 48% | 0.33 |

Trial 1 drove the scorer fixes in PR #19's second round (format hints that counted against a source, no confidence on empty output or failed rules, unit questions, URL kinds, noise paths, envelopes). It became `fixtures/tasks-unseen.ts`, a regression set.

Trial 2 ran after those fixes. Its two confident mistakes (TVMaze `rating` from a search `score`, `posterUrl` from a page link) and three smaller findings (`str` type prefixes, timestamps with no time zone, a "null becomes missing" example) were fixed afterwards, so it has been seen too. A third trial on new APIs is the next clean number.

Files: `trial-1-expected.md` and `trial-1-targets.json` (the reviewer's targets and expectations), `trial-2-expected.md` and `trial-2-run.txt` (expectations and the tool's raw output).
