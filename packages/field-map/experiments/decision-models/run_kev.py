import json, sys, time, urllib.request
from build import questions, state_for, question_for, HERE
url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8008/v1/systemone"
out = open(HERE / f"results-{sys.argv[2] if len(sys.argv) > 2 else 'kev'}.jsonl", "w")
t0 = time.time()
for i, q in enumerate(questions()):
    body = json.dumps({"state": state_for(q), "model": "kev-latest", "questions": question_for(q)}).encode()
    req = urllib.request.Request(url, data=body, headers={"content-type": "application/json"})
    a = json.loads(urllib.request.urlopen(req, timeout=300).read())
    ans = a.get("choices", a).get("source") if isinstance(a.get("choices", a), dict) else None
    out.write(json.dumps({"i": i, "answer": ans if ans else a}) + "\n"); out.flush()
print(f"{i + 1} questions in {time.time() - t0:.0f}s")
