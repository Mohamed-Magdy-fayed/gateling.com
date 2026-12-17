"""Settings for the Hermes agent tower test. Everything comes from environment variables."""
import os

def _int(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default

# Model layer: free OpenRouter models. Muse Ember left the free tier on 2026-12-16; Nemotron Lightning
# replaced it as the last fallback after the 2026-12-17 PC test (it was never needed in that test).
MODELS = {
    "ultra": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
    "supervl": "openrouter/nvidia/nemotron-3.5-super-vl:free",
    "lightning": "openrouter/nvidia/nemotron-3.5-lightning:free",
}
# Router groups: first entry tried first, the rest are fallbacks in order.
ROUTES = {
    "fast": ["supervl", "lightning", "ultra"],
    "strong": ["ultra", "supervl", "lightning"],
}
# Set TOWER_BROKEN_PRIMARY=1 to put a non-existent model first in each group (tests the fallback).
BROKEN_PRIMARY = os.environ.get("TOWER_BROKEN_PRIMARY") == "1"

MODEL_MODE = os.environ.get("TOWER_MODEL_MODE", "live")  # live | standin
MODEL_TIMEOUT_S = _int("TOWER_MODEL_TIMEOUT_S", 25)
MAX_TOKENS = _int("TOWER_MAX_TOKENS", 2000)
# Thinking: how many tokens a model may spend thinking before it answers. 0 (the default) turns thinking off:
# in the 2026-12-17 PC test a 600-token cap made replies about 3x slower (avg model step 14 s vs 5 s) with no
# better judge scores. A cap keeps room in MAX_TOKENS for the answer; a model that returns nothing falls
# through to the next model in its group.
THINKING_TOKENS = max(0, min(_int("TOWER_THINKING_TOKENS", 0), MAX_TOKENS // 2))
JUDGE = os.environ.get("TOWER_JUDGE", "1") == "1"

# Access layer. TOWER_KEYS="site:<secret>,admin:<secret>"
# The test keys below are public (this repo is public), so they only work in stand-in mode.
# With real models and no TOWER_KEYS set, every key is refused.
TEST_KEYS = "site:test-site-key,admin:test-admin-key"

def keys():
    out = {}
    default = TEST_KEYS if MODEL_MODE == "standin" else ""
    for part in os.environ.get("TOWER_KEYS", default).split(","):
        if ":" in part:
            role, secret = part.split(":", 1)
            out[secret.strip()] = role.strip()
    return out

# After the first rotation from gateling.com, keys live as hashes in this file and TOWER_KEYS is ignored.
KEYS_PATH = os.environ.get("TOWER_KEYS_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "keys.json"))

def role_for(key):
    """The role of an API key, or None (hashed key store, constant-time compare)."""
    from . import keystore
    return keystore.role_for(key)

PER_SENDER_DAILY = _int("TOWER_PER_SENDER_DAILY", 30)
GLOBAL_DAILY = _int("TOWER_GLOBAL_DAILY", 800)  # stays under OpenRouter's 1,000 free requests a day
STRIKES_BEFORE_MUTE = _int("TOWER_STRIKES_BEFORE_MUTE", 2)
BURST_PER_MINUTE = _int("TOWER_BURST_PER_MINUTE", 6)

# Prompt layer: strip the fact sections out of Hermes' own prompt, because RAG brings the facts that matter.
SLIM_PROMPT = os.environ.get("TOWER_SLIM_PROMPT", "1") == "1"

# RAG and cache store: Postgres+pgvector when TOWER_PG_URL is set, else SQLite.
PG_URL = os.environ.get("TOWER_PG_URL", "")
SQLITE_PATH = os.environ.get("TOWER_SQLITE", os.path.join(os.path.dirname(__file__), "..", "data", "tower.db"))
RAG_TOP_K = _int("TOWER_RAG_TOP_K", 3)
RAG_MIN_SCORE = float(os.environ.get("TOWER_RAG_MIN_SCORE", "0.12"))
CACHE_MIN_SCORE = float(os.environ.get("TOWER_CACHE_MIN_SCORE", "0.80"))
CACHE_TTL_S = _int("TOWER_CACHE_TTL_S", 24 * 3600)
TOOL_CACHE_TTL_S = _int("TOWER_TOOL_CACHE_TTL_S", 60)

TRACE_PATH = os.environ.get("TOWER_TRACE_PATH", os.path.join(os.path.dirname(__file__), "..", "data", "traces.jsonl"))
CORPUS_PATH = os.path.join(os.path.dirname(__file__), "..", "docs", "corpus.json")
