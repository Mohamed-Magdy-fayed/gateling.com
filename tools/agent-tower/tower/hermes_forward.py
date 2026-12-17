"""Forwards the Hermes WhatsApp gateway's own paths to it, unchanged, so one public address (the fixed
ngrok domain) can serve both the tower and Hermes.

Only these paths are forwarded; they do not overlap with the tower's own (/health, /v1/..., /monitor...).
Hermes' own /health stays on 127.0.0.1:8090 and is not forwarded, because the tower answers /health.

Method, query string, headers and the raw body pass through as they are, so the webhook signature
(X-Hub-Signature-256) still matches. Set TOWER_HERMES_URL="" to switch forwarding off.
"""
import os

import httpx
from fastapi import Request, Response

HERMES_URL = os.environ.get("TOWER_HERMES_URL", "http://127.0.0.1:8090").rstrip("/")
# Hermes' routes, read from the gateway on 2026-12-17: "[whatsapp_cloud] Listening on :8090/whatsapp/webhook"
# (GET = Meta's verification, POST = messages), plus /health (not forwarded, see above).
PATHS = ["/whatsapp/webhook"]
METHODS = ["GET", "POST"]
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers",
       "transfer-encoding", "upgrade", "host", "content-length"}

_client = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=5.0), follow_redirects=False)


async def forward(request: Request) -> Response:
    if not HERMES_URL:
        return Response(status_code=404)
    url = HERMES_URL + request.url.path + (("?" + request.url.query) if request.url.query else "")
    headers = [(k, v) for k, v in request.headers.items() if k.lower() not in HOP]
    try:
        r = await _client.request(request.method, url, headers=headers, content=await request.body())
    except httpx.HTTPError as e:
        return Response(content=f"hermes gateway unreachable ({type(e).__name__})", status_code=502, media_type="text/plain")
    out = {k: v for k, v in r.headers.items() if k.lower() not in HOP and k.lower() != "content-encoding"}
    return Response(content=r.content, status_code=r.status_code, headers=out)


def register(app):
    for path in PATHS:
        app.add_api_route(path, forward, methods=METHODS, include_in_schema=False)
