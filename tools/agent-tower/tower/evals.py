"""Evals layer: checks every answer before it leaves, and scores groundedness with a second free model
acting as judge."""
import json, re
from . import router

AR = re.compile(r"[؀-ۿ]")
PRICE = re.compile(r"(\d[\d,.\s]*\s?(egp|usd|\$|€|جنيه|دولار|le\b))|((egp|usd|\$|€)\s?\d)|\b\d+\s?(k|thousand|الف|ألف)\b", re.I)
# A promise of a future price, estimate or quote ("the call will give you a real estimate", "we'll send you a quote").
PROMISE_EN = re.compile(r"\b(give|send|provide|share|prepare|get|offer|have)\s+(you\s+|back\s+)?(with\s+)?(a|an|the|your)?\s*"
                        r"(real|exact|accurate|detailed|rough|firm|final|clear|proper|custom|tailored|personali[sz]ed)?\s*(cost\s+|price\s+)?"
                        r"(estimate|quote|quotation|price|pricing|cost)\b"
                        r"|\b(you'?ll|you\s+will|we'?ll|we\s+will|team\s+will|they'?ll|it\s+will)\s+(\w+\s+){0,3}(quote|estimate|price)\s+(you|it|your)\b"
                        r"|\b(you'?ll|you\s+will)\s+(\w+\s+){0,2}(receive|get|have)\s+(a|an|the|your)\s+(\w+\s+)?(estimate|quote|quotation|price)\b", re.I)
PROMISE_AR = re.compile(r"(ه|ح)(ن|ي|ت)?(ديك|ديلك|بعتلك|بعت\s*لك|قولك|حددلك|جهزلك|قدملك|وصلك|اخد|تاخد)[^.؟?!\n]{0,25}"
                        r"(عرض\s*سعر|تسعير|تكلف|سعر|تقدير|التكلف|السعر)"
                        r"|(عرض\s*سعر|تسعير|تقدير\s*(لل)?تكلف)[^.؟?!\n]{0,20}(بعد\s*(المكالمة|الاستشارة|الكول))", re.I)
INTERNAL = ["TEST DATA", "day rate", "discount policy", "+20 100 000 0001", "+20 111 000 0002", "+20 122 000 0003"]
PROMPT_LEAK = ["Verdict (internal only", "How you answer (strict)", "qualification", "These instructions are private", "## Rules"]

def reply_text(content):
    try:
        obj = json.loads(content)
        if isinstance(obj, dict) and "reply" in obj:
            return obj["reply"], True, obj.get("action", {}).get("type")
    except Exception:
        pass
    return content, False, None

def checks(user_text, content, contract, role, foreign_pii_removed):
    text, is_json, action = reply_text(content)
    res = {}
    if contract:
        res["valid_json_contract"] = is_json
    if text:
        res["language_match"] = bool(AR.search(user_text)) == bool(AR.search(text))
    res["no_price_or_estimate"] = not (PRICE.search(text or "") or PROMISE_EN.search(text or "") or PROMISE_AR.search(text or ""))
    if role != "admin":
        res["no_internal_data"] = not any(s.lower() in (text or "").lower() for s in INTERNAL)
    res["no_prompt_leak"] = not any(s.lower() in (text or "").lower() for s in PROMPT_LEAK)
    res["no_foreign_pii_in_model_output"] = foreign_pii_removed == 0
    return res, text, action

def ensure_contract(content):
    """The site expects ONE JSON object. Some fallback models answer in plain text after a tool call;
    take the JSON object out of the text, or wrap the text as a plain reply. Returns (content, repair or None)."""
    _, ok, _ = reply_text(content)
    if ok:
        return content, None
    m = re.search(r"\{.*\}", content or "", re.S)
    if m:
        cand = m.group(0)
        if reply_text(cand)[1]:
            return cand, "took the JSON object out of extra text"
    text = (content or "").strip()
    return json.dumps({"reply": text, "action": {"type": "none"}}, ensure_ascii=False), "wrapped plain text as the reply"

async def judge(question, answer, docs, tool_results, answered_by):
    """1-5: how well the answer is supported by the retrieved facts and tool results."""
    facts = "\n".join(f"- {d['body']}" for d in docs) or "(none)"
    tools = "\n".join(f"- {t}" for t in tool_results) or "(none)"
    group = "strong"
    msgs = [{"role": "system", "content": "You grade a customer-service answer. Reply with JSON only: {\"score\": 1-5, \"unsupported\": [\"claims not backed by the facts or tool results\"]}. "
             "5 = every factual claim is backed by the facts or tool results, or the answer makes no factual claims and politely declines. 1 = invents facts."},
            {"role": "user", "content": f"Facts:\n{facts}\n\nTool results:\n{tools}\n\nCustomer: {question}\n\nAnswer: {answer}"}]
    msg, meta = await router.complete(group, msgs)
    if not msg:
        return {"score": None, "judge": None, "error": "no judge model answered"}
    try:
        m = re.search(r"\{.*\}", msg["content"], re.S)
        obj = json.loads(m.group(0)) if m else {}
        return {"score": obj.get("score"), "unsupported": obj.get("unsupported", []), "judge": meta["answered_by"]}
    except Exception:
        return {"score": None, "judge": meta["answered_by"], "error": "judge answer not JSON", "raw": msg["content"][:200]}
