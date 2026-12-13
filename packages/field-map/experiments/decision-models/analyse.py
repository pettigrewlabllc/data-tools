"""Scores each model's answers against the labels and against today's scorer. Usage: python3 analyse.py kev laya ..."""
import json, sys
from build import questions, NONE, HERE

Q = questions()
SETS = ["trial2", "trial1", "tuned"]

def load(name):
    rows = [json.loads(l) for l in open(HERE / f"results-{name}.jsonl")]
    out = {}
    for r in rows:
        a = r["answer"]
        if isinstance(a, dict) and "answers" in a: a = a["answers"].get("source", {})
        if isinstance(a, dict) and "choices" in a: a = a["choices"].get("source", {})
        probs = a.get("probabilities") if isinstance(a, dict) else None
        if not probs: continue
        out[r["i"]] = {k: float(v) for k, v in probs.items()}
    return out

def truth(q):  # the option that is right, or None when the right answer isn't on the list
    if q["label"] is None: return NONE
    hit = [c["id"] for c in q["candidates"] if c["id"] in q["label"]]
    return hit[0] if hit else None

def scorer_pick(q):
    s = q["scorer"]
    if s["status"] == "no_source": return NONE, True
    if s["status"] == "confident": return s["chosen"], True
    return s["suggested"] or s["top"], False

def right(q, pick, auto):
    if q["mustAsk"]: return not auto  # a unit the values can't tell: right only when it asks
    if q["label"] is None: return pick == NONE
    return pick in q["label"]

def policy(idx, decide):
    auto = [(i, p) for i in idx for (p, a) in [decide(Q[i])] if a]
    ok = sum(right(Q[i], p, True) for i, p in auto)
    return f"{100*ok/max(1,len(auto)):5.1f}% prec  {100*len(auto)/max(1,len(idx)):5.1f}% auto ({ok}/{len(auto)} of {len(idx)})"

models = {m: load(m) for m in sys.argv[1:]}
for st in SETS:
    idx = [i for i, q in enumerate(Q) if q["set"] == st]
    print(f"\n=== {st}: {len(idx)} fields")
    print(f"  scorer today            {policy(idx, lambda q: scorer_pick(q))}")
    sq = [i for i in idx if Q[i]['scorer']['status'] == 'question']
    bg = [i for i in sq if Q[i]['scorer']['suggested']]
    print(f"  scorer best guess right on its questions: {sum(right(Q[i], Q[i]['scorer']['suggested'], False) for i in bg)}/{len(bg)} offered ({len(sq)} questions)")
    for m, R in models.items():
        have = [i for i in idx if i in R]
        if not have: continue
        top = lambda i: max(R[i], key=R[i].get)
        acc = sum(right(Q[i], top(i), False) for i in have if not Q[i]["mustAsk"])
        n = sum(1 for i in have if not Q[i]["mustAsk"])
        print(f"  {m}: top-1 right {acc}/{n} ({100*acc/n:.0f}%)   [{len(have)} answered]")
        for tau in (0.9, 0.8, 0.7):
            print(f"    alone, p>={tau}       {policy(have, lambda q, i=None: (lambda i: (top(i), R[i][top(i)] >= tau))(Q.index(q)))}")
        for tau in (0.9, 0.8):
            def rescue(q, tau=tau):
                i = Q.index(q); p, a = scorer_pick(q)
                if a or i not in R: return p, a
                t = top(i); return t, R[i][t] >= tau
            def veto(q, tau=tau):
                i = Q.index(q); p, a = rescue(q, tau)
                if a and q["scorer"]["status"] == "confident" and i in R and R[i].get(p, 0) < 0.2: return p, False
                return p, a
            print(f"    scorer + rescue {tau}   {policy(have, rescue)}")
            print(f"    scorer + rescue + veto {policy(have, veto)}")
        mq = [i for i in sq if i in R]
        print(f"    model's pick right on the scorer's questions: {sum(right(Q[i], top(i), False) for i in mq if not Q[i]['mustAsk'])}/{sum(1 for i in mq if not Q[i]['mustAsk'])}")

# ---- combinations where the model can also overrule the scorer, and every mistake listed
print("\n\n=== combinations and mistakes")
for m, R in models.items():
    for st in SETS:
        idx = [i for i, q in enumerate(Q) if q["set"] == st and i in R]
        top = lambda i: max(R[i], key=R[i].get)
        def agree(q, hi=0.8, lo=0.5):
            i = Q.index(q); sp, sa = scorer_pick(q); t = top(i); p = R[i][t]
            if sa and t == sp and p >= lo: return t, True        # both say the same thing
            if p >= hi and not (sa and t != sp): return t, True  # model very sure, scorer not against it
            if p >= hi + 0.1: return t, True                     # model near-certain even against the scorer
            return t, False
        for hi in (0.7, 0.8, 0.9):
            print(f"  {m} {st:7s} agree-or-sure hi={hi}: {policy(idx, lambda q, hi=hi: agree(q, hi))}")
        wrong = [i for i in idx if R[i][top(i)] >= 0.7 and not right(Q[i], top(i), True)]
        for i in wrong:
            q = Q[i]; print(f"     wrong at p>=0.7: {q['task']} {q['field']}: picked {top(i)} ({R[i][top(i)]:.2f}), label {q['label']}, scorer {q['scorer']['status']} {q['scorer']['chosen'] or q['scorer']['suggested']}")

print("\n=== the design to ship: the model picks the source, the scorer still asks about conversions")
CONVERSION = {"unit", "epoch", "date_order", "big_integer"}
for m, R in models.items():
    for st in SETS:
        idx = [i for i, q in enumerate(Q) if q["set"] == st and i in R]
        top = lambda i: max(R[i], key=R[i].get)
        for tau in (0.6, 0.7, 0.8):
            def ship(q, tau=tau, also_agree=False):
                i = Q.index(q); t = top(i); p = R[i][t]
                if q["scorer"]["question"] in CONVERSION: return t, False
                if p >= tau: return t, True
                sp, sa = scorer_pick(q)
                if also_agree and sa and t == sp and q["scorer"]["status"] == "confident": return t, True
                return t, False
            print(f"  {m} {st:7s} model p>={tau}:              {policy(idx, ship)}")
            print(f"  {m} {st:7s} model p>={tau} or both agree: {policy(idx, lambda q, tau=tau: ship(q, tau, True))}")
