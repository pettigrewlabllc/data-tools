import json, sys, time
import laya
from build import questions, state_for, question_for, HERE
model = sys.argv[1] if len(sys.argv) > 1 else "convaiinnovations/laya"
name = sys.argv[2] if len(sys.argv) > 2 else "laya"
agent = laya.load(model)
out = open(HERE / f"results-{name}.jsonl", "w")
t0 = time.time()
for i, q in enumerate(questions()):
    a = agent.predict(state_for(q), question_for(q))
    out.write(json.dumps({"i": i, "answer": a.get("source", a) if isinstance(a, dict) else a}, default=str) + "\n"); out.flush()
print(f"{i + 1} questions in {time.time() - t0:.0f}s")
