"""Key store: the tower keeps only SHA-256 hashes of its API keys, in data/keys.json.

Until the first rotation, the keys come from TOWER_KEYS (hashed in memory). gateling.com rotates them
through POST /v1/tower/keys: it sends the hashes of two new random keys, signed with the current admin
key, and the old keys keep working for a short grace period. A hash is enough here because the tower
only checks keys; it never sends them anywhere."""
import hashlib, hmac, json, os, re, tempfile, time
from . import config

HEX64 = re.compile(r"^[0-9a-f]{64}$")
MAX_GRACE_S = 3600

def sha256(value):
    return hashlib.sha256((value or "").encode()).hexdigest()

def _path():
    return config.KEYS_PATH

def load(now=None):
    """Active entries: [{role, sha256, expires_at}], expired ones left out."""
    now = time.time() if now is None else now
    try:
        with open(_path(), encoding="utf-8") as f:
            entries = json.load(f).get("keys", [])
    except FileNotFoundError:
        return [{"role": role, "sha256": sha256(secret), "expires_at": None}
                for secret, role in config.keys().items() if secret]
    except (OSError, ValueError):
        return []  # a damaged file refuses every key rather than falling back to TOWER_KEYS
    return [e for e in entries if isinstance(e, dict) and HEX64.match(str(e.get("sha256", "")))
            and e.get("role") in ("site", "admin") and (e.get("expires_at") is None or e["expires_at"] > now)]

def role_for(key, now=None):
    """The role of an API key, or None. Compared in constant time."""
    if not key:
        return None
    h = sha256(key)
    role = None
    for e in load(now):
        if hmac.compare_digest(e["sha256"], h):
            role = e["role"]
    return role

def rotate(site_sha256, admin_sha256, grace_s, now=None):
    """Installs the new hashes; current keys stay valid for grace_s seconds. Returns an error string or None."""
    now = time.time() if now is None else now
    if not (HEX64.match(site_sha256 or "") and HEX64.match(admin_sha256 or "")):
        return "hashes must be 64 lowercase hex characters"
    if site_sha256 == admin_sha256:
        return "the two keys must differ"
    try:
        grace_s = int(grace_s)
    except (TypeError, ValueError):
        return "grace_seconds must be a whole number"
    grace_s = max(0, min(grace_s, MAX_GRACE_S))
    until = now + grace_s
    old = [dict(e, expires_at=until if e["expires_at"] is None else min(e["expires_at"], until)) for e in load(now)]
    if grace_s == 0:
        old = []
    entries = [{"role": "site", "sha256": site_sha256, "expires_at": None},
               {"role": "admin", "sha256": admin_sha256, "expires_at": None}] + old
    path = _path()
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path) or ".", prefix=".keys-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"rotated_at": int(now), "keys": entries}, f)
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return None
