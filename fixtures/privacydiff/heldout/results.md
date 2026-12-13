# Held-out comparison: four ways to read privacy-notice sentences

Run 2026-12-13 on Joel's Mac (M5 Pro, 48 GB). Full generated numbers: `scores.md` / `scores.json` (`npm run eval:heldout`
re-scores the saved predictions in `runs/` with no model).

## What was compared, and the order things happened in

| Commit | What |
|---|---|
| `ea981f4` | 166 labels committed, blind, before any reader ran. Not edited since. |
| `ccc8801` | Scorer and all four readers frozen. Jev's candidate step was chosen on the adversarial dev notices (`../adversarial/n1–n5.txt`) only. |
| `a1fc541` | LLM prompt revised once on the same dev notices (it expanded "address" into every address child and misread YES/NO rows), then frozen. |
| (this commit) | Held-out runs, round-2 LLM run, this write-up. |

Every reader sees one sentence at a time with no notice context, so list items whose polarity lives in a heading
(`nyt-05`…`nyt-08`, `bumble-10`) are unreachable for all of them.

1. **rules**: `draftPolicy` on each sentence alone (`run-rules.ts`). disclosed→collects, vague→collects_maybe,
   not_collected→not_collected, a scoped not_collected line→not_collected_part. No conflicting lines came up on this set.
2. **jev-0.8b**: Jev-Style 0.6.3, release `jev-style-0.8b-decision-v3`, MLX backend, `jev-style serve` on 127.0.0.1:8765
   (stopped by PID after the run). Two requests per sentence (`run-jev.ts` has the exact questions): stage 1 is an
   `about` noul, a 49-way category `choice`, and 48 "Does this sentence mention <label>?" nouls; candidates are choice
   p ≥ 0.05 or mention p ≥ 0.7 (max 10); stage 2 is a six-way polarity `choice` per candidate. Claim p = candidate
   score × the polarity group's probability; default operating point p ≥ 0.5.
3. **qwen3-30b**: `qwen3:30b-a3b-instruct-2507-q4_K_M` (Ollama 0.40.21, temperature 0, seed 1, JSON mode). Prompt =
   `SYSTEM` in `run-llm.ts`. **qwen3-30b-r2** is a second round with three extra rules written *after reading round-1
   held-out errors*, so its numbers are not a clean held-out result.
4. **combined-fill / combined-union** (`run-combined.ts`, defined before Jev ran): rules wherever the rules give a line;
   Jev claims with p ≥ 0.7 only where the rules are silent or conflicting; union also adds Jev claims with p ≥ 0.9
   for categories the rules did not name.

Jev-Style 2B v4 was not run (optional; the 0.8B result below gives no reason to expect the decision model to win this).

## Headline (all 166 rows; excl. ambiguous in brackets)

| method | about acc | category F1 (strict) | not_collected precision | any-negative P / R (lenient) | polarity acc (2-way) | latency median |
|---|---|---|---|---|---|---|
| rules | 0.765 (0.806) | 0.645 (0.681) | **0.714 (5/7)** | **0.875 (7/8)** / 0.280 (7/25) | 0.951 | 0.1 ms |
| jev-0.8b | 0.693 (0.682) | 0.479 (0.488) | 0.227 (5/22) | 0.400 / 0.400 | 0.954 | 3.0 s |
| qwen3-30b | **0.922** (0.961) | 0.604 (0.678) | 0.132 (5/38) | 0.241 / **0.560** (14/25) | 0.968 | 0.8 s |
| qwen3-30b-r2 (not clean) | 0.922 (0.977) | **0.684** (0.742) | 0.056 (5/90) | 0.122 / 0.560 | 0.969 | 0.8 s |
| combined-fill | 0.765 | 0.650 (0.690) | 0.714 (5/7) | 0.875 / 0.280 | 0.948 | 3.0 s |
| combined-union | 0.765 | 0.653 (0.694) | 0.714 (5/7) | 0.875 / 0.280 | 0.948 | 3.0 s |

not_collected recall is 5/12 for every method. The 7 misses are the same for all: six `nyt-05`…`nyt-08` items whose negation is only in the heading, and the children's half of `classdojo-03`.
not_collected_part recall is at most 3/13 for anyone.

## Reading

- **Rules are the only reader whose negatives can be trusted** (7 of 8 negative lines right; the miss is `spotify-12`,
  full vs part). They are blind to most negations that are not "we do not collect": `bumble-11` "we do not **keep** any
  of the location data" comes out as *collects*, `slack-02` "do not receive or store passwords for Third-Party Services"
  gives nothing, `lyft-08` "without collecting your precise location" gives collects_maybe.
- **The general LLM reads better and negates far too much.** It wins about_collection (0.92) and finds twice the real
  negations (14/25), but most of its negatives are invented: `target-11` "We do not collect or process sensitive personal
  information … for the purpose of inferring characteristics" became seven not_collected lines (gold: no claim; it is a
  purpose limit); `teladoc-08` "does not use location data … for targeted advertising" became location not_collected.
  Round 2 fixed the list-collapsing (F1 0.60→0.68) but its stronger negation wording made it enumerate *every unnamed
  category* as not_collected on plain positive sentences (`classdojo-12`, `target-09`, `nyt-12`: 19–31 negatives each).
  Each of those would be a false "contradicted" finding.
- **Jev 0.8B is the weakest reader here.** Single-label choice cannot cover list sentences, the mention nouls fire on
  unrelated labels ("profile or website link" and "message content" on `strava-01`), and "age or age range" rides along
  with every children's negation. Combining it with the rules changed almost nothing: rules were silent on 56 sentences,
  Jev filled 10 of them, adding 0.005 F1 and no negatives.

## Calibration (Jev)

Claim ECE **0.29** (470 claims), negative-claim ECE 0.25, about_collection ECE 0.10. It is overconfident: claims at
p 0.7–0.8 are right 35% of the time, 0.8–0.9 right 63%. The ordering carries signal (0.5 bin 28%, 0.8 bin 63%), so p
could rank findings, but the numbers cannot be shown as probabilities, and only 4 claims reach 0.9.

| threshold | claims kept | precision | recall | negatives kept | negative precision |
|---|---|---|---|---|---|
| 0.5 | 359 | 0.398 | 0.581 | 25 | 0.400 |
| 0.7 | 199 | 0.457 | 0.370 | 7 | 0.714 |
| 0.9 | 4 | 1.000 | 0.016 | 0 | n/a |

## Labels worth a second look (not changed; scored as written)

- `nyt-05`…`nyt-08` are labelled not_collected under the heading "We generally don't want to gather…", while `nyt-04`
  (that heading sentence) is labelled no claim because it is hedged. The hedge should probably carry to the items
  (no claim, or a softer polarity).
- `venmo-09` "We will not collect more information about you than what is required to use the Teen Account" →
  user.childrens not_collected_part. The label's own note says it is a stretch; a minimisation promise names no category.
- `strava-01` weight → user.health_and_medical collects: defensible, but no reader will get it without a rule that
  body measurements are health data.

## Recommendation

Keep the rules as the only source of **not_collected** lines. No model beat their negative precision, and a false
negative line is what produces a false "contradicted" finding. Do not ship Jev 0.8B for this task.

Where a model is worth having is the recall gap: the rules give no line on 56 of 166 sentences, and the LLM finds real
categories there (`strava-02` shared contacts, `slack-10` "Geolocation information;", `venmo-10` "Social Security
number and account balances"). The way to use it is through `ai.ts` as it already stands, as a proposer under three
deterministic gates:

1. **Positive lines only.** Model lines may add `disclosed`/`vague` categories. A model `not_collected` line is kept
   only if the quoted sentence also trips the drafter's own `NEGATION` pattern for that category. If it doesn't, it
   goes to the person as an unconfirmed suggestion, never as a finding.
2. **The quote must exist** (`acceptModelLines` already enforces this), and the category's own words (a PHRASES hit,
   or the label) must appear in the quote. That would have dropped all of round 2's enumerated negatives.
3. **Off by default, local only.** It runs against Ollama on 127.0.0.1, it is opt-in per run, and nothing leaves the machine.

Expected effect: "contradicted" precision stays where the rules put it (their negative lines were 7/8 right on this set; that is line precision, not a measured finding precision), because the model
cannot add a negative the rules don't also see. "Not disclosed" precision should improve: fewer columns get flagged
undisclosed when the notice did disclose the category in a sentence the rules skipped. On this set, category recall
goes from 0.68 (rules) to roughly the LLM's 0.61–0.72 on the sentences the rules miss. That figure is an estimate and
has not been measured. It needs a fresh held-out set before anyone quotes it, because round 2 has now seen this one.

Separate, cheap rules fixes these misses point to (not made here; this task does not change the engine): add
`keep`/`retain` to the negated verbs ("do not keep"), and treat "without collecting X" as a negation.

## 2026-12-13: the model as a proposer (NOT clean)

**Not a clean held-out result.** The proposer's checks (`packages/core/src/privacy/ai.ts`, `lexicon.ts`) and the
round-2 run they replay were both designed after reading the held-out errors above. The lexicon was also tightened on
the adversarial dev notices (bare "age" and "birth" no longer name a date of birth; a negation counts only the
category's own words). No held-out sentence was used to write or tune the prompt or the lexicon.

**What the proposer does.** `draftPolicy` runs first. A model line is considered only for a category the rules' draft
has no (unscoped) line for. It can become `disclosed` or `vague` (hedged sentence, model said "may", or only umbrella
words) and is marked `source: model`. A model `not_collected` line never enters the policy: it becomes a suggestion
only if the drafter's own negation test (`negatedClauses`, exported from `policy.ts`) fires on a clause that names the
category, otherwise it is dropped. Every line's quote must be in the notice word for word and name the category.
Every drop has a reason code.

**How it was replayed** (`run-proposer-replay.ts`, no model call; `npm run eval:heldout` reruns it). Each company's
notice was rebuilt by joining its held-out sentences in file order, one per paragraph. That is not the real notice, only
the sampled sentences. The saved qwen claims were fed in as model lines with the whole sentence as the quote (the saved
runs have no quotes), so `quote_not_in_notice` cannot fire and the category-words check is looser than it would be on a
real quote. Policy lines are scored on the row their sentence came from. Because the drafter keeps one line per
category for a whole notice, the fair baseline is **rules on the rebuilt notice** (`proposer-replay-rules-only`), not
the per-sentence `rules` row.

| method | category F1 strict (excl. ambiguous) | detect P / R | not_collected P | not_collected R | any-neg P / R (lenient) |
|---|---|---|---|---|---|
| rules, per sentence | 0.645 (0.681) | 0.615 / 0.679 | 0.714 (5/7) | 0.417 (5/12) | 0.875 (7/8) / 0.280 |
| qwen3-30b raw | 0.604 (0.678) | 0.597 / 0.611 | 0.132 (5/38) | 0.417 (5/12) | 0.241 (14/58) / 0.560 |
| qwen3-30b-r2 raw (not clean) | 0.684 (0.742) | 0.656 / 0.715 | 0.056 (5/90) | 0.417 (5/12) | 0.122 (14/115) / 0.560 |
| rules, whole notice (baseline) | 0.548 (0.602) | 0.675 / 0.462 | 0.500 (1/2) | 0.083 (1/12) | 1.000 (3/3) / 0.120 |
| proposer + qwen r1 | 0.583 (0.633) | 0.671 / 0.516 | 0.500 (1/2) | 0.083 (1/12) | 1.000 (3/3) / 0.120 |
| proposer + qwen r2 | 0.579 (0.630) | 0.675 / 0.507 | 0.500 (1/2) | 0.083 (1/12) | 1.000 (3/3) / 0.120 |

What the checks did with the saved claims (`proposer-replay.json`):

| | qwen r1 | qwen r2 |
|---|---|---|
| model claims fed in | 287 | 360 |
| added to the policy | 19 (12 right, 7 wrong on strict detection) | 15 (10 right, 5 wrong) |
| suggestions | 0 | 0 |
| dropped: rules_already_cover | 185 | 221 |
| dropped: quote_lacks_category_words | 76 | 117 |
| dropped: negation_not_confirmed_by_rules | 0 | 1 |
| repeat lines for a category already added | 7 | 6 |
| raw not_collected claims / invented (no gold negative) | 60 / 48 | 117 / 105 |
| invented negations that reached the policy or the suggestion list | 0 | 0 |

Taken one at a time, the invented negations fall to `quote_lacks_category_words` (r1 32, r2 72; `target-11`'s seven
are all here), `rules_already_cover` (16, 32) and `negation_not_confirmed_by_rules` (0, 1).

Reading:
- **The checks do what they are for.** No invented negation got through, in either round. The model adds about +0.03
  F1 over the same rules, at roughly the rules' own precision (~0.6 on the added lines).
- **The proposer also surfaces none of the 12 real negations qwen found.** Ten are about a category the notice discloses
  elsewhere, so `rules_already_cover` drops them by design (gap-filling only). One (`venmo-09`, "more information about
  you than what is required to use the Teen Account") never names its category. A real "we do not collect X" that sits
  beside "we collect X" is the drafter's `conflicting` case. The model cannot add to it under these rules.
- Notice-level drafting costs the rules recall (0.645 to 0.548 F1 here) because it keeps one line per category. That
  is the app's behavior, not a scoring artifact, and it is the same for every replay row.

### Live run on the dev notices (`run-proposer-live.ts`, `proposer-live-dev.json`)

qwen3:30b-a3b-instruct-2507-q4_K_M through local Ollama, the app's own request (revised `NOTICE_PROMPT`, the whole
notice, default temperature), on `../adversarial/n1–n5.txt` only. Unloaded afterwards (`ollama stop`). A first run
(before the lexicon tightening) added a date of birth from "year of birth" (n3) and from "Age (40 years or older)"
(n2), which is why bare "age" and "birth" were removed. Second run, kept:

- Added 3 lines, all `user.contact.address` disclosed, beside the rules' street-address line (n1 "billing address,
  shipping address", n4 "home address", n5 "mailing addresses"). True, but redundant with the child line.
- Suggested 0. All 12 `not_collected` lines the model proposed were dropped: 11 `rules_already_cover` (the drafter had
  already read those negations) and 1 `quote_lacks_category_words` ("visual" for photos).
- Dropped 99 lines in all: 63 `rules_already_cover`, 29 `quote_lacks_category_words` (for example city, state and ZIP
  "named" by "billing address"), 7 `unknown_category` (ids the model made up, like `user.financial.credit_card`).
- 2.5 to 10 s per notice.
