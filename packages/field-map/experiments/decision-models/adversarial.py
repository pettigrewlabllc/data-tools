"""Joel's framing: Kev reviews the scorer. Agreement raises confidence; disagreement sends the field to the person."""
import json
from analyse import Q, load, scorer_pick, right, policy, NONE
CONV = {"unit", "epoch", "date_order", "big_integer"}
R = load("kev")
top = lambda i: max(R[i], key=R[i].get)
def review(promote_p=None, agree_p=0.0, override_p=None):
    def f(q):
        i = Q.index(q); sp, sa = scorer_pick(q); t = top(i); p = R[i][t]
        if q["scorer"]["question"] in CONV: return t, False
        if sa: return sp, (t == sp and p >= agree_p)                       # scorer sure: Kev must agree, or it's asked
        if promote_p is not None and t == sp and p >= promote_p: return t, True  # scorer's best guess, Kev agrees: promoted
        if override_p is not None and p >= override_p: return t, True     # Kev sure on its own
        return t, False
    return f
variants = [
    ("today: scorer alone", lambda q: scorer_pick(q)),
    ("A. Kev as reviewer: scorer's sure answers kept only if Kev agrees", review()),
    ("B. A + a best guess Kev agrees with (p>=0.5) becomes automatic", review(promote_p=0.5)),
    ("C. B + Kev alone when it's >=0.9 sure", review(promote_p=0.5, override_p=0.9)),
    ("D. tested earlier: Kev >=0.7, or both agree", None),
]
for st in ["trial2", "trial1", "tuned"]:
    idx = [i for i, q in enumerate(Q) if q["set"] == st]
    print(f"\n{st} ({len(idx)} fields)")
    for name, f in variants[:4]:
        print(f"  {name:70s} {policy(idx, f)}")
