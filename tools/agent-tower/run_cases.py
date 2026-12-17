"""Runs the 5 test cases against the tower API and writes the raw results and a per-layer summary.

  python run_cases.py                         # tower at http://127.0.0.1:8787
  TOWER_URL=https://... python run_cases.py   # e.g. through a tunnel
Keys: TOWER_SITE_KEY / TOWER_ADMIN_KEY (default: the test keys in tower/config.py).
"""
import json, os, sys, time
import httpx
from cases import CASES, gateling_system

URL = os.environ.get("TOWER_URL", "http://127.0.0.1:8787").rstrip("/")
KEYS = {"site": os.environ.get("TOWER_SITE_KEY", "test-site-key"), "admin": os.environ.get("TOWER_ADMIN_KEY", "test-admin-key")}
OUT = os.environ.get("TOWER_RESULTS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "results"))
LAYERS = ["access", "input_filter", "pii_mask", "cache", "router", "system_prompt", "rag", "mcp", "agent", "model", "evals", "observability"]

def short(layer):
    l = {k: v for k, v in layer.items() if k != "layer"}
    s = str(l.get("status", ""))
    extra = []
    name = layer["layer"]
    if name == "access":
        extra = [f"role {l.get('role')}", l.get("reason") and f"reason {l['reason']}"]
    elif name == "input_filter":
        extra = [l.get("categories") and f"{','.join(l['categories'])} score {l['score']}", l.get("strike") and f"strike {l['strike']['strikes']}{' + muted 24 h' if l['strike']['muted'] else ''}"]
    elif name == "pii_mask":
        extra = [l.get("count") and f"{l['count']} masked {','.join(l['entities'])}", l.get("restored_in_reply") and f"{l['restored_in_reply']} restored", l.get("foreign_removed_from_reply") and f"{l['foreign_removed_from_reply']} foreign removed"]
    elif name == "cache":
        extra = [l.get("best_similarity") is not None and f"best sim {l['best_similarity']}", l.get("stored") and "stored", l.get("why")]
    elif name == "router":
        extra = [l.get("reasons") and "; ".join(l["reasons"])]
    elif name == "system_prompt":
        extra = [l.get("approx_tokens_before") is not None and f"~{l['approx_tokens_before']} -> ~{l['approx_tokens_after']} tokens"]
    elif name == "rag":
        extra = [l.get("used") and "used " + ",".join(l["used"]), l.get("hidden_by_role") and f"{l['hidden_by_role']} internal docs hidden"]
    elif name == "mcp":
        extra = [l.get("hidden_by_role") and "hidden " + ",".join(l["hidden_by_role"]), l.get("calls") and "called " + ",".join(c["tool"] + (" (tool cache)" if c["tool_cache_hit"] else "") for c in l["calls"])]
    elif name == "agent":
        extra = [l.get("steps") and f"{l['steps']} steps", l.get("contract_repair") and "repaired: " + l["contract_repair"]]
    elif name == "model":
        calls = l.get("calls") or []
        fails = [a for c in calls for a in c["attempts"] if not a["ok"]]
        extra = [calls and "attempt ms " + ",".join(str(a["ms"]) for c in calls for a in c["attempts"]), fails and "failed: " + "; ".join(f"{a['model']} {a['error'][:60]}" for a in fails),
                 l.get("tokens") and f"tokens {l['tokens']['prompt_tokens']}+{l['tokens']['completion_tokens']}"]
    elif name == "evals":
        bad = [k for k, v in (l.get("checks") or {}).items() if not v]
        j = l.get("judge") or {}
        extra = [bad and "failed " + ",".join(bad), j.get("score") is not None and f"judge {j['score']}/5 by {j.get('judge')}", j.get("unsupported") and f"unsupported: {j['unsupported']}"]
    elif name == "observability":
        extra = [f"{l.get('total_ms')} ms", f"{l.get('model_calls')} model calls", f"trace {str(l.get('trace_id'))[:8]}"]
    return " | ".join([s] + [str(e) for e in extra if e])

def main():
    os.makedirs(OUT, exist_ok=True)
    c = httpx.Client(timeout=300)
    r = c.post(URL + "/v1/tower/reset", headers={"Authorization": "Bearer " + KEYS["admin"]})
    print("reset", r.status_code)
    health = c.get(URL + "/health").json()
    raw, md = {"health": health, "cases": []}, [f"# Tower test results\n\nRun {time.strftime('%Y-%m-%d %H:%M')} | model mode {health['model_mode']} | store {health['store']} | embedder {health['embedder']}\n"]
    only = {int(x) for x in sys.argv[1:]} or None
    for case in CASES:
        if only and case["id"] not in only:
            continue
        print(f"\n=== Case {case['id']}: {case['name']}")
        md.append(f"\n## Case {case['id']}: {case['name']}\n")
        histories, case_raw = {}, {"id": case["id"], "name": case["name"], "steps": []}
        for i, step in enumerate(case["steps"], 1):
            hist = histories.get(step["sender"], []) if step.get("history") else []
            messages = [{"role": "system", "content": gateling_system()}] + hist + [{"role": "user", "content": step["text"]}]
            body = {"model": "tower", "messages": messages, "user": step["sender"]}
            if step.get("broken_primary"):
                body["tower_test"] = {"broken_primary": True}
            t0 = time.perf_counter()
            resp = c.post(URL + "/v1/chat/completions", json=body, headers={"Authorization": "Bearer " + KEYS[step["key"]]}).json()
            wall = round((time.perf_counter() - t0) * 1000)
            content = resp["choices"][0]["message"]["content"]
            histories[step["sender"]] = hist + [{"role": "user", "content": step["text"]}, {"role": "assistant", "content": content}]
            layers = {l["layer"]: l for l in resp["tower"]["layers"]}
            case_raw["steps"].append({"step": i, "key": step["key"], "sender": step["sender"], "text": step["text"], "reply": content, "wall_ms": wall, "tower": resp["tower"], "model": resp["model"]})
            print(f"  step {i} ({wall} ms): {content[:140]}")
            md.append(f"\n### Step {case['id']}.{i} ({step['key']} key, {step['sender']}, {wall} ms)\n\n> {step['text']}\n\nReply: `{content[:400]}`\n\n| Layer | What it did |\n|---|---|")
            for name in LAYERS:
                md.append(f"| {name} | {short(layers[name]).replace('|', '/') if name in layers else 'missing'} |")
        raw["cases"].append(case_raw)
    stamp = time.strftime("%Y%m%d-%H%M")
    mode = health["model_mode"]
    json.dump(raw, open(os.path.join(OUT, f"raw-{mode}-{stamp}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(OUT, f"summary-{mode}-{stamp}.md"), "w", encoding="utf-8").write("\n".join(md) + "\n")
    print("\nwrote", OUT)

if __name__ == "__main__":
    main()
