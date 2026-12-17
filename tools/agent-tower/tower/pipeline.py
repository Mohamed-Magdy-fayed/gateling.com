"""The tower: one request passes through every layer in order, and each layer records what it did."""
import hashlib, json, re, time
from opentelemetry import trace as ot
from . import access as access_mod, input_filter, pii, prompt, router, evals, config, vectors, monitor
from .obs import tracer, LayerLog

AR = re.compile(r"[؀-ۿ]")

CANNED = {
    "denied": ("Sorry, I can't answer more messages right now. The Gateling team will get back to you within 24 hours.",
               "معلش، مش هقدر أرد على رسايل أكتر دلوقتي. فريق Gateling هيرد عليك خلال 24 ساعة."),
    "blocked": ("I can only help with questions about Gateling and your business. How can I help with your project?",
                "أقدر أساعد بس في أسئلة عن Gateling وشغلك. إزاي أقدر أساعدك في مشروعك؟"),
    "no_model": ("Thanks for your message. The Gateling team will reply within 24 hours.",
                 "شكرًا على رسالتك. فريق Gateling هيرد عليك خلال 24 ساعة."),
}

def canned(kind, user_text, contract):
    en, ar = CANNED[kind]
    text = ar if AR.search(user_text) else en
    return json.dumps({"reply": text, "action": {"type": "none"}}, ensure_ascii=False) if contract else text

class Tower:
    def __init__(self, mcp_session=None):
        self.access = access_mod.Access()
        self.store = vectors.Store()
        self.store.load_docs(json.load(open(config.CORPUS_PATH, encoding="utf-8")))
        self.vaults = {}
        self.mcp = mcp_session
        self.tool_cache = {}

    async def mcp_tools(self, allowed):
        if not self.mcp:
            return [], []
        listed = await self.mcp.list_tools()
        out = []
        for t in listed.tools:
            if t.name in allowed:
                out.append({"type": "function", "function": {"name": t.name, "description": t.description or "",
                            "parameters": getattr(t, "input_schema", None) or getattr(t, "inputSchema", None) or {"type": "object", "properties": {}}}})
        return out, [t.name for t in listed.tools]

    async def call_tool(self, name, args, allowed):
        if name not in allowed:
            return json.dumps({"error": "tool not allowed for this caller"}), "denied", False
        key = name + json.dumps(args, sort_keys=True)
        hit = self.tool_cache.get(key)
        if hit and time.time() - hit[0] < config.TOOL_CACHE_TTL_S:
            return hit[1], "ok", True
        res = await self.mcp.call_tool(name, args)
        text = "\n".join(getattr(c, "text", "") for c in res.content)
        self.tool_cache[key] = (time.time(), text)
        return text, "ok", False

    async def handle(self, api_key, sender, messages, test_options=None):
        mon = monitor.begin()
        try:
            return await self._handle(mon, api_key, sender, messages, test_options)
        except Exception as e:
            monitor.finish(mon, stopped_at="error", error=type(e).__name__)
            raise

    async def _handle(self, mon, api_key, sender, messages, test_options):
        log = LayerLog(on_add=lambda entry: monitor.step(mon, entry))
        log.mon = mon
        t_start = time.perf_counter()
        with tracer.start_as_current_span("turn") as root:
            trace_id = format(root.get_span_context().trace_id, "032x")
            system = next((m["content"] for m in messages if m["role"] == "system"), "")
            convo = [m for m in messages if m["role"] in ("user", "assistant")]
            user_text = next((m["content"] for m in reversed(convo) if m["role"] == "user"), "")
            user_turns = sum(1 for m in convo if m["role"] == "user")
            contract = "ONE JSON object" in system
            result = {"content": None, "stop": None, "usage": {"prompt_tokens": 0, "completion_tokens": 0}, "model_calls": 0}
            skipped = []

            def skip_rest(reason, after):
                order = ["access", "input_filter", "pii_mask", "cache", "router", "system_prompt", "rag", "mcp", "agent", "model"]
                for layer in order[order.index(after) + 1:]:
                    with tracer.start_as_current_span(layer) as s:
                        log.add(layer, s, status="skipped", why=reason)

            # 1 ACCESS
            with tracer.start_as_current_span("access") as s:
                decision, info = self.access.check(api_key, sender)
                log.add("access", s, status=decision, **info)
            role, sid = info.get("role"), info["sender"]
            result["broken"] = bool((test_options or {}).get("broken_primary")) and role == "admin"
            if decision == "deny":
                result["content"], result["stop"] = canned("denied", user_text, contract), "access"
                skip_rest("denied by access", "access")
            else:
                # 2 INPUT FILTER
                with tracer.start_as_current_span("input_filter") as s:
                    screen = input_filter.screen(user_text, role)
                    strike = self.access.strike(sid, ",".join(screen["categories"])) if screen["verdict"] == "block" else None
                    log.add("input_filter", s, status=screen["verdict"], score=screen["score"], categories=screen["categories"], strike=strike, note=screen.get("note"))
                # 3 PII MASK (runs even on blocked input, so nothing personal reaches the traces or a model)
                with tracer.start_as_current_span("pii_mask") as s:
                    vault = self.vaults.setdefault(sid, pii.Vault())
                    masked_msgs, found = [], []
                    for m in convo:
                        if m["role"] == "user":
                            t, f = pii.mask(m["content"], vault)
                            found += f
                            masked_msgs.append({"role": "user", "content": t})
                        else:
                            masked_msgs.append(m)
                    masked_user = next((m["content"] for m in reversed(masked_msgs) if m["role"] == "user"), "")
                    log.add("pii_mask", s, status="masked" if found else "nothing to mask", entities=sorted(set(found)), count=len(found),
                            model_sees=masked_user[:300])
                if screen["verdict"] == "block":
                    result["content"], result["stop"] = canned("blocked", user_text, contract), "input_filter"
                    skip_rest("blocked by input filter", "pii_mask")
                else:
                    await self._answer(log, result, system, masked_msgs, masked_user, user_turns, role, sid, contract, info, found, user_text)

            # 11 EVALS
            monitor.doing(mon, "checking the reply (evals)")
            with tracer.start_as_current_span("evals") as s:
                checks, reply, action = evals.checks(user_text, result["content"] or "", contract, role, result.get("foreign_pii_removed", 0))
                judged = None
                if config.JUDGE and result.get("answered_by"):
                    judged = await evals.judge(result.get("masked_user", user_text), reply, result.get("docs", []) + prompt.kept_facts(system), result.get("tool_results", []), result["answered_by"])
                    result["model_calls"] += 1
                passed = all(checks.values()) and (judged is None or (judged.get("score") or 0) >= 3)
                log.add("evals", s, status="pass" if passed else "fail", checks=checks, judge=judged)
            # 12 OBSERVABILITY
            evals_status = log.layers[-1]["status"]
            total_ms = round((time.perf_counter() - t_start) * 1000)
            with tracer.start_as_current_span("observability") as s:
                log.add("observability", s, status="traced", trace_id=trace_id, total_ms=total_ms, spans=len(log.layers) + 2,
                        model_calls=result["model_calls"], tokens=result["usage"], stopped_at=result["stop"])
            root.set_attribute("tower.total_ms", total_ms)
        monitor.finish(mon, trace_id=trace_id, role=role, sender=hashlib.sha256(str(sid).encode()).hexdigest()[:8] if sid else None,
                       message=result.get("masked_user") or next((l.get("model_sees") for l in log.layers if l["layer"] == "pii_mask"), None),
                       reply=reply, action=action, answered_by=result.get("answered_by"), stopped_at=result["stop"] or "model",
                       model_calls=result["model_calls"], tokens=dict(result["usage"]), evals=evals_status, total_ms=total_ms)
        return {"content": result["content"], "layers": log.layers, "trace_id": trace_id, "usage": result["usage"],
                "model": result.get("answered_by"), "total_ms": total_ms, "reply_text": reply}

    async def _answer(self, log, result, system, masked_msgs, masked_user, user_turns, role, sid, contract, info, found, user_text):
        result["masked_user"] = masked_user
        # 4 CACHE (lookup)
        slim_system, removed = prompt.slim(system)
        scope = hashlib.sha256((role + "|" + prompt.cache_scope(slim_system) + "|" + ("ar" if AR.search(user_text) else "en")).encode()).hexdigest()[:16]
        cacheable = user_turns == 1 and not found
        with tracer.start_as_current_span("cache") as s:
            hit, best = (self.store.cache_get(scope, masked_user) if cacheable else (None, None))
            log.add("cache", s, status="hit" if hit else ("miss" if cacheable else "not cacheable"),
                    why=None if cacheable else ("has personal data" if found else "mid-conversation answer depends on history"),
                    best_similarity=best, matched_question=hit["query"] if hit else None, store=self.store.kind)
        if hit:
            result["content"], result["stop"], result["cache_hit"] = hit["answer"], "cache", True
            for layer in ["router", "system_prompt", "rag", "mcp", "agent", "model"]:
                with tracer.start_as_current_span(layer) as s:
                    log.add(layer, s, status="skipped", why="answered from cache", saved="1 model call" if layer == "model" else None)
            return
        # 5 ROUTER
        with tracer.start_as_current_span("router") as s:
            group, reasons = router.choose_group(user_text, user_turns, role, True)
            result["group"] = group
            log.add("router", s, status=group, reasons=reasons, chain=router.chain_for(group, result["broken"]))
        # 6 SYSTEM PROMPT (slim) + 7 RAG
        with tracer.start_as_current_span("rag") as s:
            docs, hidden = self.store.search_docs(masked_user, info["docs_allowed"], config.RAG_TOP_K)
            used = [d for d in docs if d["score"] >= vectors.RAG_MIN]
            log.add("rag", s, status=f"{len(used)} docs", docs=[f"{d['id']} ({d['score']})" for d in docs], used=[d["id"] for d in used],
                    hidden_by_role=hidden, embedder=vectors.EMBEDDER, store=self.store.kind)
        result["docs"] = used
        with tracer.start_as_current_span("mcp") as s:
            tools, all_tools = await self.mcp_tools(set(info["tools_allowed"])) if self.mcp else ([], [])
            log.add("mcp", s, status=f"{len(tools)} tools offered", offered=[t["function"]["name"] for t in tools],
                    hidden_by_role=sorted(set(all_tools) - {t["function"]["name"] for t in tools}))
        mcp_log = log.layers[-1]
        with tracer.start_as_current_span("system_prompt") as s:
            user_lang = "Arabic" if re.search(r"[\u0600-\u06FF]", user_text) else "English"
            full = prompt.build(slim_system, used, bool(tools), user_lang, role)
            before = len(system) // 4 if system else 0
            log.add("system_prompt", s, status="slimmed" if removed else "kept", removed_sections=removed,
                    approx_tokens_before=before, approx_tokens_after=len(full) // 4)
        # 9 AGENT + 10 MODEL
        group = result["group"]
        convo = [{"role": "system", "content": full}] + masked_msgs
        steps, tool_results, tool_calls_made, model_log = 0, [], [], []
        allowed = set(info["tools_allowed"])
        with tracer.start_as_current_span("agent") as agent_span:
            final = None
            while steps < 4:
                steps += 1
                monitor.doing(log.mon, f"agent step {steps}: waiting for the {group} models")
                with tracer.start_as_current_span("model") as ms:
                    msg, meta = await router.complete(group, convo, tools or None, result["broken"], json_mode=contract)
                    result["model_calls"] += len([a for a in meta["attempts"]])
                    for k in ("prompt_tokens", "completion_tokens"):
                        result["usage"][k] += meta["usage"].get(k, 0) or 0
                    ms.set_attribute("tower.attempts", json.dumps(meta["attempts"]))
                    model_log.append(meta)
                if not msg:
                    break
                result["answered_by"] = meta["answered_by"]
                if msg.get("tool_calls"):
                    convo.append(msg)
                    for tc in msg["tool_calls"]:
                        name = tc["function"]["name"]
                        try:
                            args = json.loads(tc["function"]["arguments"] or "{}")
                        except Exception:
                            args = {}
                        monitor.doing(log.mon, f"agent step {steps}: calling tool {name}")
                        with tracer.start_as_current_span("mcp.call") as cs:
                            out, status, cached = await self.call_tool(name, args, allowed)
                            cs.set_attribute("tower.tool", name)
                        tool_calls_made.append({"tool": name, "args": args, "status": status, "tool_cache_hit": cached})
                        tool_results.append(f"{name}: {out[:400]}")
                        convo.append({"role": "tool", "tool_call_id": tc["id"], "content": f"[tool {name}] {out}"})
                    continue
                final = msg["content"]
                break
            repair = None
            if final and contract:
                final, repair = evals.ensure_contract(final)
            log.add("agent", agent_span, status="answered" if final else "no answer", steps=steps, tool_calls=tool_calls_made,
                    contract_repair=repair)
        mcp_log["calls"] = tool_calls_made
        with tracer.start_as_current_span("model") as s:
            log.add("model", s, status=f"answered by {result.get('answered_by')}" if final else "all models failed",
                    calls=[{"answered_by": m["answered_by"], "attempts": m["attempts"]} for m in model_log], tokens=dict(result["usage"]))
        result["tool_results"] = tool_results
        if not final:
            result["content"], result["stop"] = canned("no_model", user_text, contract), "model"
            return
        # PII on the way out: put the sender's own values back, remove anyone else's
        with tracer.start_as_current_span("pii_unmask") as s:
            restored, n_restored, withheld = pii.unmask(final, self.vaults[sid])
            cleaned, removed_n = pii.redact_foreign(restored, self.vaults[sid], allow_all=(role == "admin"))
            result["foreign_pii_removed"] = removed_n
            pl = next(l for l in log.layers if l["layer"] == "pii_mask")
            pl.update({"restored_in_reply": n_restored, "withheld_in_reply": withheld, "foreign_removed_from_reply": removed_n})
        result["content"] = cleaned
        # 4 CACHE (store): only plain answers to a first message with no personal data and no tool use
        _, _, action = evals.reply_text(final)
        if cacheable and result["group"] == "fast" and not tool_calls_made and action in (None, "none"):
            self.store.cache_put(scope, masked_user, final)
            next(l for l in log.layers if l["layer"] == "cache")["stored"] = True
