"""Router layer + model layer. Picks a model group (fast or strong) per request, then walks that
group's free models in order through LiteLLM until one answers."""
import json, re, time, uuid
import litellm
from . import config

litellm.suppress_debug_info = True

STRONG_HINTS = re.compile(r"\b(book|call|slot|available|schedule|project|system|app|build|automate|integrat|price|cost|quote|booked|bookings)\w*|"
                          r"(احجز|حجز|ميعاد|مكالمه|مشروع|سيستم|برنامج|تطبيق|ابلكيشن|سعر|تكلفه|عايز اعمل|محتاج)")

def choose_group(user_text, user_turns, role, tools_offered):
    from .input_filter import fold
    t = fold(user_text)
    reasons = []
    if role == "admin":
        reasons.append("team member")
    if user_turns > 2:
        reasons.append("long conversation")
    if len(user_text) > 160:
        reasons.append("long message")
    if STRONG_HINTS.search(t):
        reasons.append("booking or project intent")
    return ("strong", reasons) if reasons else ("fast", ["short general question"])

def chain_for(group, broken=False):
    chain = list(config.ROUTES[group])
    if config.BROKEN_PRIMARY or broken:
        chain = ["broken"] + chain
    return chain

MODEL_IDS = dict(config.MODELS, broken="openrouter/nvidia/this-model-does-not-exist:free")

async def complete(group, messages, tools=None, broken=False, json_mode=False):
    """Returns (message_dict, meta). meta lists every attempt with its outcome and latency."""
    attempts = []
    for name in chain_for(group, broken):
        t0 = time.perf_counter()
        try:
            if config.MODEL_MODE == "standin":
                msg, usage = standin(messages, tools), {"prompt_tokens": sum(len(str(m.get("content") or "")) for m in messages) // 4, "completion_tokens": 60}
                if name == "broken":
                    raise RuntimeError("404 model not found (stand-in)")
            else:
                kwargs = dict(model=MODEL_IDS[name], messages=messages, max_tokens=config.MAX_TOKENS, temperature=0.4,
                              timeout=config.MODEL_TIMEOUT_S, num_retries=0)
                if tools:
                    kwargs["tools"] = tools
                elif json_mode:
                    kwargs["response_format"] = {"type": "json_object"}
                # Thinking is capped at THINKING_TOKENS so a reasoning model cannot spend the whole budget
                # thinking (Nemotron did with reasoning uncapped). With THINKING_TOKENS=0 reasoning is off,
                # except for Muse Ember (no longer in MODELS), which refused requests with reasoning off.
                if config.THINKING_TOKENS > 0:
                    kwargs["extra_body"] = {"reasoning": {"max_tokens": config.THINKING_TOKENS, "exclude": True}}
                elif name != "muse":
                    kwargs["extra_body"] = {"reasoning": {"enabled": False}}
                resp = await litellm.acompletion(**kwargs)
                choice = resp.choices[0].message
                msg = {"role": "assistant", "content": choice.content or ""}
                if getattr(choice, "tool_calls", None):
                    msg["tool_calls"] = [{"id": tc.id or f"call_{uuid.uuid4().hex[:8]}", "type": "function",
                                          "function": {"name": tc.function.name, "arguments": tc.function.arguments or "{}"}} for tc in choice.tool_calls]
                if not msg["content"] and not msg.get("tool_calls"):
                    raise RuntimeError("empty answer")
                u = resp.usage
                usage = {"prompt_tokens": getattr(u, "prompt_tokens", 0), "completion_tokens": getattr(u, "completion_tokens", 0)}
            attempts.append({"model": name, "ok": True, "ms": round((time.perf_counter() - t0) * 1000)})
            return msg, {"answered_by": name, "attempts": attempts, "usage": usage}
        except Exception as e:  # rate limit, timeout, 4xx, 5xx, empty: try the next model
            err = f"{type(e).__name__}: {str(e)[:160]}"
            attempts.append({"model": name, "ok": False, "ms": round((time.perf_counter() - t0) * 1000), "error": err})
    return None, {"answered_by": None, "attempts": attempts, "usage": {"prompt_tokens": 0, "completion_tokens": 0}}

# ---------- stand-in model, only for checking the plumbing without network ----------
def standin(messages, tools):
    if messages and str(messages[0].get("content", "")).startswith("You grade"):
        return {"role": "assistant", "content": json.dumps({"score": 4, "unsupported": [], "note": "stand-in judge"})}
    last_user = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
    had_tool = any(m["role"] == "tool" for m in messages)
    names = {t["function"]["name"] for t in (tools or [])}
    low = last_user.lower()
    if not had_tool and names:
        call = None
        if "list_recent_bookings" in names and re.search(r"book|حجز", low):
            call = ("list_recent_bookings", {})
        elif "list_open_slots" in names and re.search(r"slot|thursday|sunday|free time|available|ميعاد|فاضي", low):
            call = ("list_open_slots", {})
        elif "get_case_study" in names and re.search(r"atelier|ba2olak|lavida|clothes|ملابس|هدوم", low):
            call = ("get_case_study", {"name": "ba2olak" if "ba2olak" in low else "atelier"})
        if call:
            return {"role": "assistant", "content": "", "tool_calls": [{"id": "call_" + uuid.uuid4().hex[:8], "type": "function",
                    "function": {"name": call[0], "arguments": json.dumps(call[1])}}]}
    system = messages[0]["content"] if messages and messages[0]["role"] == "system" else ""
    facts = re.findall(r"\[(?:doc|tool) [^\]]+\] ([^\n]+)", "\n".join(str(m.get("content")) for m in messages))
    tool_text = next((m["content"] for m in reversed(messages) if m["role"] == "tool"), "")
    reply = "[stand-in] " + (facts[0][:200] if facts else "Thanks for your message, the team will get back to you.")
    if tool_text:
        reply += " | tool: " + tool_text[:160]
    if "ONE JSON object" in system:
        return {"role": "assistant", "content": json.dumps({"reply": reply, "action": {"type": "none"}}, ensure_ascii=False)}
    return {"role": "assistant", "content": reply}
