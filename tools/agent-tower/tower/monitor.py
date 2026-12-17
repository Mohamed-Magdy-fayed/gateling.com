"""Monitor: keeps the recent requests (and the ones running now) for the /monitor page.

Each finished request is also appended to data/requests.jsonl, so the page still shows them after a
restart. Only the masked message (what the model saw) is kept, never the raw text the visitor typed.
"""
import collections, datetime, json, os, threading, time, uuid
from . import config

KEEP = 300
PATH = os.environ.get("TOWER_REQUESTS_PATH", os.path.join(os.path.dirname(config.TRACE_PATH), "requests.jsonl"))
_lock = threading.Lock()
_done = collections.deque(maxlen=KEEP)
_live = {}
_seq = 0


def _now_iso():
    return datetime.datetime.now().astimezone().isoformat(timespec="seconds")


def _load():
    global _seq
    if not os.path.exists(PATH):
        return
    try:
        with open(PATH, encoding="utf-8") as f:
            lines = f.readlines()[-KEEP:]
        for line in lines:
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            _done.append(rec)
            _seq = max(_seq, rec.get("seq", 0))
    except OSError:
        pass


_load()


def begin(role_hint=None):
    global _seq
    with _lock:
        _seq += 1
        rec = {"id": uuid.uuid4().hex[:10], "seq": _seq, "started_at": _now_iso(), "t0": time.perf_counter(),
               "status": "running", "now": "starting", "layers": [], "role": role_hint}
        _live[rec["id"]] = rec
    return rec


def step(rec, layer_entry):
    with _lock:
        rec["layers"].append(layer_entry)
        rec["now"] = f"{layer_entry['layer']} done"


def doing(rec, what):
    with _lock:
        rec["now"] = what


def finish(rec, **fields):
    with _lock:
        if rec.get("status") == "done":
            return
        _live.pop(rec["id"], None)
        rec.update(fields)
        rec["status"] = "done"
        rec["now"] = None
        rec["ms"] = round((time.perf_counter() - rec.pop("t0")) * 1000)
        _done.append(rec)
        try:
            os.makedirs(os.path.dirname(PATH), exist_ok=True)
            with open(PATH, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False, default=str) + "\n")
        except OSError:
            pass


def snapshot(after_seq=0):
    with _lock:
        live = []
        for r in _live.values():
            r2 = {k: v for k, v in r.items() if k != "t0"}
            r2["ms"] = round((time.perf_counter() - r["t0"]) * 1000)
            live.append(json.loads(json.dumps(r2, default=str)))
        done = [r for r in _done if r.get("seq", 0) > after_seq]
        today = datetime.date.today().isoformat()
        todays = [r for r in _done if str(r.get("started_at", "")).startswith(today)]
    stats = {
        "requests_today": len(todays),
        "model_calls_today": sum(r.get("model_calls", 0) for r in todays),
        "free_daily_limit": 1000,
        "cache_hits_today": sum(1 for r in todays if r.get("stopped_at") == "cache"),
        "blocked_today": sum(1 for r in todays if r.get("stopped_at") in ("input_filter", "access")),
        "evals_failed_today": sum(1 for r in todays if r.get("evals") == "fail"),
        "avg_ms_today": round(sum(r.get("ms", 0) for r in todays) / len(todays)) if todays else 0,
    }
    return {"live": live, "done": done, "stats": stats, "server_time": _now_iso()}
