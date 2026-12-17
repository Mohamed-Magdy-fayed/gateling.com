"""The tower as an OpenAI-compatible API on your PC. gateling.com (or anything that speaks the OpenAI
chat API) points its base URL here instead of at OpenRouter.

Run:  python -m uvicorn tower.app:app --host 127.0.0.1 --port 8787
"""
import os, sys, time, uuid, contextlib
from fastapi import FastAPI, Header, Request
from fastapi.responses import FileResponse, JSONResponse
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from .pipeline import Tower
from . import config, hermes_forward, monitor, vectors

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
state = {}

@contextlib.asynccontextmanager
async def lifespan(app):
    params = StdioServerParameters(command=sys.executable, args=["-m", "tower.mcp_server"], cwd=ROOT, env=dict(os.environ))
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            state["tower"] = Tower(session)
            yield

app = FastAPI(title="Hermes agent tower (test)", lifespan=lifespan)
hermes_forward.register(app)  # /whatsapp/webhook -> the Hermes gateway on 8090, unchanged

@app.get("/health")
async def health():
    t = state["tower"]
    return {"ok": True, "model_mode": config.MODEL_MODE, "store": t.store.kind, "embedder": vectors.EMBEDDER,
            "routes": config.ROUTES, "broken_primary": config.BROKEN_PRIMARY}

@app.post("/v1/chat/completions")
async def chat(request: Request, authorization: str = Header(default="")):
    body = await request.json()
    key = authorization.removeprefix("Bearer ").strip()
    sender = body.get("user") or request.headers.get("x-sender-id") or "anonymous"
    out = await state["tower"].handle(key, sender, body.get("messages", []), body.get("tower_test"))
    u = out["usage"]
    return JSONResponse({
        "id": "tower-" + uuid.uuid4().hex[:12], "object": "chat.completion", "created": int(time.time()),
        "model": out["model"] or "tower",
        "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": out["content"]}}],
        "usage": {"prompt_tokens": u["prompt_tokens"], "completion_tokens": u["completion_tokens"], "total_tokens": u["prompt_tokens"] + u["completion_tokens"]},
        "tower": {"trace_id": out["trace_id"], "total_ms": out["total_ms"], "layers": out["layers"]},
    })

@app.post("/v1/tower/keys")
async def rotate_keys(request: Request, authorization: str = Header(default="")):
    """Key rotation (admin key only). Body: site_sha256, admin_sha256 (SHA-256 hex of the new keys),
    grace_seconds (how long the current keys keep working, at most 3600). gateling.com calls this."""
    if config.role_for(authorization.removeprefix("Bearer ").strip()) != "admin":
        return JSONResponse({"error": "admin only"}, status_code=403)
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "JSON body required"}, status_code=400)
    from . import keystore
    error = keystore.rotate(body.get("site_sha256"), body.get("admin_sha256"), body.get("grace_seconds", 600))
    if error:
        return JSONResponse({"error": error}, status_code=400)
    return {"ok": True}

@app.post("/v1/tower/reset")
async def reset(authorization: str = Header(default="")):
    """Test helper (admin key only): clears the answer cache, limits and strikes."""
    if config.role_for(authorization.removeprefix("Bearer ").strip()) != "admin":
        return JSONResponse({"error": "admin only"}, status_code=403)
    t = state["tower"]
    t.store.reset_cache()
    from .access import Access
    t.access, t.vaults, t.tool_cache = Access(), {}, {}
    return {"ok": True}


def _is_admin(authorization):
    return config.role_for(authorization.removeprefix("Bearer ").strip()) == "admin"

@app.get("/monitor")
async def monitor_page():
    """The monitor page. It holds no data itself; it asks /monitor/api with the admin key."""
    return FileResponse(os.path.join(os.path.dirname(__file__), "monitor.html"), headers={"Cache-Control": "no-store"})

@app.get("/monitor/api")
async def monitor_api(after: int = 0, authorization: str = Header(default="")):
    if not _is_admin(authorization):
        return JSONResponse({"error": "admin key needed"}, status_code=403)
    return monitor.snapshot(after)
