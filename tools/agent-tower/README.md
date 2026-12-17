# Agent tower (test)

An OpenAI-compatible API that runs on the owner's PC in front of the same free OpenRouter models
the site agent uses, and adds the layers of a production agent: access, input filter, PII masking,
cache, router, system prompt, RAG, MCP tools, agent loop, observability and evals. gateling.com uses
it only when `AGENT_TOWER_URL` and `AGENT_TOWER_KEY` are set; if the tower fails, the agent goes to
OpenRouter directly as before.

## Run (Windows PowerShell)

```powershell
cd tools\agent-tower
py -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pip install https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
$env:OPENROUTER_API_KEY = "<from the Hermes .env>"
$env:TOWER_KEYS = "site:<random secret>,admin:<another secret>"
python -m uvicorn tower.app:app --host 127.0.0.1 --port 8787
```

In a second window: `python run_cases.py` (set `TOWER_SITE_KEY` and `TOWER_ADMIN_KEY` to the same secrets).
Results go to `results/` (raw JSON and a per-layer summary), traces to `data/traces.jsonl`.

## Monitor

With the tower running, open http://127.0.0.1:8787/monitor and paste the admin key from `TOWER_KEYS`.
Every request shows up as it runs: what it is doing now, then each layer's result (open a layer for its
details), the masked message, the reply, model calls and time. The top bar counts today's requests,
model calls against the 1,000 free a day, cache hits, blocked messages and failed evals. Finished
requests are kept in `data/requests.jsonl` (masked message only), so they survive a restart.

Before a reply leaves, the tower cleans the JSON the site expects: it unwraps JSON nested inside the
reply, keeps only the text of a cut-off object, drops a code fence and removes characters in scripts that
never belong in a reply (Chinese, Cyrillic and the like). Two evals then flag what is left: `no_raw_json`
(braces or `"reply":` showing to the customer) and `one_language` (an English word in an Arabic reply that
is not a name, a tech word or a word the customer used). Run `python test_evals.py` to check them.

Useful settings: `TOWER_MODEL_MODE=standin` (no network, checks plumbing), `TOWER_EMBED=hashed`
(no model download), `TOWER_PG_URL` (Postgres with pgvector instead of SQLite), `TOWER_JUDGE=0`.

The same view is on gateling.com at `/ai-monitor` (admins only). The site reads it through its own
server, never the browser. The tower's address and keys are settings on gateling.com's Settings page
(Agent Tower Address, Site Key, Admin Key), not Vercel variables; the keys are stored encrypted.

Keys: start the tower with `TOWER_KEYS` and paste the same two keys into the Settings page once. Then
press Rotate keys on `/ai-monitor` (or call the `rotate_agent_tower_keys` tool on the ops MCP server):
the site makes two new random keys, sends the tower only their SHA-256 hashes (`POST /v1/tower/keys`,
admin key), and saves the keys encrypted. From then on the tower keeps hashes in `data/keys.json` and
ignores `TOWER_KEYS`; old keys keep working for 10 minutes. Delete `data/keys.json` to go back to
`TOWER_KEYS`. The test keys in `config.py` are public and only work with `TOWER_MODEL_MODE=standin`.

Thinking: `TOWER_THINKING_TOKENS` (default 0 = off; at most half of `TOWER_MAX_TOKENS`) caps how much a
model may think before it answers. In the 2026-12-17 PC test 600 made replies about 3x slower with no better
judge scores, so it stays off. Check a change with
`python run_cases.py` and the monitor's average time before the site uses it.

The MCP server (`tower/mcp_server.py`) is a test copy: a fake schedule and fake bookings.
`docs/corpus.json` holds the public facts from the site agent's prompt plus two made-up "team only"
documents used to test access control.
