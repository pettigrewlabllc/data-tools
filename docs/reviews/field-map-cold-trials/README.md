# Field Map cold trials

Three cold trials, each run by a fresh agent that hadn't seen the scorer's fixtures, on public APIs the tool had never seen. Each wrote the expected source for every field before running the tool.

| Trial | Date | APIs | Fields | Confident precision | Coverage | Questions/field |
|---|---|---|---|---|---|---|
| 1 | 2026-12-13 | GitHub issues, Hacker News (Algolia), Open Library, PokeAPI | 44 | 87% (first run) | 52% | 0.39 |
| 2 | 2026-12-13 | TheMealDB, Art Institute of Chicago, TVMaze, CoinGecko | 48 | 92% | 48% | 0.33 |
| 3 | 2026-12-13 | Launch Library 2, Chicago food inspections, Cleveland Museum of Art, Jolpica-F1 | 56 | 100% (34 of 34) | 61% | 0.41 |

Trial 1 drove the scorer fixes in PR #19's second round (format hints that counted against a source, no confidence on empty output or failed rules, unit questions, URL kinds, noise paths, envelopes). It became `fixtures/tasks-unseen.ts`, a regression set.

Trial 2 ran after those fixes. Its two confident mistakes (TVMaze `rating` from a search `score`, `posterUrl` from a page link) and three smaller findings (`str` type prefixes, timestamps with no time zone, a "null becomes missing" example) were fixed afterwards, so it has been seen too. A third trial on new APIs is the next clean number.

Trial 3 is that number. Its targets and expected sources were committed before the tool ran (the commit that adds `trial-3-expected.md` comes before the one that adds the results), and the scorer was not changed for it. JSON Schema targets: nothing confidently wrong and no wrong "nothing fits"; the right source is among the options in 15 of 18 questions, and the best guess, when one was shown, was right 2 of 3 times. Example-record targets scored the same (100%, 59%). Column-list targets also made no confident mistakes, but said "nothing fits" for two fields that had a source (`outcome` on Launch Library, `creators[].name` on Cleveland), so counted strictly that is 34 of 36 (94%). Where it asked, its first option was often a look-alike: `pad.name` for a launch's name, the qualifying session's time for a race's time, the circuit's link for the race's link. Asking is the right call there, but the right source wasn't even among the options for a launch's name, its provider, or a Cleveland artist's name.

Files: `trial-3-expected.md` and `trial-3-targets.json` (targets and expectations), `trial-3-run.txt` (raw output under all three target kinds, from `fixtures/trial-run.ts --trial3`), and `packages/field-map/fixtures/accuracy-trial3.json` (the scored summary).

Trial 1 and 2 files: `trial-1-expected.md` and `trial-1-targets.json` (the reviewer's targets and expectations), `trial-2-expected.md` and `trial-2-run.txt` (expectations and the tool's raw output).
