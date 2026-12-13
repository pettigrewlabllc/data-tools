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
