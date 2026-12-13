"""Laya fitted, the way it's meant to be used: a yes/no head over the frozen reader, fitted on labelled
(field, candidate) pairs from the tuned set and cold trial 1, then scored on cold trial 2 only. Each field's
answer is its candidate with the highest probability of yes, or "none of these" when none clears 0.5."""
import json, sys, time
import laya
from build import questions, state_for, HERE, NONE

Q = questions()
MATCH = {"match": {"type": "noul", "instructions": "Does this source field hold the value for the target field?"}}

def pair_state(q, c):
    s = state_for(q)
    s["candidate source fields from the API response"] = {c["id"]: {"sample values": [v for v in c["before"] if v != "(missing)"][:4]}}
    return s

def rows(sets):
    out = []
    for q in Q:
        if q["set"] not in sets or q["mustAsk"]: continue
        for c in q["candidates"]:
            yes = q["label"] is not None and c["id"] in q["label"]
            out.append({"state": pair_state(q, c), "gold": {"match": "yes" if yes else "no"}})
    return out

reader = sys.argv[1] if len(sys.argv) > 1 else True
agent = laya.load(vegaml=reader)
train = rows({"tuned", "trial1"})
t0 = time.time()
report = agent.fit(train, MATCH)
print("fit", json.dumps({k: v for k, v in report.items() if k != "heads"}, default=str)[:400], "heads:", json.dumps(report.get("heads"), default=str)[:600])
out = open(HERE / f"results-laya-fit.jsonl", "w")
for i, q in enumerate(Q):
    if q["set"] != "trial2": continue
    probs = {}
    for c in q["candidates"]:
        a = agent.predict(pair_state(q, c), MATCH)
        ans = a.get("answers", a).get("match", a)
        probs[c["id"]] = float(ans.get("noul", ans.get("probability", 0)) if isinstance(ans, dict) else 0)
    best = max(probs.values()) if probs else 0
    # A choice-shaped answer for analyse.py: yes-probabilities normalised, plus "none" when nothing clears 0.5.
    probs[NONE] = max(0.0, 1.0 - best) if best < 0.5 else 0.0
    tot = sum(probs.values()) or 1
    out.write(json.dumps({"i": i, "answer": {"probabilities": {k: v / tot for k, v in probs.items()}, "raw_yes": probs}}) + "\n"); out.flush()
print(f"{len(train)} training pairs; scored trial 2 in {time.time() - t0:.0f}s")
