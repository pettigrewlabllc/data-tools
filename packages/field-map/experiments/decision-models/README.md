# Decision models as a second opinion (2026-12-13)

Question: can a local "System One" decision model (Jev-style: typed question in, calibrated probability out)
raise how many fields Field Map maps on its own, without making it confidently wrong?

## Setup

- **Questions:** one per labelled field, 187 in all: the tuned set (95), cold trial 1 (44) and cold trial 2 (48).
  Each question shows the target field and the scorer's top five candidate source paths with real sample
  values, and asks which one holds the value, or "none of these". Built by `dump-questions.ts` → `questions.json`,
  `build.py`. The right answer was among the five for 168 of the 171 fields that have a source.
- **Models**, all run locally on the Mac (M5 Pro), nothing sent anywhere:
  - Kev-4B (`jaredpalmer/kev-4b`, LoRA + pointer head on Qwen3.5-4B-Base, Apache-2.0), served by the Kev repo on MLX.
  - Kev-0.8B (`jaredpalmer/kev-0.8b`), same.
  - Laya zero-shot (`convaiinnovations/laya`, ModernBERT-large, 421M, Apache-2.0), `pip install laya` 0.6.0.
  - Laya fitted: a yes/no head over laya's vega engine (0.8B reader), fitted on 664 labelled (field, candidate)
    pairs from the tuned set and trial 1, scored on trial 2 only (`run_laya_fit.py`).
- **Measure:** every automatic answer counts, including "nothing fits". That's stricter than the README's
  confident precision, which ignores a wrong "nothing fits". A field whose unit can't be known from the values
  (PokeAPI heights) is right only when it asks.
- `analyse.py` scores everything; `results-summary.txt` is its full output; `results-*.jsonl` are the raw answers.

## Results

First choice right (of fields with a source on the list, plus correct "none"):

| | Tuned | Trial 1 | Trial 2 |
|---|---|---|---|
| Kev-4B | 92% | 88% | 81% |
| Kev-0.8B | 76% | 64% | 58% |
| Laya zero-shot | 49% | 48% | 54% |
| Laya fitted (trial 2 only) | | | 38% |

The design worth shipping: **Kev-4B picks the source when it's at least 70% sure, or when it agrees with the
scorer's confident pick; the scorer's conversion questions (units, epochs, date order, big IDs) are still asked.**

| Set | Scorer today: right / automatic | Scorer + Kev-4B: right / automatic |
|---|---|---|
| Tuned (95) | 98.7% / 83.2% | 100% / 82.1% |
| Trial 1 (44) | 100% / 61.4% | 100% / 72.7% |
| Trial 2 (48) | 76.7% / 62.5% | **100% / 66.7%** |

On trial 2 the combination removes all seven of the scorer's wrong automatic answers (six "nothing fits"
where a source exists, one wrong pick) and maps more fields. Kev-4B's only answers at 70% or more that were
wrong across all 187 were PokeAPI `height` and `weight`: right source, unknowable unit, which the scorer
already asks about.

## Kev as a reviewer of the scorer (`adversarial.py`)

The same answers, scored as a review: the scorer proposes, Kev checks, agreement makes a field automatic and
disagreement sends it to the person. Agreement has to be firm: when Kev's own probability was allowed to be
low, the two "agreed" on three wrong answers (Kev saying "none of these" at 39 to 53%). With agreement counted
only at Kev ≥ 0.7, and a scorer best guess that Kev firmly backs promoted to automatic:

| Set | Right / automatic |
|---|---|
| Tuned (95) | 100% / 72.6% |
| Trial 1 (44) | 100% / 59.1% |
| Trial 2 (48) | 100% / 58.3% |

Safer by construction (two independent checks must agree) and simpler to explain, at a few points of coverage
below letting Kev overrule the scorer when it's sure.

## What this does and doesn't show

- The 70% bar and the "agree" rule were chosen looking at these same sets. A fresh cold trial is the clean test.
- 187 fields is a small sample; one or two answers move a percentage by several points.
- Laya's cards are honest that it is a fit-to-your-labels model; with 664 pairs on this task, the fitted head
  still lost to the zero-shot Kev-4B by a wide margin. A different framing (or more labels) might change that.
- Cost: Kev-4B took about 1.2 s per field on MLX (223 s for 187 questions) and ~9 GB of memory, after an
  8 GB download. Kev speaks TypeSafe's `/v1/systemone`, not the OpenAI chat API, so Field Map would need a
  small new provider type.

## Recommendation

Add Kev-4B as an opt-in local second opinion (off by default, the same footing as the existing model setting),
with the rule above, and confirm it on a third cold trial before quoting any number. Kev-0.8B and Laya don't
earn a place.
