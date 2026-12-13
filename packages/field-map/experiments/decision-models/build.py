"""One typed decision per labelled field, the same for every model: the target field, the scorer's top five
candidate source paths with real sample values, and a choice among them plus "none of these"."""
import json, pathlib

HERE = pathlib.Path(__file__).parent
NONE = "none of these"

def questions():
    return json.loads((HERE / "questions.json").read_text())

def state_for(q):
    t = q["target"]
    target = {"name": t["name"], "path in target": t["path"], "type": t["type"] or "unknown"}
    if t["parent"]: target["inside list"] = t["parent"]
    if t["format"]: target["format"] = t["format"]
    if t["enum"]: target["allowed values"] = t["enum"]
    if t["description"]: target["description"] = t["description"]
    cands = {c["id"]: {"sample values": [v for v in c["before"] if v not in ("(missing)",)][:4]} for c in q["candidates"]}
    return {"task": "An integration developer is mapping an API response into their own record type.",
            "target field": target, "candidate source fields from the API response": cands}

def question_for(q):
    crit = {c["id"]: "values like " + ", ".join(c["before"][:3]) for c in q["candidates"]}
    crit[NONE] = "none of the candidate source fields holds this value"
    return {"source": {"type": "choice",
                       "instructions": f"Which source field from the API response holds the value for the target field '{q['target']['path']}'?",
                       "criteria": crit}}
